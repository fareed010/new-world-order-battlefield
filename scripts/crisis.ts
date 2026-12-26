/**
 * Whole World Crisis matches between the two bots, for balance and speed (docs/theatre-design.md, section 20):
 * `npm run crisis -- --matches=200 --seed=121`, and with `--without=air` what one chair is worth: every seed is played with and
 * without that chair's bot on one side, the sides taking turns. `--jobs=3` worker processes, `--ticks=6000` stops early,
 * `--press=air` plays that chair on one side as a newcomer who does nothing but take the lit next step (the Z key) every 3 seconds.
 * `--check` fails unless the match ran and the bots fought, `--each` prints every match.
 */
import { spawn } from 'node:child_process';
import { CHAIR_KEYS, CHAIR_ORDER, OP_IDS, PEOPLE_PER_SIDE, TIME_LIMIT_TICKS, WILL_CAUSES, getTheatre, matchConfigFor, type ChairKey } from '../src/config/theatre';
import { LocalAIDriver } from '../src/engine/ai/LocalAIDriver';
import { Simulation } from '../src/engine/Simulation';
import type { LocalCommand } from '../src/engine/LockstepLoop';
import { CrisisDesk } from '../src/app/play/[matchId]/game/theatre/desk';
import { gateCommand } from '../src/app/play/[matchId]/game/roleGate';
import { compareCommands, type GameCommand, type TheatreId } from '../src/shared/types';

interface Result {
  seed: number;
  /** The side whose bot had to do without a chair, or -1. */
  weak: number;
  winner: number;
  reason: string;
  ticks: number;
  will: number[];
  lost: number[][];
  /** Reached, and chosen at any time. */
  aims: string[];
  tried: string[];
  msPerTick: number;
  launched: number;
  impacts: number;
  /** By side: the most neighbours whose bases it used at once, base grants it lost, and trade pacts at the end. */
  hosts: number[];
  evicted: number[];
  pacts: number[];
  /** By operation: worked, failed. */
  ops: Record<string, [number, number]>;
}

const arg = (name: string, fallback: string): string => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
const has = (name: string): boolean => process.argv.includes(`--${name}`);
const MATCHES = Number(arg('matches', '20'));
const SEED = Number(arg('seed', '121'));
const TICKS = Number(arg('ticks', String(TIME_LIMIT_TICKS)));
const JOBS = Math.max(1, Number(arg('jobs', '3')));
const PRESS = arg('press', '');
/** The chair a bot has to do without on one side; with `--press` a newcomer sits there. */
const WITHOUT = PRESS || arg('without', '');
const PRESS_TICKS = 60;
const THEATRE = arg('theatre', 'gulf') as TheatreId;

