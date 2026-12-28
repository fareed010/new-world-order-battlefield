/**
 * Native weapons (MatchConfig.nativeArms; docs/loops/263-native-weapons-and-fpv.md): what each nation has in the slots every
 * nation shares. Ids stay, so whatever knows a `heavy_tank` still does. buildTechTree in ../countries merges a row; a nation
 * without one has the common arms.
 */

import type { StructureTypeId, UnitTypeId } from '@/shared/types';
import type { PlayableCountryId, StartingUnit, UnitOverride } from '../countries';

export interface NationalArms {
  /** By the shared id, or by the id of the nation's exclusive unit. National bonuses come on top. */
  units: Readonly<Record<UnitTypeId, UnitOverride>>;
  startingUnits?: readonly StartingUnit[];
  structures?: Readonly<Record<StructureTypeId, { name: string; description: string }>>;
  superweapon?: { name: string; description: string };
}

export const ARSENALS: Readonly<Partial<Record<PlayableCountryId, NationalArms>>> = {};
