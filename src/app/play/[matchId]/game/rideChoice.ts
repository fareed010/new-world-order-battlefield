/** Which unit to ride: the best one near a place, the one in trouble, and the choice after a loss. Pure TypeScript. */

import { SUBTILES_PER_TILE, type Entity, type Simulation } from '@/engine';
import type { EntityId } from '@/shared/types';

/** What a unit's kind counts for against its distance (tiles) when choosing one to ride: a soldier walks. */
const RIDE_HANDICAP: Readonly<Record<string, number>> = { vehicle: 0, aircraft: 6, naval: 8, infantry: 14 };
/** Subtiles per tick from which a unit is quick enough to be fun, and the tiles each one missing costs. */
const RIDE_SPEED = { good: 26, perSubtile: 0.4 } as const;

/** A unit counts as under fire for this long after a hit. */
const UNDER_FIRE_S = 4;
/** Tiles of distance a unit at full strength is worth against one about to die, when both are under fire. */
const NEED_TILES = 40;

export interface RideOption {
  id: EntityId;
  typeId: string;
  name: string;
  why: string;
  /** Hull left, 0..1, and tiles away. */
  hull: number;
  tiles: number;
}

const distance = (e: Entity, x: number, y: number) => Math.hypot(e.x / SUBTILES_PER_TILE - x, e.y / SUBTILES_PER_TILE - y);

/** The unit most worth riding from here: armed before unarmed, then near, quick and on wheels or tracks. */
export function bestRide(sim: Simulation, units: readonly Entity[], x: number, y: number): Entity | null {
  let best: Entity | null = null;
  let bestCost = Infinity;
  for (const e of units) {
    const def = sim.getUnitDef(e);
    if (!def || e.hp <= 0 || e.transportId !== null) continue;
    const cost =
      distance(e, x, y) +
      (def.weapon ? 0 : 1000) +
      (e.naval ? RIDE_HANDICAP.naval : (RIDE_HANDICAP[def.category] ?? 0)) +
      Math.max(0, RIDE_SPEED.good - def.speed) * RIDE_SPEED.perSubtile;
    if (cost < bestCost) [best, bestCost] = [e, cost];
  }
  return best;
}

/** The armed unit under fire that needs its player most: near, and close to falling. */
export function inTrouble(sim: Simulation, units: readonly Entity[], x: number, y: number): Entity | null {
  const since = sim.tick - UNDER_FIRE_S * sim.config.tickRateHz;
  let best: Entity | null = null;
  let least = Infinity;
  for (const e of units) {
    if (e.hp <= 0 || e.transportId !== null || e.lastHitTick < since || !sim.getUnitDef(e)?.weapon) continue;
    const cost = distance(e, x, y) + (e.hp / e.maxHp) * NEED_TILES;
    if (cost < least) [best, least] = [e, cost];
  }
  return best;
}

/** Up to three different armed units to go on with after a loss: the nearest, one under fire, the strongest. */
export function afterLoss(sim: Simulation, units: readonly Entity[], x: number, y: number, squad: ReadonlySet<EntityId>): RideOption[] {
  let left = units.filter((e) => e.hp > 0 && e.transportId === null && sim.getUnitDef(e)?.weapon);
  const out: RideOption[] = [];
  const take = (e: Entity | null, why: string) => {
    if (!e) return;
    left = left.filter((o) => o !== e);
    out.push({ id: e.id, typeId: e.typeId, name: sim.getUnitDef(e)?.name ?? e.typeId, why, hull: e.hp / e.maxHp, tiles: Math.round(distance(e, x, y)) });
  };
  const near = bestRide(sim, left, x, y);
  take(near, near && squad.has(near.id) ? 'Your squad' : 'Closest');
  take(inTrouble(sim, left, x, y), 'Under fire');
  const price = (e: Entity) => sim.getUnitDef(e)?.cost ?? 0;
  take(left.reduce<Entity | null>((a, e) => (!a || price(e) > price(a) ? e : a), null), 'Strongest');
  if (out.length < 3) take(bestRide(sim, left, x, y), 'Also near');
  return out;
}