function play(seed: number, weak: number): Result {
  const def = getTheatre(THEATRE);
  const idle = CHAIR_ORDER[CHAIR_KEYS.indexOf(WITHOUT as ChairKey)] ?? 0;
  const config = matchConfigFor({
    def,
    matchId: 'CRISIS',
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 4,
    // A person who does nothing keeps the chair from the bot.
    people: weak >= 0 ? [{ id: 'nobody', name: 'Nobody', countryId: def.sides[weak].countryId, chairs: idle }] : [],
    vacantIds: def.sides.map((q, i) => Array.from({ length: PEOPLE_PER_SIDE - (i === weak ? 1 : 0) }, (_, k) => `v-${q.countryId}-${k}`)) as [string[], string[]],
  });
  const sim = new Simulation(config);
  const bots = LocalAIDriver.forSim(sim)!;
  const [a] = sim.state.players;
  const orders: LocalCommand[] = [];
  let seq = 0;
  let look = { x: 0, y: 0 };
  const desk =
    weak >= 0 && PRESS
      ? new CrisisDesk({ sim, seatId: 'nobody', issue: (c) => (gateCommand(sim, 'nobody', sim.nationOfSeat('nobody')!.id, c) === null ? orders.push(c) > 0 : false), notice: () => {}, refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => (look = at), cue: () => {} })
      : null;
  look = desk?.home() ?? look;
  let launched = 0;
  let impacts = 0;
  const aims = new Set<string>();
  const tried = new Set<string>();
  const hosts = [0, 0];
  const evicted = [0, 0];
  const ops: Result['ops'] = {};
  const began = process.cpuUsage();
  while (sim.state.phase === 'running' && sim.state.tick < TICKS) {
    const tick = sim.state.tick + 1;
    if (desk && tick % PRESS_TICKS === 0) desk.doNext();
    else if (weak >= 0 && tick % 1_000 === 0) orders.push({ type: 'PRESENT' });
    sim.step(bots.merge(tick, orders.splice(0).map((c) => ({ ...c, playerId: 'nobody', tick, seq: seq++ }) as GameCommand).sort(compareCommands)));
    bots.afterStep(tick);
    desk?.afterStep(true, 20);
    for (const n of sim.getTheatreNews(tick - 1)) {
      if (n.kind === 'launched') launched += n.n ?? 0;
      else if (n.kind === 'impact') impacts += n.n ?? 0;
      else if ((n.kind === 'op_done' || n.kind === 'op_failed') && n.id) (ops[n.id] ??= [0, 0])[n.kind === 'op_done' ? 0 : 1]++;
      else if (n.kind === 'grant_given' && n.n === 2) hosts[n.side] = Math.max(hosts[n.side], hostsOf(sim, n.side));
      else if (n.kind === 'grant_lost' && n.n! < 2) evicted[n.side]++;
      else if (n.kind === 'aim_set') tried.add(`${n.id}:${def.sides[n.side].countryId}`);
      else if (n.kind === 'aim_done') aims.add(`${n.id}:${def.sides[n.n!].countryId}`);
    }
  }
  const used = process.cpuUsage(began);
  const view = sim.theatreView(a.id)!;
  return {
    seed,
    weak,
    winner: sim.state.winnerId === null ? -1 : sim.state.players.findIndex((p) => p.id === sim.state.winnerId),
    reason: sim.theatreOutcome()?.reason ?? 'stopped',
    ticks: sim.state.tick,
    will: [...view.will],
    lost: view.willLost.map((l) => [...l]),
    aims: [...aims],
    tried: [...tried],
    msPerTick: (used.user + used.system) / 1_000 / sim.state.tick,
    launched,
    impacts,
    hosts,
    evicted,
    pacts: [0, 1].map((i) => view.states.filter((n) => n.pact[i]).length),
    ops,
  };
}

const average = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
const hostsOf = (sim: Simulation, side: number): number => sim.theatreView(sim.state.players[side].id)!.states.filter((n) => n.grant[side] >= 2).length;

const plays: [number, number][] = [];
for (let i = 0; i < MATCHES; i++) {
  plays.push([SEED + i, -1]);
  if (WITHOUT) plays.push([SEED + i, i % 2]);
}

const part = Number(arg('part', '-1'));
if (WITHOUT && !(CHAIR_KEYS as readonly string[]).includes(WITHOUT)) throw new Error(`--without: one of ${CHAIR_KEYS.join(', ')}`);
if (part >= 0) {
  plays.forEach(([seed, weak], i) => {
    if (i % JOBS === part) console.log(JSON.stringify(play(seed, weak)));
  });
} else {
  const lists = JOBS === 1 || plays.length === 1 ? Promise.resolve([plays.map(([seed, weak]) => play(seed, weak))]) : Promise.all(Array.from({ length: JOBS }, (_, i) => worker(i)));
  void lists.then((l) => report(l.flat().sort((a, b) => a.seed - b.seed || a.weak - b.weak)));
}

function worker(i: number): Promise<Result[]> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [...process.execArgv, ...process.argv.slice(1), `--part=${i}`], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    child.stdout.on('data', (d: Buffer) => (text += d.toString()));
    child.on('exit', (code) => (code === 0 ? done(text.trim().split('\n').filter(Boolean).map((l) => JSON.parse(l) as Result)) : fail(new Error(`worker ${i} ended with ${code}`))));
  });
}

