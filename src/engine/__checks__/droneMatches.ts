/**
 * Whole matches between computer players with FPV drones (MatchConfig.drones, src/engine/ai/DroneForce.ts): what drones cost and destroy,
 * how many arrive, how many teams live, and who wins (docs/loops/263-native-weapons-and-fpv.md, "What must come out").
 *
 *   npx tsx src/engine/__checks__/droneMatches.ts                       the check: a few matches, wide bounds
 *   npx tsx src/engine/__checks__/droneMatches.ts --table --seed=9000   everything that must come out, beside its bounds (about 3,400 matches)
 *        --matches=100   of each kind instead of 400     --jobs=3
 *   npx tsx src/engine/__checks__/droneMatches.ts --play=both,one,nations --matches=100 --seed=9000    one kind alone
 *        --levels=medium,normal   --maps=deu,usa   --nations=china   --minutes=30   --why   (how teams die and drones miss)
 *
 * `both`: the same nation on both sides, both with drones. `one`: the same, but one side trains no teams, though both have the guns and the
 * jammers; every match is played twice, once with the drones on either side, so without an advantage exactly half are won. `nations`: every
 * nation against every other, twice with the places changed, and all of it with and without drones: what the switch does to each.
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AI_DRONES, type AIDifficulty } from '@/config/ai';
import { DRONE_TEAM } from '@/config/arsenal';
import { NEW_BATTLE, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { TICK_RATE_HZ, compareCommands, isAIDifficultyId, type GameCommand } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import type { Entity } from '../types';

const PLAYS = ['both', 'one', 'nations'] as const;
type Play = (typeof PLAYS)[number];
interface Duel {
  play: Play;
  mapId: string;
  seed: number;
  nations: readonly [string, string];
  /** Who trains teams; [false, false] = a match without the setting. */
  teams: readonly [boolean, boolean];
  swapped: boolean;
  level: AIDifficulty;
  minutes: number;
}
type Tally = Record<string, number>;
/** One side of a match. Worth is in credits of the units' own prices; what is damaged counts by the share of its health. */
interface Side {
  /** Armed units that it ever had, but for its teams, and how many of them were lost: what a team is measured against. */
  armed: number;
  armedLost: number;
  lost: number;
  lostWorth: number;
  /** Of those, by a drone. */
  byDrone: number;
  byDroneWorth: number;
  launches: number;
  spent: number;
  teams: number;
  teamsWorth: number;
  teamsLost: number;
  /** What its drones destroyed or damaged. */
  harm: number;
  ends: Tally;
  prey: Tally;
  /** For --why: how teams died, how drones missed. */
  deaths: Tally;
  misses: Tally;
}
interface Result extends Duel {
  /** 1 = the first side, 0 = the second, 0.5 = nobody. */
  won: number;
  tick: number;
  sides: [Side, Side];
}

const MINUTE = TICK_RATE_HZ * 60;
const add = (t: Tally, key: string, n = 1) => (t[key] = (t[key] ?? 0) + n);
const nobody = (): Side => ({ armed: 0, armedLost: 0, lost: 0, lostWorth: 0, byDrone: 0, byDroneWorth: 0, launches: 0, spent: 0, teams: 0, teamsWorth: 0, teamsLost: 0, harm: 0, ends: {}, prey: {}, deaths: {}, misses: {} });
const gap = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) / S;
const band = (n: number, ...edges: number[]) => `<${edges.find((e) => n < e) ?? 'more'}`;

type Damage = (t: Entity, dmg: number, source?: Entity | null, by?: string | null, ignoreArmor?: boolean, incoming?: string | null) => boolean;

