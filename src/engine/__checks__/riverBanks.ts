/**
 * River banks (polish loop 25, SIM_VERSION 34), run by test:determinism:
 * - a group MOVE next to a 1-wide river (one ground component through a distant ford) gives no unit a
 *   formation slot on the far bank (those units walked round through the ford);
 * - a full harvester returning with a refinery just across such a river and one on its own bank
 *   picks the one nearer on foot, not the one nearer in a straight line.
 */

import type { GameCommand, MatchConfig, TilePos } from '@/shared/types';
import { Simulation } from '../Simulation';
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

export function checkRiverBanks(): void {
  const out = [checkFormation('gbr'), checkFormation('chn'), checkRefinery('rus'), checkRefinery('deu')];
  console.log(`riverBanks: ${out.join(', ')} ok`);
}
