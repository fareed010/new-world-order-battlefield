/**
 * World Crisis on the relay (docs/theatre-design.md, sections 4 and 5), part of `npm run test:relay`: sixteen fake people, each
 * with a real simulation, come, go, drop, reload and trade chairs in one room while a second crisis runs beside it. All of them
 * must agree at every state hash, the relay's mirror of the chairs must equal the simulation's, and whoever joins must have a chair.
 */
import { CHAIR_AIR, CHAIR_FINANCE, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, JOIN_UNTIL_TICK } from '../../src/config/theatre';
import { LockstepLoop, type LocalCommand } from '../../src/engine/LockstepLoop';
import { Simulation } from '../../src/engine/Simulation';
import { Mulberry32 } from '../../src/engine/prng';
import { SIM_CONTENT_HASH } from '../../src/shared/contentHash';
import { PROTOCOL_VERSION, type GameCommandInput, type LobbyState, type MatchConfig, type ServerMessage, type TickMsg } from '../../src/shared/types';
import { PARKED_HOLD_MS, createRelay, type Relay, type RelayConnection } from '../relay';
import { CRISIS_GRACE_MS, CRISIS_STALL_MS } from '../crisis';
import { filterWords } from '../wordFilter';
import { SOCKET_OPEN, type RelaySocket } from '../socket';

const TICK_MS = 50;
/** Seconds that one bad line may cost the others in a match. */
const MOST_WAIT_S = 15;
/** Ticks a person replays per relay tick while catching up: a slow computer. */
const REPLAY_SPEED = 60;

function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}

/** The relay's clock and timers, moved by hand. */
class World {
  now = 1_000_000;
  private timers = new Map<number, { at: number; fn: () => void }>();
  private nextTimer = 1;
  readonly people: Person[] = [];
  /** State hash per match and tick, from whoever reached it first. */
  readonly hashes = new Map<string, number>();
  compared = 0;
  readonly relay: Relay;

