/**
 * Balance by numbers: headless AI-vs-AI duels between every pair of playable nations.
 *
 *   npm run balance                                       Seasoned, all pairs, both seats, five maps, one seed
 *   npm run balance -- --maps=deu,usa --seeds=1,2 --levels=medium,normal
 *   npm run balance -- --versus=normal,hard               the first level against the second, nations mirrored
 *   npm run balance -- --mirror [--duels=30]              the same nation on both sides: what each starting place is worth
 *   npm run balance -- --undecided                        also name the matches nobody won
 *
 *   npm run balance -- --without=lastingOre               play without a setting, to see what it changes
 *   npm run balance -- --with=nativeArms                  play with one that new matches do not have yet (TECH_RULES)
 *
 * A report, not a pass/fail check: `npm run check:all` does not run it. Each pair plays every map and seed twice
 * with the seats swapped, so a good spawn helps both nations equally. Matches run with a skirmish's settings
 * (airlift, map events, early raids) and stop at --minutes (default 30), counted as undecided and half a win each.
 */

import { fork } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { PLAYABLE_COUNTRY_IDS, techRule, type TechRule } from '@/config/countries';
import { TICK_RATE_HZ, compareCommands, isAIDifficultyId, type GameCommand, type MatchConfig } from '@/shared/types';
import type { AIDifficulty } from '@/config/ai';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';

interface Duel {
  mapId: string;
  seed: number;
  countries: [string, string];
  levels: [AIDifficulty, AIDifficulty];
  minutes: number;
  /** The first nation starts at the second place. */
  swapped: boolean;
  /** Match settings left out. */
  without: string[];
  /** Match settings switched on. */
  added: TechRule[];
}
interface Result extends Duel {
  /** Seat that won, or -1 at the time limit. */
  winner: number;
  tick: number;
}

const MINUTE = TICK_RATE_HZ * 60;

function play(duel: Duel): Result {
  const config: MatchConfig = {
    matchId: 'BALANCE',
    matchSeed: duel.seed,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: 1,
    mapId: duel.mapId,
    players: duel.countries.map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: duel.swapped ? 1 - i : i, countryId })),
    airlift: true,
    mapEvents: true,
    raids: true,
    navies: true,
    steadyWar: true,
    longGuns: true,
    spacing: true,
    lastingOre: true,
    bigFights: true,
    finalRules: true,
  };
  for (const key of duel.without) if (!Reflect.deleteProperty(config, key)) throw new Error(`cannot leave out ${key}`);
  for (const key of duel.added) config[key] = true;
  const sim = new Simulation(config);
  const ais = config.players.map((p, i) => new AIController(sim, p.id, duel.levels[i], new Set()));
  while (sim.state.phase !== 'finished' && sim.tick < duel.minutes * MINUTE) {
    sim.step(ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands));
  }
  return { ...duel, winner: config.players.findIndex((p) => p.id === sim.state.winnerId), tick: sim.tick };
}

const flag = (name: string, fallback: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const list = (name: string, fallback: string) => flag(name, fallback).split(',').filter(Boolean);
function level(id: string): AIDifficulty {
  if (!isAIDifficultyId(id)) throw new Error(`Unknown AI level: ${id}`);
  return id;
}

function schedule(): Duel[] {
  const out: Duel[] = [];
  const minutes = Number(flag('minutes', '30'));
  const nations = list('nations', PLAYABLE_COUNTRY_IDS.join());
  const versus = list('versus', '').map(level);
  const without = list('without', '');
  const added = list('with', '').map(techRule);
  const mirror = process.argv.includes('--mirror');
  for (const mapId of list('maps', 'random,deu,usa,gbr,irn')) {
    if (mirror) {
      // One duel to a seed: with one seed the same side wins whoever plays, so its duels say no more than one of them.
      for (const l of list('levels', 'normal').map(level))
        for (let k = 1; k <= Number(flag('duels', '30')); k++) {
          const c = nations[k % nations.length];
          out.push({ mapId, seed: 800 + k, countries: [c, c], levels: [l, l], minutes, swapped: k % 2 === 0, without, added });
        }
      continue;
    }
    for (const seed of list('seeds', '1').map(Number)) {
      if (versus.length === 2) {
        for (const c of nations) for (const levels of [[versus[0], versus[1]], [versus[1], versus[0]]] as [AIDifficulty, AIDifficulty][]) out.push({ mapId, seed, countries: [c, c], levels, minutes, swapped: false, without, added });
        continue;
      }
      for (const l of list('levels', 'normal').map(level)) {
        for (const a of nations) for (const b of nations) if (a !== b) out.push({ mapId, seed, countries: [a, b], levels: [l, l], minutes, swapped: false, without, added });
      }
    }
  }
  return out;
}

function runAll(duels: Duel[]): Promise<Result[]> {
  const jobs = Math.max(1, Number(flag('jobs', String(Math.max(1, os.cpus().length - 2)))));
  const queue = [...duels];
  const results: Result[] = [];
  return Promise.all(
    Array.from({ length: Math.min(jobs, duels.length) }, () =>
      new Promise<void>((resolve, reject) => {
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
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`balance worker exited with ${code}`))));
        next();
      }),
    ),
  ).then(() => results);
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] / MINUTE;

