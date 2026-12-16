/**
 * A* budget (polish loop 41, SIM_VERSION 51): a big group order no longer runs every unit's search in
 * one tick. A 200-tank MOVE across RUS and a 200-tank chase of a moving tank stay within
 * PATH_SEARCHES_PER_TICK deferrable searches per tick (plus the few non-deferred ones), every tank
 * still gets its path within a second or so, and the chase still closes in on the target.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { PATH_SEARCHES_PER_TICK } from '../constants';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: pathBudget: ${msg}`);
  process.exit(1);
}

type Priv = {
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  pathfinder: { findPath: (...a: unknown[]) => number[] };
};

export function checkPathBudget(): void {
  const cfg = {
    matchId: 'PATHB',
    matchSeed: 5,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'rus',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  } as MatchConfig;
  const sim = new Simulation(cfg);
  const priv = sim as unknown as Priv;
  const A = sim.getPlayer('a')!;
  const B = sim.getPlayer('b')!;
  const yard = sim.state.entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
  const tanks: Entity[] = [];
  for (let k = 0; k < 200; k++) tanks.push(priv.spawnUnitNear(A, A.techTree.units['light_tank'], yard));
  const ids = tanks.map((t) => t.id);
  let searches = 0;
  const orig = priv.pathfinder.findPath.bind(priv.pathfinder);
  priv.pathfinder.findPath = (...a: unknown[]) => {
    searches++;
    return orig(...a);
  };
  let seq = 0;
  let worst = 0;
  const step = (cmds: Record<string, unknown>[] = [], who = 'a') => {
    searches = 0;
    sim.step(cmds.map((c) => ({ playerId: who, seq: seq++, tick: sim.tick + 1, ...c }) as unknown as GameCommand));
    worst = Math.max(worst, searches);
  };
  const limit = PATH_SEARCHES_PER_TICK + 4;
  for (let i = 0; i < 5; i++) step();
  worst = 0;
  step([{ type: 'MOVE', unitIds: ids, target: B.spawn }]);
  let allPathed = -1;
  for (let i = 0; i < 60; i++) {
    step();
    if (allPathed < 0 && tanks.every((t) => !t.needsPath)) allPathed = i + 1;
  }
  if (worst > limit) fail(`a 200-tank MOVE ran ${worst} searches in one tick (limit ${limit})`);
  const pathCap = Math.ceil(200 / PATH_SEARCHES_PER_TICK) + 4;
  if (allPathed < 0 || allPathed > pathCap) fail(`a 200-tank MOVE took ${allPathed} ticks to path every tank (want <= ${pathCap})`);
  if (tanks.some((t) => t.order !== 'move' || t.path.length === 0)) fail('a tank of the MOVE is not walking a path');
  const moveWorst = worst;

  // Chase: ATTACK a far tank that keeps driving away.
  const byard = sim.state.entities.find((e) => e.ownerId === 'b' && e.kind === 'structure')!;
  const foe = priv.spawnUnitNear(B, B.techTree.units['light_tank'], byard);
  foe.hp = foe.maxHp = 1e9;
  step([{ type: 'MOVE', unitIds: ids, target: A.spawn }]);
  for (let i = 0; i < 40; i++) step();
  step([{ type: 'MOVE', unitIds: [foe.id], target: { x: B.spawn.x, y: Math.max(2, B.spawn.y - 40) } }], 'b');
  const meanDist = () => tanks.reduce((s, t) => s + Math.hypot(t.x - foe.x, t.y - foe.y) / S, 0) / tanks.length;
  const d0 = meanDist();
  worst = 0;
  step([{ type: 'ATTACK', unitIds: ids, targetId: foe.id }]);
  for (let i = 0; i < 120; i++) step();
  if (worst > limit) fail(`a 200-tank chase ran ${worst} searches in one tick (limit ${limit})`);
  const d1 = meanDist();
  if (!(d1 < d0 - 4)) fail(`the chase did not close in (mean distance ${d0.toFixed(1)} -> ${d1.toFixed(1)} tiles)`);
  if (tanks.some((t) => t.order !== 'attack' || t.targetId !== foe.id)) fail('a chasing tank dropped its ordered target');
  console.log(
    `pathBudget: 200-tank MOVE <= ${moveWorst} searches/tick, all pathed in ${allPathed} ticks; chase <= ${worst} searches/tick, closed ${d0.toFixed(0)} -> ${d1.toFixed(0)} tiles`,
  );
}
