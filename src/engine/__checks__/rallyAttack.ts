/**
 * Polish loop 52 (SIM_VERSION 61), run by test:determinism:
 * - an ATTACK on a target a unit can never reach (light tanks on the coast, a hover transport 8+ tiles
 *   offshore) leaves those units on their current order; they froze at the shore with the order and
 *   ignored an enemy rifleman shooting them;
 * - units produced to a rally point stop on separate tiles (all five riflemen stood on one subtile and
 *   drew as a single sprite).
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainPassable, type Entity, type PlayerState } from '../types';

const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: rallyAttack: ${msg}`);
  process.exit(1);
}

type SimPriv = {
  groundComp: Int32Array;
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
  sim.step([cmd('a', { type: 'ATTACK', unitIds: tanks.map((t) => t.id), targetId: boat.id })]);
  for (let k = 0; k < 200; k++) sim.step([]);
  if (tanks.some((t) => t.targetId === boat.id)) fail(`a tank took an ATTACK order on an unreachable boat (${tanks.map((t) => `${t.order}->${t.targetId}`).join(', ')})`);
  const rf = priv.spawnUnitNear(b, b.techTree.units.rifleman, yardA);
  place(rf, coast, 2);
  sim.step([cmd('b', { type: 'ATTACK', unitIds: [rf.id], targetId: tanks[0].id })]);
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

export function checkRallyAttack(): void {
  checkUnreachableAttack();
  checkRallySpread();
  console.log('rallyAttack: an ATTACK skips units that cannot reach the target (they answer fire); rallied units stop on separate tiles');
}
