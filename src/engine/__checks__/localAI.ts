/**
 * Online AI nations (backlog M2.5): LocalAIDriver inside the lockstep loop.
 *
 * - Two in-process client instances (each a Simulation + LockstepLoop, different local seats and
 *   different stepping cadence) behind an in-process relay stand-in agree on every state hash
 *   (all parts, including the trailing 'ai' part) over 6000 ticks, while the AI nations build
 *   and fight and one human seat issues orders.
 * - The 'ai' part is present exactly in matches with AI seats; skirmish / human-only configs keep
 *   SIM_HASH_PART_COUNT parts (and no driver), so the golden runs are untouched.
 * - AIController seat/nation resolution and seeding: a nation's order-0 AI seat keeps the
 *   per-nation seed (same state as the skirmish controller of that nation); a co-nation seat with
 *   order 1 gets a different seed.
 */

import {
  STATE_HASH_PARTS,
  SIM_HASH_PART_COUNT,
  compareCommands,
  hashPartCount,
  type GameCommand,
  type GameCommandInput,
  type MatchConfig,
  type PlayerId,
  type TickMsg,
} from '@/shared/types';
import { ALL_ROLES } from '@/shared/roles';
import { Simulation } from '../Simulation';
import { LockstepLoop, type LockstepTransport } from '../LockstepLoop';
import { AIController } from '../ai/AIController';
import { LocalAIDriver } from '../ai/LocalAIDriver';

const TICKS = 6000;

function fail(msg: string): never {
  console.error(`FAIL: ${msg}`);
  process.exit(1);
}

/** The shape the relay produces for 2 humans + 2 AI nations (M2.5 maybeStartMatch). */
function onlineConfig(seed: number): MatchConfig {
  return {
    matchId: 'LOCALAI',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'n-usa', name: 'Host', slot: 0, countryId: 'usa' },
      { id: 'n-russia', name: 'AI 1 (hard)', slot: 1, countryId: 'russia', control: 'ai', aiDifficulty: 'hard' },
      { id: 'n-china', name: 'AI 2 (normal)', slot: 2, countryId: 'china', control: 'ai', aiDifficulty: 'normal' },
      { id: 'n-united_kingdom', name: 'Guest', slot: 3, countryId: 'united_kingdom' },
    ],
    seats: [
      { id: 'seat-h1', name: 'Host', nationId: 'n-usa', roles: ALL_ROLES, order: 0, kind: 'human' },
      { id: 'ai-russia', name: 'AI 1 (hard)', nationId: 'n-russia', roles: ALL_ROLES, order: 0, kind: 'ai' },
      { id: 'ai-china', name: 'AI 2 (normal)', nationId: 'n-china', roles: ALL_ROLES, order: 0, kind: 'ai' },
      { id: 'seat-h2', name: 'Guest', nationId: 'n-united_kingdom', roles: ALL_ROLES, order: 0, kind: 'human' },
    ],
  };
}

interface Ack {
  tick: number;
  hash: number;
  parts: number[];
}

/**
 * Relay stand-in: pre-fills the input-delay ticks, collects one submission per seat and tick,
 * stamps playerId/tick, sorts with compareCommands and broadcasts TICK N once every seat submitted.
 */
class Hub {
  private readonly subs = new Map<number, Map<PlayerId, GameCommand[]>>();
  private readonly outboxes: TickMsg[][];
  private nextTick: number;
  readonly acks: Ack[][];
  /** Every broadcast TICK in order (the relay's full match history, resent on a page-reload REJOIN). */
  readonly log: TickMsg[] = [];

  constructor(
    private readonly seatIds: PlayerId[],
    delay: number,
  ) {
    this.outboxes = seatIds.map(() => []);
    this.acks = seatIds.map(() => []);
    for (let t = 0; t < delay; t++) {
      for (const box of this.outboxes) box.push({ type: 'TICK', tick: t, commands: [] });
      this.log.push({ type: 'TICK', tick: t, commands: [] });
    }
    this.nextTick = delay;
  }

  transport(i: number): LockstepTransport {
    const seat = this.seatIds[i];
    return {
      drainTicks: () => this.outboxes[i].splice(0),
      submit: (tick: number, commands: GameCommandInput[]) => {
        const m = this.subs.get(tick) ?? new Map<PlayerId, GameCommand[]>();
        m.set(seat, commands.map((c) => ({ ...c, playerId: seat, tick }) as GameCommand));
        this.subs.set(tick, m);
        this.flush();
      },
      ack: (tick: number, hash: number, parts: number[]) => this.acks[i].push({ tick, hash, parts: [...parts] }),
    };
  }

