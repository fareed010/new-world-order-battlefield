/**
 * The unit a nation's own strengths make the best buy for an attack, which Field orders teach its player. Advice only: the
 * simulation and the AI nations never read it. A nation without one is told to lead with its tanks.
 */
import type { CountryId } from '@/shared/types';

export interface LeadUnit {
  unitId: string;
  /** The building that trains it, where the opening does not ask for one: it gets an order of its own. */
  structureId?: string;
  /** Its share of the money in the army, in percent; absent: that of SHARES in armyAdvice.ts. */
  share?: number;
  /** How this nation wins, in one line: at the choice of a nation, and with the orders while its army grows. */
  plan: string;
  /** Why this building, on that order. */
  why?: string;
}

const LEAD_UNITS: Readonly<Partial<Record<CountryId, LeadUnit>>> = {
  usa: {
    unitId: 'attack_helicopter',
    structureId: 'airfield',
    plan: 'Build an Airfield early and lead every attack with helicopters.',
    why: 'Your aircraft cost less and hit harder than anybody else’s, and Gun Turrets cannot reach them. Lead your attack with helicopters.',
  },
  china: { unitId: 'jade_guard', share: 15, plan: 'Tanks in front take the fire, and Jade Guard beside them break the line.' },
  russia: { unitId: 'volna_battery', share: 45, plan: 'Hold with thick armour in front, and let Volna Batteries break the base from afar.' },
  iran: { unitId: 'zagros_battery', share: 45, plan: 'Keep Zagros Batteries behind your tanks and shell every defence before you close in.' },
  united_kingdom: { unitId: 'highland_ranger', share: 45, plan: 'Highland Rangers outrange most tanks. Send many, with a few tanks to take the fire.' },
};

export function leadUnitOf(countryId: CountryId | null | undefined): LeadUnit | null {
  return (countryId && LEAD_UNITS[countryId]) || null;
}