  constructor() {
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
class Person {
  id = '';
  token = '';
  config: MatchConfig | null = null;
  lobby: LobbyState | null = null;
  loop: LockstepLoop | null = null;
  errors: string[] = [];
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
    this.conn.message(JSON.stringify(msg));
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
    else if (msg.type === 'DESYNC') throw new Error(`${this.name} is told of a desync at tick ${msg.tick}`);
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
          this.send({ type: 'SUBMIT_COMMANDS', tick, commands });
        },
        ack: (tick: number, checksum: number, parts: number[]) => {
          const key = `${config.matchId}:${tick}`;
          const first = this.world.hashes.get(key);
          if (first === undefined) this.world.hashes.set(key, checksum);
          else {
            this.world.compared++;
            check(first === checksum, `${this.name} differs from the others at tick ${tick}`);
          }
          if (this.online) this.send({ type: 'TICK_ACK', tick, checksum, parts });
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
    if (this.world.now - this.ran < this.every) return;
    this.ran = this.world.now;
    if (this.online && this.world.now - this.pinged >= 2_000) {
      this.pinged = this.world.now;
      this.send({ type: 'PING', clientTime: 0 });
    }
    if (this.loop && this.online && !this.frozen) this.loop.stepAvailable(this.atOnce);
  }
}

const cases: [string, () => void][] = [];
const test = (name: string, body: () => void) => cases.push([name, body]);

/** A crisis with these people at the table, not started. */
function crisisRoom(w: World, names: readonly string[], settings: object = {}): { people: Person[]; code: string } {
  const people = names.map((n) => w.person(n));
  people[0].ask('CREATE_ROOM', { settings: { theatre: 'proving', ...settings } });
  const code = people[0].lobby!.matchId;
  for (const p of people.slice(1)) p.ask('JOIN_ROOM', { matchId: code });
  return { people, code };
}
const start = (people: readonly Person[]) => people.forEach((p) => p.send({ type: 'SET_READY', ready: true }));
const chairs = (p: Person) => p.sim.findSeat(p.id)!.roles;
/** Whoever is up to date sees the chairs as the relay's mirror does. (The relay never hears a bot, and no rule asks when it last spoke.) */
function checkMirror(w: World, code: string, people: readonly Person[]): void {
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

test('the briefing: fixed sides, a side and a chair for everybody, claims', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee'], { mapId: 'world', maxPlayers: 3, diplomacy: 'locked' });
  const [ann, ben, cem, dee] = people;
  const at = (p: Person) => ann.lobby!.players.find((q) => q.id === p.id)!;
  check(ann.lobby!.settings.mapId === 'irn' && ann.lobby!.settings.maxPlayers === 16 && ann.lobby!.settings.diplomacy === 'off', 'the theatre decides the settings');
  check([ann, cem].every((p) => at(p).countryId === 'usa' && at(p).slot === 0) && [ben, dee].every((p) => at(p).countryId === 'iran' && at(p).slot === 1), 'people are spread over the two sides');
  check(at(ann).roles === CHAIR_AIR && at(cem).roles === CHAIR_NAVY, 'chairs are offered in order');
  ann.send({ type: 'CLAIM_ROLES', roles: 255 });
  check(at(ann).claimedRoles === 255 - CHAIR_AIR && at(cem).roles === CHAIR_AIR, 'whoever claims everything leaves one for each other');
  cem.send({ type: 'CLAIM_ROLES', roles: CHAIR_PRESIDENT });
  cem.send({ type: 'CLAIM_ROLES', roles: 256 });
  cem.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  cem.send({ type: 'UPDATE_SETTINGS', settings: { listed: true } });
  ann.send({ type: 'UPDATE_SETTINGS', settings: { theatre: null } });
  check(cem.errors.join() === 'ROLE_TAKEN,BAD_MESSAGE,NOT_PLAYABLE,NOT_HOST' && ann.errors.join() === 'BAD_MESSAGE', `refusals: ${cem.errors} / ${ann.errors}`);
  const eve = w.person('Eve');
  eve.ask('JOIN_ROOM', { matchId: code, countryId: 'iran', chair: CHAIR_FINANCE });
  check(at(eve).countryId === 'iran' && at(eve).roles === CHAIR_FINANCE, 'a side and a chair can be wished for');
  start([...people, eve]);
  const seats = ann.config!.seats!;
  check(seats.length === 18 && new Set(seats.map((s) => s.id)).size === 18 && seats.filter((s) => s.vacant).length === 11, 'two sides of nine seats start');
});

test('only a relay for checks opens the proving ground, and one ready person is enough', () => {
  const relay = createRelay({ minPlayers: 2, lobbyRateLimit: { capacity: 1e9, windowMs: 1 } });
  const w = Object.assign(Object.create(World.prototype) as World, { relay, people: [] });
  const p = new Person(w, 'Ann');
  p.ask('CREATE_ROOM', { settings: { theatre: 'proving' } });
  p.ask('QUICK_PLAY', { theatre: 'proving' });
  check(p.errors.join() === 'BAD_MESSAGE,BAD_MESSAGE' && relay.roomCount === 0, `refused: ${p.errors}`);
  relay.dispose();
  const own = new World();
  const { people } = crisisRoom(own, ['Ann']);
  start(people);
  own.steps(2_000);
  check(people[0].sim.tick > 30, 'one person plays with the bots');
});

test('quick play finds a running crisis, the thinner side, and never a battle', () => {
  const w = new World();
  const [ann, ben, cem] = ['Ann', 'Ben', 'Cem'].map((n) => w.person(n));
  const battle = w.person('Bat');
  battle.ask('QUICK_PLAY');
  ann.ask('QUICK_PLAY', { theatre: 'proving' });
  check(ann.lobby!.matchId !== battle.lobby!.matchId && ann.lobby!.settings.theatre === 'proving', 'a crisis of its own');
  start([ann]);
  w.steps(3_000);
  ben.ask('LIST_MATCHES');
  const list = ben.inbox.find((m) => m.type === 'MATCH_LIST')!;
  const crisis = list.type === 'MATCH_LIST' ? list.matches.find((m) => m.theatre === 'proving') : undefined;
  check(crisis?.running && crisis.people?.usa === 1 && crisis.people.iran === 0, 'it is listed while it runs');
  ben.ask('QUICK_PLAY', { theatre: 'proving' });
  check(ben.config?.matchId === ann.config!.matchId && !ben.playing, 'a newcomer gets the match');
  cem.ask('JOIN_LISTED', { listingId: crisis.listingId, countryId: 'usa', chair: CHAIR_FINANCE });
  const before = ann.sim.tick;
  w.steps(3_000);
  check(ann.sim.tick - before >= 58, 'nobody waits for them');
  check(ben.playing && ben.sim.findSeat(ben.id)!.nationIndex === 1 && chairs(ben) === CHAIR_AIR, 'and sits on the thinner side');
  check(cem.playing && chairs(cem) === CHAIR_FINANCE && ann.sim.findSeat(cem.id)!.name === 'Cem', 'or where he wished');
  check(ann.lobby!.players.length === 3 && ann.lobby!.players.every((p) => p.connected), 'all three are on the list');
  // Long after: the match takes nobody any more.
  ben.leave();
  while (ann.sim.tick < JOIN_UNTIL_TICK) w.steps(1_000);
  ben.ask('JOIN_ROOM', { matchId: ann.lobby!.matchId });
  check(ben.errors.join() === 'WRONG_PHASE', `too late to join: ${ben.errors}`);
});

test('dropping: the bots take over after 3 s, and the person gets the chairs back', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem']);
  const [ann, ben, cem] = people;
  start(people);
  w.steps(3_000);
  const mine = chairs(ben);
  const roles = (p: Person) => ann.sim.findSeat(p.id)!;
  ben.drop();
  let stood = ann.sim.tick;
  w.steps(CRISIS_GRACE_MS + 2_000);
  check(!roles(ben).active && ann.sim.tick - stood >= 15, 'the match goes on without him');
  ben.rejoin(false);
  w.steps(2_000);
  check(ben.playing && chairs(ben) === mine, 'back within the hold: his own chair again');
  // A reload stops nobody, not even inside the grace.
  ben.drop();
  w.steps(500);
  stood = ann.sim.tick;
  ben.rejoin(true);
  w.steps(2_000);
  check(ann.sim.tick - stood >= 38 && ben.playing && chairs(ben) === mine, 'a reloaded page catches up while the others play');
  // The third drop has no grace.
  ben.drop();
  stood = ann.sim.tick;
  w.steps(1_000);
  check(ann.sim.tick - stood >= 18 && !roles(ben).active, 'a bad line stops the match only twice');
  w.steps(PARKED_HOLD_MS + 2_000);
  const seat = ben.id;
  check(!ann.lobby!.players.some((p) => p.id === seat), 'after the hold the seat is free');
  ben.rejoin(true);
  check(ben.errors.at(-1) === 'REJOIN_FAILED', 'and only a new join leads back');
  ben.ask('JOIN_ROOM', { matchId: code, countryId: 'iran' });
  w.steps(4_000);
  check(ben.playing && chairs(ben) !== 0, 'which works');
  // A frozen tab.
  cem.frozen = true;
  stood = ann.sim.tick;
  w.steps(CRISIS_STALL_MS + CRISIS_GRACE_MS + 3_000);
  check(!cem.online && !roles(cem).active && ann.sim.tick - stood > 20, 'a frozen page is let go');
  checkMirror(w, code, people);
});

