/**
 * Refinery placement aid (polish loop 43). Pure TypeScript, read-only: these helpers read the
 * simulation state and never mutate it, so the HUD may call them at any time without touching the
 * lockstep. Ore positions are public (the lobby map preview draws them), so pointing at ore under
 * the shroud leaks nothing.
 *
 * - nearestOreTrip: the harvester trip from a refinery footprint to the nearest ore tile, by the same
 *   rule as Simulation.findNearestOre (BFS, 8 directions, no corner cutting, ground-passable tiles).
 * - refinerySpot: an ore-ward spot (around AIController.findSpot's refinery anchor, the shortest trip
 *   first), so a newcomer can accept a good spot with one click or tap.
 */

import { AI_PLACEMENT_RADIUS_TILES } from '@/config/ai';
import type { PlayerId, TilePos } from '@/shared/types';
import type { Simulation } from './Simulation';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainPassable, type Entity, type SimState } from './types';

const DX = [1, 0, -1, 0, 1, -1, -1, 1];
const DY = [0, 1, 0, -1, 1, 1, -1, -1];

/** Trip lengths (BFS steps from the footprint's edge) the HUD grades as short / medium. */
export const SHORT_ORE_TRIP_TILES = 4;
export const MEDIUM_ORE_TRIP_TILES = 8;

export interface OreTrip {
  /** The nearest ore tile. */
  ore: TilePos;
  /** BFS steps from the tiles around the footprint (0 = ore right beside it). */
  steps: number;
}

/**
 * The nearest ore tile to a w x h footprint at (x, y), as a harvester docked beside it would find
 * it: a multi-source BFS from the passable tiles around the footprint (the footprint itself counts
 * as built). Null when no ore is reachable within `maxSteps`.
 */
export function nearestOreTrip(st: SimState, x: number, y: number, w: number, h: number, maxSteps = 64): OreTrip | null {
  const W = st.width;
  const H = st.height;
  const inFoot = (tx: number, ty: number) => tx >= x && ty >= y && tx < x + w && ty < y + h;
  const passable = (tx: number, ty: number) =>
    tx >= 0 && ty >= 0 && tx < W && ty < H && !inFoot(tx, ty) && isTerrainPassable(st.tiles[ty * W + tx]) && st.structureGrid[ty * W + tx] === 0;
  const hasOre = (i: number) => st.tiles[i] === Terrain.Ore && st.ore[i] > 0;
  const dist = new Int16Array(W * H).fill(-1);
  const q: number[] = [];
  for (let ty = y - 1; ty <= y + h; ty++)
    for (let tx = x - 1; tx <= x + w; tx++) {
      if (inFoot(tx, ty) || !passable(tx, ty)) continue;
      const i = ty * W + tx;
      if (hasOre(i)) return { ore: { x: tx, y: ty }, steps: 0 };
      dist[i] = 0;
      q.push(i);
    }
  for (let head = 0; head < q.length; head++) {
    const cur = q[head];
    const d = dist[cur];
    if (d >= maxSteps) continue;
    const cx = cur % W;
    const cy = Math.floor(cur / W);
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k];
      const ny = cy + DY[k];
      if (!passable(nx, ny)) continue;
      const ni = ny * W + nx;
      if (dist[ni] !== -1) continue;
      if (DX[k] !== 0 && DY[k] !== 0 && (!passable(nx, cy) || !passable(cx, ny))) continue;
      dist[ni] = d + 1;
      if (hasOre(ni)) return { ore: { x: nx, y: ny }, steps: d + 1 };
      q.push(ni);
    }
  }
  return null;
}

/** The player's Construction Yard (the first live, complete one in entity order), or null. */
function yardOf(sim: Simulation, playerId: PlayerId): Entity | null {
  const p = sim.findPlayer(playerId);
  if (!p) return null;
  for (const e of sim.state.entities) {
    if (e.kind !== 'structure' || e.ownerId !== playerId || e.hp <= 0 || !e.complete) continue;
    if (p.techTree.structures[e.typeId]?.role === 'construction') return e;
  }
  return null;
}

