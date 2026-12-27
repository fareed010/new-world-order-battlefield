/**
 * Fake people for the relay checks of World Crisis: each has a real simulation and speaks to a real relay whose clock and timers
 * are moved by hand. `crisis.ts` lets them play as people do, `crisisAbuse.ts` as somebody who wants to spoil the war.
 */
import { LockstepLoop, type LocalCommand } from '../../src/engine/LockstepLoop';
import { Simulation } from '../../src/engine/Simulation';
import { SIM_CONTENT_HASH } from '../../src/shared/contentHash';
import { PROTOCOL_VERSION, type GameCommandInput, type LobbyState, type MatchConfig, type ServerMessage, type TickMsg } from '../../src/shared/types';
import { createRelay, type Relay, type RelayConnection, type RelayOptions } from '../relay';
import { SOCKET_OPEN, type RelaySocket } from '../socket';

export const TICK_MS = 50;
/** Seconds that one bad line may cost the others in a match. */
export const MOST_WAIT_S = 15;
/** Ticks a person replays per relay tick while catching up: a slow computer. */
export const REPLAY_SPEED = 60;

export function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

/** The relay's clock and timers, moved by hand. */
export class World {
  now = 1_000_000;
  private timers = new Map<number, { at: number; fn: () => void }>();
  private nextTimer = 1;
  readonly people: Person[] = [];
  /** State hash per match and tick, from whoever reached it first. */
  readonly hashes = new Map<string, number>();
  compared = 0;
  readonly relay: Relay;

  constructor(options: Partial<RelayOptions> = {}) {
    const timers = {
      set: (fn: () => void, ms: number) => {
        this.timers.set(this.nextTimer, { at: this.now + ms, fn });
        return this.nextTimer++;
      },
      clear: (h: unknown) => void this.timers.delete(h as number),
    };
    this.relay = createRelay({
      minPlayers: 2,
      testTheatres: true,
      now: () => this.now,
      timers,
      waitingTimers: timers,
      log: () => {},
      lobbyRateLimit: { capacity: 1e9, windowMs: 1 },
      listCacheMs: 0,
      inboundLimit: null,
      ...options,
    });
  }

  person(name: string): Person {
    const p = new Person(this, name);
    this.people.push(p);
    return p;
  }

  /** One tick of real time: due timers, then every page runs. */
  step(): void {
    this.now += TICK_MS;
    for (const [id, t] of [...this.timers]) {
      if (t.at > this.now || !this.timers.delete(id)) continue;
      t.fn();
    }
    if (this.now % 1000 === 0) this.relay.sweep();
    for (const p of this.people) p.run();
  }

  steps(ms: number): void {
    for (let t = 0; t < ms; t += TICK_MS) this.step();
  }
}

/** One player's browser: a socket, what the relay last said, and the match simulated from its ticks. */
export class Person {
  id = '';
  token = '';
  config: MatchConfig | null = null;
  lobby: LobbyState | null = null;
  loop: LockstepLoop | null = null;
  errors: string[] = [];
  /** Told that his game is out of step: how often. An honest world has none. */
  desyncs = 0;
  mayDesync = false;
  /** Hostile: these orders go out unchecked with the next submission; his hashes are changed by `lie`, or never sent. */
  inject: object[] = [];
  lie = 0;
  silentAcks = false;
  /** A long line: what he sends arrives this much later. */
  lagMs = 0;
  private late: { at: number; data: string }[] = [];
  removedBy: string | null = null;
  chat: string[] = [];
  /** What the relay itself said to the room. */
  notes: string[] = [];
  /** A frozen tab: the socket lives, nothing runs. */
  frozen = false;
  inbox: ServerMessage[] = [];
  private ticks: TickMsg[] = [];
  private heldThrough = -1;
  private submitted = -1;
  private conn!: RelayConnection;
  private socket!: RelaySocket & { readyState: number };

  constructor(private readonly world: World, readonly name: string) {
    this.dial();
  }

  /** `from`: the last part of the address. */
  dial(from = this.world.people.length): void {
    const socket = {
      readyState: SOCKET_OPEN as number,
      send: (data: string) => this.receive(JSON.parse(data) as ServerMessage),
      ping: () => {},
      terminate: () => {
        if (socket.readyState === 3) return;
        socket.readyState = 3;
        conn.close();
      },
    };
    this.socket = socket;
    const conn = this.world.relay.connect(socket, `10.0.0.${from}`);
    this.conn = conn;
  }

  get online(): boolean {
    return this.socket.readyState === SOCKET_OPEN;
  }
  get sim(): Simulation {
    return this.loop!.sim;
  }
  /** In the match: up to date, and his seat is active in his own simulation. */
  get playing(): boolean {
    return this.online && this.loop !== null && this.ticks.length + this.loop.bufferedTicks === 0 && this.sim.findSeat(this.id)?.active === true;
  }

  send(msg: object): void {
    const data = JSON.stringify(msg);
    if (this.lagMs > 0) this.late.push({ at: this.world.now + this.lagMs, data });
    else this.conn.message(data);
  }
  ask(type: string, extra: object = {}): void {
    this.send({ type, protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: this.name, ...extra });
  }
  issue(cmd: LocalCommand): void {
    this.loop!.issue(cmd);
  }
  drop(): void {
    this.socket.terminate();
  }
  leave(): void {
    this.send({ type: 'LEAVE_ROOM' });
    this.loop = null;
    this.config = null;
  }
  /** Reconnect to the seat; `reload`: the page starts from nothing. */
  rejoin(reload: boolean): void {
    const { matchId } = this.config!;
    const [seat, token] = [this.id, this.token];
    this.dial();
    if (reload) this.loop = null;
    this.ask('REJOIN', { matchId, seat, token, lastTick: reload ? -1 : this.lastTick, submittedThrough: reload ? -1 : this.submitted });
  }
  private lastTick = -1;