function match(d: Duel): Result {
  const drones = d.teams.some(Boolean);
  const sim = new Simulation({
    matchId: 'DRONES', matchSeed: d.seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: d.mapId, mapEvents: true, ...NEW_BATTLE, drones,
    players: d.nations.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: d.swapped ? 1 - i : i, countryId })),
  });
  const ais = [0, 1].map((i) => new AIController(sim, `n-${i}`, d.level, new Set()));
  d.teams.forEach((has, i) => has || Object.assign((ais[i] as unknown as { drones: object }).drones, { plan: null }));
  const sides: [Side, Side] = [nobody(), nobody()];
  const sideOf = (id: string): Side | undefined => sides[Number(id.slice(2))];
  const worth = (e: Entity) => (e.kind === 'unit' ? sim.getUnitDef(e)! : sim.getStructureDef(e)!).cost;
  const launchedAt = new Map<number, number>();

  const inside = sim as unknown as { damage: Damage };
  const real = inside.damage.bind(sim);
  inside.damage = (t, dmg, source, by, ...rest) => {
    const before = t.hp;
    const aboard = before > 0 && t.kind === 'unit' ? sim.state.entities.filter((e) => e.transportId === t.id) : [];
    const stopped = real(t, dmg, source, by, ...rest);
    const drone = rest[1] === 'drone';
    const owner = sideOf(t.ownerId);
    if (t.flight || before <= 0 || !owner) return stopped;
    const from = by === undefined ? source?.ownerId : by;
    if (drone && from) sideOf(from)!.harm += (worth(t) * (before - Math.max(0, t.hp))) / t.maxHp;
    if (t.hp > 0 || t.kind !== 'unit') return stopped;
    for (const e of [t, ...aboard]) {
      owner.lost++;
      if (sim.getUnitDef(e)?.weapon && e.typeId !== DRONE_TEAM.id) owner.armedLost++;
      owner.lostWorth += worth(e);
      if (!drone) continue;
      owner.byDrone++;
      owner.byDroneWorth += worth(e);
    }
    if (t.typeId !== DRONE_TEAM.id) return stopped;
    owner.teamsLost++;
    const [mine, his] = [sim.getPlayer(t.ownerId).spawn, sim.getPlayer(`n-${1 - Number(t.ownerId.slice(2))}`).spawn];
    const at = { x: t.x / S, y: t.y / S };
    const forward = ((at.x - mine.x) * (his.x - mine.x) + (at.y - mine.y) * (his.y - mine.y)) / Math.hypot(his.x - mine.x, his.y - mine.y) ** 2;
    const since = launchedAt.has(t.id) ? (sim.tick - launchedAt.get(t.id)!) / TICK_RATE_HZ : null;
    const friends = sim.state.entities.filter((e) => e !== t && e.kind === 'unit' && e.ownerId === t.ownerId && e.hp > 0 && !e.flight && sim.getUnitDef(e)?.weapon && gap(e, t) < 8).length;
    add(owner.deaths, `by ${source ? source.typeId : drone ? 'drone' : 'a call'}`);
    add(owner.deaths, `doing: ${t.order}`);
    add(owner.deaths, `way to the enemy: ${band(forward * 100, 10, 25, 40, 60)}%`);
    add(owner.deaths, `after its last launch: ${since === null ? 'never launched' : `${band(since, 5, 15, 40)} s`}`);
    if (source) add(owner.deaths, `killer away: ${band(gap(source, t), 4, 7, 10)} tiles`);
    add(owner.deaths, `armed friends near: ${band(friends, 1, 4, 10)}`);
    return stopped;
  };

  const teams = new Set<number>();
  const armed = new Set<number>();
  while (sim.state.phase !== 'finished' && sim.tick < d.minutes * MINUTE) {
    const up = new Map(sim.state.entities.filter((e) => e.flight && !e.flight.end).map((e) => [e, sim.getEntity(e.targetId!)]));
    sim.step(ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
    for (const e of sim.state.entities) {
      const side = sideOf(e.ownerId);
      if (side && e.kind === 'unit' && !e.flight && e.typeId !== DRONE_TEAM.id && !armed.has(e.id) && sim.getUnitDef(e)?.weapon) {
        armed.add(e.id);
        side.armed++;
      }
      if (e.typeId === DRONE_TEAM.id && e.kind === 'unit' && !teams.has(e.id)) {
        teams.add(e.id);
        side!.teams++;
        side!.teamsWorth += worth(e);
      }
      if (e.flight?.launchedTick !== sim.tick || launchedAt.get(e.flight.teamId) === sim.tick) continue;
      launchedAt.set(e.flight.teamId, sim.tick);
      side!.launches++;
      side!.spent += sim.getPlayer(e.ownerId).techTree.units[DRONE_TEAM.id].weapon!.sends!.cost;
    }
    for (const [drone, t] of up) {
      const f = drone.flight!;
      if (f.end?.tick !== sim.tick) continue;
      const side = sideOf(drone.ownerId)!;
      add(side.ends, f.end.why);
      const type = t?.typeId ?? 'gone';
      if (f.end.why === 'hit') add(side.prey, type);
      else if (f.end.why === 'shot') add(side.misses, `shot by ${sim.getEntity(f.end.otherId!)?.typeId ?? 'gone'}`);
      else if (f.end.why !== 'stopped') add(side.misses, `${f.end.why}, target ${!t || t.hp <= 0 ? 'destroyed before' : !sim.canSee(drone.ownerId, t) ? 'out of sight' : `${t.order === 'idle' ? 'standing' : 'moving'} ${type}`}`);
    }
  }
  const winner = sim.state.players.findIndex((p) => p.id === sim.state.winnerId);
  return { ...d, won: winner < 0 ? 0.5 : 1 - winner, tick: sim.tick, sides };
}