  private flush(): void {
    for (;;) {
      const m = this.subs.get(this.nextTick);
      if (!m || !this.seatIds.every((id) => m.has(id))) return;
      const commands = [...m.values()].flat().sort(compareCommands);
      this.subs.delete(this.nextTick);
      // Each client gets its own copy (as over the wire).
      for (const box of this.outboxes) box.push(JSON.parse(JSON.stringify({ type: 'TICK', tick: this.nextTick, commands })) as TickMsg);
      this.log.push(JSON.parse(JSON.stringify({ type: 'TICK', tick: this.nextTick, commands })) as TickMsg);
      this.nextTick++;
    }
  }
}

interface OnlineRun {
  sims: Simulation[];
  loops: LockstepLoop[];
  acks: Ack[][];
  log: TickMsg[];
}

/** Two clients (seat-h1, seat-h2); client 1 steps only every third round. seat-h1 orders its units around. */
function runOnline(seed: number, ticks: number): OnlineRun {
  const config = onlineConfig(seed);
  const humanSeats = ['seat-h1', 'seat-h2'];
  const hub = new Hub(humanSeats, config.inputDelayTicks);
  const sims = humanSeats.map(() => new Simulation(JSON.parse(JSON.stringify(config)) as MatchConfig));
  const loops = sims.map((sim, i) => new LockstepLoop(sim, hub.transport(i), humanSeats[i]));
  let round = 0;
  let lastOrder = -1;
  while (Math.min(...sims.map((s) => s.tick)) < ticks) {
    round++;
    if (round > ticks * 10) fail('localAI: lockstep stalled');
    // The human at seat-h1 shuffles its units every 250 ticks (merged with the AI commands).
    const s0 = sims[0];
    if (s0.tick >= 0 && Math.floor(s0.tick / 250) !== lastOrder) {
      lastOrder = Math.floor(s0.tick / 250);
      const units = s0.state.entities.filter((e) => e.ownerId === 'n-usa' && e.kind === 'unit' && e.hp > 0).map((e) => e.id);
      const home = s0.findPlayer('n-usa')!.spawn;
      const d = lastOrder % 2 === 0 ? 3 : -3;
      if (units.length) loops[0].issue({ type: 'MOVE', unitIds: units.slice(0, 8), target: { x: home.x + d, y: home.y + 2 } });
    }
    loops[0].stepAvailable();
    if (round % 3 === 0) loops[1].stepAvailable();
  }
  return { sims, loops, acks: hub.acks, log: hub.log };
}

const upTo = (acks: Ack[], ticks: number) => acks.filter((a) => a.tick <= ticks);
const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');

