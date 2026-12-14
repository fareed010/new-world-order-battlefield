/**
 * Starting blocs (design (f)): data only. Shown in the lobby as "starting alignment only";
 * presidents can change alliances in the match.
 *
 * The relay copies a nation's bloc into MatchConfig.players[].blocId (backlog M2.4); the sim treats
 * blocIds as opaque and never reads this table. Countries listed in no bloc (the non-aligned
 * partners, or any country not named here) have no starting bloc and start solo.
 *
 * Hashed into SIM_CONTENT_HASH (src/shared/contentHash.ts): peers must agree on starting groups.
 */

import type { BlocId, CountryId } from '@/shared/types';

export interface BlocSpec {
  id: BlocId;
  name: string;
  /** Playable superpowers that start in this bloc. */
  superpowers: readonly CountryId[];
  /** Partner countries associated with the bloc (they also start in it when played as nations). */
  partners: readonly CountryId[];
  /** Factual background, shown as one row of equal length per bloc. */
  rationale: string;
}

export const BLOCS: readonly BlocSpec[] = [
  {
    id: 'atlantic_pacific',
    name: 'Atlantic–Pacific Partnership',
    superpowers: ['usa', 'united_kingdom'],
    partners: ['germany', 'japan', 'australia'],
    rationale:
      'US and UK NATO founders (1949); Germany in NATO since 1955; US–Japan treaty (1960); Australia in ANZUS (1951) and AUKUS (2021).',
  },
  {
    id: 'eurasian',
    name: 'Eurasian Partnership',
    superpowers: ['russia', 'china', 'iran'],
    partners: [],
    rationale:
      'Russia–China treaty (2001); China–Iran 25-year agreement (2021); Russia–Iran strategic partnership treaty (2025, not a mutual-defence pact); all SCO members.',
  },
];

/** Partners outside every bloc (design (f) "Non-aligned"): no starting bloc. */
export const NONALIGNED_PARTNERS: readonly CountryId[] = ['brazil'];

/** Rationale row for the non-aligned group (shown with the blocs; not a bloc itself). */
export const NONALIGNED_RATIONALE =
  'BRICS founder, independent foreign-policy tradition, trades with both groups.';

/** The starting bloc of a country's nation, or null (non-aligned / not listed). */
export function blocOf(countryId: CountryId): BlocId | null {
  for (const bloc of BLOCS) {
    if (bloc.superpowers.includes(countryId) || bloc.partners.includes(countryId)) return bloc.id;
  }
  return null;
}
