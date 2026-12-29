/** Every type of structure that can stand on a map: the base structures, and those of World Crisis. */

import { BASE_STRUCTURES, type BaseStructureId, type StructureDefinition } from '@/config/structures';
import { THEATRE_STRUCTURES } from '@/config/theatre/forces';
import type { TheatreStructureId } from '@/config/theatre/types';

export type StructureTypeId = BaseStructureId | TheatreStructureId;

const DEFS: Readonly<Record<StructureTypeId, StructureDefinition>> = { ...BASE_STRUCTURES, ...THEATRE_STRUCTURES };

export const isStructureType = (id: string): id is StructureTypeId => Object.hasOwn(DEFS, id);

export const defOf = (id: StructureTypeId): StructureDefinition => DEFS[id];

/** Stands in the sea: its origin is the surface, its yard a deck above it. */
export const afloat = (id: StructureTypeId): boolean => DEFS[id].placement === 'water';

/**
 * How what a defence fires with stands. `drop`: tubes that throw their missile straight up and never tip over;
 * `rest`: how far the others point up while there is nothing to fire at, in radians.
 */
export interface Aim {
  readonly missile: boolean;
  readonly drop: boolean;
  readonly rest: number;
  /** Has the warning lamp and the searchlight of a gun or a launcher on the ground. */
  readonly lights: boolean;
  /** Stands as it was built, whichever way it fires: tubes on the bed of a lorry. */
  readonly still?: true;
}

const AIMS: Readonly<Partial<Record<StructureTypeId, Aim>>> = {
  gun_turret: { missile: false, drop: false, rest: -0.08, lights: true },
  missile_emplacement: { missile: true, drop: false, rest: 0.06, lights: true },
  sam_point: { missile: false, drop: false, rest: 0.35, lights: false },
  sam_medium: { missile: true, drop: false, rest: 0.5, lights: false },
  sam_long: { missile: true, drop: true, rest: 0, lights: false },
  fleet_anchorage: { missile: true, drop: false, rest: 0.4, lights: false },
};

export const aimOf = (id: StructureTypeId): Aim => AIMS[id] ?? AIMS.gun_turret!;
