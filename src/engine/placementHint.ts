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
 * - structureSpot (playtest 9): the same one-click start for every other structure: a valid spot by
 *   the yard with a clear lane around it, defences toward the enemy, superweapon / support buildings
 *   toward the back of the base (a War Factory took 7 refused clicks: ore, water, sand, too far).
 * - nearestValidSpot (playtest 9): the placement ghost snaps to the nearest valid spot within a tile
 *   or two of the pointer, so a click just off the buildable ground still builds.
 */

import { AI_PLACEMENT_RADIUS_TILES } from '@/config/ai';
import type { PlayerId, TilePos } from '@/shared/types';
import type { Simulation } from './Simulation';
import { SUBTILES_PER_TILE as S, Terrain, isTerrainBuildable, isTerrainPassable, type Entity, type SimState } from './types';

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
export function nearestOreTrip(st: SimState, x: number, y: number, w: number, h: number, maxSteps = 64, skip?: Uint8Array | null): OreTrip | null {
  const W = st.width;
  const H = st.height;
  const inFoot = (tx: number, ty: number) => tx >= x && ty >= y && tx < x + w && ty < y + h;
  const passable = (tx: number, ty: number) =>
    tx >= 0 && ty >= 0 && tx < W && ty < H && !inFoot(tx, ty) && isTerrainPassable(st.tiles[ty * W + tx]) && st.structureGrid[ty * W + tx] === 0;
  const hasOre = (i: number) => st.tiles[i] === Terrain.Ore && st.ore[i] > 0 && !skip?.[i];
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
function nearestOreAround(
  st: SimState,
  x: number,
  y: number,
  radius: number,
  skip?: Uint8Array | null,
  lane?: ((tx: number, ty: number) => number) | null,
): TilePos | null {
  let best: TilePos | null = null;
  let bestD = Infinity;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height || st.ore[ty * st.width + tx] === 0 || skip?.[ty * st.width + tx]) continue;
      // With a lane: distance plus the tiles toward the enemy (a field on the attack route loses to
      // a slightly farther one beside or behind the base).
      const d = lane ? (Math.sqrt(dx * dx + dy * dy) + lane(tx, ty)) ** 2 : dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = { x: tx, y: ty };
      }
    }
  return best;
}

/**
 * Ore tiles within `radius` tiles (Euclidean) of the centre of any live own refinery: the fields the
 * player already mines (polish loop 52: an expand refinery went beside the field running dry).
 */
function minedOre(sim: Simulation, playerId: PlayerId, radius: number): Uint8Array {
  const st = sim.state;
  const p = sim.findPlayer(playerId);
  const mask = new Uint8Array(st.width * st.height);
  if (!p) return mask;
  for (const e of st.entities) {
    if (e.kind !== 'structure' || e.ownerId !== playerId || e.hp <= 0 || p.techTree.structures[e.typeId]?.role !== 'refinery') continue;
    const cx = Math.floor(e.x / S) + Math.floor(e.tileW / 2);
    const cy = Math.floor(e.y / S) + Math.floor(e.tileH / 2);
    for (let y = Math.max(0, cy - radius); y <= Math.min(st.height - 1, cy + radius); y++)
      for (let x = Math.max(0, cx - radius); x <= Math.min(st.width - 1, cx + radius); x++)
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= radius * radius) mask[y * st.width + x] = 1;
  }
  return mask;
}

/** refinerySpot options. */
export interface RefinerySpotOpts {
  /**
   * Polish loop 52, the expand order: ore within this many tiles of an own refinery does not count,
   * and a spot must have a harvester trip to the fresh ore; null when no fresh field is in build range
   * (never a spot by the field already mined).
   */
  freshFrom?: number;
  /**
   * Playtest 11: the nearest enemy base. Fields and spots toward it (the attack route) cost more, and
   * a spot still far out toward it comes back `contested` (an expansion there died at once, twice).
   */
  enemy?: TilePos | null;
  /** Only whether there is a spot at all: the first one found will do. */
  any?: boolean;
}

/** Tiles toward the enemy past the yard at which a refinery spot counts as contested. */
export const CONTESTED_LANE_TILES = 8;

/**
 * A good spot for a refinery of type `typeId`: of the valid spots nearest the point halfway between
 * the Construction Yard and its nearest ore (the AI's anchor), the one with the shortest harvester
 * trip, then one with a clear 1-tile lane around it and none of the player's own units on it. `unitBlocks` filters which non-own units
 * block (the HUD passes only the visible ones). Null without a yard, ore or a valid spot.
 * See RefinerySpotOpts for the expand order (freshFrom) and the enemy lean.
 */
