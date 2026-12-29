/**
 * Whole World Crisis matches between the two bots, for balance and speed (docs/theatre-design.md, section 20):
 * `npm run crisis -- --matches=200 --seed=121`, and with `--without=air` what one chair is worth: every seed is played with and
 * without that chair's bot on one side, the sides taking turns. `--jobs=3` worker processes, `--ticks=6000` stops early,
 * `--press=air` plays that chair on one side as a newcomer who does nothing but take the lit next step (the Z key) every 4 seconds.
 * Beside who wins it reports what the strikes went to, what air defence stopped, whether a carrier was hit, and, with `--press`,
 * how much of the time that chair had a step lit, and how much of it it only waited, for money or for something else.
 * `--drones` plays with FPV drones and says how they ended, what they hit and what share of the losses they caused.
 * `--train=light_tank:heavy_tank` has both bots train the second type whenever they would the first: for what their own programs never buy.
 * `--alike=missile_boat,sam_point` or `--alike=all` gives both sides the common numbers in these pairs of SIDE_NUMBERS: what a pair is worth, on the same seeds.
 * `--check` fails unless the match ran and the bots fought; with 40 matches or more also when strikes pile up on one base, no
 * carrier is ever hit, or an aim that is often chosen is never reached, and with `--press` when there is nothing to do for half a minute; `--each` prints every match.
 */