  private receive(msg: ServerMessage): void {
    this.inbox.push(msg);
    if (msg.type === 'WELCOME') {
      this.id = msg.playerId;
      this.token = msg.reconnectToken!;
    } else if (msg.type === 'LOBBY_STATE') this.lobby = msg.lobby;
    else if (msg.type === 'ERROR') {
      this.errors.push(msg.code);
      if (msg.code === 'KICKED') this.removedBy = msg.removedBy ?? 'unknown';
    }
    else if (msg.type === 'CHAT_MESSAGE' && msg.fromId !== null) this.chat.push(msg.text);
    else if (msg.type === 'CHAT_MESSAGE') this.notes.push(msg.text);
    else if (msg.type === 'DESYNC') {
      this.desyncs++;
      if (!this.mayDesync) throw new Error(`${this.name} is told of a desync at tick ${msg.tick}`);
    }
    else if (msg.type === 'START_MATCH') {
      this.token = msg.reconnectToken!;
      this.begin(msg.config, -1);
    } else if (msg.type === 'REJOINED') {
      this.id = msg.playerId;
      this.token = msg.reconnectToken;
      this.lobby = msg.lobby;
      this.heldThrough = msg.heldThrough!;
      if (!this.loop) this.begin(msg.config, this.heldThrough);
    } else if (msg.type === 'TICK' && msg.tick > this.lastTick) {
      this.lastTick = msg.tick;
      this.ticks.push(msg);
    }
  }

  private begin(config: MatchConfig, heldThrough: number): void {
    this.config = config;
    this.ticks = [];
    this.lastTick = -1;
    this.heldThrough = heldThrough;
    this.submitted = heldThrough;
    this.loop = new LockstepLoop(
      new Simulation(JSON.parse(JSON.stringify(config)) as MatchConfig),
      {
        drainTicks: () => this.ticks.splice(0),
        submit: (tick: number, commands: GameCommandInput[]) => {
          this.submitted = Math.max(this.submitted, tick);
          if (tick <= this.heldThrough || !this.online) return false;
          this.send({ type: 'SUBMIT_COMMANDS', tick, commands: [...commands, ...this.inject.splice(0)] });
        },
        ack: (tick: number, checksum: number, parts: number[]) => {
          const key = `${config.matchId}:${tick}`;
          const first = this.world.hashes.get(key);
          if (first === undefined) this.world.hashes.set(key, checksum);
          else {
            this.world.compared++;
            check(first === checksum, `${this.name} differs from the others at tick ${tick}`);
          }
          if (this.online && !this.silentAcks) this.send({ type: 'TICK_ACK', tick, checksum: (checksum ^ this.lie) >>> 0, parts });
        },
      },
      this.id,
    );
  }

  /** A slow page: it runs only every so often (ms), and then at most so many ticks. */
  every = 0;
  atOnce = REPLAY_SPEED;
  private ran = 0;
  private pinged = 0;
  run(): void {
    while (this.late.length > 0 && this.late[0].at <= this.world.now) this.conn.message(this.late.shift()!.data);
    if (this.world.now - this.ran < this.every) return;
    this.ran = this.world.now;
    if (this.online && this.world.now - this.pinged >= 2_000) {
      this.pinged = this.world.now;
      this.send({ type: 'PING', clientTime: 0 });
    }
    if (this.loop && this.online && !this.frozen) this.loop.stepAvailable(this.atOnce);
  }
}

/** A crisis with these people at the table, not started. */
export function crisisRoom(w: World, names: readonly string[], settings: object = {}): { people: Person[]; code: string } {
  const people = names.map((n) => w.person(n));
  people[0].ask('CREATE_ROOM', { settings: { theatre: 'proving', ...settings } });
  const code = people[0].lobby!.matchId;
  for (const p of people.slice(1)) p.ask('JOIN_ROOM', { matchId: code });
  return { people, code };
}
export const start = (people: readonly Person[]) => people.forEach((p) => p.send({ type: 'SET_READY', ready: true }));
export const chairs = (p: Person) => p.sim.findSeat(p.id)!.roles;
/** Whoever is up to date sees the chairs as the relay's mirror does. (The relay never hears a bot, and no rule asks when it last spoke.) */
export function checkMirror(w: World, code: string, people: readonly Person[]): void {
  const mirror = w.relay.mirrorSeats(code)!;
  const next = w.relay.tickLogStats(code)!.nextTick;
  for (const p of people) {
    if (!p.loop || p.config!.matchId !== code || p.sim.tick !== next - 1) continue;
    for (const m of mirror) {
      const s = p.sim.findSeat(m.id)!;
      check(s.roles === m.roles && s.active === m.active && (m.kind === 'ai' || s.lastCommandTick === m.lastCommandTick), `tick ${p.sim.tick}: seat ${s.order} of ${m.nation} is ${s.roles}/${s.active}/${s.lastCommandTick} for ${p.name} and ${m.roles}/${m.active}/${m.lastCommandTick} for the relay`);
    }
    return;
  }
}

/** Runs the cases one after another and ends the process. */
export function runCases(title: string, cases: readonly [string, () => void][]): never {
  console.log(`relay checks: ${title}`);
  let failed = 0;
  for (const [name, body] of cases) {
    try {
      body();
      console.log(`  ok   ${name}`);
    } catch (err) {
      failed++;
      console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.stack : String(err)}`);
    }
  }
  if (!failed) console.log(`PASS: ${cases.length} ${title} relay checks`);
  process.exit(failed ? 1 : 0);
}