export function refinerySpot(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  unitBlocks?: (unit: Readonly<Entity>) => boolean,
  opts: RefinerySpotOpts = {},
): (TilePos & { contested: boolean }) | null {
  const st = sim.state;
  const def = sim.findPlayer(playerId)?.techTree.structures[typeId];
  const yard = yardOf(sim, playerId);
  if (!def || !yard) return null;
  const skip = opts.freshFrom !== undefined ? minedOre(sim, playerId, opts.freshFrom) : null;
  const centre = (e: Entity) => ({ x: Math.floor(e.x / S) + Math.floor(e.tileW / 2), y: Math.floor(e.y / S) + Math.floor(e.tileH / 2) });
  const y0 = centre(yard);
  // Tiles toward the enemy past the yard (0 beside or behind the base).
  let lane: ((tx: number, ty: number) => number) | null = null;
  if (opts.enemy) {
    const ex = opts.enemy.x - y0.x;
    const ey = opts.enemy.y - y0.y;
    const len = Math.sqrt(ex * ex + ey * ey);
    if (len > 0) lane = (tx, ty) => Math.max(0, ((tx - y0.x) * ex + (ty - y0.y) * ey) / len);
  }
  const done = (spot: TilePos | null) => {
    if (!spot) return null;
    const contested = !!lane && lane(spot.x + (def.footprint.w >> 1), spot.y + (def.footprint.h >> 1)) >= CONTESTED_LANE_TILES;
    return { x: spot.x, y: spot.y, contested };
  };
  const atYard = refinerySpotAround(sim, playerId, typeId, def.footprint, y0.x, y0.y, !!opts.any, unitBlocks, skip, lane);
  if (atYard) return done(atYard);
  // Playtest 9 re-run: once the ore by the yard ran out, the Field orders "Expand: build a second
  // Refinery near fresh ore" BUILD found no spot (no ore within reach of the yard) and armed a ghost
  // the player could not see. Try the player's other structures, nearest ore first: the build zone
  // reaches past the yard, so the base edge by a fresh field still takes a refinery.
  const R = AI_PLACEMENT_RADIUS_TILES;
  const anchors: { x: number; y: number; d: number }[] = [];
  for (const e of st.entities) {
    if (e === yard || e.kind !== 'structure' || e.ownerId !== playerId || e.hp <= 0 || !e.complete) continue;
    const c = centre(e);
    const ore = nearestOreAround(st, c.x, c.y, R + 6, skip, lane);
    if (ore) anchors.push({ x: c.x, y: c.y, d: (Math.sqrt((ore.x - c.x) ** 2 + (ore.y - c.y) ** 2) + (lane ? lane(ore.x, ore.y) : 0)) ** 2 });
  }
  anchors.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  for (const a of anchors.slice(0, REFINERY_FALLBACK_ANCHORS)) {
    const spot = refinerySpotAround(sim, playerId, typeId, def.footprint, a.x, a.y, !!opts.any, unitBlocks, skip, lane);
    if (spot) return done(spot);
  }
  return null;
}

/** Other structures refinerySpot tries (nearest ore first) when the yard has no ore within reach. */
const REFINERY_FALLBACK_ANCHORS = 6;

/** refinerySpot's search around one structure centred on (yx, yy); `any` = the first that will do. */
function refinerySpotAround(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  footprint: { w: number; h: number },
  yx: number,
  yy: number,
  any: boolean,
  unitBlocks?: (unit: Readonly<Entity>) => boolean,
  skip?: Uint8Array | null,
  lane?: ((tx: number, ty: number) => number) | null,
): TilePos | null {
  const st = sim.state;
  const { w, h } = footprint;
  const R = AI_PLACEMENT_RADIUS_TILES;
  const ore = nearestOreAround(st, yx, yy, R + 6, skip, lane);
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
    if (!sim.canPlaceStructureIgnoringFunds(playerId, typeId, c, unitBlocks)) continue;
    const trip = nearestOreTrip(st, c.x, c.y, w, h, 32, skip);
    // A tile toward the enemy costs as much as one more step of harvester trip.
    const key = (trip ? trip.steps : 99) * 2 + (clear(c.x, c.y) ? 0 : 1) + (lane ? 2 * lane(c.x + (w >> 1), c.y + (h >> 1)) : 0);
    if ((trip || !skip) && (!best || key < best.key)) best = { x: c.x, y: c.y, key };
    if ((any && best) || ++seen >= REFINERY_SPOT_CANDIDATES) break;
  }
  return best ? { x: best.x, y: best.y } : null;
}

/** Valid spots (nearest the ore-ward anchor first) refinerySpot compares by harvester trip. */
const REFINERY_SPOT_CANDIDATES = 48;

/** Where structureSpot leans its anchor: toward the enemy (defences), away from it (the back), or the yard. */
export type SpotLean = 'toward' | 'away' | 'none';

