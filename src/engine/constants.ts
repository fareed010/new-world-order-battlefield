/** Engine tuning constants. Integers only. */

export const MAP_WIDTH = 64;
export const MAP_HEIGHT = 64;
/** Max number of spawn points (players). */
export const MAX_SPAWNS = 8;
/** Clear radius (tiles) kept free of rock/water/ore around each spawn. */
export const BASE_CLEAR_RADIUS = 6;

/**
 * Placement proximity (gap in tiles between footprints, Chebyshev):
 * new structures must be within CONSTRUCTION_YARD_BUILD_RADIUS_TILES of an own completed
 * Construction Yard, or within BUILD_RADIUS_TILES of any other own completed structure
 * (so a base grows outward from its yard by adjacency).
 */
export const CONSTRUCTION_YARD_BUILD_RADIUS_TILES = 8;
export const BUILD_RADIUS_TILES = 3;

/** Base credits per ore unit before economy.harvestYieldPct. */
export const CREDITS_PER_ORE = 25;
export const HARVESTER_CAPACITY = 20;
/** Ore units taken per harvest action. */
export const HARVEST_AMOUNT = 1;
export const HARVEST_INTERVAL_TICKS = 4;
export const UNLOAD_TICKS = 10;
/** Retry delay when a harvester has no ore or no refinery. */
export const HARVEST_RETRY_TICKS = 40;

/** MCV unit type: deploys into the 'construction' role structure via BUILD_STRUCTURE. */
export const MCV_UNIT_ID = 'mcv';

export const FOG_UPDATE_INTERVAL_TICKS = 4;
export const AUTO_ACQUIRE_INTERVAL_TICKS = 4;
export const CHASE_REPATH_TICKS = 10;

export const PATH_MAX_EXPANSIONS = 4000;
export const MAX_UNITS_PER_COMMAND = 256;
export const MAX_BUILD_COUNT = 5;
export const MAX_PRODUCTION_QUEUE = 20;
export const MAX_WAYPOINTS = 16;