test('one bad line cannot stop the war for the others, under any seat', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee']);
  const [ann, ben] = people;
  start(people);
  w.steps(5_000);
  const from = ann.sim.tick;
  const seconds = 400;
  let back = 0;
  let plays = 0;
  ben.frozen = true;
  for (let i = 0; i < seconds * 20; i++) {
    if (!ben.online) {
      // Back at once, by turns to the old seat and as a newcomer from the same address; a second of play, and it freezes again.
      ben.frozen = false;
      if (++back % 2) ben.rejoin(false);
      else {
        ben.dial(3);
        ben.loop = null;
        ben.ask('JOIN_ROOM', { matchId: code });
      }
      plays = 20;
    } else if (plays > 0 && ben.playing && --plays === 0) ben.frozen = true;
    w.step();
  }
  const cost = seconds - (ann.sim.tick - from) / 20;
  check(back >= 4 && cost <= MOST_WAIT_S, `${back} returns cost the others ${cost.toFixed(1)} s of ${seconds}`);
  console.log(`       ${back} returns cost the others ${cost.toFixed(1)} s of ${seconds}`);
});

test('a page that answers slowly but never stops costs the others no more than a bad line', () => {
  const costs: string[] = [];
  const seconds = 100;
  for (const [every, atOnce] of [[250, 1], [250, 60], [900, 1], [4_700, 1]]) {
    for (const names of atOnce > 1 ? [['Ann', 'Ben', 'Cem', 'Dee']] : [['Ann', 'Ben'], ['Ann', 'Ben', 'Cem', 'Dee']]) {
      const w = new World();
      const { people, code } = crisisRoom(w, names);
      const [ann, ben] = people;
      start(people);
      w.steps(5_000);
      const mine = chairs(ben);
      const from = ann.sim.tick;
      Object.assign(ben, { every, atOnce });
      for (let i = 0; i < seconds * 20; i++) {
        if (!ben.online) ben.rejoin(false);
        w.step();
      }
      const cost = seconds - (ann.sim.tick - from) / 20;
      const what = `${names.length} people, ${atOnce} ticks every ${every} ms`;
      check(cost <= MOST_WAIT_S, `${what}: the others waited ${cost.toFixed(1)} s of ${seconds}`);
      check(!ann.sim.findSeat(ben.id)!.active && ann.sim.findSeat(ben.id)!.roles === 0, `${what}: the bots have his chairs`);
      costs.push(cost.toFixed(1));
      // The page is quick again: he plays on in his own chair.
      Object.assign(ben, { every: 0, atOnce: REPLAY_SPEED });
      w.steps(20_000);
      check(ben.playing && chairs(ben) === mine, `${what}: he is back once he keeps pace`);
      checkMirror(w, code, people);
    }
  }
  console.log(`       waited ${costs.join(', ')} s of ${seconds}`);
});