/**
 * A valid spot for a structure of type `typeId` near the player's Construction Yard (null without a
 * yard or a valid spot). The anchor is the yard, leaned `lean` along the line to `enemy` (an enemy
 * base tile); of the valid spots nearest it, one with a clear 1-tile lane around it wins, so the
 * suggestion never walls in the base. `unitBlocks` as in refinerySpot.
 */
export function structureSpot(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  opts: { enemy?: TilePos | null; lean?: SpotLean; unitBlocks?: (unit: Readonly<Entity>) => boolean } = {},
): TilePos | null {
  const st = sim.state;
  const def = sim.findPlayer(playerId)?.techTree.structures[typeId];
  const yard = yardOf(sim, playerId);
  if (!def || !yard) return null;
  const { w, h } = def.footprint;
  const R = AI_PLACEMENT_RADIUS_TILES;
  const yx = Math.floor(yard.x / S) + Math.floor(yard.tileW / 2);
  const yy = Math.floor(yard.y / S) + Math.floor(yard.tileH / 2);
  let ax = yx;
  let ay = yy;
  const lean = opts.lean ?? 'none';
  if (opts.enemy && lean !== 'none') {
    const dx = opts.enemy.x - yx;
    const dy = opts.enemy.y - yy;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) {
      const k = (lean === 'toward' ? 7 : -6) / len;
      ax = Math.round(yx + dx * k);
      ay = Math.round(yy + dy * k);
    }
  }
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
  // Playtest 11: a Gun Turret went onto the ore the harvester mined, and a Radar Dome onto the
  // barracks' rally flag. A clear spot keeps a lane around it, no ore under or beside it, and no
  // own rally point under it.
  // Playtest 12: a War Factory's outline sat on the starting riflemen. Own units would be nudged
  // away, but a spot under them reads as blocked, so a clear spot has none on it either.
  const rallies = new Set<number>();
  const occupied = new Set<number>();
  for (const e of st.entities) {
    if (e.kind === 'structure' && e.ownerId === playerId && e.hp > 0 && e.rallyPoint) rallies.add(e.rallyPoint.y * st.width + e.rallyPoint.x);
    if (e.kind === 'unit' && e.ownerId === playerId && e.hp > 0 && e.layer !== 'air' && e.transportId === null)
      occupied.add(Math.floor(e.y / S) * st.width + Math.floor(e.x / S));
  }
  const clear = (x: number, y: number) => {
    for (let ty = y - 1; ty <= y + h; ty++)
      for (let tx = x - 1; tx <= x + w; tx++) {
        if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height) return false;
        const i = ty * st.width + tx;
        if (st.structureGrid[i] !== 0 || st.ore[i] > 0) return false;
        const inside = tx >= x && ty >= y && tx < x + w && ty < y + h;
        if (inside && (rallies.has(i) || occupied.has(i))) return false;
      }
    return true;
  };
  const onOre = (x: number, y: number) => {
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) if (st.ore[ty * st.width + tx] > 0) return true;
    return false;
  };
  // Playtest 13 (phone): the yard's tower crane rises over the rows just behind (north of) it, and the
  // first Power Plant's outline sat there, the crane drawn through it. Such a spot is a last resort
  // among the clear ones.
  const yardX = Math.floor(yard.x / S);
  const yardY = Math.floor(yard.y / S);
  const underCrane = (x: number, y: number) =>
    x <= yardX + yard.tileW && x + w > yardX && y <= yardY - 1 && y + h > yardY - YARD_CRANE_ROWS;
  let craneClear: TilePos | null = null;
  let offOre: TilePos | null = null;
  let fallback: TilePos | null = null;
  let seen = 0;
  for (const c of candidates) {
    if (!sim.canPlaceStructureIgnoringFunds(playerId, typeId, c, opts.unitBlocks)) continue;
    if (clear(c.x, c.y)) {
      if (!underCrane(c.x, c.y)) return { x: c.x, y: c.y };
      craneClear ??= { x: c.x, y: c.y };
    } else {
      if (!onOre(c.x, c.y)) offOre ??= { x: c.x, y: c.y };
      fallback ??= { x: c.x, y: c.y };
    }
    if (++seen >= STRUCTURE_SPOT_CANDIDATES) break;
  }
  return craneClear ?? offOre ?? fallback;
}

/** Rows behind (north of) the Construction Yard its sprite's tower crane draws over (structureSpot avoids them). */
export const YARD_CRANE_ROWS = 3;

/** Valid but lane-blocking spots structureSpot looks past for one with a clear lane. */
const STRUCTURE_SPOT_CANDIDATES = 64;

/**
 * The valid spot for `typeId` nearest `pos` (its top-left tile) within `radius` tiles (Chebyshev),
 * nearest first (then row, column); `pos` itself when valid. Null when none is valid.
 */
