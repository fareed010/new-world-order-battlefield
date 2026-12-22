/**
 * Selectable maps: lightweight metadata only (no tile data), safe to import from the lobby UI
 * and the relay server. Full tile data lives in ./index.ts (loaded by the engine).
 */

/** Procedurally generated skirmish map (from the match seed). */
export const RANDOM_MAP_ID = 'random';

/** The whole Earth as one battlefield. */
export const WORLD_MAP_ID = 'world';

/** Maps with fixed terrain and a place on Earth: one per country, and the world. */
export const COUNTRY_MAP_IDS = ['aus', 'jpn', 'deu', 'usa', 'gbr', 'bra', 'rus', 'chn', 'irn', WORLD_MAP_ID] as const;
export type CountryMapId = (typeof COUNTRY_MAP_IDS)[number];
export type MapId = typeof RANDOM_MAP_ID | CountryMapId;

export interface MapCatalogEntry {
  id: MapId;
  name: string;
  /** Number of spawn points = maximum players. */
  maxPlayers: number;
  /** Grid size in tiles. */
  width: number;
  height: number;
  /** One-line flavour shown in the lobby. */
  blurb: string;
}

export const MAP_CATALOG: readonly MapCatalogEntry[] = Object.freeze([
  { id: RANDOM_MAP_ID, name: 'Procedural Theatre', maxPlayers: 8, width: 64, height: 64, blurb: 'Procedural 64×64 field, rocks and ponds, central ore.' },
  { id: 'aus', name: 'Australia', maxPlayers: 4, width: 128, height: 128, blurb: 'Vast outback, long coastlines, ore far apart.' },
  { id: 'jpn', name: 'Japan', maxPlayers: 4, width: 128, height: 128, blurb: 'Narrow island chain, tight fronts and beaches.' },
  { id: 'deu', name: 'Germany', maxPlayers: 4, width: 128, height: 128, blurb: 'Compact heartland split by river fords.' },
  { id: 'usa', name: 'United States', maxPlayers: 4, width: 128, height: 128, blurb: 'Contiguous states, wide east–west front.' },
  { id: 'gbr', name: 'United Kingdom', maxPlayers: 4, width: 128, height: 128, blurb: 'Great Britain north to south, coastal fights.' },
  { id: 'bra', name: 'Brazil', maxPlayers: 4, width: 128, height: 128, blurb: 'Huge interior, rivers and highland passes.' },
  { id: 'rus', name: 'Russia', maxPlayers: 6, width: 160, height: 160, blurb: 'Long east–west steppe belt, northern coasts and river lines.' },
  { id: 'chn', name: 'China', maxPlayers: 6, width: 128, height: 128, blurb: 'Broad plateau west, river plains and a long eastern coast.' },
  { id: 'irn', name: 'Iran', maxPlayers: 6, width: 128, height: 128, blurb: 'Rugged plateau ringed by ranges, gulf coast to the south.' },
  { id: WORLD_MAP_ID, name: 'World War', maxPlayers: 8, width: 224, height: 128, blurb: 'The whole Earth. Nations start at home; armies cross at the real straits.' },
]);

export const DEFAULT_MAP_ID: MapId = RANDOM_MAP_ID;

/**
 * Content digest of each country map's JSON: fnv1a32(canonicalJson(definition)) from
 * src/shared/contentHash.ts. Hashed into SIM_CONTENT_HASH so two builds with different map data
 * never pass the content gate, without shipping tile data to the lobby / relay bundles.
 * `npm run map:generate` rewrites the entry it regenerates; test:determinism fails on a stale one.
 */
export const MAP_CONTENT_DIGESTS: Readonly<Record<CountryMapId, string>> = Object.freeze({
  aus: '3dce7c66',
  jpn: '5f2ee5e8',
  deu: '7223f2e2',
  usa: '1979de38',
  gbr: 'ec297ad7',
  bra: 'd31a2503',
  rus: 'dda752e9',
  chn: 'a12b1e6b',
  irn: 'a2bc986e',
  world: 'c3952e19',
});

export function isMapId(v: unknown): v is MapId {
  return typeof v === 'string' && MAP_CATALOG.some((m) => m.id === v);
}

/** Catalog entry for an id; unknown ids resolve to the random map. */
export function getMapCatalogEntry(id: string): MapCatalogEntry {
  return MAP_CATALOG.find((m) => m.id === id) ?? MAP_CATALOG[0];
}