export function checkLocalAI(): void {
  const started = Date.now();
  const AI = STATE_HASH_PARTS.indexOf('ai');
  if (AI !== STATE_HASH_PARTS.length - 1 || AI !== SIM_HASH_PART_COUNT) fail("localAI: 'ai' is not the trailing optional hash part");

  // Configs without AI seats: no driver, SIM_HASH_PART_COUNT parts (skirmish / human-only / golden).
  const plain: MatchConfig = { ...onlineConfig(1), seats: onlineConfig(1).seats!.map((s) => ({ ...s, kind: 'human' as const })) };
  const skirmish: MatchConfig = { ...onlineConfig(1), seats: undefined };
  for (const cfg of [plain, skirmish]) {
    const sim = new Simulation(cfg);
    if (LocalAIDriver.forSim(sim) !== null) fail('localAI: a driver was created without AI seats');
    if (sim.stateHashParts().length !== SIM_HASH_PART_COUNT || hashPartCount(cfg) !== SIM_HASH_PART_COUNT)
      fail('localAI: a config without AI seats hashes the ai part');
  }
  if (hashPartCount(onlineConfig(1)) !== STATE_HASH_PARTS.length) fail('localAI: hashPartCount misses the ai part');

  // Seat/nation resolution and seeding.
  {
    const skirmishSim = new Simulation(skirmish);
    const onlineSim = new Simulation(onlineConfig(1));
    const viaNation = new AIController(skirmishSim, 'n-russia', 'hard');
    const viaSeat = new AIController(onlineSim, 'ai-russia', 'hard');
    if (viaSeat.nationId !== 'n-russia' || viaSeat.playerId !== 'ai-russia') fail('localAI: AI seat not resolved to its nation');
    if (viaNation.nationId !== 'n-russia') fail('localAI: implicit seat not resolved to its nation');
    if (viaSeat.stateDigest() !== viaNation.stateDigest()) fail('localAI: an order-0 AI seat does not keep the per-nation seed');
    const coNation: MatchConfig = {
      ...onlineConfig(1),
      seats: [
        ...onlineConfig(1).seats!,
        { id: 'ai-russia-2', name: 'AI 1b', nationId: 'n-russia', roles: 0, order: 1, kind: 'ai' },
      ],
    };
    const coSim = new Simulation(coNation);
    const a = new AIController(coSim, 'ai-russia', 'hard');
    const b = new AIController(coSim, 'ai-russia-2', 'hard');
    if (a.stateDigest() !== viaNation.stateDigest()) fail('localAI: the order-0 seat seed changed with a co-nation seat');
    if (a.stateDigest() === b.stateDigest()) fail('localAI: co-nation AI seats share a seed');
  }

  // Two instances, 6000 ticks.
  const run = runOnline(20261214, TICKS);
  for (const loop of run.loops) {
    if (!loop.ai || loop.ai.seatIds.join(',') !== 'ai-china,ai-russia') fail(`localAI: driver seats ${loop.ai?.seatIds.join(',')}`);
  }
  const [a, b] = run.acks.map((x) => upTo(x, TICKS));
  const expected = TICKS / 100 + 1;
  if (a.length !== expected || b.length !== expected) fail(`localAI: expected ${expected} acks each, got ${a.length} / ${b.length}`);
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.parts.length !== STATE_HASH_PARTS.length) fail(`localAI: ack at ${x.tick} has ${x.parts.length} parts`);
    if (x.tick !== y.tick || x.hash !== y.hash || x.parts.join('.') !== y.parts.join('.')) {
      const diverged = STATE_HASH_PARTS.filter((_, k) => x.parts[k] !== y.parts[k]);
      fail(`localAI: instances diverged at tick ${x.tick}: [${diverged.join(',')}] ${hex(x.hash)} != ${hex(y.hash)}`);
    }
  }
  const aiParts = new Set(a.map((x) => x.parts[AI]));
  if (aiParts.size < 10) fail(`localAI: the ai part barely changes (${aiParts.size} distinct values)`);
  const sim = run.sims[0];
  for (const id of ['n-russia', 'n-china']) {
    const p = sim.findPlayer(id)!;
    if (p.structuresBuilt < 3 || p.unitsProduced < 5) fail(`localAI: AI nation ${id} did not play (${p.structuresBuilt} structures, ${p.unitsProduced} units)`);
  }
  const fought = sim.state.players.some((p) => p.unitsLost > 0 || p.structuresLost > 0 || p.defeated);
  if (!fought) fail('localAI: no combat in 6000 ticks');
  if ((sim.findSeat('seat-h1')?.lastCommandTick ?? 0) <= 0) fail("localAI: the human seat's merged orders were not applied");
  if ((sim.findSeat('ai-russia')?.lastCommandTick ?? 0) <= 0) fail("localAI: the AI seat's merged orders were not applied");

  // The seed reaches the AI: another match seed gives another ai part.
  const other = runOnline(7, 1000);
  const tA = a.find((x) => x.tick === 1000)!;
  const tO = other.acks[0].find((x) => x.tick === 1000)!;
  if (tA.parts[AI] === tO.parts[AI]) fail('localAI: the ai part ignores the match seed');

  checkReloadReplay(run);

  const ai = sim.state.players.filter((p) => p.id === 'n-russia' || p.id === 'n-china');
  console.log(
    `localAI: 2 instances agree on ${a.length} hashes (incl. 'ai') over ${TICKS} ticks; ` +
      ai.map((p) => `${p.id} built ${p.structuresBuilt}/produced ${p.unitsProduced}`).join(', ') +
      ` (${Date.now() - started} ms)`,
  );
}

/**
 * Page-reload rejoin (playtest fix): a client rebuilt from the start config that replays the relay's
 * full tick history (delivered all at once, in one burst) reaches the same state as the clients that
 * played live: every state hash matches. The replay runs in bounded slices (as the play page does,
 * a few ms per frame) and stays linear in the history length.
 */