test('neither does one that is quick only until it counts again', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee']);
  const [ann, ben] = people;
  start(people);
  w.steps(40_000);
  const from = ann.sim.tick;
  const seconds = 400;
  for (let i = 0; i < seconds * 20; i++) {
    if (!ben.online) ben.rejoin(false);
    ben.every = ben.loop && ann.sim.findSeat(ben.id)!.active ? 450 : 0;
    w.step();
  }
  const cost = seconds - (ann.sim.tick - from) / 20;
  check(cost <= MOST_WAIT_S, `the others waited ${cost.toFixed(1)} s of ${seconds}`);
  console.log(`       waited ${cost.toFixed(1)} s of ${seconds}`);
});

test('an ordinary page is never put aside: far away, or with a short stop now and then', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben', 'Cem']);
  const [ann, ben, cem] = people;
  start(people);
  const from = ann.sim.tick;
  for (let i = 0; i < 180 * 20; i++) {
    // A frame of 100 ms for one, a second's stop every ten for the other.
    ben.every = 100;
    cem.every = i % 200 === 0 ? 1_000 : 0;
    w.step();
    check([ben, cem].every((p) => ann.sim.findSeat(p.id)!.active), `everybody plays at tick ${ann.sim.tick}`);
  }
  check(ann.sim.tick - from > 180 * 20 * 0.85, `the war ran ${ann.sim.tick - from} ticks`);
});

