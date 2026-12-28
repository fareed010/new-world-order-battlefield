/**
 * Where a unit is drawn. The 3D view lets aircraft circle, helicopters land, soldiers spread out and hulls roll to a
 * stop, all a little off the simulated place: whatever must meet the picture (clicks, bars, marks, a driver's aim)
 * asks here. Rules (range, cover, orders) keep to the simulated place.
 */

import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';

/** Aircraft fly this high in the 3D world, in tiles. */
export const AIR_UP = 1.6;

/** Tile coordinates, and how far the unit's lowest point is over the ground there. */
export interface DrawnPlace {
  x: number;
  y: number;
  up: number;
}

/** Whose unit it is decides which machine stands for its type, and so its size, muzzle, eye and motion: a type alone does not say. */
export type OwnedUnit = Readonly<Pick<Entity, 'typeId' | 'ownerId'>>;

/** A view that knows where it drew its units; false = it did not draw this one. */
export interface DrawsUnits {
  unitAt?(id: EntityId, out: DrawnPlace): boolean;
}

/** Without a view that drew it, a unit is where the simulation has it, `alpha` of the way through the tick. */
export function drawnAt(view: DrawsUnits, e: Readonly<Entity>, alpha: number, out: DrawnPlace): DrawnPlace {
  if (view.unitAt?.(e.id, out)) return out;
  out.x = (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE;
  out.y = (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE;
  out.up = e.layer === 'air' ? AIR_UP : 0;
  return out;
}