/** Nearest ore tile to (x, y) by straight-line distance within `radius` (AIController.nearestOre). */
function nearestOreAround(st: SimState, x: number, y: number, radius: number): TilePos | null {
  let best: TilePos | null = null;
  let bestD = Infinity;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height || st.ore[ty * st.width + tx] === 0) continue;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = { x: tx, y: ty };
      }
    }
  return best;
}

/**
 * A good spot for a refinery of type `typeId`: of the valid spots nearest the point halfway between
 * the Construction Yard and its nearest ore (the AI's anchor), the one with the shortest harvester
 * trip, then one with a clear 1-tile lane around it and none of the player's own units on it. `unitBlocks` filters which non-own units
 * block (the HUD passes only the visible ones). Null without a yard, ore or a valid spot.
 */
export function refinerySpot(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  unitBlocks?: (unit: Readonly<Entity>) => boolean,
): TilePos | null {
  const st = sim.state;
  const def = sim.findPlayer(playerId)?.techTree.structures[typeId];
  const yard = yardOf(sim, playerId);
  if (!def || !yard) return null;
  const { w, h } = def.footprint;
  const R = AI_PLACEMENT_RADIUS_TILES;
  const yx = Math.floor(yard.x / S) + Math.floor(yard.tileW / 2);
  const yy = Math.floor(yard.y / S) + Math.floor(yard.tileH / 2);
  const ore = nearestOreAround(st, yx, yy, R + 6);
  if (!ore) return null;
  const ax = Math.floor((yx + ore.x) / 2);
  const ay = Math.floor((yy + ore.y) / 2);
  const candidates: { x: number; y: number; d: number }[] = [];
  for (let dy = -R; dy <= R; dy++)
    for (let dx = -R; dx <= R; dx++) {
      const x = yx + dx;
      const y = yy + dy;
      if (x < 1 || y < 1 || x + w >= st.width || y + h >= st.height) continue;
      const cx = x + (w >> 1) - ax;
      const cy = y + (h >> 1) - ay;
      candidates.push({ x, y, d: cx * cx + cy * cy });
    }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  const occupied = new Set<number>();
  for (const u of st.entities)
    if (u.kind === 'unit' && u.ownerId === playerId && u.hp > 0 && u.layer !== 'air' && u.transportId === null)
      occupied.add(Math.floor(u.y / S) * st.width + Math.floor(u.x / S));
  const clear = (x: number, y: number) => {
    for (let ty = y - 1; ty <= y + h; ty++)
      for (let tx = x - 1; tx <= x + w; tx++) {
        if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height) return false;
        if (st.structureGrid[ty * st.width + tx] !== 0) return false;
        if (ty >= y && ty < y + h && tx >= x && tx < x + w && occupied.has(ty * st.width + tx)) return false;
      }
    return true;
  };
  // Of the first valid spots nearest the anchor, the shortest harvester trip wins (the halfway point
  // alone can miss a closer bank of the same field); then a clear lane; then anchor order.
  let best: { x: number; y: number; key: number } | null = null;
  let seen = 0;
  for (const c of candidates) {
    if (!sim.canPlaceStructure(playerId, typeId, c, unitBlocks)) continue;
    const trip = nearestOreTrip(st, c.x, c.y, w, h, 32);
    const key = (trip ? trip.steps : 99) * 2 + (clear(c.x, c.y) ? 0 : 1);
    if (!best || key < best.key) best = { x: c.x, y: c.y, key };
    if (++seen >= REFINERY_SPOT_CANDIDATES) break;
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** Valid spots (nearest the ore-ward anchor first) refinerySpot compares by harvester trip. */
const REFINERY_SPOT_CANDIDATES = 48;