function checkReloadReplay(run: OnlineRun): void {
  const live = run.sims[0];
  const config = onlineConfig(20261214);
  const sim = new Simulation(JSON.parse(JSON.stringify(config)) as MatchConfig);
  const history = run.log.filter((m) => m.tick <= live.tick).map((m) => JSON.parse(JSON.stringify(m)) as TickMsg);
  let delivered = false;
  const submitted: number[] = [];
  const acks: Ack[] = [];
  const loop = new LockstepLoop(
    sim,
    {
      drainTicks: () => {
        if (delivered) return [];
        delivered = true;
        // Arrives slightly shuffled at the end (a resent tick crossing a live one) to exercise the sort path.
        const out = [...history];
        if (out.length > 2) [out[out.length - 1], out[out.length - 2]] = [out[out.length - 2], out[out.length - 1]];
        return out;
      },
      submit: (tick) => void submitted.push(tick),
      ack: (tick, hash, parts) => acks.push({ tick, hash, parts: [...parts] }),
    },
    'seat-h2',
  );
  const started = Date.now();
  let slices = 0;
  while (loop.stepAvailable(200) > 0) slices++;
  const ms = Date.now() - started;
  if (sim.tick !== live.tick) fail(`replay: rebuilt sim reached tick ${sim.tick}, live is at ${live.tick}`);
  const a = live.getStateHash(sim.tick - (sim.tick % 100));
  const liveAcks = upTo(run.acks[1], live.tick);
  if (acks.length !== liveAcks.length) fail(`replay: ${acks.length} acks, live client sent ${liveAcks.length}`);
  for (let i = 0; i < acks.length; i++) {
    const x = acks[i];
    const y = liveAcks[i];
    if (x.tick !== y.tick || x.hash !== y.hash) fail(`replay: rebuilt sim diverged at tick ${x.tick}: ${hex(x.hash)} != ${hex(y.hash)}`);
  }
  if (a && acks.length && acks[acks.length - 1].hash !== a.hash) fail('replay: final hash differs from the live sim');
  if (submitted.length !== sim.tick + 1 || loop.bufferedTicks !== 0) fail('replay: unexpected submissions / leftover buffer');
  if (slices < 2) fail('replay: stepAvailable(maxSteps) did not bound the slice');
  console.log(`replay: rebuilt sim replayed ${sim.tick + 1} ticks (${slices} slices) in ${ms} ms and matches all ${acks.length} live hashes`);
}

/**
 * Polish loop 43: a presentation hook (onStepped) that throws must not cost the tick's submission.
 * It ran before submit(), so one HUD exception skipped a tick's submission for good and every peer
 * stalled on it. Submissions must stay contiguous and the loop must keep stepping.
 */
export function checkHookThrow(): void {
  const cfg: MatchConfig = {
    matchId: 'HOOK',
    matchSeed: 1,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  };
  const sim = new Simulation(cfg);
  const inbox: TickMsg[] = [0, 1, 2, 3, 4, 5].map((tick) => ({ type: 'TICK', tick, commands: [] }));
  const submitted: number[] = [];
  const acked: number[] = [];
  const transport: LockstepTransport = {
    drainTicks: () => inbox.splice(0),
    submit: (tick) => void submitted.push(tick),
    ack: (tick) => void acked.push(tick),
  };
  const loop = new LockstepLoop(sim, transport, 'a');
  let calls = 0;
  loop.onStepped = () => {
    if (++calls === 2) throw new Error('HUD hook bug');
  };
  const errorLog = console.error;
  console.error = () => undefined; // the loop logs the hook's exception once
  try {
    loop.stepAvailable();
  } catch {
    console.error = errorLog;
    fail('LockstepLoop: a throwing onStepped hook escaped stepAvailable()');
  }
  console.error = errorLog;
  if (!(sim.tick === 5)) fail(`LockstepLoop: stepping stopped at tick ${sim.tick} after the hook threw (expected 5)`);
  if (!(calls === 6)) fail(`LockstepLoop: the hook ran ${calls} times (expected once per tick, 6)`);
  const want = [3, 4, 5, 6, 7, 8];
  if (!(submitted.join(',') === want.join(','))) fail(`LockstepLoop: submissions after a throwing hook were ${submitted.join(',')}, expected contiguous ${want.join(',')}`);
  console.log('localAI: a throwing onStepped hook never skips a lockstep submission');
}
