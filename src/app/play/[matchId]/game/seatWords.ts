/** What the seat calls a unit and its going: a soldier walks, a ship is sailed by its helm, a helicopter flown by its stick. One place for all its lines. */

import type { ResolvedUnit } from '@/config/countries';
import type { UnitDefinition } from '@/config/units';
import { MCV_UNIT_ID } from '@/engine';
import { ownCard } from '@/app/arsenal';

type Named = Pick<ResolvedUnit, 'id' | 'name' | 'native'>;

export interface Way {
  /** "walk to", "sail to". */
  go: 'walk' | 'drive' | 'sail' | 'fly';
  going: 'Walking' | 'Driving' | 'Sailing' | 'Flying';
  /** "Drive the Light Tank". */
  ask: 'Take over' | 'Drive' | 'Sail' | 'Fly';
  /** What the player does when he steers again after it went by itself. */
  take: 'take over' | 'take the wheel' | 'take the helm' | 'take the stick';
  /** What he is told once he does. */
  back: 'You are in control' | 'You have the wheel' | 'You have the helm' | 'You have the stick';
}

const WAYS: Readonly<Record<UnitDefinition['category'], Way>> = {
  infantry: { go: 'walk', going: 'Walking', ask: 'Take over', take: 'take over', back: 'You are in control' },
  vehicle: { go: 'drive', going: 'Driving', ask: 'Drive', take: 'take the wheel', back: 'You have the wheel' },
  naval: { go: 'sail', going: 'Sailing', ask: 'Sail', take: 'take the helm', back: 'You have the helm' },
  aircraft: { go: 'fly', going: 'Flying', ask: 'Fly', take: 'take the stick', back: 'You have the stick' },
};

export const wayOf = (def: Pick<UnitDefinition, 'category'> | undefined): Way => WAYS[def?.category ?? 'vehicle'];

/** Letters that fit on two lines of a narrow column. */
const SHORT = 24;

/** For a place with little room: a long name gives way to what the unit is, as its build card says it. */
export function shortName(def: Named): string {
  if (def.id === MCV_UNIT_ID) return 'MCV';
  return def.name.length <= SHORT ? def.name : (ownCard(def)?.role ?? def.name);
}