function report(title: string, results: Result[], sideOf: (r: Result, seat: number) => string): void {
  const table = new Map<string, { won: number; played: number }>();
  for (const r of results) {
    for (const seat of [0, 1]) {
      const row = table.get(sideOf(r, seat)) ?? { won: 0, played: 0 };
      row.played++;
      row.won += r.winner < 0 ? 0.5 : r.winner === seat ? 1 : 0;
      table.set(sideOf(r, seat), row);
    }
  }
  const ticks = results.map((r) => r.tick).sort((a, b) => a - b);
  const inTime = results.filter((r) => r.winner >= 0 && r.tick >= 10 * MINUTE && r.tick <= 18 * MINUTE).length;
  const undecided = results.filter((r) => r.winner < 0).length;
  console.log(`${title}: ${results.length} matches, median ${quantile(ticks, 0.5).toFixed(1)} min (10%-90%: ${quantile(ticks, 0.1).toFixed(1)}-${quantile(ticks, 0.9).toFixed(1)}), ${Math.round((100 * inTime) / results.length)}% in 10-18 min, ${Math.round((100 * ticks.filter((t) => t > 20 * MINUTE).length) / results.length)}% longer than 20 min, ${undecided} undecided`);
  if (process.argv.includes('--undecided')) for (const r of results) if (r.winner < 0) console.log(`  undecided: ${r.mapId} seed ${r.seed} ${r.countries.join(' v ')}`);
  for (const [name, { won, played }] of [...table].sort((a, b) => b[1].won / b[1].played - a[1].won / a[1].played)) {
    // One standard error of a fair coin: smaller gaps from 50% are noise.
    console.log(`  ${name.padEnd(16)} ${String(Math.round((100 * won) / played)).padStart(3)}%  (${won}/${played}, noise +-${Math.round(50 / Math.sqrt(played))})`);
  }
}

/** Mirror duels: how often each map's first starting place won. The place decides too much outside FAIR_START. */
const FAIR_START = [35, 65] as const;
function reportStarts(results: Result[]): void {
  console.log('same nation on both sides: wins of the first starting place, %');
  for (const mapId of [...new Set(results.map((r) => r.mapId))].sort()) {
    const here = results.filter((r) => r.mapId === mapId);
    const cell = (name: string, rs: Result[], judged: boolean) => {
      const won = rs.reduce((n, r) => n + (r.winner < 0 ? 0.5 : (r.winner === 0) !== r.swapped ? 1 : 0), 0);
      const pct = Math.round((100 * won) / rs.length);
      return `${name} ${String(pct).padStart(3)} (${won}/${rs.length}, noise +-${Math.round(50 / Math.sqrt(rs.length))})${judged && (pct < FAIR_START[0] || pct > FAIR_START[1]) ? ' UNEVEN' : ''}`;
    };
    // The level swings it both ways by where the first waves meet: the map is judged by all its duels together.
    const cells = [...[...new Set(here.map((r) => r.levels[0]))].map((l) => cell(l, here.filter((r) => r.levels[0] === l), false)), cell('all', here, true)];
    console.log(`  ${mapId.padEnd(10)}${cells.join('   ')}`);
  }
}

async function main(): Promise<void> {
  const t0 = performance.now();
  const results = await runAll(schedule());
  if (process.argv.includes('--mirror')) {
    reportStarts(results);
    console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s`);
    return;
  }
  const versus = list('versus', '').length === 2;
  const groups = (key: (r: Result) => string) => [...new Set(results.map(key))].sort().map((k) => [k, results.filter((r) => key(r) === k)] as const);
  const side = (r: Result, seat: number) => (versus ? r.levels[seat] : r.countries[seat]);
  for (const [k, rs] of groups((r) => (versus ? 'levels' : r.levels[0]))) report(k, rs, side);
  if (process.argv.includes('--by-map')) for (const [k, rs] of groups((r) => r.mapId)) report(`map ${k}`, rs, side);
  if (!versus) {
    console.log('row beats column, %');
    const ids = list('nations', PLAYABLE_COUNTRY_IDS.join());
    console.log(`  ${''.padEnd(16)}${ids.map((c) => c.slice(0, 7).padStart(8)).join('')}`);
    for (const a of ids) {
      const cells = ids.map((b) => {
        const rs = results.filter((r) => a !== b && r.countries.includes(a) && r.countries.includes(b));
        const won = rs.reduce((n, r) => n + (r.winner < 0 ? 0.5 : r.countries[r.winner] === a ? 1 : 0), 0);
        return (rs.length ? String(Math.round((100 * won) / rs.length)) : '-').padStart(8);
      });
      console.log(`  ${a.padEnd(16)}${cells.join('')}`);
    }
    // A nation may be strong on one map and weak on another while the whole looks even. The first seat's share tells a better start from a better nation.
    console.log('nation on map, %, and the first seat');
    console.log(`  ${''.padEnd(16)}${ids.map((c) => c.slice(0, 7).padStart(8)).join('')}   seat 0`);
    for (const [map, rs] of groups((r) => r.mapId)) {
      const share = (all: readonly Result[], seatOf: (r: Result) => number) => String(Math.round((100 * all.reduce((n, r) => n + (r.winner < 0 ? 0.5 : r.winner === seatOf(r) ? 1 : 0), 0)) / all.length));
      const cells = ids.map((c) => share(rs.filter((r) => r.countries.includes(c)), (r) => r.countries.indexOf(c)).padStart(8));
      console.log(`  ${map.padEnd(16)}${cells.join('')}${share(rs, () => 0).padStart(9)}   (noise +-${Math.round(50 / Math.sqrt((rs.length * 2) / ids.length))})`);
    }
  }
  console.log(`${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

if (process.argv.includes('--worker')) process.on('message', (d: Duel) => process.send!(play(d)));
else void main();
