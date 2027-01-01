/**
 * Starting blocs (design (f)): data only. Shown in the lobby as "starting alignment only";
 * presidents can change alliances in the match.
 *
 * The relay copies a nation's bloc into MatchConfig.players[].blocId (backlog M2.4); the sim treats
 * blocIds as opaque and never reads this table. Countries listed in no bloc (the non-aligned
 * partners, or any country not named here) have no starting bloc and start solo.
 *
 * Hashed into SIM_CONTENT_HASH (src/shared/contentHash.ts): peers must agree on starting groups.
 *
 * Partners (design (e) "Role 1", backlog M2.9): a nation in partnerMode 'bonus' gets one partner grant,
 * picked by its President in the lobby (eligiblePartners) or DOMESTIC_GRANT by default. The grants
 * themselves live in PARTNER_GRANTS (src/config/countries.ts); eligibility is data here: a bloc's own
 * partners, plus the non-aligned partners and the domestic grant for everyone. Partners are
 * non-exclusive. The relay checks eligibility; the sim only merges the grant it is given.
 */

import { DOMESTIC_PARTNER, type BlocId, type CountryId, type PartnerId } from '@/shared/types';
import type { PartnerGrant } from './countries';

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

/** Those of `nations` that did not start in `countryId`'s bloc: whom it would plausibly fight. Against a nation without a bloc, everyone. */
export function acrossBlocs(countryId: CountryId, nations: readonly CountryId[]): CountryId[] {
  const mine = blocOf(countryId);
  return nations.filter((id) => id !== countryId && (mine === null || blocOf(id) !== mine));
}

/**
 * The default grant (design (e)): "Domestic Supply Chains", for any nation that picks no partner. In
 * the same value class as every partner grant (asserted by src/engine/__checks__/partners.ts).
 */
export const DOMESTIC_GRANT: PartnerGrant = {
  name: 'Domestic Supply Chains',
  description: 'Home industry trims the cost of every structure.',
  economy: { structureCostPct: 95 },
};

/**
 * Partners a country's nation may pick, in a stable order: its bloc's partners, then the non-aligned
 * partners, then DOMESTIC_PARTNER. A nation never partners with its own country. Partners must also
 * have a grant (isPartnerId in src/config/countries.ts) to be accepted.
 */
export function eligiblePartners(countryId: CountryId): PartnerId[] {
  const out: PartnerId[] = [];
  const bloc = BLOCS.find((b) => b.id === blocOf(countryId));
  for (const p of [...(bloc?.partners ?? []), ...NONALIGNED_PARTNERS]) {
    if (p !== countryId && !out.includes(p)) out.push(p);
  }
  out.push(DOMESTIC_PARTNER);
  return out;
}

/** Whether `partnerId` is in eligiblePartners(countryId). */
export function isPartnerEligible(countryId: CountryId, partnerId: PartnerId): boolean {
  return eligiblePartners(countryId).includes(partnerId);
}
