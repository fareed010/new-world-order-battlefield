/**
 * Whole matches between computer players with FPV drones (MatchConfig.drones, src/engine/ai/DroneForce.ts): how many teams, launches and
 * arrivals, what share of the losses is theirs, and whether the side that has them wins too often.
 *
 *   npx tsx src/engine/__checks__/droneMatches.ts                              the check: a few matches, wide bounds
 *   npx tsx src/engine/__checks__/droneMatches.ts --duels=100 --seed=9000      a report for tuning, against the same matches without drones
 *        --level=normal   --maps=deu,usa   --play=both,off,one   --jobs=3   --minutes=30
 *
 * The same nation on both sides, seats swapped every other seed. `one`: one side trains no teams; both have the guns and the jammers.
 */
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { AI_DRONES, type AIDifficulty } from '@/config/ai';
import { DRONE_TEAM } from '@/config/arsenal';
import { NEW_BATTLE, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { TICK_RATE_HZ, compareCommands, isAIDifficultyId, type GameCommand } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';

type Play = 'both' | 'off' | 'one';
interface Duel {
  play: Play;
  mapId: string;
  seed: number;
  nation: string;
  level: AIDifficulty;
  minutes: number;
}
interface Result extends Duel {
  /** `with`: the side with drones won (play `one`), else the first side; 0.5 = nobody. */
  won: number;
  tick: number;
  teams: number;
  teamsLost: number;
  /** How each flight ended. */
  ends: Record<string, number>;
  /** What was hit, by unit. */
  prey: Record<string, number>;
  losses: number;
  /** Of those, by a drone. */
  byDrone: number;
  spent: number;
}

const MINUTE = TICK_RATE_HZ * 60;

function match(d: Duel): Result {
  const sim = new Simulation({
    matchId: 'DRONES', matchSeed: d.seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: d.mapId, mapEvents: true, ...NEW_BATTLE, drones: d.play !== 'off',
    players: [0, 1].map((i) => ({ id: `n-${i}`, name: `N${i}`, slot: d.seed % 2 ? 1 - i : i, countryId: d.nation })),
  });
  const ais = [0, 1].map((i) => new AIController(sim, `n-${i}`, d.level, new Set()));
  if (d.play === 'one') Object.assign((ais[1] as unknown as { drones: object }).drones, { plan: null });
  const r: Result = { ...d, won: 0.5, tick: 0, teams: 0, teamsLost: 0, ends: {}, prey: {}, losses: 0, byDrone: 0, spent: 0 };
  const teams = new Set<number>();
  while (sim.state.phase !== 'finished' && sim.tick < d.minutes * MINUTE) {
    const aimed = new Map(sim.state.entities.filter((e) => e.flight && !e.flight.end && e.targetId !== null).map((e) => [e, sim.getEntity(e.targetId!)]));
    sim.step(ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
    for (const e of sim.state.entities) {
      if (e.typeId === DRONE_TEAM.id && e.kind === 'unit') teams.add(e.id);
      if (e.flight?.launchedTick === sim.tick) r.spent += sim.getUnitDef(e)!.cost;
    }
    for (const [drone, t] of aimed) {
      const end = drone.flight!.end;
      if (!end || end.tick !== sim.tick) continue;
      r.ends[end.why] = (r.ends[end.why] ?? 0) + 1;
      if (end.why !== 'hit' || !t) continue;
      r.prey[t.typeId] = (r.prey[t.typeId] ?? 0) + 1;
      if (t.hp <= 0) r.byDrone++;
    }
  }
  r.teams = teams.size;
  r.teamsLost = [...teams].filter((id) => !((sim.getEntity(id)?.hp ?? 0) > 0)).length;
  r.losses = sim.state.players.reduce((n, p) => n + p.unitsLost, 0);
  const winner = sim.state.players.findIndex((p) => p.id === sim.state.winnerId);
  if (winner >= 0) r.won = winner === 0 ? 1 : 0;
  r.tick = sim.tick;
  return r;
}

const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;

function schedule(duels: number, seed: number, plays: readonly Play[]): Duel[] {
  const level = flag('level', 'normal');
  assert.ok(isAIDifficultyId(level), `Unknown AI level: ${level}`);
  const maps = flag('maps', 'random,deu,usa,gbr,irn').split(',');
  const nations = flag('nations', PLAYABLE_COUNTRY_IDS.join()).split(',');
  // Every nation on every map before any comes twice, and on both seats.
  return plays.flatMap((play) => Array.from({ length: duels }, (_, k) => ({ play, seed: seed + k, mapId: maps[k % maps.length], nation: nations[(k + Math.floor(k / maps.length)) % nations.length], level, minutes: Number(flag('minutes', '30')) })));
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

const sum = (rs: readonly Result[], of: (r: Result) => number) => rs.reduce((n, r) => n + of(r), 0);
const launches = (r: Result) => Object.values(r.ends).reduce((a, b) => a + b, 0);
const tally = (rs: readonly Result[], of: (r: Result) => Record<string, number>) => {
  const all: Record<string, number> = {};
  for (const r of rs) for (const [k, n] of Object.entries(of(r))) all[k] = (all[k] ?? 0) + n;
  return Object.entries(all).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
};
const pct = (a: number, b: number) => Math.round((100 * a) / Math.max(1, b));

function say(play: Play, rs: readonly Result[]): void {
  const ticks = rs.map((r) => r.tick).sort((a, b) => a - b);
  const mid = (ticks[Math.floor((ticks.length - 1) / 2)] + ticks[Math.floor(ticks.length / 2)]) / 2 / MINUTE;
  const flown = sum(rs, launches);
  console.log(`${play}: ${rs.length} matches, median ${mid.toFixed(1)} min, ${rs.filter((r) => r.won === 0.5).length} undecided, ${(sum(rs, (r) => r.losses) / rs.length).toFixed(0)} units lost a match; the first side${play === 'one' ? ', which has the drones,' : ''} wins ${pct(sum(rs, (r) => r.won), rs.length)}% (noise +-${Math.round(50 / Math.sqrt(rs.length))})`);
  if (play === 'off') return;
  const hits = sum(rs, (r) => r.ends.hit ?? 0);
  const noise = Math.round(Math.sqrt((hits / Math.max(1, flown)) * (1 - hits / Math.max(1, flown)) / Math.max(1, flown)) * 100 * 2);
  console.log(`  ${(sum(rs, (r) => r.teams) / rs.length).toFixed(1)} teams trained a match, ${sum(rs, (r) => r.teamsLost)} of ${sum(rs, (r) => r.teams)} lost; ${(flown / rs.length).toFixed(1)} launches a match for $${Math.round(sum(rs, (r) => r.spent) / rs.length)}, none in ${rs.filter((r) => !launches(r)).length}`);
  console.log(`  ${pct(hits, flown)}% arrive (at least +-${noise}): ${tally(rs, (r) => r.ends)}`);
  console.log(`  hit: ${tally(rs, (r) => r.prey)}; ${pct(sum(rs, (r) => r.byDrone), sum(rs, (r) => r.losses))}% of all losses are theirs (${sum(rs, (r) => r.byDrone)})`);
}

async function main(): Promise<void> {
  const duels = Number(flag('duels', '0'));
  if (duels > 0) {
    const plays = flag('play', 'both,off,one').split(',') as Play[];
    const results = await runAll(schedule(duels, Number(flag('seed', '9000')), plays), Number(flag('jobs', '2')));
    for (const play of plays) say(play, results.filter((r) => r.play === play));
    return;
  }
  // Too few to judge a balance: that they are used at all, get through, and do not decide everything.
  const results = schedule(4, 8700, ['both']).map(match);
  const [flown, hits, kills, losses] = [sum(results, launches), sum(results, (r) => r.ends.hit ?? 0), sum(results, (r) => r.byDrone), sum(results, (r) => r.losses)];
  const teams = sum(results, (r) => r.teams);
  assert.ok(teams > 0 && flown >= 4, `${teams} teams and ${flown} launches in ${results.length} matches at a level of ${AI_DRONES.normal!.teams} teams: nobody uses drones`);
  assert.ok(pct(hits, flown) >= 15, `${hits} of ${flown} drones arrive: they are thrown away`);
  assert.ok(pct(kills, losses) <= 25, `${kills} of ${losses} losses are the drones': they decide the match`);
  say('both', results);
}

if (process.argv.includes('--worker')) process.on('message', (d: Duel) => process.send!(match(d)));
else void main();
