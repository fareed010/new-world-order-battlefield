/**
 * Nation accents for interface chrome: the emblem, a HUD frame hairline and the loading screen. Never
 * for units, the minimap or a status: those use team, relation and status colours (slotColors.ts and
 * the tokens in globals.css). They live here, not in src/config/countries.ts, because that table is part
 * of the content hash that decides which builds may play together. Pure TS: no React.
 */
import { getCountry, isCountryId } from '@/config/countries';

export const NATION_ACCENTS: Readonly<Record<string, string>> = {
  usa: '#6aa5f8',
  china: '#e4606a',
  united_kingdom: '#b58cf0',
  russia: '#d9c25a',
  iran: '#9ccb4a',
};

/** Accent of a nation; partner nations use their configured colour, an unknown id is grey. */
export function nationAccent(id: string): string {
  return NATION_ACCENTS[id] ?? (isCountryId(id) ? getCountry(id).color : '#8595aa');
}
