/**
 * One place per vehicle (globe loop 93, SIM_VERSION 90; MatchConfig.spacing, spacing.ts), run by test:determinism:
 * - a dozen vehicles on one spot part and then stand still; without the setting they stay on it;
 * - thirty vehicles on the march seldom overlap and arrive about as soon as before;
 * - two columns that meet at a gap one tile wide both get through, and nobody ever stands on blocked ground;
 * - harvesters dig on a tile each and still bring ore home; and two sims fed the same orders agree.
 *
 *   npx tsx src/engine/__checks__/spacing.ts --battles     counts overlaps in whole AI battles, without and with it
 */

import { SUBTILES_PER_TILE as S } from '@/config/units';
import { TICK_RATE_HZ, compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { Terrain, isTilePassable, type Entity } from '../types';
import { Field } from './directControl';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: spacing: ${msg}`);
  process.exit(1);
}

/** Nearer than this two hulls are plainly drawn inside each other. */
const OVERLAP = Math.floor(S * 0.6);
const field = (spacing: boolean) => new Field(undefined, spacing ? { spacing } : undefined);
const MIX = ['light_tank', 'heavy_tank', 'light_tank', 'recon_buggy'];

function closePairs(units: readonly Entity[], gap = OVERLAP): number {
  let n = 0;
  for (let i = 0; i < units.length; i++) for (let j = i + 1; j < units.length; j++) if (Math.hypot(units[i].x - units[j].x, units[i].y - units[j].y) < gap) n++;
  return n;
}

const vehicles = (sim: Simulation) => sim.state.entities.filter((e) => e.category === 'vehicle' && e.hp > 0 && e.transportId === null);

function checkRest(): string {
  const [old, now] = [false, true].map((spacing) => {
    const f = field(spacing);
    const tanks = Array.from({ length: 12 }, (_, i) => f.unit(f.a, MIX[i % 4], 30, 30));
    f.run(300);
    const at = tanks.map((t) => `${t.x},${t.y}`).join();
    const close = closePairs(tanks, 200);
    f.run(40);
    assert(!spacing || at === tanks.map((t) => `${t.x},${t.y}`).join(), 'parked tanks never come to rest');
    return close;
  });
  assert(old === 66, `without the setting ${old} of 66 pairs share the spot`);
  assert(now === 0, `${now} pairs of parked vehicles still stand inside each other`);
  return `12 vehicles on one spot part`;
}

function march(spacing: boolean): { perVehicle: number; seconds: number } {
  const f = field(spacing);
  const units = Array.from({ length: 30 }, (_, i) => f.unit(f.a, MIX[i % 4], 14 + (i % 6), 22 + Math.floor(i / 6)));
  f.step(['n-0', { type: 'MOVE', unitIds: units.map((u) => u.id), target: { x: 60, y: 40 } }]);
  let pairs = 0;
  let ticks = 0;
  while (units.some((u) => u.order === 'move') && ticks < 4000) {
    f.run(1);
    pairs += closePairs(units);
    ticks++;
  }
  return { perVehicle: (2 * pairs) / ticks / units.length, seconds: ticks / TICK_RATE_HZ };
}

function checkMarch(): string {
  const [old, now] = [march(false), march(true)];
  const say = `30 on the march overlap ${now.perVehicle.toFixed(2)} others each (${old.perVehicle.toFixed(2)} before), arriving in ${now.seconds.toFixed(0)} s (${old.seconds.toFixed(0)})`;
  assert(now.perVehicle < 0.15 && now.perVehicle * 4 < old.perVehicle, say);
  assert(now.seconds < old.seconds * 1.35, `too slow: ${say}`);
  return say;
}

/** Two columns of a dozen, through one gap in a wall across the map, each to where the other came from. */
function gate(spacing: boolean): number {
  const f = field(spacing);
  const { width, height, tiles } = f.sim.state;
  for (let y = 0; y < height; y++) if (y !== 30) tiles[y * width + 40] = Terrain.Rock;
  // The map's static regions were worked out before the wall; both sides stay connected through the gap.
  const west = Array.from({ length: 12 }, (_, i) => f.unit(f.a, MIX[i % 4], 26 + (i % 4), 28 + Math.floor(i / 4)));
  const east = Array.from({ length: 12 }, (_, i) => f.unit(f.a, MIX[i % 4], 51 + (i % 4), 28 + Math.floor(i / 4)));
  f.step(['n-0', { type: 'MOVE', unitIds: west.map((u) => u.id), target: { x: 53, y: 30 } }], ['n-0', { type: 'MOVE', unitIds: east.map((u) => u.id), target: { x: 27, y: 30 } }]);
  let ticks = 0;
  const all = [...west, ...east];
  while (all.some((u) => u.order === 'move') && ticks < 4000) {
    f.run(1);
    ticks++;
    for (const u of all) assert(isTilePassable(f.sim.state, Math.floor(u.x / S), Math.floor(u.y / S)), `tick ${ticks}: ${u.typeId} stands in the wall at ${u.x / S}, ${u.y / S}`);
  }
  assert(west.every((u) => u.x > 41 * S) && east.every((u) => u.x < 40 * S), `a gap one tile wide jams (${spacing ? 'with' : 'without'} spacing)`);
  return ticks / TICK_RATE_HZ;
}

function checkGate(): string {
  const [old, now] = [gate(false), gate(true)];
  const say = `two columns pass one gap in ${now.toFixed(0)} s (${old.toFixed(0)})`;
  assert(now < old * 2, `jam: ${say}`);
  return say;
}

function checkHarvest(): string {
  const run = (spacing: boolean) => {
    const f = field(spacing);
    const { width, tiles, ore } = f.sim.state;
    for (let y = 30; y < 33; y++) for (let x = 36; x < 39; x++) {
      tiles[y * width + x] = Terrain.Ore;
      ore[y * width + x] = 60_000;
    }
    f.priv.placeStructure(f.a, f.a.techTree.structures['refinery'], 28, 30, true);
    f.unit(f.a, 'harvester', 33, 29);
    for (let i = 0; i < 4; i++) f.unit(f.a, 'harvester', 33, 30 + i);
    let shared = 0;
    for (let t = 0; t < 3000; t++) {
      f.run(1);
      const at = f.sim.state.entities.filter((e) => e.hp > 0 && (e.harvestState === 'harvesting' || e.harvestState === 'unloading') && e.order === 'harvest');
      shared += closePairs(at);
    }
    return { shared, earned: f.a.creditsHarvested };
  };
  const [old, now] = [run(false), run(true)];
  assert(now.shared === 0, `harvesters at work share a tile for ${now.shared} pair-ticks (${old.shared} before)`);
  assert(now.earned > old.earned * 0.85, `harvesters bring in ${now.earned}, ${old.earned} before`);
  return `5 harvesters earn ${now.earned} (${old.earned})`;
}

function checkTwins(): void {
  const run = () => {
    const f = field(true);
    const units = Array.from({ length: 24 }, (_, i) => f.unit(i % 2 ? f.a : f.b, i % 3 ? MIX[i % 4] : 'rifleman', 30 + (i % 5), 30));
    for (const [who, own, x] of [['n-0', 1, 50], ['n-1', 0, 24]] as const) f.step([who, { type: 'MOVE', unitIds: units.filter((_, i) => i % 2 === own).map((u) => u.id), target: { x, y: 34 }, attackMove: true }]);
    f.run(500);
    return f.sim.checksum();
  };
  assert(run() === run(), 'two sims differ');
}

export function checkSpacing(): void {
  const say = [checkRest(), checkMarch(), checkGate(), checkHarvest()];
  checkTwins();
  console.log(`spacing: ${say.join('; ')}`);
}

/** Overlaps, stuck movers and time per tick in whole AI battles. */
function battles(minutes: number): void {
  for (const mapId of ['random', 'deu', 'world']) {
    for (const spacing of [false, true]) {
      const config: MatchConfig = {
        matchId: 'SPACING', matchSeed: 7, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId,
        players: ['usa', 'russia', 'china', 'iran'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
        airlift: true, mapEvents: true, raids: true, navies: true, steadyWar: true, longGuns: true, ...(spacing ? { spacing } : {}),
      };
      const sim = new Simulation(config);
      const ais = config.players.map((p) => new AIController(sim, p.id, 'normal', new Set()));
      const stats = { pairs: 0, spots: 0, vehicles: 0, stepMs: 0, worstMs: 0 };
      while (sim.state.phase === 'running' && sim.tick < minutes * 60 * TICK_RATE_HZ) {
        const cmds = ais.flatMap((ai) => ai.update().map((c, seq) => ({ ...c, playerId: ai.playerId, tick: sim.tick + 1, seq }) as GameCommand)).sort(compareCommands);
        const t0 = performance.now();
        sim.step(cmds);
        const ms = performance.now() - t0;
        stats.stepMs += ms;
        stats.worstMs = Math.max(stats.worstMs, ms);
        if (sim.tick % 100 !== 0) continue;
        const all = vehicles(sim);
        stats.vehicles += all.length;
        stats.pairs += closePairs(all);
        stats.spots += closePairs(all, 8);
      }
      const earned = sim.state.players.reduce((n, p) => n + p.creditsHarvested, 0);
      console.log(`${mapId} ${spacing ? 'with   ' : 'without'}: ${((100 * stats.pairs) / stats.vehicles).toFixed(1)} overlapping pairs per 100 vehicles, ${((100 * stats.spots) / stats.vehicles).toFixed(1)} on one spot; ${(stats.stepMs / sim.tick).toFixed(2)} ms a tick, worst ${stats.worstMs.toFixed(0)}; earned ${earned}, ended ${sim.state.phase} at ${(sim.tick / 1200).toFixed(1)} min`);
    }
  }
}

if (process.argv.includes('--battles')) battles(12);
