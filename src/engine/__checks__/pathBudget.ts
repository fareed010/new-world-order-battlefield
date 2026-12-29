/**
 * A* budget (polish loop 41, SIM_VERSION 51): a big group order no longer runs every unit's search in
 * one tick. A 200-tank MOVE across RUS and a 200-tank chase of a moving tank stay within
 * PATH_SEARCHES_PER_TICK deferrable searches per tick (plus the few non-deferred ones), every tank
 * still gets its path within a second or so, and the chase still closes in on the target.
 * SIM_VERSION 113: far ways count by their length too (PATH_TILES_PER_TICK).
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { PATH_SEARCHES_PER_TICK, PATH_TILES_PER_TICK } from '../constants';
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';
import { spotted } from './spotted';

function fail(msg: string): never {
  console.error(`FAIL: pathBudget: ${msg}`);
  process.exit(1);
}

type Priv = {
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  pathfinder: { findPath: (...a: unknown[]) => number[] };
};

/** A large group told to attack somebody it cannot walk to (a ship, for buggies) looks for tiles to fire from: as dear as a way, and within the same budget. */
export function checkFarBankBudget(): void {
  const sim = new Simulation({ matchId: 'BANKB', matchSeed: 1, tickRateHz: 20, inputDelayTicks: 1, mapId: 'gbr', players: [{ id: 'a', name: 'A', slot: 0, countryId: 'usa' }, { id: 'b', name: 'B', slot: 1, countryId: 'russia' }] } as MatchConfig);
  type Bank = Priv & { walkDistances: (...a: unknown[]) => number; canWalkTo: (e: Entity, t: Entity) => boolean; canReachFiringSpot: (e: Entity, t: Entity, r: number) => boolean; passableWater: (i: number) => boolean };
  const priv = sim as unknown as Bank;
  const [A, B] = ['a', 'b'].map((id) => sim.getPlayer(id)!);
  const yard = sim.state.entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
  const def = A.techTree.units['recon_buggy'];
  const group = Array.from({ length: 150 }, () => priv.spawnUnitNear(A, def, yard));
  const ship = priv.spawnUnitNear(B, B.techTree.units['hover_transport'], yard);
  ship.hp = ship.maxHp = 1e9;
  const W = sim.state.width;
  const put = (i: number) => {
    ship.x = ship.prevX = (i % W) * S + S / 2;
    ship.y = ship.prevY = Math.floor(i / W) * S + S / 2;
  };
  // The nearest water, 25 tiles off or more, from whose bank it can be hit.
  const far = (i: number) => Math.hypot((i % W) - yard.x / S, Math.floor(i / W) - yard.y / S);
  const water = Array.from({ length: W * sim.state.height }, (_, i) => i).filter((i) => priv.passableWater(i) && far(i) >= 25).sort((p, q) => far(p) - far(q) || p - q);
  const berths = water.filter((i) => (put(i), !priv.canWalkTo(group[0], ship) && priv.canReachFiringSpot(group[0], ship, def.weapon!.rangeTiles)));
  if (berths.length < 40) fail('far bank: no water to lie on');
  put(berths[0]);
  let searches = 0;
  const own = priv.walkDistances.bind(sim);
  priv.walkDistances = (...a) => {
    if (a[3]) searches++;
    return own(...a);
  };
  let [worst, all] = [0, 0];
  const step = (cmds: Record<string, unknown>[] = []) => {
    searches = 0;
    sim.step(cmds.map((c, k) => ({ playerId: 'a', seq: k, tick: sim.tick + 1, ...c }) as unknown as GameCommand));
    worst = Math.max(worst, searches);
    all += searches;
  };
  step([{ type: 'ATTACK', unitIds: group.map((e) => e.id), targetId: spotted(sim, 'a', ship.id) }]);
  for (let t = 1; t <= 200; t++) {
    if (t % 40 === 0) put(berths[t / 40 * 7]);
    spotted(sim, 'a', ship.id);
    step();
  }
  if (all < 20) fail(`far bank: ${all} searches: this checks nothing`);
  if (worst > PATH_SEARCHES_PER_TICK) fail(`far bank: 150 buggies after a ship ran ${worst} searches for a tile to fire from in one tick (limit ${PATH_SEARCHES_PER_TICK})`);
  console.log(`pathBudget: 150 buggies after a ship: at most ${worst} searches for a tile to fire from in one tick, ${all} in 200`);
}

