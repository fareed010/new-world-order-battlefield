/** Whose machines and kit a country fights with. The five playable nations have their own; partners use an ally's. */

import type { PlayableCountryId } from '@/config/countries';

export const ARMIES = ['usa', 'united_kingdom', 'russia', 'china', 'iran'] as const;
export type Army = (typeof ARMIES)[number];

const EQUIPS: Readonly<Record<PlayableCountryId, Army>> = {
  usa: 'usa',
  united_kingdom: 'united_kingdom',
  russia: 'russia',
  china: 'china',
  iran: 'iran',
  germany: 'united_kingdom',
  japan: 'usa',
  australia: 'usa',
  brazil: 'usa',
};

export const armyOf = (countryId: string | undefined): Army => EQUIPS[countryId as PlayableCountryId] ?? 'usa';
