/**
 * Tech building and chase rules (polish loop 1):
 * - an engineer can never capture a border checkpoint (territory tech building), even with an ATTACK
 *   order on it; it still captures other tech buildings;
 * - captured tech buildings are not build-proximity anchors (placement and build zone agree with
 *   territory);
 * - a unit ordered onto an unreachable target re-paths on the chase interval, not every tick, and
 *   an auto-acquired unreachable target is dropped.
 * - SIM_VERSION 61 (polish loop 52): an ATTACK on a target the unit can never walk to is not taken, and
 *   an ordered target that became unreachable is let go once its path is walked (it froze the unit).
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { CHASE_REPATH_TICKS } from '../constants';
import { isTerrainPassable, type Entity } from '../types';
import { SUBTILES_PER_TILE } from '@/config/units';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: techRules: ${msg}`);
  process.exit(1);
}

function make(mapId: string): { sim: Simulation; step: (cmds?: Record<string, unknown>[]) => void; ents: Entity[] } {
  const config: MatchConfig = {
    matchId: 'TECH',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId,
    players: [
      { id: 'A', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'B', name: 'B', slot: 1, countryId: 'china' },
    ],
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  return { sim, step, ents: sim.state.entities as Entity[] };
}

function checkCheckpointNotCapturable(): void {
  const { sim, step, ents } = make('random');
  const cp = ents.find((e) => e.typeId === 'border_checkpoint');
  if (!cp) fail('no border checkpoint on the map');
  if (sim.isEngineerCapturable(cp)) fail('a border checkpoint reports engineer-capturable');
  cp.ownerId = 'B';
  const eng = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  if (!eng) fail('no rifleman for A');
  eng.typeId = 'engineer';
  if (!sim.getUnitDef(eng)?.canCapture) fail('engineer cannot capture');
  eng.x = eng.prevX = cp.x - S + HALF;
  eng.y = eng.prevY = cp.y + S + HALF;
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [eng.id], targetId: cp.id }]);
  for (let i = 0; i < 10; i++) step();
  if (cp.ownerId !== 'B') fail(`an engineer captured a border checkpoint (owner ${cp.ownerId})`);
  if (eng.order === 'capture' || eng.hp <= 0) fail('the engineer took a capture order on a checkpoint');

  // Other tech buildings are still captured by engineers.
  const derrick = ents.find((e) => e.typeId === 'oil_derrick' && e.ownerId !== 'A');
  if (!derrick || !sim.isEngineerCapturable(derrick)) fail('an oil derrick is not engineer-capturable');
  eng.x = eng.prevX = derrick.x - S + HALF;
  eng.y = eng.prevY = derrick.y + HALF;
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [eng.id], targetId: derrick.id }]);
  for (let i = 0; i < 10; i++) step();
  if (derrick.ownerId !== 'A') fail('an engineer no longer captures an oil derrick');
}

function checkTechNotAnchor(): void {
  const { sim, ents } = make('random');
  const A = sim.findPlayer('A')!;
  const ders = ents.filter((e) => e.typeId === 'oil_derrick');
  const far = ders.sort((a, b) => (b.x / S - A.spawn.x) ** 2 + (b.y / S - A.spawn.y) ** 2 - ((a.x / S - A.spawn.x) ** 2 + (a.y / S - A.spawn.y) ** 2))[0];
  if (!far) fail('no oil derrick on the map');
  const dx = Math.floor(far.x / S);
  const dy = Math.floor(far.y / S);
  far.ownerId = 'A';
  const terr = sim.getTerritory().owners;
  const zone = sim.getBuildZone('A');
  for (let oy = -4; oy <= 4; oy++) {
    for (let ox = -4; ox <= 4; ox++) {
      const x = dx + ox;
      const y = dy + oy;
      if (x < 0 || y < 0 || x >= sim.state.width || y >= sim.state.height) continue;
      const i = y * sim.state.width + x;
      if (terr[i] !== 0) continue;
      if (sim.canPlaceStructure('A', 'power_plant', { x, y })) fail(`a captured derrick anchors placement at ${x},${y}`);
      if (zone[i]) fail(`a captured derrick paints the build zone at ${x},${y}`);
    }
  }
}

function checkUnreachableChase(): void {
  const { sim, step, ents } = make('gbr');
  const W = sim.state.width;
  const H = sim.state.height;
  const tiles = sim.state.tiles;
  // Deepest water tile (largest all-impassable square around it).
  let best = -1;
  let bestR = 0;
  for (let i = 0; i < tiles.length; i++) {
    const x = i % W;
    const y = Math.floor(i / W);
    let r = 0;
    outer: for (r = 0; r < 20; r++) {
      for (let oy = -r; oy <= r; oy++) {
        for (let ox = -r; ox <= r; ox++) {
          const xx = x + ox;
          const yy = y + oy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H || isTerrainPassable(tiles[yy * W + xx])) break outer;
        }
      }
    }
    if (r > bestR) {
      bestR = r;
      best = i;
    }
  }
  if (bestR < 8) fail(`gbr has no deep water (radius ${bestR})`);
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  const enemy = ents.find((e) => e.ownerId === 'B' && e.typeId === 'rifleman');
  if (!rifle || !enemy) fail('no riflemen');
  enemy.x = enemy.prevX = (best % W) * S + HALF;
  enemy.y = enemy.prevY = Math.floor(best / W) * S + HALF;
  const pf = (sim as unknown as { pathfinder: { findPath: (...a: unknown[]) => unknown } }).pathfinder;
  const orig = pf.findPath.bind(pf);
  let calls = 0;
  pf.findPath = (...a: unknown[]) => {
    calls++;
    return orig(...a);
  };
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [rifle.id], targetId: enemy.id }]);
  if (rifle.targetId === enemy.id) fail(`an ATTACK on an unreachable target was taken (${rifle.order})`);
  // An ordered target that is (or became) unreachable: the partial path is walked, then it is let go,
  // and the chase never re-paths every tick meanwhile.
  rifle.order = 'attack';
  rifle.targetId = enemy.id;
  rifle.autoTarget = false;
  calls = 0;
  for (let i = 0; i < 500; i++) step();
  if (rifle.order === 'attack' && rifle.targetId === enemy.id) fail('an ordered unreachable target was kept for good');
  if (calls > 500 / CHASE_REPATH_TICKS + 4) fail(`unreachable chase ran findPath ${calls} times in 500 ticks`);
  rifle.order = 'attack';
  rifle.targetId = enemy.id;

  // An auto-acquired unreachable target is dropped once the partial path is walked.
  rifle.autoTarget = true;
  for (let i = 0; i < CHASE_REPATH_TICKS + 2; i++) step();
  if (rifle.order === 'attack' && rifle.targetId === enemy.id && rifle.path.length === 0) fail('auto-acquired unreachable target was kept');
}

export function checkTechRules(): void {
  const t = Date.now();
  checkCheckpointNotCapturable();
  checkTechNotAnchor();
  checkUnreachableChase();
  console.log(`techRules: checkpoints not engineer-capturable, tech buildings not placement anchors, unreachable chase throttled (${Date.now() - t} ms)`);
}
