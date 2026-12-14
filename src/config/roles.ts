/**
 * Unit and structure duties (design (a) "src/config", (c)): which roles may command or queue a
 * unit, and which may place a structure. The data lives on the blueprints (`duty?` in units.ts and
 * structures.ts); these helpers apply the defaults. No country names: an exclusive unit that
 * `replaces` a base unit inherits that unit's duty.
 *
 * - Units: harvester = MINING; engineer, hover_transport, recon_buggy = MINING|MIL; mcv = PREM;
 *   default = MIL.
 * - Structures: refinery, naval_yard = MINING|PREM; superweapon_site = PRES|PREM; default = PREM.
 */

import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, type RoleMask } from '@/shared/roles';
import type { UnitTypeId } from '@/shared/types';
import { BASE_UNITS, type UnitDefinition } from './units';
import type { StructureDefinition } from './structures';

export const DEFAULT_UNIT_DUTY: RoleMask = ROLE_MILITARY;
export const DEFAULT_STRUCTURE_DUTY: RoleMask = ROLE_PREMIER;

function baseUnitDuty(id: UnitTypeId | null | undefined): RoleMask | undefined {
  if (!id || !Object.prototype.hasOwnProperty.call(BASE_UNITS, id)) return undefined;
  return (BASE_UNITS as Record<string, UnitDefinition>)[id].duty;
}

/** Roles that may command / queue this unit (own `duty`, else the replaced unit's, else MIL). */
export function unitDuty(def: Pick<UnitDefinition, 'duty'> & { replaces?: UnitTypeId | null }): RoleMask {
  return def.duty ?? baseUnitDuty(def.replaces) ?? DEFAULT_UNIT_DUTY;
}

/** Roles that may place this structure (own `duty`, else PREM). */
export function structureDuty(def: Pick<StructureDefinition, 'duty'>): RoleMask {
  return def.duty ?? DEFAULT_STRUCTURE_DUTY;
}

/** True when this structure is mining-duty (MINING may repair it, design (b)). */
export function isMiningStructure(def: Pick<StructureDefinition, 'duty'>): boolean {
  return (structureDuty(def) & ROLE_MINING) !== 0;
}

/** Content-hash view of the duty defaults (the per-blueprint duties are hashed with the blueprints). */
export const DUTY_TABLES = { defaultUnitDuty: DEFAULT_UNIT_DUTY, defaultStructureDuty: DEFAULT_STRUCTURE_DUTY } as const;