const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const has = (name: string) => process.argv.includes(`--${name}`);

function schedule(play: Play, level: AIDifficulty, matches: number, seed: number): Duel[] {
  const maps = flag('maps', 'random,deu,usa,gbr,irn').split(',');
  const nations = flag('nations', PLAYABLE_COUNTRY_IDS.join()).split(',');
  const pairs = play === 'nations' ? nations.flatMap((a, i) => nations.slice(i + 1).map((b) => [a, b] as const)) : nations.map((n) => [n, n] as const);
  const twice = play === 'both' ? 1 : play === 'one' ? 2 : 4;
  return Array.from({ length: Math.ceil(matches / twice) }, (_, k) => {
    // Every pair on every map before any comes twice.
    const duel = { play, level, seed: seed + k, mapId: maps[k % maps.length], nations: pairs[(k + Math.floor(k / maps.length)) % pairs.length], swapped: k % 2 === 1, minutes: Number(flag('minutes', '30')) };
    if (play === 'both') return [{ ...duel, teams: [true, true] as const }];
    if (play === 'one') return [{ ...duel, teams: [true, false] as const }, { ...duel, teams: [false, true] as const }];
    return [true, false].flatMap((on) => [false, true].map((swapped) => ({ ...duel, swapped, teams: [on, on] as const })));
  }).flat();
}

function runAll(duels: readonly Duel[], jobs: number): Promise<Result[]> {
  const queue = [...duels];
  const results: Result[] = [];
  const worker = () => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--worker'], { execArgv: process.execArgv });
    const next = () => {
      const duel = queue.shift();
      if (duel) child.send(duel);
      else child.disconnect();
    };
    child.on('message', (r: Result) => {
      results.push(r);
      next();
    });
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`a worker exited with ${code}`))));
    next();
  });
  return Promise.all(Array.from({ length: Math.min(jobs, duels.length) }, worker)).then(() => results);
}

const sum = <T>(rs: readonly T[], of: (r: T) => number) => rs.reduce((n, r) => n + of(r), 0);
const tally = (ts: readonly Tally[]) => {
  const all: Tally = {};
  for (const t of ts) for (const [k, n] of Object.entries(t)) add(all, k, n);
  return all;
};
const words = (t: Tally) => Object.entries(t).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
const pct = (a: number, b: number) => (100 * a) / Math.max(1, b);

/** What must come out. */
const AIMS = {
  lossesPct: [5, 15], launchPays: [1, 2], arrivePct: { medium: [40, 60], normal: [40, 55] }, teamsLostPct: [0, 50], winsPct: [50, 57], nationPts: [-4, 4],
} as const;
const beside = (what: string, n: number, [low, high]: readonly [number, number], unit = '%', digits = 0): string => `  ${n >= low && n <= high ? 'ok ' : 'OUT'} ${what}: ${n.toFixed(digits)}${unit} (${low} to ${high})`;

