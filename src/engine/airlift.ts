/**
 * The Airlift (SIM_VERSION 83; SUPPORT_POWERS.airlift, only with MatchConfig.airlift): one own land unit goes
 * from the nation's own land to the front by air. This module holds the rules of who may fly and where to, for
 * the simulation, the AI and the client's aim alike. It only reads the simulation: integers, id order, no RNG.
 */

import { AIRLIFT } from '@/config/supportPowers';
import type { PlayerId, TilePos } from '@/shared/types';
import type { Simulation } from './Simulation';
import { SUBTILES_PER_TILE as S, isTerrainPassable, type Entity, type PlayerState } from './types';

const tileOf = (e: Readonly<Entity>): TilePos => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) });
const apart = (a: TilePos, b: TilePos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const indexOf = (sim: Simulation, t: TilePos): number => t.y * sim.state.width + t.x;

/** It stands on land of its own nation. */
export function onOwnLand(sim: Simulation, p: PlayerState, e: Readonly<Entity>): boolean {
  return sim.getTerritory().owners[indexOf(sim, tileOf(e))] === p.index + 1;
}

/** An armed land unit standing on its nation's own land, whole, and out of the fight for a while. */
function mayFly(sim: Simulation, p: PlayerState, e: Entity): boolean {
  if (e.kind !== 'unit' || e.ownerId !== p.id || e.hp <= 0 || e.transportId !== null || e.layer === 'air' || e.naval) return false;
  if (!sim.getUnitDef(e)?.weapon) return false;
  if (sim.state.tick - e.lastHitTick < AIRLIFT.quietTicks) return false;
  return onOwnLand(sim, p, e);
}

/** Unit `e` may fly to `to`. */
export function canFly(sim: Simulation, e: Entity, to: TilePos): boolean {
  const p = sim.findPlayer(e.ownerId);
  return !!p && mayFly(sim, p, e) && apart(tileOf(e), to) >= AIRLIFT.minTiles;
}

/**
 * The unit that flies to `to`: the one seat `seatId` drives when it may fly, else the dearest unit nobody drives
 * (ties: lowest id). Units already near `to`, or the only ones who could not walk there either, stay.
 */
export function airliftUnit(sim: Simulation, nationId: PlayerId, seatId: PlayerId, to: TilePos): Entity | null {
  const p = sim.findPlayer(nationId);
  if (!p) return null;
  const { entities, seats } = sim.state;
  const land = sim.groundRegionAt(to.x, to.y);
  const known = (e: Entity) => sim.groundRegionAt(tileOf(e).x, tileOf(e).y) === land;
  // Only to land the nation already stands on: a drop on an islet could never leave it.
  if (land < 0 || !entities.some((e) => e.ownerId === nationId && e.hp > 0 && e.layer !== 'air' && !e.naval && known(e))) return null;
  let best: Entity | null = null;
  let bestCost = -1;
  for (const e of entities) {
    if (e.ownerId !== nationId || !canFly(sim, e, to)) continue;
    if (e.drive) {
      if (seats[e.drive.seatIndex]?.id === seatId) return e;
      continue;
    }
    const cost = sim.getUnitDef(e)!.cost;
    if (cost > bestCost) [best, bestCost] = [e, cost];
  }
  return best;
}

/** Why nobody may land on tile `to`, or null: explored open ground, off hostile land, no hostile unit in view near it. */
export function landingRefusal(sim: Simulation, nationId: PlayerId, to: TilePos): string | null {
  const { width, height, tiles, structureGrid, entities, players } = sim.state;
  if (to.x < 0 || to.y < 0 || to.x >= width || to.y >= height) return 'Drop zone must be on the map';
  const i = indexOf(sim, to);
  const vis = sim.getVisibility(nationId);
  if (vis[i] === 0) return 'Drop zone must be explored';
  if (!isTerrainPassable(tiles[i]) || structureGrid[i] !== 0) return 'Drop zone must be open ground';
  const owner = sim.getTerritory().owners[i];
  if (owner > 0 && sim.isHostile(nationId, players[owner - 1].id)) return 'Drop zone must be outside enemy borders';
  for (const e of entities) {
    if (e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null || apart(tileOf(e), to) > AIRLIFT.clearTiles) continue;
    if (vis[indexOf(sim, tileOf(e))] === 2 && sim.isHostile(nationId, e.ownerId)) return 'Drop zone is too close to the enemy';
  }
  return null;
}

/** Why seat `seatId` cannot airlift to `to` right now, or null when it can. */
export function airliftRefusal(sim: Simulation, nationId: PlayerId, seatId: PlayerId, to: TilePos): string | null {
  const p = sim.findPlayer(nationId);
  if (!p || !sim.isPowerReady(nationId, AIRLIFT.id)) return 'The Airlift is not ready';
  if (p.credits < AIRLIFT.cost) return `The Airlift costs ${AIRLIFT.cost} credits`;
  const why = landingRefusal(sim, nationId, to);
  if (why) return why;
  if (!airliftUnit(sim, nationId, seatId, to)) return `Nobody can fly there: it takes an armed land unit on your own land, ${AIRLIFT.minTiles} tiles away and not under fire`;
  return null;
}

/** The landing tile nearest `near` (rings, scan order) that nobody stands on, or null. */
export function landingSpot(sim: Simulation, nationId: PlayerId, near: TilePos): TilePos | null {
  const land = sim.groundRegionAt(near.x, near.y);
  const taken = new Set<number>();
  for (const e of sim.state.entities) if (e.kind === 'unit' && e.hp > 0 && e.transportId === null) taken.add(indexOf(sim, tileOf(e)));
  for (let r = 0; r <= AIRLIFT.searchTiles; r++)
    for (let y = near.y - r; y <= near.y + r; y++)
      for (let x = near.x - r; x <= near.x + r; x++) {
        const t = { x, y };
        if (apart(t, near) !== r || (land >= 0 && sim.groundRegionAt(x, y) !== land)) continue;
        if (!taken.has(indexOf(sim, t)) && landingRefusal(sim, nationId, t) === null) return t;
      }
  return null;
}

/**
 * Where the nation's front is: its land unit off its own land that fired or was hit last (within a minute; ties:
 * lowest id), else the border checkpoint it holds farthest from home, else null.
 */
export function frontOf(sim: Simulation, nationId: PlayerId): TilePos | null {
  const p = sim.findPlayer(nationId);
  if (!p) return null;
  let fighter: Entity | null = null;
  let post: Entity | null = null;
  let last = Math.max(0, sim.tick - AIRLIFT.frontTicks);
  for (const e of sim.state.entities) {
    if (e.ownerId !== nationId || e.hp <= 0 || e.transportId !== null) continue;
    if (e.kind === 'structure') {
      if (sim.isTerritoryPost(e) && (!post || apart(tileOf(e), p.spawn) > apart(tileOf(post), p.spawn))) post = e;
    } else if (e.layer !== 'air' && !e.naval && !onOwnLand(sim, p, e)) {
      const at = Math.max(e.lastHitTick, e.lastFireTick);
      if (at > last) [fighter, last] = [e, at];
    }
  }
  const at = fighter ?? post;
  return at && tileOf(at);
}