test('of two people, one voice removes a line that holds the war up, and nobody else', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['Ann', 'Ben']);
  const [ann, ben] = people;
  start(people);
  w.steps(5_000);
  ben.send({ type: 'KICK', seat: ann.id });
  check(ann.online && ben.errors.at(-1) === 'BAD_MESSAGE' && ann.notes.length + ben.notes.length > 0 && !ann.notes.some((t) => /asks to remove/.test(t)), 'an opponent who plays stays');
  ann.every = 4_700;
  ann.atOnce = 1;
  w.steps(12_000);
  ben.send({ type: 'KICK', seat: ann.id });
  check(ann.removedBy === 'line', `the slow host goes: ${ann.removedBy}`);
});

test('where strangers meet, the host needs a second voice of a cabinet of three; the removed person hears who asked', () => {
  for (const listed of [false, true]) {
    const w = new World();
    const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee'], { listed });
    const [ann, ben, cem, dee] = people;
    const eve = w.person('Eve');
    eve.ask('JOIN_ROOM', { matchId: code });
    check([ann, cem, eve].every((p) => ann.lobby!.players.find((q) => q.id === p.id)!.countryId === 'usa'), 'three on the side of the host');
    // Hidden again before the start: the strangers are inside all the same.
    if (listed) ann.send({ type: 'UPDATE_SETTINGS', settings: { listed: false } });
    start([...people, eve]);
    w.steps(2_000);
    ann.send({ type: 'KICK', seat: cem.id });
    check(cem.removedBy === (listed ? null : 'host'), `the host alone, ${listed ? 'public' : 'private'}: ${cem.removedBy}`);
    if (!listed) continue;
    eve.send({ type: 'KICK', seat: cem.id });
    check((cem.removedBy as string | null) === 'side', `with a second voice: ${cem.removedBy}`);
    ann.send({ type: 'KICK', seat: ben.id });
    dee.send({ type: 'KICK', seat: ben.id });
    check(ben.removedBy === 'others', `most of the others: ${ben.removedBy}`);
  }
});

test('no name looks like another one in the room, like the game itself or like an office', () => {
  const w = new World();
  const { people } = crisisRoom(w, ['WOLF', 'W\u041eLF', 'w0lf', 'System', 'Syst\u0435m', 'The President', 'Navy', 'WOLF-11', 'WOLF-12', '\u0412\u043e\u043b\u043a']);
  const got = people[0].lobby!.players.map((p) => p.name).join('|');
  check(got === 'WOLF|W\u041eLF (2)|w0lf (3)|Commander|Commander (2)|Commander (3)|Commander (4)|WOLF-11|WOLF-12|\u0412\u043e\u043b\u043a', got);
});

test('a person can be removed from a running crisis: by the host on his own side, else by most of the others', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee', 'Eve']);
  const [ann, ben, cem, dee, eve] = people;
  start(people);
  w.steps(2_000);
  const sits = (p: Person) => p.online && p.errors.at(-1) !== 'KICKED';
  ann.send({ type: 'KICK', seat: cem.id });
  check(!sits(cem), 'the host removes one of his own side');
  ann.send({ type: 'KICK', seat: ben.id });
  ann.send({ type: 'KICK', seat: ben.id });
  check(sits(ben), 'but not one of the other side alone');
  check(ann.notes.filter((t) => /asks to remove Ben/.test(t)).length === 1, 'and asking twice is told once');
  dee.send({ type: 'KICK', seat: ben.id });
  check(!sits(ben), 'two of the other three can');
  dee.send({ type: 'KICK', seat: eve.id });
  dee.send({ type: 'KICK', seat: 'nobody' });
  check(sits(eve) && dee.errors.at(-1) === 'BAD_MESSAGE', 'one voice is not enough');
  w.steps(2_000);
  check([ann, dee, eve].every((p) => p.playing) && !ann.lobby!.players.some((p) => p.name === 'Ben'), 'the war goes on');
  ben.ask('JOIN_ROOM', { matchId: code });
  check(ben.errors.at(-1) === 'KICKED', 'and he does not come back');
  const fay = w.person('Fay');
  fay.ask('JOIN_ROOM', { matchId: code, countryId: 'iran' });
  w.steps(4_000);
  check(fay.playing, 'but somebody else may take the seat');
  checkMirror(w, code, people);
});

