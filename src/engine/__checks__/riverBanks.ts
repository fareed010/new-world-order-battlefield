/**
 * River banks (polish loop 25, SIM_VERSION 34), run by test:determinism:
 * - a group MOVE next to a 1-wide river (one ground component through a distant ford) gives no unit a
 *   formation slot on the far bank (those units walked round through the ford);
 * - a full harvester returning with a refinery just across such a river and one on its own bank
 *   picks the one nearer on foot, not the one nearer in a straight line.
 * Polish loop 26 (SIM_VERSION 35), at a 1-wide river tile whose banks meet only at a distant ford:
 * - a group MOVE aimed at the river tile itself keeps every slot on the group's own (east) bank
 *   (the anchor came from scan order, i.e. always the west bank);
 * - a rifleman on the east bank boarding a hovercraft in the river boards within a few seconds,
 *   never walking round to the west bank;
 * - UNLOAD of four riders there lands them all on one bank (they alternated between the banks).
 * Polish loop 66: a ship from a coastal Naval Yard on DEU spawns in the yard's own water body, never in
 * a 1-tile river pocket a ford cuts off from the sea (it could never move again), and sails on a MOVE.
 */

import type { GameCommand, MatchConfig, TilePos } from '@/shared/types';
import { Simulation } from '../Simulation';
import { computeComponents } from '../pathfinding';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainBuildable, isTerrainPassable, type Entity, type PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: riverBanks: ${msg}`);
  process.exit(1);
}

type SimPriv = {
  groundComp: Int32Array;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: { x: number; y: number; tileW: number; tileH: number }) => Entity;
};

function make(mapId: string): Simulation {
  const config: MatchConfig = {
    matchId: 'RIVER',
    matchSeed: 1,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId,
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  return new Simulation(config);
}

/** 4-dir walking distance over passable terrain from `start` (-1: unreached). */
function walk(sim: Simulation, start: number): Int32Array {
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const d = new Int32Array(W * H).fill(-1);
  const q = [start];
  d[start] = 0;
  for (let h = 0; h < q.length; h++) {
    const c = q[h];
    const cx = c % W;
    const cy = (c - cx) / W;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const ni = ny * W + nx;
      if (d[ni] >= 0 || !isTerrainPassable(st.tiles[ni])) continue;
      d[ni] = d[c] + 1;
      q.push(ni);
    }
  }
  return d;
}

function checkFormation(mapId: string): string {
  const sim = make(mapId);
  const sp = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  let target: TilePos | null = null;
  for (let y = 3; y < st.height - 3 && !target; y++)
    for (let x = 3; x < W - 3 && !target; x++) {
      const i = y * W + x;
      if (st.tiles[i] !== Terrain.River || st.tiles[i - 1] !== Terrain.Grass || st.tiles[i + 1] !== Terrain.Grass) continue;
      if (st.structureGrid[i - 1] || st.structureGrid[i + 1] || sp.groundComp[i - 1] !== sp.groundComp[i + 1]) continue;
      if (walk(sim, i - 1)[i + 1] > 30) target = { x: x - 1, y };
    }
  if (!target) fail(`${mapId}: no 1-wide river with a distant ford`);
  const p = sim.getPlayer('n-0');
  const tankId = p.techTree.unitIds.find((id) => {
    const u = p.techTree.units[id];
    return u.category === 'vehicle' && !!u.weapon && u.movement !== 'naval';
  });
  if (!tankId) fail('no ground vehicle');
  for (let k = 0; k < 12; k++) sp.spawnUnitNear(p, p.techTree.units[tankId], { x: target.x * S, y: target.y * S, tileW: 1, tileH: 1 });
  const units = st.entities.filter((e) => e.ownerId === 'n-0' && e.kind === 'unit' && e.hp > 0 && e.layer !== 'air' && !e.naval);
  const near = walk(sim, target.y * W + target.x);
  const spots: number[] = [];
  for (let i = 0; i < W * st.height && spots.length < units.length; i++) if (near[i] >= 3 && near[i] <= 12) spots.push(i);
  if (spots.length < units.length) fail('no room to line up');
  units.forEach((u, k) => {
    u.x = u.prevX = (spots[k] % W) * S + (S >> 1);
    u.y = u.prevY = Math.floor(spots[k] / W) * S + (S >> 1);
    u.order = 'idle';
    u.path = [];
  });
  const cmd = { type: 'MOVE', playerId: 'n-0', seq: 0, tick: sim.tick + 1, unitIds: units.map((u) => u.id), target } as GameCommand;
  sim.step([cmd]);
  const across = units.filter((u) => u.moveTarget && near[u.moveTarget.y * W + u.moveTarget.x] > 10);
  if (across.length) fail(`${mapId}: ${across.length} of ${units.length} formation slots across the river (${JSON.stringify(across.map((u) => u.moveTarget))})`);
  return `${mapId} ${units.length} units on the near bank`;
}

function checkRefinery(mapId: string): string {
  const sim = make(mapId);
  const sp = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const p = sim.getPlayer('n-0');
  const ref = p.techTree.structures.refinery;
  if (!ref) fail('no refinery blueprint');
  const fw = ref.footprint.w;
  const fh = ref.footprint.h;
  const fits = (x: number, y: number) => {
    for (let ty = y - 1; ty <= y + fh; ty++)
      for (let tx = x - 1; tx <= x + fw; tx++) {
        if (tx < 0 || ty < 0 || tx >= W || ty >= H) return false;
        const i = ty * W + tx;
        const inner = tx >= x && tx < x + fw && ty >= y && ty < y + fh;
        if (st.structureGrid[i]) return false;
        if (inner ? !isTerrainBuildable(st.tiles[i]) : !isTerrainPassable(st.tiles[i])) return false;
      }
    return true;
  };
  for (let y = 6; y < H - 6; y++)
    for (let x = 6; x < W - 12; x++) {
      const i = y * W + x;
      if (st.tiles[i] !== Terrain.River || st.tiles[i - 1] !== Terrain.Grass) continue;
      let r = x;
      while (r < W && st.tiles[y * W + r] === Terrain.River) r++;
      if (r - x > 2 || st.tiles[y * W + r] !== Terrain.Grass || sp.groundComp[i - 1] !== sp.groundComp[y * W + r]) continue;
      const d = walk(sim, i - 1);
      if (d[y * W + r] < 40) continue;
      const far = { x: r + 1, y: y - 1 };
      if (!fits(far.x, far.y)) continue;
      let nearSite: TilePos | null = null;
      for (let k = 5; k < 14 && !nearSite; k++)
        for (const [nx, ny] of [[x - 1 - fw - k, y - 1], [x - 2, y + k], [x - 2, y - k - fh]]) {
          const ring = (ny - 1) * W + nx;
          if (fits(nx, ny) && d[ring] >= 0 && d[ring] < 25) {
            nearSite = { x: nx, y: ny };
            break;
          }
        }
      if (!nearSite) continue;
      const rf = sp.placeStructure(p, ref, far.x, far.y, true);
      const rn = sp.placeStructure(p, ref, nearSite.x, nearSite.y, true);
      const hv = st.entities.filter((e) => e.ownerId === 'n-0' && e.typeId === 'harvester');
      const h = hv[hv.length - 1];
      for (const o of hv) if (o !== h) o.hp = 0;
      h.x = h.prevX = (x - 1) * S + (S >> 1);
      h.y = h.prevY = y * S + (S >> 1);
      h.cargo = h.cargoCapacity;
      h.order = 'harvest';
      h.harvestState = 'return';
      h.path = [];
      sim.step([]);
      if (h.targetId === rf.id) fail(`${mapId}: the harvester crossed the river to the far refinery (walk ${d[(far.y - 1) * W + far.x]} vs ${d[(nearSite.y - 1) * W + nearSite.x]})`);
      if (h.targetId !== rn.id) fail(`${mapId}: the harvester chose no refinery (${h.targetId})`);
      return `${mapId} harvester keeps to its bank`;
    }
  fail(`${mapId}: no river refinery scenario`);
}

/** A vertical 1-wide river tile whose banks are > 20 steps apart on foot, with land x+1..x+5 east. */
function riverScene(sim: Simulation): { x: number; y: number; walkWest: Int32Array } | null {
  const st = sim.state;
  const W = st.width;
  const sp = sim as unknown as SimPriv;
  const land = (i: number) => isTerrainPassable(st.tiles[i]) && !st.structureGrid[i];
  for (let y = 6; y < st.height - 6; y++)
    for (let x = 6; x < W - 8; x++) {
      const i = y * W + x;
      if (st.tiles[i] !== Terrain.River || st.tiles[i - W] !== Terrain.River || st.tiles[i + W] !== Terrain.River) continue;
      if (!land(i - 1) || ![1, 2, 3, 4, 5].every((k) => land(i + k)) || sp.groundComp[i - 1] !== sp.groundComp[i + 1]) continue;
      const walkWest = walk(sim, i - 1);
      if (walkWest[i + 1] > 20) return { x, y, walkWest };
    }
  return null;
}

function bank(sc: { x: number; y: number; walkWest: Int32Array }, sim: Simulation, tx: number, ty: number): 'W' | 'E' {
  return sc.walkWest[ty * sim.state.width + tx] <= 12 ? 'W' : 'E';
}

function checkRiverOrders(mapId: string): string {
  const out: string[] = [];
  // MOVE aimed at the river tile from the east bank.
  {
    const sim = make(mapId);
    const sp = sim as unknown as SimPriv;
    const sc = riverScene(sim);
    if (!sc) fail(`${mapId}: no 1-wide river with a distant ford and land to the east`);
    const p = sim.getPlayer('n-0');
    const tankId = p.techTree.unitIds.find((id) => {
      const u = p.techTree.units[id];
      return u.category === 'vehicle' && !!u.weapon && u.movement !== 'naval';
    })!;
    const units = [3, 4, 5].map((k) => {
      const u = sp.spawnUnitNear(p, p.techTree.units[tankId], { x: sc.x * S, y: sc.y * S, tileW: 1, tileH: 1 });
      u.x = u.prevX = (sc.x + k) * S + (S >> 1);
      u.y = u.prevY = sc.y * S + (S >> 1);
      u.order = 'idle';
      u.path = [];
      return u;
    });
    sim.step([{ type: 'MOVE', playerId: 'n-0', seq: 0, tick: sim.tick + 1, unitIds: units.map((u) => u.id), target: { x: sc.x, y: sc.y } } as GameCommand]);
    const west = units.filter((u) => !u.moveTarget || bank(sc, sim, u.moveTarget.x, u.moveTarget.y) === 'W');
    if (west.length) fail(`${mapId}: MOVE onto the river sent ${west.length} of 3 east-bank tanks to the west bank (${JSON.stringify(units.map((u) => u.moveTarget))})`);
    out.push('move');
  }
  // LOAD into a hovercraft in the river from the east bank.
  {
    const sim = make(mapId);
    const sp = sim as unknown as SimPriv;
    const sc = riverScene(sim)!;
    const p = sim.getPlayer('n-0');
    const tr = sp.spawnUnitNear(p, p.techTree.units.hover_transport, { x: sc.x * S, y: sc.y * S, tileW: 1, tileH: 1 });
    tr.x = tr.prevX = sc.x * S + (S >> 1);
    tr.y = tr.prevY = sc.y * S + (S >> 1);
    tr.order = 'idle';
    tr.path = [];
    const u = sp.spawnUnitNear(p, p.techTree.units.rifleman, { x: sc.x * S, y: sc.y * S, tileW: 1, tileH: 1 });
    u.x = u.prevX = (sc.x + 5) * S + (S >> 1);
    u.y = u.prevY = sc.y * S + (S >> 1);
    u.order = 'idle';
    u.path = [];
    sim.step([{ type: 'LOAD', playerId: 'n-0', seq: 1, tick: sim.tick + 1, transportId: tr.id, unitIds: [u.id] } as GameCommand]);
    let t = 0;
    for (; t < 200 && u.transportId === null; t++) {
      sim.step([]);
      if (u.transportId === null && bank(sc, sim, Math.floor(u.x / S), Math.floor(u.y / S)) === 'W') fail(`${mapId}: the boarder walked round to the west bank`);
    }
    if (u.transportId !== tr.id) fail(`${mapId}: the rifleman had not boarded after 200 ticks`);
    out.push(`board in ${t} ticks`);
  }
  // UNLOAD four riders there.
  {
    const sim = make(mapId);
    const sp = sim as unknown as SimPriv;
    const sc = riverScene(sim)!;
    const p = sim.getPlayer('n-0');
    const tr = sp.spawnUnitNear(p, p.techTree.units.hover_transport, { x: sc.x * S, y: sc.y * S, tileW: 1, tileH: 1 });
    tr.x = tr.prevX = sc.x * S + (S >> 1);
    tr.y = tr.prevY = sc.y * S + (S >> 1);
    tr.order = 'idle';
    tr.path = [];
    const riders = [0, 1, 2, 3].map(() => {
      const r = sp.spawnUnitNear(p, p.techTree.units.rifleman, { x: sc.x * S, y: sc.y * S, tileW: 1, tileH: 1 });
      r.transportId = tr.id;
      r.x = r.prevX = tr.x;
      r.y = r.prevY = tr.y;
      r.order = 'idle';
      return r;
    });
    sim.step([{ type: 'UNLOAD', playerId: 'n-0', seq: 2, tick: sim.tick + 1, transportIds: [tr.id] } as GameCommand]);
    if (riders.some((r) => r.transportId !== null)) fail(`${mapId}: not every rider unloaded`);
    const banks = riders.map((r) => bank(sc, sim, Math.floor(r.x / S), Math.floor(r.y / S))).join('');
    if (new Set(banks).size !== 1) fail(`${mapId}: UNLOAD split the riders across the river (${banks})`);
    out.push(`unload ${banks}`);
  }
  return `${mapId} river orders (${out.join(', ')})`;
}

/**
 * Polish loop 38 (SIM_VERSION 47): a 1-wide river along the west edge of a new 2x2 footprint, every
 * near-bank ring-1 tile taken by an idle unit, and a unit with an ATTACK order on the footprint: the
 * push-out keeps it on its own bank (it was placed on the far bank, cut off for good without a ford).
 */
function checkPushOut(): string {
  const sim = make('random');
  const sp = sim as unknown as SimPriv;
  const st = sim.state;
  const W = st.width;
  const pa = sim.getPlayer('n-0');
  const yard = st.entities.find((e) => e.kind === 'structure' && e.ownerId === 'n-0')!;
  const enemy = st.entities.find((e) => e.kind === 'structure' && e.ownerId === 'n-1')!;
  const def = pa.techTree.structures.power_plant;
  const fx = Math.floor(yard.x / S) + yard.tileW + 3;
  const fy = Math.floor(yard.y / S);
  const rx = fx - 1;
  for (let y = 0; y < st.height; y++)
    for (let x = Math.max(0, fx - 6); x < Math.min(W, fx + 10); x++) {
      const i = y * W + x;
      if (st.structureGrid[i] === 0) st.tiles[i] = x === rx ? Terrain.River : Terrain.Grass;
    }
  sp.groundComp = computeComponents(W, st.height, (i) => isTerrainPassable(st.tiles[i]));
  const inf = pa.techTree.units[pa.techTree.unitIds.find((id) => pa.techTree.units[id].category === 'infantry' && pa.techTree.units[id].weapon)!];
  const put = (x: number, y: number) => {
    const u = sp.spawnUnitNear(pa, inf, yard);
    u.x = u.prevX = x * S + (S >> 1);
    u.y = u.prevY = y * S + (S >> 1);
    return u;
  };
  for (let y = fy - 1; y <= fy + def.footprint.h; y++)
    for (let x = fx - 1; x <= fx + def.footprint.w; x++) {
      const ring = x === fx - 1 || x === fx + def.footprint.w || y === fy - 1 || y === fy + def.footprint.h;
      if (ring && x !== rx) put(x, y);
    }
  const atk = put(fx, fy);
  atk.order = 'attack';
  atk.targetId = enemy.id;
  const home = sp.groundComp[fy * W + fx];
  sp.placeStructure(pa, def, fx, fy, true);
  const at = Math.floor(atk.y / S) * W + Math.floor(atk.x / S);
  if (sp.groundComp[at] !== home) fail(`push-out put the attacker across the river (${at % W},${Math.floor(at / W)})`);
  return 'push-out stays on its bank';
}

/** Polish loop 66: the naval3 scenario on DEU (yard at (29,33), power plant at (33,31)). */
export function checkNavalExit(): string {
  const sim = make('deu');
  const st = sim.state;
  const W = st.width;
  const sp = sim as unknown as SimPriv & { waterComp: Int32Array };
  const pa = sim.getPlayer('n-0')!;
  pa.credits = 100000;
  sp.placeStructure(pa, pa.techTree.structures['power_plant'], 33, 31, true);
  sim.step([]);
  let seq = 0;
  const cmd = (c: Record<string, unknown>) => ({ ...c, playerId: 'n-0', seq: seq++, tick: sim.tick + 1 }) as unknown as GameCommand;
  sim.step([cmd({ type: 'BUILD_STRUCTURE', structureTypeId: 'naval_yard', position: { x: 29, y: 33 } })]);
  const yard = st.entities.find((e) => e.typeId === 'naval_yard' && e.ownerId === 'n-0');
  if (!yard) fail('naval exit: the naval yard at (29,33) was not placed');
  for (let i = 0; i < 400 && !yard.complete; i++) sim.step([]);
  if (!yard.complete) fail('naval exit: the naval yard did not complete');
  sim.step([cmd({ type: 'BUILD_UNIT', producerId: yard.id, unitTypeId: 'gunboat' })]);
  let ship: Entity | undefined;
  for (let i = 0; i < 1200 && !ship; i++) {
    sim.step([]);
    ship = st.entities.find((e) => e.typeId === 'gunboat' && e.ownerId === 'n-0');
  }
  if (!ship) fail('naval exit: no gunboat was produced');
  const yardComp = sp.waterComp[33 * W + 29];
  const at = Math.floor(ship.y / S) * W + Math.floor(ship.x / S);
  if (sp.waterComp[at] !== yardComp) fail(`naval exit: gunboat spawned at (${at % W},${Math.floor(at / W)}) in water region ${sp.waterComp[at]}, yard is in ${yardComp}`);
  sim.step([cmd({ type: 'MOVE', unitIds: [ship.id], target: { x: 20, y: 33 } })]);
  for (let i = 0; i < 400; i++) sim.step([]);
  const tx = Math.floor(ship.x / S);
  const ty = Math.floor(ship.y / S);
  if (Math.abs(tx - 20) + Math.abs(ty - 33) > 3) fail(`naval exit: gunboat did not sail to (20,33), it is at (${tx},${ty})`);
  return 'naval yard exit stays in its water body';
}

export function checkRiverBanks(): void {
  const out = [checkNavalExit(), checkFormation('gbr'), checkFormation('chn'), checkRefinery('rus'), checkRefinery('deu'), checkRiverOrders('gbr'), checkRiverOrders('deu'), checkPushOut()];
  console.log(`riverBanks: ${out.join(', ')} ok`);
}
