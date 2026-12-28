/** Which unit to ride: the best one near a place, the one in trouble, and the choice after a loss. Pure TypeScript. */

import { iconOf, ownCard, type OwnCard } from '@/app/arsenal';
import { SUBTILES_PER_TILE, type Entity, type Simulation } from '@/engine';
import { arcs } from '@/config/driving';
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
  icon: string;
  own: OwnCard | null;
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

/** Tiles that a hull shot away counts for when a seat is chosen, one that is half gone, a vehicle that is no tank, and one that shoots in an arc and stands still for it. */
const SEAT_TILES = { hull: 24, wreck: 60, noTank: 20, arcs: 60 } as const;
const SOUND_HULL = 0.5;

export function isTank(sim: Simulation, e: Entity): boolean {
  const def = sim.getUnitDef(e);
  return def?.category === 'vehicle' && def.weapon?.warhead === 'cannon';
}

/** A tank with most of its hull: a seat nobody regrets. */
export function goodSeat(sim: Simulation, e: Entity): boolean {
  return isTank(sim, e) && e.hp >= e.maxHp * SOUND_HULL;
}

/** A seat near a place: a sound tank first; whatever else has wheels or tracks, artillery last of them, and a soldier only without one. */
export function frontRide(sim: Simulation, units: readonly Entity[], front: { x: number; y: number }): Entity | null {
  const armed = units.filter((e) => e.hp > 0 && e.transportId === null && sim.getUnitDef(e)?.weapon);
  const vehicles = armed.filter((e) => sim.getUnitDef(e)?.category === 'vehicle' && e.layer === 'ground');
  if (!vehicles.length) return bestRide(sim, armed, front.x, front.y);
  const cost = (e: Entity) => {
    const weapon = sim.getUnitDef(e)?.weapon;
    const hull = e.hp / e.maxHp;
    return distance(e, front.x, front.y) + (1 - hull) * SEAT_TILES.hull + (hull < SOUND_HULL ? SEAT_TILES.wreck : 0) + (isTank(sim, e) ? 0 : weapon && arcs(weapon) ? SEAT_TILES.arcs : SEAT_TILES.noTank);
  };
  return vehicles.reduce((a, b) => (cost(b) < cost(a) ? b : a));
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

/** A fresh tank this near (tiles) to where the last unit fell is still at the front. */
const FRONT_TILES = 24;
/** Hull (share) below which a unit is no fresh start, and tiles that count as much as a hundred credits of price. */
const FRESH_HULL = 0.6;
const TILES_PER_100 = 2;

/** The best tank near the front that nobody shoots at: the way on by itself is not into the fire that ended the last ride. */
function fresh(sim: Simulation, units: readonly Entity[], x: number, y: number): Entity | null {
  const since = sim.tick - UNDER_FIRE_S * sim.config.tickRateHz;
  const aimed = new Set(sim.state.entities.flatMap((e) => (e.targetId !== null && (e.kind === 'structure' || e.order === 'attack') ? [e.targetId] : [])));
  let best: Entity | null = null;
  let most = -Infinity;
  for (const e of units) {
    const def = sim.getUnitDef(e);
    if (def?.category !== 'vehicle' || e.layer !== 'ground' || e.hp < e.maxHp * FRESH_HULL || e.lastHitTick >= since || aimed.has(e.id) || distance(e, x, y) > FRONT_TILES) continue;
    const worth = def.cost / 100 - distance(e, x, y) / TILES_PER_100;
    if (worth > most) [best, most] = [e, worth];
  }
  return best;
}

/** Two units of a type are two choices only where this much hull (share) or this many tiles lie between them. */
const APART = { hull: 0.3, tiles: 10 } as const;

/** Up to three different armed units to go on with after a loss, no two of them alike: a fresh tank at the front, the nearest, one under fire, the strongest. */
export function afterLoss(sim: Simulation, units: readonly Entity[], x: number, y: number, squad: ReadonlySet<EntityId>): RideOption[] {
  let left = units.filter((e) => e.hp > 0 && e.transportId === null && sim.getUnitDef(e)?.weapon);
  const out: RideOption[] = [];
  const take = (e: Entity | null, why: string) => {
    if (!e) return;
    const alike = (o: Entity) => o.typeId === e.typeId && Math.abs(o.hp / o.maxHp - e.hp / e.maxHp) < APART.hull && Math.abs(distance(o, x, y) - distance(e, x, y)) < APART.tiles;
    left = left.filter((o) => o !== e && !alike(o));
    const def = sim.getUnitDef(e);
    out.push({ id: e.id, typeId: e.typeId, name: def?.name ?? e.typeId, icon: def ? iconOf(def) : e.typeId, own: def ? ownCard(def) : null, why, hull: e.hp / e.maxHp, tiles: Math.round(distance(e, x, y)) });
  };
  take(fresh(sim, left, x, y), 'Fresh');
  const near = bestRide(sim, left, x, y);
  take(near, near && squad.has(near.id) ? 'Your squad' : 'Closest');
  take(inTrouble(sim, left, x, y), 'Under fire');
  const price = (e: Entity) => sim.getUnitDef(e)?.cost ?? 0;
  if (out.length < 3) take(left.reduce<Entity | null>((a, e) => (!a || price(e) > price(a) ? e : a), null), 'Strongest');
  if (out.length < 3) take(bestRide(sim, left, x, y), 'Also near');
  return out;
}