test('everybody drops: the match stands still, then a newcomer or one of them carries on', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben']);
  start(people);
  w.steps(3_000);
  people.forEach((p) => p.drop());
  const stood = w.relay.tickLogStats(code)!.nextTick;
  w.steps(20_000);
  check(w.relay.tickLogStats(code)!.nextTick - stood < 10, 'nothing runs with nobody there');
  const cem = w.person('Cem');
  cem.ask('JOIN_ROOM', { matchId: code });
  w.steps(6_000);
  check(cem.playing && chairs(cem) !== 0, 'a newcomer gets it going');
  people[0].rejoin(true);
  w.steps(4_000);
  check(people[0].playing && chairs(people[0]) !== 0, 'and the others come back');
  [cem, people[0]].forEach((p) => p.leave());
  w.steps(PARKED_HOLD_MS * 2 + 10_000);
  check(w.relay.roomCount === 0, 'an empty crisis is closed');
});

test('talk: the own side first, one chair, the two Presidents, ready phrases, marks and no slurs', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, ['Ann', 'Ben', 'Cem', 'Dee', 'F4ggot']);
  const [ann, ben, cem, dee, eve] = people;
  check(ann.lobby!.players[4].name === '***', 'a call sign is filtered');
  ann.send({ type: 'CLAIM_ROLES', roles: CHAIR_PRESIDENT });
  ben.send({ type: 'CLAIM_ROLES', roles: CHAIR_PRESIDENT });
  start(people);
  w.steps(1_000);
  /** Who reads what `from` writes. */
  const heard = (from: Person, msg: object): string => {
    people.forEach((p) => (p.chat = []));
    w.steps(6_000);
    from.send({ type: 'CHAT', ...msg });
    return people.map((p) => p.chat.join()).join('|');
  };
  check(heard(ann, { text: 'hello' }) === 'hello||hello||hello', 'the own side by default');
  check(heard(ann, { text: 'hi you fuckers, fire retardant', channel: 'all' }) === Array(5).fill('hi you ***, fire retardant').join('|'), 'everybody, filtered');
  check(heard(ann, { text: 'boats', channel: { chair: chairs(cem) } }) === 'boats||boats||', 'one chair and the sender');
  check(heard(ann, { text: 'money', channel: { chair: CHAIR_FINANCE } }) === 'money||||', "a bot's chair: only the sender");
  check(heard(ann, { text: 'talk', channel: 'presidents' }) === 'talk|talk|||', 'the two Presidents');
  check(heard(cem, { text: 'talk', channel: 'presidents' }) === '||||' && heard(cem, { text: 'x', channel: { chair: 3 } }) === '||||' && heard(cem, { quick: 'toString' }) === '||||', 'refused');
  check(cem.errors.join() === 'BAD_MESSAGE,BAD_MESSAGE,BAD_MESSAGE', `with a word why: ${cem.errors}`);
  check(heard(dee, { text: 'anything', quick: 'careful' }) === '|Save interceptors.||Save interceptors.|', 'a ready phrase has the words of the relay');
  eve.send({ type: 'MAP_PING', x: 5, y: 6, mark: 'attack' });
  eve.send({ type: 'MAP_PING', x: 5, y: 6, mark: 'nonsense' });
  const mark = ann.inbox.filter((m) => m.type === 'MAP_PING').at(-1);
  check(mark?.type === 'MAP_PING' && mark.mark === 'attack' && !ben.inbox.some((m) => m.type === 'MAP_PING') && eve.errors.join() === 'BAD_MESSAGE', 'marks reach the own side');
  w.steps(6_000);
  const before = ann.inbox.filter((m) => m.type === 'MAP_PING').length;
  for (let i = 0; i < 8; i++) eve.send({ type: 'MAP_PING', x: 10 + i, y: 6, mark: 'attack' });
  check(ann.inbox.filter((m) => m.type === 'MAP_PING').length - before === 3 && eve.errors.at(-1) === 'RATE_LIMITED', 'three marks in five seconds, no more');
  const late = w.person('Gus');
  late.ask('JOIN_ROOM', { matchId: code, countryId: 'usa' });
  check(late.chat.join() === 'hi you ***, fire retardant', `a newcomer reads only what was said to all: ${late.chat}`);
});

