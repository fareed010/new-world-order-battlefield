import type { StructureTypeId, UnitTypeId } from '@/shared/types';
import type { StartingUnit, UnitOverride } from '../countries';

export type NationalUnit = UnitOverride & {
  /** What a player gets from it, on the card: at most four words. "Cheapest" and its like are computed (engine/__checks__/arsenal.ts). */
  trait: string;
  /** Where the usual ending is wrong: "M1A2 Abrams", "M142 HIMARS". */
  plural?: string;
};

export interface NationalArms {
  /** By the shared id, or by the id of the nation's exclusive unit. National bonuses come on top, but not of `air_guard` (./airGuard). Empty = not built yet: the common arms. */
  units: Readonly<Record<UnitTypeId, NationalUnit>>;
  startingUnits?: readonly StartingUnit[];
  structures?: Readonly<Record<StructureTypeId, { name: string; description: string }>>;
  superweapon?: { name: string; description: string };
}