function report(results: readonly Result[]): void {
  const full = results.filter((r) => r.weak < 0);
  const names = getTheatre(THEATRE).sides.map((q) => q.countryId);
  if (has('each')) for (const r of results) console.log(`${r.seed}${r.weak < 0 ? '' : ` ${names[r.weak]} without ${WITHOUT}`}: ${names[r.winner] ?? 'draw'} by ${r.reason} at ${(r.ticks / 1_200).toFixed(1)} min, will ${r.will.join('/')}, lost ${r.lost.map((l) => l.join(',')).join(' | ')}, launched ${r.launched}, hit ${r.impacts}, hosts ${r.hosts.join('/')}, lost hosts ${r.evicted.join('/')}, pacts ${r.pacts.join('/')}, ${r.aims.join(' ') || 'no aim reached'}`);
  const pct = (n: number, of: number) => `${Math.round((n * 100) / Math.max(1, of))}%`;
  const minutes = full.map((r) => r.ticks / 1_200).sort((a, b) => a - b);
  const count = (keys: readonly string[]) => Object.entries(keys.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${pct(n, keys.length)}`).join(', ');
  const leading = full.filter((r) => r.winner >= 0).map((r) => {
    const l = r.lost[1 - r.winner].slice(0, WILL_CAUSES.indexOf('weariness'));
    return WILL_CAUSES[l.indexOf(Math.max(...l))];
  });
  const ms = full.reduce((n, r) => n + r.msPerTick, 0) / full.length;
  console.log(`crisis: ${full.length} matches on ${THEATRE}: ${count(full.map((r) => names[r.winner] ?? 'draw'))}; median ${minutes[minutes.length >> 1].toFixed(1)} min (${minutes[0].toFixed(1)} to ${minutes.at(-1)!.toFixed(1)})`);
  console.log(`  ended by ${count(full.map((r) => r.reason))}; the loser lost most will by ${count(leading)}`);
  const had = (list: readonly string[], k: string) => list.filter((a) => a === k).length;
  const aims = [full.flatMap((r) => r.tried), full.flatMap((r) => r.aims)] as const;
  console.log(`  aims, of ${full.length} matches, chosen in / reached in: ${[...new Set(aims[0])].sort().map((k) => `${k} ${had(aims[0], k)}/${had(aims[1], k)}`).join(', ')}; ${Math.round(full.reduce((n, r) => n + r.launched, 0) / full.length)} launched and ${Math.round(full.reduce((n, r) => n + r.impacts, 0) / full.length)} arrived a match; ${ms.toFixed(2)} ms of processor a tick`);
  const mean = (of: (r: Result) => number[]) => [0, 1].map((i) => (full.reduce((n, r) => n + of(r)[i], 0) / full.length).toFixed(1)).join(' and ');
  const ops = OP_IDS.flatMap((id) => {
    const [ok, no] = [0, 1].map((k) => full.reduce((n, r) => n + (r.ops[id]?.[k] ?? 0), 0) / full.length);
    return ok + no > 0 ? [`${id} ${ok.toFixed(1)}/${(ok + no).toFixed(1)}`] : [];
  });
  console.log(`  ${names.join(' and ')}: ${mean((r) => r.hosts)} hosts at most, ${mean((r) => r.evicted)} lost, ${mean((r) => r.pacts)} pacts at the end; operations that worked of those ordered, both sides: ${ops.join(', ') || 'none'}`);
  if (WITHOUT) {
    const margin = (r: Result, side: number) => r.will[side] - r.will[1 - side];
    const dropsOf = (rs: readonly Result[]) => rs.map((r) => margin(full.find((f) => f.seed === r.seed)!, r.weak) - margin(r, r.weak));
    const drops = dropsOf(results.filter((r) => r.weak >= 0));
    const bySide = names.map((n, i) => `${n} ${average(dropsOf(results.filter((r) => r.weak === i))).toFixed(0)}`).join(', ');
    const mean = average(drops);
    const error = Math.sqrt(drops.reduce((n, d) => n + (d - mean) ** 2, 0) / Math.max(1, drops.length - 1) / drops.length);
    const wins = (rs: readonly Result[], sideOf: (r: Result) => number) => rs.filter((r) => r.winner === sideOf(r)).length;
    const weak = results.filter((r) => r.weak >= 0);
    console.log(`  ${PRESS ? `a newcomer as ${PRESS} who only presses Z` : `without ${WITHOUT}`}: the final will margin falls by ${mean.toFixed(0)} (standard error ${error.toFixed(0)}; ${bySide}); wins ${pct(wins(full, (r) => (r.seed - SEED) % 2), full.length)} -> ${pct(wins(weak, (r) => r.weak), weak.length)}`);
  }
  if (has('check')) {
    const fought = full.every((r) => r.launched > 20 && r.impacts > 0 && r.will.some((w) => w < 1_000));
    if (!fought) {
      console.error('FAIL: crisis: the bots did not fight');
      process.exit(1);
    }
  }
}