test('the word filter leaves ordinary words alone', () => {
  const same = ['Scunthorpe', 'rapeseed and fire retardant', 'assassin in the cockpit', 'Pakistan, Japan, Niger, Nigeria', 'attack A 1 now', '2 5 4 @ 3', 'kill it yourself', 'cumulative spices', 'I will find you a base', 'grapes of wrath', 'Dyke road', 'well-known co-operation', 'go.now', "it's e.g. a half-track, no?", '2*4*8', 'Привет, как дела', 'Ελλάδα', 'cap*ture', 'fr. 3, sub.marine', 'read the FAQ', 'a fair cut of fuel', 'Qatar and Iraq', 'of uckers', 'very savvy', 'gas chamber music', '\u{1f1fa}\u{1f1f8} and \u{1f1ee}\u{1f1f7}', 'shift the shield', 'the neck of land', 'attack F49', 'FA6 at B16', 'kill all their tanks', 'kill all Iranian ships', 'camel by the road', 'F16 and MiG29'];
  for (const t of same) check(filterWords(t) === t, `${t} -> ${filterWords(t)}`);
  for (const t of ['fuuuck', 'F.U.C.K', 'r3t4rds!', 'kill yourself', 'b\u00edtch', 'k y s', 'fu.ck', 'phuck', 'f*ck', 'f**k', 'fuk', 'fu-ck', 'niqqer', 'c*nt', 're.tard', '\u0441unt', 'fu\u0441k', 'f\u03c5ck', 'you dyke', 'fvck you', 'fu c k', 'fu ck off', 'sh1t', 'faqqot', 'fagot', 'niggr', 'neck yourself', '\ua730\u1d1c\u1d04\u1d0b', '\u{1f175}\u{1f184}\u{1f172}\u{1f17a}', '\u{1f135}\u{1f144}\u{1f132}\u{1f13a}', 'cvnt', 'kill all jews', 'gas the Jews', 'death to all arabs', 'camel jockey', 'ni66er', 'fa6got']) check(filterWords(t).startsWith('***'), `${t} passes`);
});