export function nearestValidSpot(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  pos: TilePos,
  radius: number,
  unitBlocks?: (unit: Readonly<Entity>) => boolean,
): TilePos | null {
  let best: { x: number; y: number; d: number } | null = null;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const d = dx * dx + dy * dy;
      if (best && d >= best.d) continue;
      const c = { x: pos.x + dx, y: pos.y + dy };
      if (sim.canPlaceStructureIgnoringFunds(playerId, typeId, c, unitBlocks)) best = { ...c, d };
    }
  return best ? { x: best.x, y: best.y } : null;
}

/**
 * Playtest 10: Field orders' DEPLOY MCV on the spare MCV parked inside the base failed with 'No room
 * to deploy here', and once deployed in the base it added nothing when the ore there ran out. Open
 * ground for a w x h Construction Yard within `radius` tiles of `from` (the MCV): every footprint tile
 * buildable, no structure on it or on the 1-tile lane around it, no other ground unit on it. Of the
 * nearest such spots, the one beside fresh ore (a field no own refinery already mines) wins, then the
 * shortest harvester trip, then the shortest drive. The spot is on the MCV's own bank and seals no pocket
 * (polish loop 53). Null when none. Read-only, like the rest of this file.
 */
export function mcvDeploySpot(
  sim: Simulation,
  playerId: PlayerId,
  typeId: string,
  from: TilePos,
  mcvId: number,
  radius = 18,
): (TilePos & { fresh: boolean }) | null {
  const st = sim.state;
  const def = sim.findPlayer(playerId)?.techTree.structures[typeId];
  if (!def) return null;
  const { w, h } = def.footprint;
  const W = st.width;
  const units = new Set<number>();
  const refineries: TilePos[] = [];
  const p = sim.findPlayer(playerId)!;
  for (const e of st.entities) {
    if (e.hp <= 0) continue;
    if (e.kind === 'unit' && e.id !== mcvId && e.layer !== 'air' && e.transportId === null) units.add(Math.floor(e.y / S) * W + Math.floor(e.x / S));
    if (e.kind === 'structure' && e.ownerId === playerId && p.techTree.structures[e.typeId]?.role === 'refinery')
      refineries.push({ x: Math.floor(e.x / S) + (e.tileW >> 1), y: Math.floor(e.y / S) + (e.tileH >> 1) });
  }
  const open = (x: number, y: number) => {
    if (x < 1 || y < 1 || x + w >= st.width || y + h >= st.height) return false;
    for (let ty = y - 1; ty <= y + h; ty++)
      for (let tx = x - 1; tx <= x + w; tx++) {
        const i = ty * W + tx;
        if (st.structureGrid[i] !== 0) return false;
        const inside = tx >= x && tx < x + w && ty >= y && ty < y + h;
        if (inside && (!isTerrainBuildable(st.tiles[i]) || units.has(i))) return false;
      }
    return true;
  };
  // Polish loop 53: only spots the MCV can drive to (its MOVE goal, the footprint centre, on its own
  // bank of any river or strait) and that findDeployableMcv would accept (no sealed pocket).
  const reachable = (x: number, y: number) => sim.sameGroundRegion(from, { x: x + ((w - 1) >> 1), y: y + ((h - 1) >> 1) });
  const candidates: { x: number; y: number; d: number }[] = [];
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const x = from.x + dx - (w >> 1);
      const y = from.y + dy - (h >> 1);
      candidates.push({ x, y, d: dx * dx + dy * dy });
    }
  candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  let best: { x: number; y: number; key: number; fresh: boolean } | null = null;
  let seen = 0;
  for (const c of candidates) {
    if (!open(c.x, c.y) || !reachable(c.x, c.y)) continue;
    const trip = nearestOreTrip(st, c.x, c.y, w, h, 16);
    const fresh = !!trip && refineries.every((r) => (r.x - trip.ore.x) ** 2 + (r.y - trip.ore.y) ** 2 > 10 * 10);
    const key = (fresh ? 0 : 20) + (trip ? trip.steps : 40) + Math.sqrt(c.d) / 3;
    if ((!best || key < best.key) && !sim.wouldSealPocket(playerId, c.x, c.y, w, h)) best = { x: c.x, y: c.y, key, fresh };
    if (++seen >= MCV_SPOT_CANDIDATES) break;
  }
  // `fresh`: the spot is by ore no own refinery mines yet (playtest 11: the caller said 'by fresh ore'
  // for the open-ground fallback too).
  return best ? { x: best.x, y: best.y, fresh: best.fresh } : null;
}

/** Open spots (nearest the MCV first) mcvDeploySpot compares by ore. */
const MCV_SPOT_CANDIDATES = 160;
