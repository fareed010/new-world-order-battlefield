/**
 * Where a unit is drawn, and how high: the one place that knows. The 3D view lets aircraft circle and climb, helicopters
 * land, soldiers spread out and hulls roll to a stop, all a little off the simulated place: whatever must meet the picture
 * (clicks, bars, marks, guns, a driver's aim, sounds, wrecks) asks here. Rules (range, cover, orders) keep to the simulated
 * place, and nothing of this ever gets back into the simulation.
 *
 * What flies at a height of its own gets it in `flightUp`: units/rig.ts takes it there, and everybody else follows.
 */

import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import { facingYaw, type UnitPose } from './contract';

/** Aircraft fly this high over the ground, in tiles. Not exported: ask for the height of a unit. */
const CRUISE = 1.6;
/** An FPV drone flies far lower than any aircraft, and goes down on what it is about to hit. */
const DRONE = { cruise: 0.95, dive: 0.3 } as const;
/** Pixels at zoom 1 by which the flat picture lifts what is one tile up: its aircraft are painted 22 over their shadow. */
const FLAT_PX = 22 / CRUISE;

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

/** The units module of the 3D world, as far as this file needs it. */
interface PosesUnits {
  pose(id: EntityId, out: UnitPose): boolean;
}

/** Tiles over the ground at which a unit flies once it is up; 0 for all others. Where it is drawn now, on its way up or down, say `drawnAt` and `bodyAt`. */
export const flightUp = ({ layer, flight }: Readonly<Pick<Entity, 'layer' | 'flight'>>): number =>
  layer !== 'air' ? 0 : flight ? (flight.committed || flight.end?.why === 'hit' ? DRONE.dive : DRONE.cruise) : CRUISE;

/** From the lowest point of a unit, which `drawnAt` gives, to its middle: aircraft are drawn about theirs. `height`: of its model. */
export const middleOver = (e: Readonly<Pick<Entity, 'layer'>>, height = 0.4): number => (e.layer === 'air' ? 0.15 : height * 0.55);

/** Tiles over the ground as pixels at zoom 1 in the flat picture, and back. */
export const flatUp = (tiles: number): number => tiles * FLAT_PX;
export const tilesUp = (px: number): number => px / FLAT_PX;

/** Without a view that drew it, a unit is where the simulation has it, `alpha` of the way through the tick. */
export function drawnAt(view: DrawsUnits, e: Readonly<Entity>, alpha: number, out: DrawnPlace): DrawnPlace {
  if (view.unitAt?.(e.id, out)) return out;
  out.x = (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE;
  out.y = (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE;
  out.up = flightUp(e);
  return out;
}

/** The same for the modules of the 3D world, in its coordinates and with the way it points. */
export function bodyAt(units: PosesUnits | undefined, e: Readonly<Entity>, alpha: number, groundAt: (x: number, z: number) => number, out: UnitPose): UnitPose {
  if (units?.pose(e.id, out)) return out;
  out.x = (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE;
  out.z = (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE;
  out.y = groundAt(out.x, out.z) + flightUp(e);
  out.yaw = facingYaw(e.facing);
  out.pitch = out.roll = out.turretYaw = out.barrelPitch = 0;
  out.scale = 1;
  return out;
}