test('sixteen people, forty comings and goings, two crises at once: every hash and every chair agrees', () => {
  const w = new World();
  const { people, code } = crisisRoom(w, Array.from({ length: 16 }, (_, i) => `P${i}`));
  const late = w.person('Late');
  late.ask('JOIN_ROOM', { matchId: code });
  check(late.errors.join() === 'ROOM_FULL', `seventeen are too many: ${late.errors}`);
  const second = crisisRoom(w, ['Xi', 'Yo']);
  start(people);
  start(second.people);
  check(!people[0].config!.seats!.some((s) => s.kind === 'human' && second.people[0].config!.seats!.some((o) => o.id === s.id)), 'no seat id is in two matches');
  const rng = new Mulberry32(122);
  /** Whoever comes in has a chair, and his three minutes of silence count from then. */
  const active = new Set(people.map((p) => p.id).concat('ai-usa', 'ai-iran'));
  const away = new Map<Person, number>();
  const did: Record<string, number> = {};
  const act = () => {
    const offline = people.filter((q) => !q.online);
    const from = offline.length > 0 && rng.nextInt(2) === 0 ? offline : people;
    const p = from[rng.nextInt(from.length)];
    const count = (what: string) => (did[what] = (did[what] ?? 0) + 1);
    if (!p.online) {
      // Past the hold, or by choice, as a newcomer.
      if (w.now - away.get(p)! > PARKED_HOLD_MS || rng.nextInt(4) === 0) {
        p.dial();
        p.loop = null;
        p.ask('JOIN_ROOM', { matchId: code });
        count('join');
      } else {
        const reload = rng.nextInt(2) === 0;
        p.rejoin(reload);
        count(reload ? 'reload' : 'rejoin');
      }
      return;
    }
    if (!p.loop) {
      p.ask('JOIN_ROOM', { matchId: code, ...(rng.nextInt(2) ? { chair: CHAIR_ORDER[rng.nextInt(8)] } : {}) });
      return count('join');
    }
    if (!p.playing) return;
    const role = CHAIR_ORDER[rng.nextInt(8)];
    const mates = people.filter((q) => q.playing && q.sim.findSeat(q.id)!.nationIndex === p.sim.findSeat(p.id)!.nationIndex);
    const what = ['drop', 'drop', 'leave', 'claim', 'claim', 'release', 'assign'][rng.nextInt(7)];
    if (what === 'drop') {
      p.drop();
      away.set(p, w.now);
    } else if (what === 'leave') {
      p.leave();
      check(p.id !== '' && p.inbox.at(-1)?.type === 'WELCOME', 'whoever leaves a crisis gets an id of his own again');
    } else if (what === 'claim') p.issue({ type: 'CLAIM_VACANT_ROLE', role });
    else if (what === 'release') p.issue({ type: 'RELEASE_ROLE', role: chairs(p) & -chairs(p) });
    else p.issue({ type: 'ASSIGN_ROLE', seat: mates[rng.nextInt(mates.length)].id, role });
    count(what);
  };
  const next = () => w.relay.tickLogStats(code)!.nextTick;
  let acted = 0;
  while (next() < 6_000) {
    if (next() > (acted + 1) * 140 && acted < 40) {
      act();
      acted++;
    }
    // Everybody else plays: a word now and then, and orders the relay must let through or drop as the simulation does.
    if (rng.nextInt(4) === 0) {
      const p = people[rng.nextInt(people.length)];
      if (p.playing) p.issue(rng.nextInt(2) ? { type: 'PRESENT' } : { type: 'SET_BUDGET', shares: [20, 10, 20, 20, 10, rng.nextInt(20)] });
    }
    w.step();
    checkMirror(w, code, people);
    for (const m of w.relay.mirrorSeats(code)!) {
      if (m.active && !active.has(m.id)) check(m.roles !== 0 && m.lastCommandTick >= next() - 3, `somebody came in before tick ${next()} with chairs ${m.roles}, last heard of at ${m.lastCommandTick}`);
      if (m.active) active.add(m.id);
      else active.delete(m.id);
    }
  }
  check(acted === 40 && ['join', 'drop', 'leave', 'claim', 'assign', 'reload', 'rejoin'].every((k) => did[k] > 0), `every kind happened: ${JSON.stringify(did)}`);
  checkMirror(w, second.code, second.people);
  check(second.people[0].sim.tick > 5_000, 'the second crisis ran all along');
  console.log(`       ${JSON.stringify(did)}, ${w.compared} state hashes equal`);
});

console.log('relay checks: World Crisis');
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
if (failed) process.exit(1);
console.log(`PASS: ${cases.length} World Crisis relay checks`);
process.exit(0);
