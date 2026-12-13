/**
 * Static map format produced by scripts/generateCountryMap.ts.
 * Pure data, integer tile coordinates only, so the deterministic engine can load it directly.
 */

/** One character per tile in `rows`. */
export const MAP_TILE_CHARS = {
  WATER: 'W',
  LAND: 'L',
  ORE: 'O',
} as const;

export type MapTileChar = (typeof MAP_TILE_CHARS)[keyof typeof MAP_TILE_CHARS];

export interface MapSpawn {
  /** Lobby slot index this spawn is assigned to. */
  slot: number;
  /** Center tile of the base area. */
  x: number;
  y: number;
}

export interface MapOreField {
  /** Center tile. */
  x: number;
  y: number;
  /** Number of ORE tiles in this field. */
  tiles: number;
  /** Ore amount per tile (integer). */
  amountPerTile: number;
  /** Spawn slot this field is next to, or null for contested neutral fields. */
  nearSlot: number | null;
}

export interface MapDefinition {
  formatVersion: 1;
  /** Lowercase ISO 3166-1 alpha-3, e.g. 'aus'. */
  id: string;
  name: string;
  width: number;
  height: number;
  /** `height` strings of `width` chars, row-major from the top (north). See MAP_TILE_CHARS. */
  rows: string[];
  spawns: MapSpawn[];
  oreFields: MapOreField[];
  source: {
    iso3: string;
    isoNumeric: string;
    dataset: string;
    projection: string;
    mainlandOnly: boolean;
  };
}
