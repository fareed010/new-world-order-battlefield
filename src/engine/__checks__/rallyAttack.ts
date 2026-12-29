/**
 * Polish loop 52 (SIM_VERSION 61), run by test:determinism:
 * - an ATTACK on a target a unit can never reach (light tanks on the coast, a hover transport 8+ tiles
 *   offshore) leaves those units on their current order; they froze at the shore with the order and
 *   ignored an enemy rifleman shooting them;
 * - units produced to a rally point stop on separate tiles (all five riflemen stood on one subtile and
 *   drew as a single sprite).
 * Polish loop 53 (SIM_VERSION 62): an ATTACK on a target across the shore but within weapon range of
 * the attacker's own region is taken (a light tank 10 tiles inland drives to the coast and shoots a
 * boat 2 tiles out; a destroyer 15 tiles out sails in and shells a rifleman 3 tiles inland). SIM 61
 * dropped both because the target's own tile was not walkable.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainPassable, type Entity, type PlayerState } from '../types';
import { spotted } from './spotted';

const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: rallyAttack: ${msg}`);
  process.exit(1);
}

type SimPriv = {
  groundComp: Int32Array;
  waterComp: Int32Array;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  footprintError: (p: PlayerState, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
};

function checkUnreachableAttack(): void {
  const cfg: MatchConfig = {
    matchId: 'SHIPATTACK',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'gbr',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  };
  const sim = new Simulation(cfg);
  const priv = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const gc = priv.groundComp;
  const home = gc[a.spawn.y * W + a.spawn.x];
  let ship = -1;
  let coast = -1;
  for (let i = 0; i < W * H && ship < 0; i++) {
    if (st.tiles[i] !== Terrain.Water) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    let minLand = 99;
    let bestCoast = -1;
    let bestD = 1e9;
    for (let dy = -12; dy <= 12; dy++)
      for (let dx = -12; dx <= 12; dx++) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = yy * W + xx;
        if (!isTerrainPassable(st.tiles[j])) continue;
        const d = Math.max(Math.abs(dx), Math.abs(dy));
        if (d < minLand) minLand = d;
        if (gc[j] === home && d < bestD) {
          bestD = d;
          bestCoast = j;
        }
      }
    if (minLand >= 8 && minLand <= 10 && bestCoast >= 0) {
      ship = i;
      coast = bestCoast;
    }
  }
  if (ship < 0) fail('setup: no offshore water tile near A');
  const place = (u: Entity, i: number, dx = 0) => {
    u.x = u.prevX = (i % W) * S + HALF + dx * S;
    u.y = u.prevY = Math.floor(i / W) * S + HALF;
  };
  for (const e of st.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const yardA = st.entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
  const tanks = [0, 1, 2].map(() => priv.spawnUnitNear(a, a.techTree.units.light_tank, yardA));
  for (const t of tanks) place(t, coast);
  const boat = priv.spawnUnitNear(b, b.techTree.units.hover_transport, yardA);
  place(boat, ship);
  if (sim.canEngage(tanks[0], boat)) fail('setup: the tanks can reach the offshore boat');
  let seq = 0;
  const cmd = (pid: string, c: object) => ({ ...c, seq: seq++, playerId: pid, tick: sim.tick + 1 }) as GameCommand;
  sim.step([cmd('a', { type: 'ATTACK', unitIds: tanks.map((t) => t.id), targetId: spotted(sim, 'a', boat.id) })]);
  for (let k = 0; k < 200; k++) sim.step([]);
  if (tanks.some((t) => t.targetId === boat.id)) fail(`a tank took an ATTACK order on an unreachable boat (${tanks.map((t) => `${t.order}->${t.targetId}`).join(', ')})`);
  const rf = priv.spawnUnitNear(b, b.techTree.units.rifleman, yardA);
  place(rf, coast, 2);
  sim.step([cmd('b', { type: 'ATTACK', unitIds: [rf.id], targetId: spotted(sim, 'b', tanks[0].id) })]);
  for (let k = 0; k < 600; k++) sim.step([]);
  if (rf.hp > 0 && !tanks.some((t) => t.lastFireTick >= 0)) fail(`the tanks never answered a rifleman shooting them (rifleman ${rf.hp}/${rf.maxHp})`);
}

function checkRallySpread(): void {
  const sim = new Simulation({
    matchId: 'RALLY',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  } as MatchConfig);
  const priv = sim as unknown as SimPriv;
  const st = sim.state;
  const a = sim.getPlayer('a');
  const yard = st.entities.find((e) => e.ownerId === 'a' && e.typeId === 'construction_yard')!;
  const def = a.techTree.structures.barracks;
  const x0 = Math.floor(yard.x / S);
  const y0 = Math.floor(yard.y / S);
  let bar: Entity | null = null;
  for (let r = 2; r < 8 && !bar; r++)
    for (let dy = -r; dy <= r && !bar; dy++)
      for (let dx = -r; dx <= r && !bar; dx++)
        if (priv.footprintError(a, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null) bar = priv.placeStructure(a, def, x0 + dx, y0 + dy, true);
  if (!bar) fail('setup: no room for a barracks');
  a.credits = 100_000;
  const rally = { x: Math.floor(bar.x / S) + 6, y: Math.floor(bar.y / S) + 6 };
  let seq = 0;
  const cmd = (c: object) => ({ ...c, seq: seq++, playerId: 'a', tick: sim.tick + 1 }) as GameCommand;
  sim.step([cmd({ type: 'SET_RALLY', structureIds: [bar.id], target: rally })]);
  sim.step([cmd({ type: 'BUILD_UNIT', producerId: bar.id, unitTypeId: 'rifleman', count: 5 })]);
  for (let k = 0; k < 2000; k++) sim.step([]);
  const made = st.entities.filter((e) => e.ownerId === 'a' && e.typeId === 'rifleman' && e.id > bar.id && e.hp > 0);
  if (made.length !== 5) fail(`setup: ${made.length} riflemen produced, not 5`);
  const tiles = new Set(made.map((u) => `${Math.floor(u.x / S)},${Math.floor(u.y / S)}`));
  if (tiles.size !== made.length) fail(`rallied riflemen share tiles: ${made.map((u) => `${u.x},${u.y} ${u.order}`).join(' | ')}`);
  const far = made.filter((u) => Math.max(Math.abs(Math.floor(u.x / S) - rally.x), Math.abs(Math.floor(u.y / S) - rally.y)) > 2);
  if (far.length) fail(`rallied riflemen stopped far from the rally: ${far.map((u) => `${u.x},${u.y}`).join(' | ')}`);
}

function shoreSim(id: string): Simulation {
  return new Simulation({
    matchId: id,
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'gbr',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: 'russia' },
    ],
  } as MatchConfig);
}

/** A light tank 10 tiles inland, ordered onto a hover transport 2 tiles offshore, drives to the coast and fires. */
function checkShoreTankAttack(): void {
  const sim = shoreSim('SHORETANK');
  const priv = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const gc = priv.groundComp;
  const home = gc[a.spawn.y * W + a.spawn.x];
  let ship = -1;
  let inland = -1;
  for (let i = 0; i < W * H && ship < 0; i++) {
    if (st.tiles[i] !== Terrain.Water) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const cx = x + dx;
      const cy = y + dy;
      const kx = x + dx * 5;
      const ky = y + dy * 5;
      if (kx < 0 || ky < 0 || kx >= W || ky >= H || cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
      if (gc[cy * W + cx] !== home || gc[ky * W + kx] !== home) continue;
      ship = i;
      inland = ky * W + kx;
      break;
    }
  }
  if (ship < 0) fail('setup: no coast near A');
  for (const e of st.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const yardA = st.entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
  const tank = priv.spawnUnitNear(a, a.techTree.units.light_tank, yardA);
  tank.x = tank.prevX = (inland % W) * S + HALF;
  tank.y = tank.prevY = Math.floor(inland / W) * S + HALF;
  const boat = priv.spawnUnitNear(b, b.techTree.units.hover_transport, yardA);
  boat.x = boat.prevX = (ship % W) * S + HALF;
  boat.y = boat.prevY = Math.floor(ship / W) * S + HALF;
  if (!sim.canEngage(tank, boat)) fail('a tank inland cannot engage a boat 2 tiles off its coast');
  sim.step([{ type: 'ATTACK', unitIds: [tank.id], targetId: spotted(sim, 'a', boat.id), seq: 0, playerId: 'a', tick: sim.tick + 1 } as GameCommand]);
  if (tank.order !== 'attack' || tank.targetId !== boat.id) fail(`the tank dropped an ATTACK on a boat in range of the shore (${tank.order} ${tank.targetId})`);
  for (let k = 0; k < 400; k++) sim.step([]);
  if (tank.lastFireTick < 0 || boat.hp >= boat.maxHp) fail(`the tank never fired on the boat from the shore (${tank.order}, boat ${boat.hp}/${boat.maxHp})`);
}

/** A destroyer 15 tiles out, ordered onto a rifleman 3 tiles inland, sails in and shells it. */
function checkShipShellsShore(): void {
  const sim = shoreSim('SHIPSHELL');
  const priv = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const wc = priv.waterComp;
  let land = -1;
  let far = -1;
  for (let i = 0; i < W * H && land < 0; i++) {
    if (!isTerrainPassable(st.tiles[i]) || st.structureGrid[i]) continue;
    const x = i % W;
    const y = Math.floor(i / W);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const fx = x + dx * 15;
      const fy = y + dy * 15;
      if (fx < 0 || fy < 0 || fx >= W || fy >= H) continue;
      if (st.tiles[(y + dy * 2) * W + x + dx * 2] === Terrain.Water) continue;
      const n1 = (y + dy * 3) * W + x + dx * 3;
      if (wc[n1] < 0 || wc[n1] !== wc[fy * W + fx]) continue;
      land = i;
      far = fy * W + fx;
      break;
    }
  }
  if (land < 0) fail('setup: no shore tile with open water 15 tiles out');
  for (const e of st.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  const yardA = st.entities.find((e) => e.ownerId === 'a' && e.kind === 'structure')!;
  const ship = priv.spawnUnitNear(a, a.techTree.units.destroyer, yardA);
  ship.x = ship.prevX = (far % W) * S + HALF;
  ship.y = ship.prevY = Math.floor(far / W) * S + HALF;
  ship.naval = true;
  const tgt = priv.spawnUnitNear(b, b.techTree.units.rifleman, yardA);
  tgt.x = tgt.prevX = (land % W) * S + HALF;
  tgt.y = tgt.prevY = Math.floor(land / W) * S + HALF;
  if (!sim.canEngage(ship, tgt)) fail('a destroyer cannot engage a rifleman 3 tiles inland');
  sim.step([{ type: 'ATTACK', unitIds: [ship.id], targetId: spotted(sim, 'a', tgt.id), seq: 0, playerId: 'a', tick: sim.tick + 1 } as GameCommand]);
  if (ship.order !== 'attack') fail(`the destroyer dropped an ATTACK on a coastal target (${ship.order})`);
  for (let k = 0; k < 600; k++) sim.step([]);
  if (tgt.hp >= tgt.maxHp) fail(`the destroyer never shelled the coastal rifleman (${ship.order}, ${tgt.hp}/${tgt.maxHp})`);
}

export function checkRallyAttack(): void {
  checkUnreachableAttack();
  checkShoreTankAttack();
  checkShipShellsShore();
  checkRallySpread();
  console.log('rallyAttack: an ATTACK skips units that cannot reach a firing spot (they answer fire) and takes shore-range targets; rallied units stop on separate tiles');
}
