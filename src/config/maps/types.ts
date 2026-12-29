/**
 * Static map format produced by scripts/generateCountryMap.ts.
 * Pure data, integer tile coordinates only, so the deterministic engine can load it directly.
 */

import type { CountryId } from '../../shared/types';

/** One character per tile in `rows`. */
export const MAP_TILE_CHARS = {
  /** Sea / lakes outside or inside the borders. Impassable for ground units. */
  WATER: 'W',
  /** Open ground inside the borders. Passable and buildable. */
  LAND: 'L',
  /** Ore field (harvestable). Passable, not buildable. */
  ORE: 'O',
  /** Coastal sand along the real coastline. Passable, not buildable. */
  BEACH: 'B',
  /** River separating player territories. Impassable for ground units. */
  RIVER: 'R',
  /** Shallow river crossing (choke point). Passable, not buildable. */
  FORD: 'F',
  /** Mountain ridge. Impassable for ground units. */
  MOUNTAIN: 'M',
} as const;

export type MapTileChar = (typeof MAP_TILE_CHARS)[keyof typeof MAP_TILE_CHARS];

/** Tiles ground units can walk on. */
export const PASSABLE_MAP_TILES: ReadonlySet<string> = new Set([
  MAP_TILE_CHARS.LAND,
  MAP_TILE_CHARS.ORE,
  MAP_TILE_CHARS.BEACH,
  MAP_TILE_CHARS.FORD,
]);

export interface MapSpawn {
  /** Lobby slot index this spawn is assigned to. */
  slot: number;
  /** Center tile of the base area. */
  x: number;
  y: number;
  /** Country whose homeland this is; it starts here whatever its slot (see spawns.ts). */
  home?: CountryId;
}

/** A strait or canal armies can wade across. */
export interface MapCrossing {
  name: string;
  /** Middle of the crossing. */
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
  /** The same in a war of three nations or more (fieldsOf), if it must be another. */
  manyAmountPerTile?: number;
  /** Spawn slot this field is next to, or null for contested neutral fields. */
  nearSlot: number | null;
}

/** Summary of generated terrain features (informational). */
export interface MapFeatureStats {
  beachTiles: number;
  riverTiles: number;
  fords: number;
  mountainTiles: number;
  passes: number;
}

export interface MapDefinition {
  formatVersion: 2;
  /** Lowercase ISO 3166-1 alpha-3, e.g. 'aus', or the name of a wider map: 'world', 'gulf'. */
  id: string;
  name: string;
  width: number;
  height: number;
  /** `height` strings of `width` chars, row-major from the top (north). See MAP_TILE_CHARS. */
  rows: string[];
  /**
   * Whose ground each tile is, on the maps of World Crisis (src/config/theatre): rows like `rows`, '.' = sea, a border or
   * nobody known, 'u' / 'r' = home of side 0 / 1, else StateSpec.mapChar.
   */
  zones?: string[];
  /** On a map of World Crisis: the sides' `home` tiles, which may lie at sea. */
  spawns: MapSpawn[];
  /** Where nations start with MatchConfig.finalRules, if not at `spawns` (startsOf): there two equal nations win as often. */
  starts?: MapSpawn[];
  /** The same for three nations or more, if a war of many needs other places than a duel. */
  manyStarts?: MapSpawn[];
  oreFields: MapOreField[];
  /** Named sea crossings (the world map). */
  crossings?: MapCrossing[];
  features: MapFeatureStats;
  source: {
    iso3: string;
    isoNumeric: string;
    dataset: string;
    projection: string;
    mainlandOnly: boolean;
  };
}