/** Far ways are paid for by their length: a fleet sent across the oceans searched 28,000 tiles in one tick (loop 276). Nobody waits long, and nobody forever. */
export function checkPathTiles(): void {
  const sim = new Simulation({ matchId: 'PATHT', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'world', navies: true, players: [{ id: 'a', name: 'A', slot: 0, countryId: 'usa' }, { id: 'b', name: 'B', slot: 1, countryId: 'russia' }] } as MatchConfig);
  type Sea = Omit<Priv, 'pathfinder'> & { pathfinder: { findPath: (...a: unknown[]) => number[]; expanded: number }; waterComp: Int32Array; walkDistances: (...a: unknown[]) => number; bfsTail: number };
  const priv = sim as unknown as Sea;
  const [A, B] = ['a', 'b'].map((id) => sim.getPlayer(id)!);
  const { width: W } = sim.state;
  const sizes = new Map<number, number>();
  for (const c of priv.waterComp) if (c >= 0) sizes.set(c, (sizes.get(c) ?? 0) + 1);
  const ocean = [...sizes].sort((p, q) => q[1] - p[1])[0][0];
  const from = (i: number, s: { x: number; y: number }) => Math.hypot((i % W) - s.x, Math.floor(i / W) - s.y);
  const water = Array.from(priv.waterComp.keys()).filter((i) => priv.waterComp[i] === ocean);
  const nearest = (s: { x: number; y: number }) => water.reduce((p, q) => (from(q, s) < from(p, s) ? q : p));
  const at = (i: number) => ({ x: (i % W) * S + S / 2, y: Math.floor(i / W) * S + S / 2 });
  const [home, away] = [nearest(A.spawn), nearest(B.spawn)];
  const fleet = Array.from({ length: 8 }, () => priv.spawnUnitNear(A, A.techTree.units['destroyer'], { ...sim.state.entities[0], kind: 'unit', ...at(home) } as Entity));
  let [tiles, longest] = [0, 0];
  const search = priv.pathfinder.findPath.bind(priv.pathfinder);
  priv.pathfinder.findPath = (...a) => {
    const way = search(...a);
    tiles += priv.pathfinder.expanded;
    longest = Math.max(longest, priv.pathfinder.expanded);
    return way;
  };
  const look = priv.walkDistances.bind(sim);
  let looks = 0;
  priv.walkDistances = (...a) => {
    if (a[3]) looks++;
    return look(...a);
  };
  let [seq, most] = [0, 0];
  const step = (c?: Record<string, unknown>) => {
    tiles = 0;
    sim.step(c ? [{ playerId: 'a', seq: seq++, tick: sim.tick + 1, ...c } as unknown as GameCommand] : []);
    most = Math.max(most, tiles);
  };
  const unitIds = fleet.map((e) => e.id);
  step({ type: 'MOVE', unitIds, target: { x: away % W, y: Math.floor(away / W) } });
  let waited = 1;
  for (; fleet.some((e) => e.needsPath) && waited < 100; waited++) step();
  if (most <= PATH_TILES_PER_TICK / 2 || fleet.some((e) => e.path.length < 40)) fail(`ways of ${fleet.map((e) => e.path.length)} tiles, ${most} searched in one tick: this checks nothing`);
  if (most >= PATH_TILES_PER_TICK + longest) fail(`8 warships sent across the oceans searched ${most} tiles in one tick (limit ${PATH_TILES_PER_TICK} and the end of one search, ${longest})`);
  if (waited > 5) fail(`8 warships sent across the oceans: the last one waited ${waited} ticks for its way`);

  // Somebody ashore over there: to look for a tile to fire from is dearer than a tick's budget. The way to it comes in the same tick.
  const ashore = priv.spawnUnitNear(B, B.techTree.units['rifleman'], sim.state.entities.find((e) => e.ownerId === 'b' && e.kind === 'structure')!);
  const shore = Array.from({ length: W * sim.state.height }, (_, i) => i).filter((i) => (sim as unknown as { passable: (i: number) => boolean }).passable(i));
  const awayAt = { x: away % W, y: Math.floor(away / W) };
  Object.assign(ashore, at(shore.reduce((p, q) => (from(q, awayAt) < from(p, awayAt) ? q : p))));
  ashore.hp = ashore.maxHp = 1e9;
  const [ship] = fleet;
  step({ type: 'STOP', unitIds });
  looks = 0;
  step({ type: 'ATTACK', unitIds: [ship.id], targetId: spotted(sim, 'a', ashore.id) });
  for (let t = 0; t < 4; t++) {
    spotted(sim, 'a', ashore.id);
    step();
  }
  if (looks === 0 || priv.bfsTail < PATH_TILES_PER_TICK) fail(`a warship after somebody ashore: ${looks} searches of ${priv.bfsTail} tiles: this checks nothing`);
  if (ship.path.length === 0) fail(`a warship after somebody ashore has no way after 5 ticks and ${looks} searches for a tile to fire from`);
  console.log(`pathBudget: 8 warships sent across the oceans: at most ${most} tiles in one tick, the last has its way after ${waited}; one after somebody ashore looks ${looks} times and sails`);
}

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
  // Across the whole of RUS every way is about 1,300 tiles: 200 of them take a second and a half since SIM_VERSION 113 (21 ticks before).
  const pathCap = 35;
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
  step([{ type: 'ATTACK', unitIds: ids, targetId: spotted(sim, 'a', foe.id) }]);
  for (let i = 0; i < 120; i++) step();
  if (worst > limit) fail(`a 200-tank chase ran ${worst} searches in one tick (limit ${limit})`);
  const d1 = meanDist();
  if (!(d1 < d0 - 4)) fail(`the chase did not close in (mean distance ${d0.toFixed(1)} -> ${d1.toFixed(1)} tiles)`);
  if (tanks.some((t) => t.order !== 'attack' || t.targetId !== foe.id)) fail('a chasing tank dropped its ordered target');
  console.log(
    `pathBudget: 200-tank MOVE <= ${moveWorst} searches/tick, all pathed in ${allPathed} ticks; chase <= ${worst} searches/tick, closed ${d0.toFixed(0)} -> ${d1.toFixed(0)} tiles`,
  );
}

