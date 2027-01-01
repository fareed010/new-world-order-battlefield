/**
 * Real-world facts behind each playable nation, for display only (homepage, country cards).
 * Nothing here affects the simulation: gameplay traits live in countries.ts and are grounded in
 * geography, economy and industry, never in religion, ethnicity or stereotypes.
 *
 * Sources (see docs/country-facts.md): World Bank WDI population 2025, IMF World Economic
 * Outlook Oct 2026 (nominal GDP 2025), CIA World Factbook land area.
 */
import { PLAYABLE_COUNTRY_IDS, isPlayableCountryId, type PlayableCountryId } from './countries';

export interface CountryFacts {
  /** ISO 3166-1 alpha-3, matches public/geo/globe.json. */
  iso3: string;
  capital: string;
  /** [longitude, latitude] of the capital. */
  capitalLonLat: readonly [number, number];
  population: string;
  /** Nominal GDP, or null while the figure is not yet pulled from the source vintage (shown as "N/A"; see formatGdp).
   *  Every playable nation has one (playtest 12), checked by src/app/home/__checks__/homeGlobe.ts. */
  gdp: string | null;
  landArea: string;
  terrain: string;
  /** Why the in-game traits fit, in one line. */
  groundedIn: string;
}

export const FACTS_SOURCES = 'World Bank population (2025) · IMF GDP for 2025 (Oct 2026 WEO) · CIA World Factbook land area';

export const COUNTRY_FACTS = {
  usa: {
    iso3: 'USA',
    capital: 'Washington, D.C.',
    capitalLonLat: [-77.04, 38.9],
    population: '341.8 M',
    gdp: '$30.9 T',
    landArea: '9.15 M km²',
    terrain: 'Central plains, the Rockies and Appalachians, south-western deserts, Arctic Alaska. Two-ocean reach.',
    groundedIn: 'The largest aerospace industry; a major aircraft and engine exporter.',
  },
  germany: {
    iso3: 'DEU',
    capital: 'Berlin',
    capitalLonLat: [13.4, 52.52],
    population: '83.5 M',
    gdp: '$5.1 T',
    landArea: '349 K km²',
    terrain: 'North German Plain, central uplands, the Bavarian Alps. Hub of the European transport network.',
    groundedIn: 'Motor vehicles, heavy machinery and precision optics are its top exports.',
  },
  china: {
    iso3: 'CHN',
    capital: 'Beijing',
    capitalLonLat: [116.4, 39.9],
    population: '1,407 M',
    gdp: '$19.6 T',
    landArea: '9.33 M km²',
    terrain: 'Tibetan Plateau and Himalaya, Gobi and Taklamakan deserts, fertile eastern plains.',
    groundedIn: 'The world’s largest manufacturing and shipbuilding base and a large state-led construction industry.',
  },
  australia: {
    iso3: 'AUS',
    capital: 'Canberra',
    capitalLonLat: [149.13, -35.28],
    population: '27.6 M',
    gdp: '$1.8 T',
    landArea: '7.68 M km²',
    terrain: 'Arid Outback interior, tropical north, temperate south-east. About 25,760 km of coastline.',
    groundedIn: 'A major exporter of iron ore, coal, LNG and lithium, hauled by road trains and heavy rail.',
  },
  united_kingdom: {
    iso3: 'GBR',
    capital: 'London',
    capitalLonLat: [-0.13, 51.51],
    population: '69.5 M',
    gdp: '$4.0 T',
    landArea: '242 K km²',
    terrain: 'Southern and eastern lowlands, the uplands of Scotland and Wales. Temperate maritime.',
    groundedIn: 'Island geography, a long naval history and the uplands of Scotland and Wales.',
  },
  japan: {
    iso3: 'JPN',
    capital: 'Tokyo',
    capitalLonLat: [139.69, 35.69],
    population: '123.4 M',
    gdp: '$4.5 T',
    landArea: '365 K km²',
    terrain: 'About 70% mountainous and forested, narrow coastal plains, volcanic and seismically active.',
    groundedIn: 'A leading industrial-robot maker and vehicle exporter, with earthquake-resilient construction.',
  },
  brazil: {
    iso3: 'BRA',
    capital: 'Brasília',
    capitalLonLat: [-47.88, -15.79],
    population: '212.8 M',
    gdp: '$2.3 T',
    landArea: '8.36 M km²',
    terrain: 'Amazon rainforest, the Brazilian Highlands, Pantanal wetlands, temperate south.',
    groundedIn: 'The Amazon river system and large exports of iron ore and farm commodities.',
  },
  russia: {
    iso3: 'RUS',
    capital: 'Moscow',
    capitalLonLat: [37.62, 55.75],
    population: '143.5 M',
    gdp: '$2.6 T',
    landArea: '16.38 M km²',
    terrain: 'Broad western plains, the Urals, Siberian taiga and Arctic tundra. Eleven time zones.',
    groundedIn: 'A harsh continental climate and an energy, metals and heavy-industry base.',
  },
  iran: {
    iso3: 'IRN',
    capital: 'Tehran',
    capitalLonLat: [51.42, 35.7],
    population: '92.4 M',
    gdp: '$371 B',
    landArea: '1.53 M km²',
    terrain: 'A high central plateau with salt deserts, ringed by the Zagros and Alborz ranges. Caspian and Gulf coasts.',
    groundedIn: 'Some of the largest proved oil and gas reserves, a top-ten steel industry and domestic vehicle plants.',
  },
} as const satisfies Record<PlayableCountryId, CountryFacts>;