function sumUp(sides: readonly Side[]) {
  const n = (k: { [K in keyof Side]: Side[K] extends number ? K : never }[keyof Side]) => sum(sides, (s) => s[k]);
  const ends = tally(sides.map((s) => s.ends));
  const flown = sum(Object.values(ends), (v) => v);
  return {
    ends, flown, launches: n('launches'), teams: n('teams'), harm: n('harm'), spent: n('spent'), teamsWorth: n('teamsWorth'),
    arrive: pct(ends.hit ?? 0, flown), teamsLost: pct(n('teamsLost'), n('teams')), byNumber: pct(n('byDrone'), n('lost')), byWorth: pct(n('byDroneWorth'), n('lostWorth')),
    /** Of its launches alone, and with the price of every team. */
    alone: n('harm') / Math.max(1, n('spent')), pays: n('harm') / Math.max(1, n('spent') + n('teamsWorth')),
  };
}

function say(play: Play, level: 'medium' | 'normal', rs: readonly Result[]): void {
  console.log(`\n${play}, ${level}: ${rs.length} matches, seeds ${Math.min(...rs.map((r) => r.seed))} to ${Math.max(...rs.map((r) => r.seed))}, ${rs.filter((r) => r.won === 0.5).length} undecided, ${(sum(rs, (r) => r.tick) / rs.length / MINUTE).toFixed(1)} min on average`);
  if (play === 'both') {
    const sides = rs.flatMap((r) => r.sides);
    const all = sumUp(sides);
    console.log(beside('of all units lost, by worth, to drones', all.byWorth, AIMS.lossesPct, '%', 1));
    const lostWorth = sum(sides, (s) => s.lostWorth);
    console.log(`      by number: ${all.byNumber.toFixed(1)}%; what drones damaged and destroyed is worth ${pct(all.harm, lostWorth).toFixed(1)}% of all units lost, $${Math.round(lostWorth / sides.length)} for each side and match`);
    console.log(beside('destroyed or damaged for every $1 of launches and teams', all.pays, AIMS.launchPays, '', 2));
    console.log(`      of launches alone: ${all.alone.toFixed(2)}; $${Math.round(all.harm / Math.max(1, all.launches))} a launch; for each side and match ${(all.launches / sides.length).toFixed(1)} launches for $${Math.round(all.spent / sides.length)}, ${(all.teams / sides.length).toFixed(1)} teams for $${Math.round(all.teamsWorth / sides.length)}`);
    console.log(beside('of the drones arrive', all.arrive, AIMS.arrivePct[level]));
    console.log(`      ${words(all.ends)}; hit: ${words(tally(sides.map((s) => s.prey)))}`);
    console.log(beside('of the teams die', all.teamsLost, AIMS.teamsLostPct));
    const [winners, losers] = [1, 0].map((w) => sumUp(rs.filter((r) => r.won !== 0.5).map((r) => r.sides[r.won === w ? 0 : 1])));
    console.log(`      the winner's ${winners.teamsLost.toFixed(0)}% of ${winners.teams}, the loser's ${losers.teamsLost.toFixed(0)}% of ${losers.teams}; of all other armed units ${pct(sum(sides, (s) => s.armedLost), sum(sides, (s) => s.armed)).toFixed(0)}% die`);
    for (const nation of new Set(rs.map((r) => r.nations[0]))) {
      const own = sumUp(rs.filter((r) => r.nations[0] === nation).flatMap((r) => r.sides));
      console.log(`      ${nation.padEnd(14)} worth ${own.byWorth.toFixed(1).padStart(4)}%, number ${own.byNumber.toFixed(1).padStart(4)}%, $1 brings ${own.pays.toFixed(2)} (launches alone ${own.alone.toFixed(2)}), ${own.arrive.toFixed(0)}% arrive, ${own.teamsLost.toFixed(0)}% of ${own.teams} teams die, ${own.launches} launches`);
    }
    if (has('why')) console.log(`  how teams die: ${words(tally(sides.map((s) => s.deaths)))}\n  how drones miss: ${words(tally(sides.map((s) => s.misses)))}`);
  } else if (play === 'one') {
    const wins = (some: readonly Result[]) => {
      const pairs = [...new Set(some.map((r) => r.seed))].map((seed) => sum(some.filter((r) => r.seed === seed), (r) => (r.teams[0] ? r.won : 1 - r.won)) / 2);
      const mean = sum(pairs, (p) => p) / pairs.length;
      return { mean: 100 * mean, noise: 100 * Math.sqrt(sum(pairs, (p) => (p - mean) ** 2) / Math.max(1, pairs.length - 1) / pairs.length) };
    };
    const all = wins(rs);
    console.log(`${beside('won by the side with drones', all.mean, AIMS.winsPct, '%', 1)}, noise +-${all.noise.toFixed(1)}`);
    console.log(`      ${[...new Set(rs.map((r) => r.nations[0]))].map((n) => ({ n, w: wins(rs.filter((r) => r.nations[0] === n)) })).map(({ n, w }) => `${n} ${w.mean.toFixed(0)} +-${w.noise.toFixed(0)}`).join(', ')}`);
  } else {
    for (const nation of new Set(rs.flatMap((r) => r.nations))) {
      const share = (r: Result) => (r.nations[0] === nation ? r.won : 1 - r.won);
      const mine = rs.filter((r) => r.nations.includes(nation));
      const changes = [...new Set(mine.map((r) => r.seed))].map((seed) => sum(mine.filter((r) => r.seed === seed), (r) => (r.teams[0] ? 1 : -1) * share(r)) / 2);
      const mean = sum(changes, (c) => c) / changes.length;
      const noise = Math.sqrt(sum(changes, (c) => (c - mean) ** 2) / Math.max(1, changes.length - 1) / changes.length);
      const rate = (on: boolean) => pct(sum(mine.filter((r) => r.teams[0] === on), share), mine.length / 2).toFixed(0);
      console.log(`${beside(`${nation}, from ${rate(false)}% without to ${rate(true)}% with drones`, 100 * mean, AIMS.nationPts, ' points', 1)}, noise +-${(100 * noise).toFixed(1)}`);
    }
  }
}