import { spawn } from 'node:child_process';
import { AIMS, AIM_COUNT_FROM_TICK, LANE_WEIGHTS, CHAIR_DEFENCE, CHAIR_KEYS, CHAIR_ORDER, FLIGHTS, OP_IDS, PEOPLE_PER_SIDE, SIDE_NUMBERS, THEATRE_STRUCTURES, TIME_LIMIT_TICKS, WILL_CAUSES, chairIndex, getTheatre, matchConfigFor, type ChairKey, type FlightKind } from '../src/config/theatre';
import { countsNow } from '../src/engine/ai/cabinet/president';
import { LocalAIDriver } from '../src/engine/ai/LocalAIDriver';
import { Simulation } from '../src/engine/Simulation';
import type { LocalCommand } from '../src/engine/LockstepLoop';
import { CrisisDesk } from '../src/app/play/[matchId]/game/theatre/desk';
import { nextStep } from '../src/app/play/[matchId]/game/theatre/nextStep';
import { siteAt } from '../src/app/play/[matchId]/game/theatre/view';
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
  /** By operation: worked, failed; and the same by side for sabotage. */
  ops: Record<string, [number, number]>;
  sabotage: [number, number][];
  /** By FLEET_TICKS and side: warships besides the carrier, for a match that got there. */
  fleets: [number, number][];
  /** By side: the longest time its aim stood still while another one would have counted, in ticks. */
  stalled: number[];
  /** By side: ballistic missiles left in store at the end, and launchers for them. */
  unfired: [number, number][];
  /** By side: munitions sent to each target, by its name. */
  shots: Record<string, number>[];
  /** By side: of each kind of munition, sent and arrived. */
  kinds: Record<string, [number, number]>[];
  /** The lowest a carrier's strength fell to, percent; 100 without one. */
  carrier: number;
  /** By neighbour: the side that used its bases at the end, or -1. */
  camps: Record<string, number>;
  /** With `--press`: looks at the chair, those with a decision of its own lit, and the longest time with nothing to do, in ticks: no step at all, or one that only says what it waits for. */
  lit: [number, number, number];
  steps: Record<string, number>;
  /** With `--press`: looks at which the chair only waited, and those of them at which it was for money. */
  waits: [number, number];
  /** With `--press`: what stood there while there was nothing to do, by its first words. */
  idle: Record<string, number>;
  /** By side: units of each type that came after the start, trained or sent by the homeland. */
  came: Record<string, number>[];
  /** By side, with `--drones`: how its FPV drones ended, the worth of what it lost to theirs, and of all that it lost; all by what it lost of its health. `units`: the same without bases, which are mended. */
  fpv: { ends: Record<string, number>; hit: Record<string, number>; lost: number; all: number; units: [number, number] }[];
  /** By side: when it reached 'strait', or -1. */
  strait: number[];
  /** By side: looks at the Defence purse after minute three, and those at which it could pay for the cheapest battery. */
  purse: [number, number][];
  /** Munitions launched in each 2.5 minutes, both sides. */
  pace: number[];
  /** Ballistic missiles in each salvo. */
  salvos: number[];
  /** Neighbours that opened their bases to a side, and that took it back, both sides. */
  opened: number;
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
const PRESS_TICKS = 80;
{
  // Before the first match asks for a side's units, which are kept from then on.
  const alike = arg('alike', '').split(',');
  const rows = Object.values(SIDE_NUMBERS).flatMap((row) => (row ? [row.units, row.structures] : [])) as Record<string, unknown>[];
  for (const row of rows) for (const id of Object.keys(row)) if (alike.includes('all') || alike.includes(id)) delete row[id];
}
const DRONES = has('drones');
const [TRAIN_FOR, TRAIN] = arg('train', '').split(':');
const LOOK_TICKS = 20;
/** So many munitions in a match are an attack on a carrier and no stray shot. */
const SALVO = 6;
/** With `--check` and at least 40 matches: the limits of what a balance change may do. */
const MOST_AT_A_BASE_PCT = 11;
const CARRIER_HIT_PCT = 33;
const AIM_CHOSEN = 20;
const LEAST_WINS_PCT = 33;
const LONGEST_WAIT_TICKS = 600;
/** 'At the first minute it can': no more than this after the clock could have run out. */
const EARLY_TICKS = 200;
/** Missiles that hit a target within so long are one salvo. */
const SALVO_TICKS = 200;
/** `--check`: in fewer matches than this it may fall then. */
const EARLY_STRAIT_PCT = 55;
/** `--check`: the Defence Minister can decide on something for at least this share of the time. */
const PURSE_LEAST_PCT = 25;
const PURSE_FROM_TICK = 3_600;
const PURSE_LOOK_TICKS = 100;
const PACE_TICKS = 3_000;
/** Minutes 7 and 12: a fleet that is gone by then makes the war at sea a matter of the opening. */
const FLEET_TICKS: readonly number[] = [8_400, 14_400];
const FLEET_LEAST = 2;
/** `--check`: no bot stays longer with an aim that does not come nearer while another would count. */
const STALL_TICKS = 2_400;
/** `--check --press`: a chair has nothing to do for less than this much of the time. */
const WAITS_MOST_PCT = 15;
/** `--check --press`: a chair has a decision of its own, no request and no waiting, for this much of the time. */
const LIT_LEAST_PCT = 35;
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
    ...(DRONES && { drones: true }),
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
      ? new CrisisDesk({ sim, seatId: 'nobody', issue: (c) => (gateCommand(sim, 'nobody', sim.nationOfSeat('nobody')!.id, c) === null ? orders.push(c) > 0 : false), notice: () => {}, refuse: () => {}, place: () => {}, look: () => look, goTo: (at) => (look = at), remove: () => {}, cue: () => {} })
      : null;
  look = desk?.home() ?? look;
  let launched = 0;
  let impacts = 0;
  const aims = new Set<string>();
  const tried = new Set<string>();
  const hosts = [0, 0];
  const evicted = [0, 0];
  const ops: Result['ops'] = {};
  const sabotage: Result['sabotage'] = [[0, 0], [0, 0]];
  const fleets: Result['fleets'] = [];
  const stalled = [0, 0];
  /** Since when, at the earliest, another aim would have counted. */
  const couldAt = [0, 0];
  const shots: Result['shots'] = [{}, {}];
  const kinds: Result['kinds'] = [{}, {}];
  const counted = new Set<number>();
  let carrier = 100;
  const lit: Result['lit'] = [0, 0, 0];
  const steps: Result['steps'] = {};
  const waits: Result['waits'] = [0, 0];
  const idleAt: Result['idle'] = {};
  const came: Result['came'] = [{}, {}];
  const fpv: Result['fpv'] = [0, 1].map(() => ({ ends: {}, hit: {}, lost: 0, all: 0, units: [0, 0] }));
  /** All that stood a tick ago: whose it was and what it is worth. */
  let stood = new Map<number, { side: number; worth: number; hp: number; unit: boolean }>();
  const known = new Set(sim.state.entities.map((e) => e.id));
  const strait = [-1, -1];
  const purse: Result['purse'] = [[0, 0], [0, 0]];
  const pace: number[] = [];
  let opened = 0;
  const salvos = new Map<string, number>();
  let since = 0;
  const kindOf = (side: number, id: string) => (kinds[side][id] ??= [0, 0]);
  const began = process.cpuUsage();
  while (sim.state.phase === 'running' && sim.state.tick < TICKS) {
    const tick = sim.state.tick + 1;
    if (desk && tick % LOOK_TICKS === 0 && tick >= PRESS_TICKS) {
      const now = desk.now();
      const step = now && nextStep(now);
      lit[0]++;
      // Asking somebody else is no decision of this chair, nor is looking at a list.
      if (step?.act.do === 'command' && step.act.cmds[0].type !== 'ASK_CHAIR') lit[1]++;
      if (step?.wait) {
        waits[0]++;
        if (/\$[\d,]+ of \$|Money comes in/.test(step.text)) waits[1]++;
      }
      if (step && !step.wait) since = tick;
      else {
        lit[2] = Math.max(lit[2], tick - since);
        const what = step ? step.text.replace(/[$\d].*/, '').split(' ').slice(0, 3).join(' ') : 'nothing';
        idleAt[what] = (idleAt[what] ?? 0) + 1;
      }
      if (step && tick % PRESS_TICKS === 0) {
        const what = step.text.split(' ').slice(0, 2).join(' ');
        steps[what] = (steps[what] ?? 0) + 1;
      }
    }
    if (desk && tick % PRESS_TICKS === 0) desk.doNext();
    else if (weak >= 0 && tick % 1_000 === 0) orders.push({ type: 'PRESENT' });
    const all = bots.merge(tick, orders.splice(0).map((c) => ({ ...c, playerId: 'nobody', tick, seq: seq++ }) as GameCommand).sort(compareCommands));
    sim.step(TRAIN ? all.map((c) => (c.type === 'BUILD_UNIT' && c.unitTypeId === TRAIN_FOR ? { ...c, unitTypeId: TRAIN } : c)) : all);
    bots.afterStep(tick);
    desk?.afterStep(true, 20);
    if (DRONES) {
      const stands: typeof stood = new Map();
      const struck = new Set<number>();
      for (const e of sim.state.entities) {
        const side = sim.state.players.findIndex((p) => p.id === e.ownerId);
        if (side < 0) continue;
        if (!e.flight) {
          if (e.hp > 0) stands.set(e.id, { side, worth: ((e.kind === 'unit' ? sim.getUnitDef(e)?.cost : sim.getStructureDef(e)?.cost) ?? 0) / e.maxHp, hp: e.hp, unit: e.kind === 'unit' });
          continue;
        }
        const { end } = e.flight;
        if (end?.tick !== sim.state.tick) continue;
        fpv[side].ends[end.why] = (fpv[side].ends[end.why] ?? 0) + 1;
        if (end.why !== 'hit' || end.otherId === undefined) continue;
        struck.add(end.otherId);
        const what = sim.getEntity(end.otherId)?.typeId ?? 'gone';
        fpv[side].hit[what] = (fpv[side].hit[what] ?? 0) + 1;
      }
      for (const [id, { side, worth, hp, unit }] of stood) {
        const harm = Math.max(0, hp - (stands.get(id)?.hp ?? 0)) * worth;
        fpv[side].all += harm;
        if (struck.has(id)) fpv[side].lost += harm;
        if (!unit) continue;
        fpv[side].units[1] += harm;
        if (struck.has(id)) fpv[side].units[0] += harm;
      }
      stood = stands;
    }
    if (tick % LOOK_TICKS === 0) {
      for (const side of [0, 1]) {
        const v = sim.theatreView(sim.state.players[side].id)!;
        if (tick >= PURSE_FROM_TICK && tick % PURSE_LOOK_TICKS === 0) {
          purse[side][0]++;
          if (v.purses[chairIndex(CHAIR_DEFENCE)] >= THEATRE_STRUCTURES.sam_point.cost) purse[side][1]++;
        }
        if (v.aim && tick > AIM_COUNT_FROM_TICK) {
          const still = tick - Math.max(v.aimMovedAt, v.aimSetAt, AIM_COUNT_FROM_TICK, couldAt[side]);
          if (!v.aims.some((o) => o.id !== v.aim!.id && o.progress < 100 && countsNow(v, o.id))) couldAt[side] = tick;
          else stalled[side] = Math.max(stalled[side], still);
        }
        for (const f of v.flights) {
          if (!f.own || FLIGHTS[f.kind].damage === 0 || counted.has(f.id)) continue;
          counted.add(f.id);
          // One record for each launcher: what is aimed at one target at one time is a salvo.
          const salvo = `${side}/${f.targetId}/${Math.floor(f.arriveAt / SALVO_TICKS)}`;
          if (f.kind === 'ballistic') salvos.set(salvo, (salvos.get(salvo) ?? 0) + f.launched);
          const e = sim.state.entities.find((o) => o.id === f.targetId);
          const name = (e && siteAt({ view: v }, e)?.id) ?? e?.typeId ?? 'other';
          shots[side][name] = (shots[side][name] ?? 0) + f.launched;
        }
      }
      for (const e of sim.state.entities) {
        if (e.kind !== 'unit' || known.has(e.id)) continue;
        known.add(e.id);
        const side = sim.state.players.findIndex((p) => p.id === e.ownerId);
        if (came[side]) came[side][e.typeId] = (came[side][e.typeId] ?? 0) + 1;
      }
      for (const e of sim.state.entities) if (e.typeId === 'carrier') carrier = Math.min(carrier, Math.ceil((e.hp * 100) / e.maxHp));
    }
    if (FLEET_TICKS.includes(tick)) fleets.push([0, 1].map((i) => sim.state.entities.filter((e) => e.naval && e.hp > 0 && e.typeId !== 'carrier' && LANE_WEIGHTS[e.typeId] && e.ownerId === sim.state.players[i].id).length) as [number, number]);
    for (const n of sim.getTheatreNews(tick - 1)) {
      if (n.kind === 'ship_lost' && n.id === 'carrier') carrier = 0;
      if (n.kind === 'launched') {
        launched += n.n ?? 0;
        if (FLIGHTS[n.id as FlightKind].damage > 0) pace[Math.floor(tick / PACE_TICKS)] = (pace[Math.floor(tick / PACE_TICKS)] ?? 0) + (n.n ?? 0);
        kindOf(n.side, n.id!)[0] += n.n ?? 0;
      } else if (n.kind === 'impact') {
        impacts += n.n ?? 0;
        kindOf(n.side, n.id!)[1] += n.n ?? 0;
      }
      else if ((n.kind === 'op_done' || n.kind === 'op_failed') && n.id) {
        const k = n.kind === 'op_done' ? 0 : 1;
        (ops[n.id] ??= [0, 0])[k]++;
        if (n.id === 'sabotage') sabotage[n.side][k]++;
      }
      else if (n.kind === 'grant_given' && n.n === 2) {
        opened++;
        hosts[n.side] = Math.max(hosts[n.side], hostsOf(sim, n.side));
      }
      else if (n.kind === 'grant_lost' && n.n! < 2) evicted[n.side]++;
      else if (n.kind === 'aim_set') tried.add(`${n.id}:${def.sides[n.side].countryId}`);
      else if (n.kind === 'aim_done') {
        if (n.id === 'strait') strait[n.n!] = tick;
        aims.add(`${n.id}:${def.sides[n.n!].countryId}`);
      }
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
    sabotage,
    fleets,
    stalled,
    unfired: [0, 1].map((i) => [sim.theatreView(sim.state.players[i].id)!.stock.ballistic, sim.state.entities.filter((e) => e.typeId === 'ballistic_launcher' && e.hp > 0 && e.ownerId === sim.state.players[i].id).length]),
    shots,
    kinds,
    carrier,
    camps: Object.fromEntries(view.states.map((n) => [n.id, n.grant.findIndex((g) => g >= 2)])),
    lit,
    steps,
    waits,
    idle: idleAt,
    came,
    fpv,
    strait,
    purse,
    pace: Array.from(pace, (n) => n ?? 0),
    opened,
    salvos: [...salvos.values()],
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
  console.log(`  ended by ${count(full.map((r) => r.reason))}; the loser lost most will by ${count(leading)}; will lost by ${WILL_CAUSES.join('/')}: ${names.map((n, i) => `${n} ${WILL_CAUSES.map((_, k) => Math.round(full.reduce((t, r) => t + r.lost[i][k], 0) / full.length)).join('/')}`).join(', ')}`);
  const had = (list: readonly string[], k: string) => list.filter((a) => a === k).length;
  const aims = [full.flatMap((r) => r.tried), full.flatMap((r) => r.aims)] as const;
  console.log(`  aims, of ${full.length} matches, chosen in / reached in: ${[...new Set(aims[0])].sort().map((k) => `${k} ${had(aims[0], k)}/${had(aims[1], k)}`).join(', ')}; ${Math.round(full.reduce((n, r) => n + r.launched, 0) / full.length)} launched and ${Math.round(full.reduce((n, r) => n + r.impacts, 0) / full.length)} arrived a match; ${ms.toFixed(2)} ms of processor a tick`);
  const mean = (of: (r: Result) => number[]) => [0, 1].map((i) => (full.reduce((n, r) => n + of(r)[i], 0) / full.length).toFixed(1)).join(' and ');
  const ops = OP_IDS.flatMap((id) => {
    const [ok, no] = [0, 1].map((k) => full.reduce((n, r) => n + (r.ops[id]?.[k] ?? 0), 0) / full.length);
    return ok + no > 0 ? [`${id} ${ok.toFixed(1)}/${(ok + no).toFixed(1)}`] : [];
  });
  console.log(`  ${names.join(' and ')}: ${mean((r) => r.hosts)} hosts at most, ${mean((r) => r.evicted)} lost, ${mean((r) => r.pacts)} pacts at the end; operations that worked of those ordered, both sides: ${ops.join(', ') || 'none'}`);
  console.log(`  used by ${names.join('/')} at the end, percent of matches: ${Object.keys(full[0].camps).map((k) => `${k} ${[0, 1].map((i) => Math.round((full.filter((r) => r.camps[k] === i).length * 100) / full.length)).join('/')}`).join(', ')}`);
  const sum = <T>(list: readonly T[], of: (v: T) => number) => list.reduce((n, v) => n + of(v), 0);
  for (const i of [0, 1]) {
    const all = sum(full, (r) => sum(Object.values(r.shots[i]), (n) => n));
    const targets = [...new Set(full.flatMap((r) => Object.keys(r.shots[i])))].map((k) => [k, sum(full, (r) => r.shots[i][k] ?? 0)] as const).sort((a, b) => b[1] - a[1]);
    const kinds = [...new Set(full.flatMap((r) => Object.keys(r.kinds[i])))].filter((k) => FLIGHTS[k as keyof typeof FLIGHTS].damage > 0);
    console.log(`  ${names[i]} sent ${Math.round(all / full.length)} a match, most to ${targets.slice(0, 8).map(([k, n]) => `${k} ${pct(n, all)}`).join(', ')}; arrived of those sent: ${kinds.map((k) => [0, 1].map((j) => Math.round(sum(full, (r) => r.kinds[i][k]?.[j] ?? 0) / full.length)).reverse().join('/') + ` ${k}`).join(', ')}`);
  }
  console.log(`  a carrier was hit in ${pct(full.filter((r) => r.carrier < 100).length, full.length)} of matches (a salvo of ${SALVO} or more went to one in ${pct(full.filter((r) => r.shots.some((s) => (s.carrier ?? 0) >= SALVO)).length, full.length)}), badly (under 60%) in ${pct(full.filter((r) => r.carrier < 60).length, full.length)}, lost in ${pct(full.filter((r) => r.carrier === 0).length, full.length)}; the wills ended ${Math.round(sum(full, (r) => Math.abs(r.will[0] - r.will[1])) / full.length)} apart`);
  const fleetHas = (k: number, i: number) => full.filter((r) => r.fleets[k]?.[i] >= FLEET_LEAST).length;
  const median = (list: readonly number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];
  const earliest = AIM_COUNT_FROM_TICK + AIMS.strait.ticks + EARLY_TICKS;
  const fell = names.map((_, i) => full.filter((r) => r.strait[i] >= 0));
  const early = full.filter((r) => r.strait.some((t) => t >= 0 && t <= earliest));
  if (DRONES)
    names.forEach((n, i) => {
      const kinds = (pick: (r: Result) => Record<string, number>) => [...new Set(results.flatMap((r) => Object.keys(pick(r))))].map((k) => [k, sum(results, (r) => pick(r)[k] ?? 0) / results.length] as const).sort((a, b) => b[1] - a[1]).map(([k, m]) => `${m.toFixed(1)} ${k}`).join(', ');
      console.log(`  ${n}, FPV drones a match: ${kinds((r) => r.fpv[i].ends)}; hit: ${kinds((r) => r.fpv[i].hit)}; ${pct(sum(results, (r) => r.fpv[i].lost), sum(results, (r) => r.fpv[i].all))} of its own losses by worth were to theirs, ${pct(sum(results, (r) => r.fpv[i].units[0]), sum(results, (r) => r.fpv[i].units[1]))} of its units'`);
    });
  names.forEach((n, i) => {
    const types = [...new Set(results.flatMap((r) => Object.keys(r.came[i])))].map((t) => [t, sum(results, (r) => r.came[i][t] ?? 0) / results.length] as const).sort((a, b) => b[1] - a[1]);
    console.log(`  ${n} got after the start, a match: ${types.map(([t, k]) => `${k.toFixed(1)} ${t}`).join(', ')}`);
  });
  console.log(`  the strait fell to ${names.map((n, i) => `${n} in ${pct(fell[i].length, full.length)}`).join(' and ')}, at the first minute it can in ${pct(early.length, full.length)} (${names.map((n, i) => `${n} ${pct(early.filter((r) => r.strait[i] >= 0 && r.strait[i] <= earliest).length, full.length)}`).join(', ')}); the Defence Minister could pay for a battery ${names.map((n, i) => `${pct(sum(full, (r) => r.purse[i][1]), sum(full, (r) => r.purse[i][0]))} of the time (${n})`).join(' and ')}`);
  console.log(`  warships besides the carrier, two at least: ${FLEET_TICKS.map((t, k) => `at ${t / 1_200}:00 ${names.map((n, i) => `${n} in ${pct(fleetHas(k, i), full.filter((r) => r.fleets[k]).length)} (median ${median(full.flatMap((r) => (r.fleets[k] ? [r.fleets[k][i]] : [])))})`).join(' and ')}`).join(', ')}; an aim stood still while another would have counted for ${names.map((n, i) => `${Math.round(Math.max(...full.map((r) => r.stalled[i])) / 20)} s at most (${n}, over ${STALL_TICKS / 20} s in ${pct(full.filter((r) => r.stalled[i] > STALL_TICKS).length, full.length)})`).join(' and ')}`);
  console.log(`  sabotage that worked: ${names.map((n, i) => `${n} ${(sum(full, (r) => r.sabotage[i][0]) / full.length).toFixed(1)} of ${(sum(full, (r) => r.sabotage[i][0] + r.sabotage[i][1]) / full.length).toFixed(1)}`).join(', ')}; ballistic missiles unfired at the end: 15 or more in ${pct(full.filter((r) => r.unfired[1][0] >= 15).length, full.length)}, with launchers ${median(full.map((r) => r.unfired[1][1]))}`);
  const slots = Math.max(...full.map((r) => r.pace.length));
  console.log(`  weapons launched in each 2.5 minutes, a match that gets there: ${Array.from({ length: slots }, (_, k) => full.filter((r) => r.ticks >= (k + 1) * PACE_TICKS)).map((rs, k) => (rs.length ? Math.round(sum(rs, (r) => r.pace[k] ?? 0) / rs.length) : '-')).join(', ')}; ballistic missiles in a salvo ${average(full.flatMap((r) => r.salvos)).toFixed(1)} (6 or more in ${pct(full.flatMap((r) => r.salvos).filter((n) => n >= SALVO).length, full.flatMap((r) => r.salvos).length)}); neighbours opened their bases ${(sum(full, (r) => r.opened) / full.length).toFixed(1)} times a match and closed them ${(sum(full, (r) => r.evicted[0] + r.evicted[1]) / full.length).toFixed(1)} times`);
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
    if (PRESS)
      names.forEach((n, i) => {
        const own = weak.filter((r) => r.weak === i);
        const steps = [...new Set(own.flatMap((r) => Object.keys(r.steps)))].map((k) => [k, sum(own, (r) => r.steps[k] ?? 0)] as const).sort((a, b) => b[1] - a[1]);
        console.log(`  ${n}, ${PRESS}: a decision of its own was lit ${pct(sum(own, (r) => r.lit[1]), sum(own, (r) => r.lit[0]))} of the time, it only waited ${pct(sum(own, (r) => r.waits[0]), sum(own, (r) => r.lit[0]))} (for money ${pct(sum(own, (r) => r.waits[1]), sum(own, (r) => r.lit[0]))}), the longest time with nothing to do was ${Math.round(Math.max(0, ...own.map((r) => r.lit[2])) / 20)} s; it waited with: ${[...new Set(own.flatMap((r) => Object.keys(r.idle)))].map((k) => [k, sum(own, (r) => r.idle[k] ?? 0)] as const).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, m]) => `${k} ${pct(m, sum(own, (r) => r.lit[0]))}`).join(', ')}; pressed a match: ${steps.slice(0, 12).map(([k, m]) => `${k} ${(m / Math.max(1, own.length)).toFixed(1)}`).join(', ')}`);
      });
  }
  if (has('check')) {
    const fought = full.every((r) => r.launched > 20 && r.impacts > 0 && r.will.some((w) => w < 1_000));
    const wrong = fought ? [] : ['the bots did not fight'];
    for (const [i, n] of names.entries()) if (full.some((r) => r.stalled[i] > STALL_TICKS)) wrong.push(`${n} stayed with an aim that stood still for more than ${STALL_TICKS / 20} s while another would have counted`);
    if (PRESS && results.some((r) => r.weak >= 0) && full.length >= 6) for (const [i, n] of names.entries()) {
      const own = full.filter((r) => r.weak === i);
      if (sum(own, (r) => r.waits[0]) * 100 >= sum(own, (r) => r.lit[0]) * WAITS_MOST_PCT) wrong.push(`${n}, ${PRESS}: it only waited for ${WAITS_MOST_PCT}% of the time or more`);
      if (sum(own, (r) => r.lit[1]) * 100 < sum(own, (r) => r.lit[0]) * LIT_LEAST_PCT) wrong.push(`${n}, ${PRESS}: a decision of its own was lit less than ${LIT_LEAST_PCT}% of the time`);
    }
    // Shares of a handful of matches say nothing.
    if (full.length >= 40) {
      for (const [k, t] of FLEET_TICKS.entries()) for (const [i, n] of names.entries()) if (fleetHas(k, i) * 2 <= full.filter((r) => r.fleets[k]).length) wrong.push(`${n} had fewer than ${FLEET_LEAST} warships at minute ${t / 1_200} in half of the matches or more`);
      const lost = names.flatMap((n, i) => {
        const all = sum(full, (r) => sum(Object.values(r.shots[i]), (v) => v));
        return getTheatre(THEATRE).sites.filter((s) => sum(full, (r) => r.shots[i][s.id] ?? 0) > (all * MOST_AT_A_BASE_PCT) / 100).map((s) => `${n} sent more than ${MOST_AT_A_BASE_PCT}% to ${s.name}`);
      });
      wrong.push(...lost);
      if (full.filter((r) => r.carrier < 100).length * 100 < full.length * CARRIER_HIT_PCT) wrong.push(`a carrier was hit in fewer than ${CARRIER_HIT_PCT}% of matches`);
      for (const side of getTheatre(THEATRE).sides) for (const a of side.aims) if (had(aims[0], `${a}:${side.countryId}`) >= AIM_CHOSEN && !had(aims[1], `${a}:${side.countryId}`)) wrong.push(`${side.countryId} never reached ${a}`);
      if (early.length * 100 >= full.length * EARLY_STRAIT_PCT) wrong.push(`the strait fell at the first minute it can in ${EARLY_STRAIT_PCT}% of matches or more`);
      for (const [i, n] of names.entries()) if (sum(full, (r) => r.purse[i][1]) * 100 < sum(full, (r) => r.purse[i][0]) * PURSE_LEAST_PCT) wrong.push(`the Defence Minister of ${n} could pay for a battery less than ${PURSE_LEAST_PCT}% of the time`);
      for (const [i, n] of names.entries()) if (full.filter((r) => r.winner === i).length * 100 < full.length * LEAST_WINS_PCT) wrong.push(`${n} won too few`);
    }
    if (PRESS && results.some((r) => r.weak >= 0 && r.ticks > 12_000 && r.lit[2] > LONGEST_WAIT_TICKS)) wrong.push(`${PRESS}: nothing to do for more than ${LONGEST_WAIT_TICKS / 20} s at a time`);
    if (wrong.length) {
      console.error(`FAIL: crisis: ${wrong.join('; ')}`);
      process.exit(1);
    }
  }
}
