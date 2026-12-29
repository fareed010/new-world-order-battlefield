/**
 * How to play a nation, in the words of its own weapons (src/config/arsenal): what it is strong and weak at, what to try first, and
 * the unit its strengths make the best buy for an attack, which Field orders teach its player. Advice only: the simulation and the
 * AI nations never read it. A nation without one is told to lead with its tanks.
 */
import type { CountryId, MatchConfig } from '@/shared/types';
import { NEW_BATTLE } from './countries';

export interface LeadUnit {
  unitId: string;
  /** The building that trains it, where the opening does not ask for one: it gets an order of its own. */
  structureId?: string;
  /** Its share of the money in the army, in percent; absent: that of SHARES in armyAdvice.ts. */
  share?: number;
  /** Why this building, on that order. */
  why?: string;
  /** How this nation wins, in one line: while the battle loads, and with the orders while its army grows. */
  plan?: string;
}

/** With its own weapons. */
interface NationWords extends LeadUnit {
  plan: string;
  /** At the choice of a nation, each in one line. */
  strong: string;
  weak: string;
  first: string;
}

const LEAD_UNITS: Readonly<Partial<Record<CountryId, NationWords>>> = {
  usa: {
    unitId: 'attack_helicopter',
    structureId: 'airfield',
    strong: 'Rifles that outrange all others, helicopters, heavy single hits.',
    weak: 'Costly units: every loss hurts.',
    first: 'Riflemen at full reach, then an Airfield for Apaches.',
    plan: 'Build an Airfield early and lead every attack with Apache helicopters.',
    why: 'An Apache missile hits harder than that of any other helicopter, and Gun Turrets cannot shoot at aircraft. Lead your attack with Apaches.',
  },
  china: {
    unitId: 'jade_guard',
    share: 15,
    strong: 'Squads that train fastest, tanks that open fire first, wide salvos.',
    weak: 'Thin helicopters and boats.',
    first: 'Many riflemen early, then quick Type 15 tanks.',
    plan: 'Tanks in front take the fire, and QLU-11 Grenadiers beside them break up squads.',
  },
  russia: {
    unitId: 'volna_battery',
    share: 45,
    strong: 'Cheap riflemen, tanks in numbers, missiles that reach far.',
    weak: 'Each unit alone is outgunned.',
    first: 'Two squads and a BMP-3, then T-90M tanks together.',
    plan: 'Send T-90M tanks in numbers, and let Tornado-S batteries break the base from afar.',
  },
  iran: {
    unitId: 'zagros_battery',
    share: 45,
    strong: 'Low prices, and jeeps and boats with rockets.',
    weak: 'Thin armour: what is hit falls quickly.',
    first: 'Safir jeeps at a lone tank, from behind.',
    plan: 'Keep Fajr-5 launchers behind your tanks and shell every defence before you close in.',
  },
  united_kingdom: {
    unitId: 'highland_ranger',
    share: 45,
    strong: 'Seeing first, thick armour, hunting aircraft.',
    weak: 'Slow tanks, and guns with a short reach on land.',
    first: 'A Jackal to find the enemy, Challengers to break him.',
    plan: 'L115A3 Snipers outrange most tanks. Send many, with a few Challengers to take the fire.',
  },
};

export function nationWords(countryId: CountryId | null | undefined): NationWords | null {
  return (countryId && LEAD_UNITS[countryId]) || null;
}

/** In a battle of these rules. The words name the nation's own weapons, so a battle with the common ones has the unit without them. */
export function leadUnitOf(countryId: CountryId | null | undefined, { nativeArms }: Pick<MatchConfig, 'nativeArms'> = NEW_BATTLE): LeadUnit | null {
  const lead = nationWords(countryId);
  return lead && !nativeArms ? { unitId: lead.unitId, structureId: lead.structureId, share: lead.share } : lead;
}