async function main(): Promise<void> {
  const seed = Number(flag('seed', '9000'));
  if (has('table') || flag('play', '')) {
    const plays = has('table') ? PLAYS : PLAYS.filter((p) => flag('play', '').split(',').includes(p));
    assert.ok(plays.length > 0, `--play= takes ${PLAYS.join(', ')}`);
    const levels = flag('levels', 'medium,normal').split(',');
    for (const play of plays) {
      for (const level of levels) {
        assert.ok(isAIDifficultyId(level) && (level === 'medium' || level === 'normal'), `levels are medium and normal, not ${level}`);
        // Between nations noise is larger: each plays only two matches in five.
        const matches = Number(flag('matches', '400')) * (play === 'nations' ? 2 : 1) * (play === 'both' && !flag('matches', '') ? 0.5 : 1);
        say(play, level, await runAll(schedule(play, level, matches, seed + (level === 'normal' ? 5000 : 0)), Number(flag('jobs', '2'))));
      }
    }
    return;
  }
  // Too few to judge a balance: that they are used at all, get through, and do not decide everything.
  const all = sumUp((schedule('both', 'normal', 4, 8700).map(match)).flatMap((r) => r.sides));
  assert.ok(all.teams > 0 && all.flown >= 4, `${all.teams} teams and ${all.flown} drones in 4 matches at a level of ${AI_DRONES.normal!.teams} teams: nobody uses drones`);
  assert.ok(all.arrive >= 15, `${all.arrive.toFixed()}% of ${all.flown} drones arrive: they are thrown away`);
  assert.ok(all.byWorth <= 25, `${all.byWorth.toFixed()}% of all losses are the drones': they decide the match`);
  console.log(`drone matches: ${all.teams} teams, ${all.flown} drones, ${all.arrive.toFixed()}% arrive, ${all.byWorth.toFixed(1)}% of all losses by worth`);
}

if (has('worker')) process.on('message', (d: Duel) => process.send!(match(d)));
else void main();
