/**
 * The unit a nation's own strengths make the best buy for an attack, which Field orders teach its player. Advice only: the
 * simulation and the AI nations never read it. A nation without one is told to lead with its tanks.
 */
import type { CountryId } from '@/shared/types';

export interface LeadUnit {
  unitId: string;
  /** The building that trains it, where the opening does not ask for one: it gets an order of its own. */
  structureId?: string;
  /** Why this building, on that order. */
  why?: string;
}

const LEAD_UNITS: Readonly<Partial<Record<CountryId, LeadUnit>>> = {
  usa: {
    unitId: 'attack_helicopter',
    structureId: 'airfield',
    why: 'Your aircraft cost less and hit harder than anybody else’s, and Gun Turrets cannot reach them. Lead your attack with helicopters.',
  },
  china: { unitId: 'jade_guard' },
};

export function leadUnitOf(countryId: CountryId | null | undefined): LeadUnit | null {
  return (countryId && LEAD_UNITS[countryId]) || null;
}