/**
 * Homepage order (backlog M5.3): the five playable superpowers first (by economy), then the partner countries (by economy). Display only: the nation picks,
 * the "Nations at war" tally and the nation cards all follow it. Checked by
 * src/app/home/__checks__/homeGlobe.ts (every country exactly once, playable ones first).
 */
export const HOME_NATION_ORDER = [
  'usa',
  'china',
  'united_kingdom',
  'russia',
  'iran',
  'germany',
  'japan',
  'brazil',
  'australia',
] as const satisfies readonly PlayableCountryId[];

/**
 * Playable nations in display order: HOME_NATION_ORDER's playable entries, then any playable nation
 * it does not list yet. Every nation picker (home chips, skirmish, profile) uses this one order.
 * Display only: the lobby and the simulation keep PLAYABLE_COUNTRY_IDS (alphabetical).
 */
export const PLAYABLE_NATION_ORDER: readonly PlayableCountryId[] = [
  ...HOME_NATION_ORDER.filter(isPlayableCountryId),
  ...PLAYABLE_COUNTRY_IDS.filter((id) => !(HOME_NATION_ORDER as readonly string[]).includes(id)),
];

/**
 * Display text for a GDP figure: the value, or "N/A" while it is not yet sourced. Not "pending":
 * players read that as an unfinished page (playtest 9).
 */
export const GDP_UNSOURCED = 'N/A';
export function formatGdp(gdp: string | null): string {
  return gdp ?? GDP_UNSOURCED;
}

export function getCountryFacts(id: string): CountryFacts | null {
  return Object.prototype.hasOwnProperty.call(COUNTRY_FACTS, id) ? COUNTRY_FACTS[id as PlayableCountryId] : null;
}

/** Where each country map sits on the globe ([longitude, latitude], roughly its centre). */
export const MAP_GLOBE_LOCATIONS: Readonly<Record<string, readonly [number, number]>> = {
  aus: [134, -25],
  jpn: [138.5, 36.5],
  deu: [10.4, 51.2],
  usa: [-98.5, 39.5],
  gbr: [-2, 53.5],
  bra: [-51.9, -10.5],
  rus: [90, 60],
  chn: [104, 35],
  irn: [53.7, 32.4],
  world: [20, 30],
  gulf: [54, 30.4],
};