/**
 * Polish loop 42 (SIM_VERSION 52): an attack-moving unit that switches to 'attack' (it fires back at
 * a shooter behind it, or its acquire scan picks a target behind it) drops its leg path and heads
 * for the target at once. Under SIM 51 it walked the old leg away from the target until its
 * chase-refresh slot came up (up to CHASE_REPATH_TICKS ticks).
 */
export function checkAttackMoveTurnsAround(): void {
  for (const mode of ['retaliate', 'acquire'] as const) {
    for (const seed of [3, 4, 5]) {
      const cfg = {
        matchId: 'AMTURN',
        matchSeed: seed,
        tickRateHz: 20,
        inputDelayTicks: 1,
        mapId: 'random',
        players: [
          { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
          { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
        ],
      } as MatchConfig;
      const sim = new Simulation(cfg);
      const priv = sim as unknown as Priv;
      for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
      sim.step([]);
      const A = sim.getPlayer('a')!;
      const B = sim.getPlayer('b')!;
      const st = sim.state;
      const W = st.width;
      // An open grass strip 40 tiles long and 3 tall.
      let sx = -1;
      let sy = -1;
      outer: for (let y = 5; y < st.height - 5; y++)
        for (let x = 5; x < W - 45; x++) {
          let ok = true;
          for (let dy = -1; dy <= 1 && ok; dy++)
            for (let dx = 0; dx < 40 && ok; dx++) ok = st.tiles[(y + dy) * W + x + dx] === Terrain.Grass && st.structureGrid[(y + dy) * W + x + dx] === 0;
          if (ok) {
            sx = x;
            sy = y;
            break outer;
          }
        }
      if (sx < 0) fail(`attack-move turn (${mode}, seed ${seed}): no open strip`);
      const yard = st.entities.find((e) => e.kind === 'structure' && e.ownerId === 'a')!;
      const put = (u: Entity, tx: number, ty: number) => {
        u.x = u.prevX = tx * S + S / 2;
        u.y = u.prevY = ty * S + S / 2;
      };
      const tank = priv.spawnUnitNear(A, A.techTree.units['light_tank'], yard);
      put(tank, sx + 14, sy);
      tank.hp = tank.maxHp = 1e6;
      const foeDef = mode === 'retaliate' ? B.techTree.units['volna_battery'] : B.techTree.units['light_tank'];
      if (!foeDef) fail(`attack-move turn (${mode}): no foe unit`);
      const foe = priv.spawnUnitNear(B, foeDef, yard);
      // Retaliate: an artillery piece 7 tiles behind (beyond the tank's acquire scan) shells it.
      // Acquire: an enemy tank kept 5.8 tiles behind (inside the scan, beyond weapon reach) until seen.
      put(foe, sx + 7, sy);
      foe.hp = foe.maxHp = 1e6;
      let seq = 0;
      const step = (c: Record<string, unknown>[] = [], who = 'a') =>
        sim.step(c.map((x) => ({ playerId: who, seq: seq++, tick: sim.tick + 1, ...x }) as unknown as GameCommand));
      step([{ type: 'MOVE', unitIds: [tank.id], target: { x: sx + 39, y: sy }, attackMove: true }]);
      step([{ type: 'STOP', unitIds: [foe.id] }], 'b');
      if (mode === 'retaliate') {
        for (let i = 0; i < 3; i++) step();
        foe.cooldown = 0;
        step([{ type: 'ATTACK', unitIds: [foe.id], targetId: spotted(sim, 'b', tank.id) }], 'b');
      }
      const dist = () => Math.hypot(tank.x - foe.x, tank.y - foe.y);
      let switched = -1;
      let prev = 0;
      for (let i = 0; i < 40; i++) {
        if (mode === 'acquire' && switched < 0) {
          foe.x = foe.prevX = tank.x - Math.floor(5.8 * S);
          foe.y = foe.prevY = tank.y;
        }
        step();
        if (switched < 0) {
          if (tank.order === 'attack' && tank.targetId === foe.id) {
            switched = sim.tick;
            prev = dist();
          }
          continue;
        }
        if (tank.order !== 'attack') break;
        const d = dist();
        if (d > prev) fail(`attack-move turn (${mode}, seed ${seed}): ${sim.tick - switched} ticks after switching to attack, the tank moved away from its target (${(prev / S).toFixed(2)} -> ${(d / S).toFixed(2)} tiles)`);
        prev = d;
      }
      if (switched < 0) fail(`attack-move turn (${mode}, seed ${seed}): the tank never switched to attack`);
    }
  }
  // SIM_VERSION 53: a tank chasing an auto target (a harvester driving east) that is shelled by
  // artillery 7 tiles west drops the harmless target for the attacker. It used to keep its old chase
  // path until its own (tick + id) repath slot, driving away from the artillery for up to 9 ticks.
  for (const seed of [3, 4]) {
    for (let k = 0; k < 10; k++) {
      const sim = new Simulation({
        matchId: 'AMSWITCH',
        matchSeed: seed,
        tickRateHz: 20,
        inputDelayTicks: 1,
        mapId: 'random',
        players: [
          { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
          { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
        ],
      } as MatchConfig);
      const priv = sim as unknown as Priv;
      for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
      sim.step([]);
      const A = sim.getPlayer('a')!;
      const B = sim.getPlayer('b')!;
      const st = sim.state;
      const W = st.width;
      let sx = -1;
      let sy = -1;
      outer: for (let y = 5; y < st.height - 5; y++)
        for (let x = 5; x < W - 45; x++) {
          let ok = true;
          for (let dy = -1; dy <= 1 && ok; dy++)
            for (let dx = 0; dx < 40 && ok; dx++) ok = st.tiles[(y + dy) * W + x + dx] === Terrain.Grass && st.structureGrid[(y + dy) * W + x + dx] === 0;
          if (ok) {
            sx = x;
            sy = y;
            break outer;
          }
        }
      if (sx < 0) fail(`auto-target switch (seed ${seed}): no open strip`);
      const yard = st.entities.find((e) => e.kind === 'structure' && e.ownerId === 'a')!;
      const put = (u: Entity, tx: number, ty: number) => {
        u.x = u.prevX = tx * S + S / 2;
        u.y = u.prevY = ty * S + S / 2;
      };
      const tank = priv.spawnUnitNear(A, A.techTree.units['light_tank'], yard);
      put(tank, sx + 14, sy);
      tank.hp = tank.maxHp = 1e6;
      const harvDef = B.techTree.units['harvester'];
      if (!harvDef) fail('auto-target switch: no harvester unit');
      const prey = priv.spawnUnitNear(B, harvDef, yard);
      put(prey, sx + 22, sy);
      prey.hp = prey.maxHp = 1e6;
      const art = priv.spawnUnitNear(B, B.techTree.units['volna_battery'], yard);
      put(art, sx + 7, sy);
      art.hp = art.maxHp = 1e6;
      let seq = 0;
      const step = (c: Record<string, unknown>[] = [], who = 'a') =>
        sim.step(c.map((x) => ({ playerId: who, seq: seq++, tick: sim.tick + 1, ...x }) as unknown as GameCommand));
      // The tank chases the harvester as an acquired (auto) target.
      tank.order = 'attack';
      tank.targetId = prey.id;
      tank.autoTarget = true;
      step([{ type: 'STOP', unitIds: [art.id] }], 'b');
      step([{ type: 'MOVE', unitIds: [prey.id], target: { x: sx + 39, y: sy } }], 'b');
      for (let i = 0; i < 6 + k; i++) step();
      art.cooldown = 0;
      step([{ type: 'ATTACK', unitIds: [art.id], targetId: spotted(sim, 'b', tank.id) }], 'b');
      let switched = -1;
      let prev = 0;
      for (let i = 0; i < 30; i++) {
        step();
        const d = Math.hypot(tank.x - art.x, tank.y - art.y);
        if (switched < 0) {
          if (tank.order === 'attack' && tank.targetId === art.id) {
            switched = sim.tick;
            prev = d;
          }
          continue;
        }
        if (tank.order !== 'attack' || tank.targetId !== art.id) break;
        if (d > prev) fail(`auto-target switch (seed ${seed}, fire offset ${k}): ${sim.tick - switched} ticks after switching to its attacker, the tank moved away from it (${(prev / S).toFixed(2)} -> ${(d / S).toFixed(2)} tiles)`);
        prev = d;
      }
      if (switched < 0) fail(`auto-target switch (seed ${seed}, fire offset ${k}): the tank never switched to its attacker`);
    }
  }
  console.log('pathBudget: an attack-moving tank that switches to attack (fired on, or acquiring behind it), or drops a harmless auto target for its attacker, never moves away from its target');
}
