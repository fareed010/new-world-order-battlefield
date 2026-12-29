/** Engine tuning constants. Integers only. */

import type { UnitCategory } from '@/config/units';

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

/** Repair: every REPAIR_INTERVAL_TICKS restore REPAIR_HP_PERMILLE/1000 of maxHp (min 1). */
export const REPAIR_INTERVAL_TICKS = 5;
export const REPAIR_HP_PERMILLE = 10;
/**
 * Home repair skips a unit hit within this many ticks (3 s; SIM_VERSION 73): an attacker's damage was
 * paid back from the owner's bank until the unit died (an idle base bled thousands of credits).
 */
export const REPAIR_UNDER_FIRE_TICKS = 60;
/** Entity.lastHitTick of an entity never hit (far before any tick, so no window test matches it). */
export const NEVER_HIT_TICK = -(1 << 30);
/**
 * A superweapon strike (armour ignored) deals at most this percent of a structure's max hp (SIM_VERSION
 * 73): 2200 damage removed every building in the circle, Construction Yard included, in one hit. A
 * full-hp yard survives on about 40%; damaged buildings still fall. Support-power strikes are unchanged.
 * SIM_VERSION 74: superweapon damage fields too (per tick, a share of the cap over the field's run).
 */
export const SUPERWEAPON_STRUCTURE_MAX_PCT = 60;
/** A full 0 -> maxHp repair costs this percent of the structure's cost. */
export const REPAIR_COST_PCT = 25;
/** Selling a completed structure refunds this percent of its cost, scaled by remaining hp. */
export const SELL_REFUND_PCT = 50;
export const BUILD_RADIUS_TILES = 3;

/** Base credits per ore unit before economy.harvestYieldPct. */
export const CREDITS_PER_ORE = 25;
export const HARVESTER_CAPACITY = 20;
/** Ore units taken per harvest action. */
export const HARVEST_AMOUNT = 1;
export const HARVEST_INTERVAL_TICKS = 4;
/** The same with MatchConfig.steadyWar: about three harvesters, not two, keep one War Factory busy. */
export const STEADY_HARVEST_INTERVAL_TICKS = 12;
/**
 * MatchConfig.lastingOre: ore units within HOME_ORE_REACH_TILES of every nation's start ($60,000), and the digging pace.
 * Four harvesters emptied the $25,000-30,000 there by minute six, and income halved. With more ore at the old pace it
 * doubled instead, which suited nations with dear units (Russia 79%, China 21%): slower digging keeps the sum and evens it out.
 */
export const HOME_ORE_LASTING = 2400;
/** The same with MatchConfig.finalRules ($47,500): with 2400 the home fields fed two even armies for 17 minutes, and hardly a match was decided before. */
export const HOME_ORE_FINAL = 1900;
export const HOME_ORE_REACH_TILES = 16;
export const LASTING_HARVEST_INTERVAL_TICKS = 22;
export const UNLOAD_TICKS = 10;
/** Retry delay when a harvester has no ore or no refinery. */
export const HARVEST_RETRY_TICKS = 40;

/** MCV unit type: deploys into the 'construction' role structure via BUILD_STRUCTURE. */
export const MCV_UNIT_ID = 'mcv';

export const FOG_UPDATE_INTERVAL_TICKS = 4;
export const AUTO_ACQUIRE_INTERVAL_TICKS = 4;
/** Retaliation (SIM_VERSION 19): leash-free window after being hit, and the radius of the idle group that answers. */
export const RETALIATE_TICKS = 100;
/**
 * Guard leash (SIM_VERSION 70): an idle unit that auto-acquires (or answers fire) lets its target go
 * once it is more than its sight plus this many tiles from where it stood, then walks back there.
 */
export const GUARD_LEASH_EXTRA_TILES = 4;
/** A guard whose target is gone walks back once it is more than this many tiles from its post. */
export const GUARD_RETURN_TILES = 2;
/**
 * Muzzle flash (SIM_VERSION 24): a unit that hits a target from beyond the target's own sight (artillery
 * shelling out of the fog) is revealed to the target's side, a 3x3 tile patch around it, for this long.
 */
export const MUZZLE_REVEAL_TICKS = 60;
/** PowerZone.powerId of a muzzle-flash reveal (render: not a recon circle). */
export const MUZZLE_REVEAL_ID = 'muzzle_flash';
export const RETALIATE_GROUP_TILES = 3;

// --- Direct control (SIM_VERSION 77) ---
/** Half width (subtiles) a driven unit keeps clear of walls and shores; two of them fit a one-tile gap. */
export const DRIVE_BODY_RADIUS = 80;
/** An aim line this close (subtiles) to a unit's centre goes through the unit. */
export const AIM_BODY_RADIUS = 80;
/** Aim assist: a hostile the aim line misses by at most this many subtiles is still hit. */
export const AIM_ASSIST = 96;
/** FIRE_AT points may lie outside the map (the horizon), at most this many subtiles from its origin. */
export const AIM_MAX_SUBTILES = 1 << 20;
/**
 * Automatic brake (SIM_VERSION 79): a driven unit whose seat has sent nothing for this many ticks (2 s: a
 * lost connection) stands still and holds its fire until the seat speaks again ...
 */
export const DRIVE_SILENCE_TICKS = 40;
/** ... and after this many it looks after itself, as if released. */
export const DRIVE_ABANDON_TICKS = 120;
/**
 * A vehicle on its own orders turns its hull to its target at speed >> this many heading steps (of 256) per
 * tick, at least 1 (28 degrees a second): a driver who gets round it finds its flank.
 */
export const HULL_TURN_SHIFT = 4;
/** So a client at the controls repeats its DRIVE after this many ticks without a command. */
export const DRIVE_KEEPALIVE_TICKS = 20;
/**
 * A shelled structure alerts its owner's idle units this far from its footprint (SIM_VERSION 50).
 * Playtest 8: a lone probe destroyed a Radar Dome a few tiles from ten idle tanks parked by the War
 * Factory (the 3-tile group radius never reached them). SIM_VERSION 57: 12, so units at the factory
 * exits answer an attack on a Superweapon Site placed by the one-click hint (up to ~9 tiles away).
 */
export const BASE_ALERT_TILES = 12;
export const CHASE_REPATH_TICKS = 10;
/** SIM_VERSION 82: how much room (subtiles between centres) units keep when they stand and fire, and how far they step for it. */
export const STAND_ROOM: Readonly<Record<UnitCategory, number>> = { infantry: 90, vehicle: 220, naval: 240, aircraft: 230 };
export const STAND_SEARCH_TILES = 4;
/**
 * SIM_VERSION 90 (MatchConfig.spacing, src/engine/spacing.ts), in subtiles: a path tile counts as reached this near its
 * centre, which also keeps hulls off walls; how far a standing unit gives way per tick; and how much overlap is let be.
 */
export const PATH_BOX = 64;
export const SPACING_REST_STEP = 12;
export const SPACING_SLACK = 6;
/**
 * Polish loop 41 (SIM_VERSION 51): the most deferrable A* searches (a MOVE leg's first path, a chase
 * path, a chase refresh) the whole sim runs in one tick, in unit id order; the rest wait a tick. A
 * 200-unit order used to run 200 full searches in one tick (a 100-480 ms hitch on every peer).
 */
export const PATH_SEARCHES_PER_TICK = 12;
/**
 * SIM_VERSION 113: and the most tiles those searches look at in one tick; one that has begun is finished. Twelve ways across the
 * world map were 38,000 tiles and 12-15 ms, twelve ways across a base are a few hundred.
 */
export const PATH_TILES_PER_TICK = 8000;

export const PATH_MAX_EXPANSIONS = 4000;
export const MAX_UNITS_PER_COMMAND = 256;
export const MAX_BUILD_COUNT = 5;
export const MAX_PRODUCTION_QUEUE = 20;
export const MAX_WAYPOINTS = 16;

/** Border checkpoints are evaluated (presence capture) every this many ticks. */
export const CHECKPOINT_INTERVAL_TICKS = 10;
/** The territory map is recomputed every this many ticks (and at match start). */
export const TERRITORY_INTERVAL_TICKS = 10;

/** ownerId of neutral (uncaptured) tech buildings. Never a valid player id. */
export const NEUTRAL_OWNER_ID = '';
/** A hostile ground unit within this many tiles of a held building stops the clock of a hold goal (objective.ts). */
export const HOLD_CONTEST_TILES = 3;
/** Most nations in one match (SimState.winnerMask is a 16-bit nation mask). */
export const MAX_NATIONS = 16;

/** Units board / leave a transport within this many tiles of it (so it only needs to touch the shore). */
export const TRANSPORT_REACH_TILES = 2;
/** LOAD: an idle transport searches this far from the first boarder for a water pickup tile. */
export const TRANSPORT_PICKUP_SEARCH_TILES = 12;

// --- Diplomacy (design (b)); ticks at TICK_RATE_HZ = 20 ---
/** A proposal made on tick t is live while tick < t + PROPOSAL_TTL (expiry == tick is unusable). */
export const PROPOSAL_TTL = 1200;
/** Ticks between LEAVE_ALLIANCE and the nation becoming solo (the betrayal window). */
export const LEAVE_NOTICE = 600;
/** A nation may not start leaving before joinedTick + MIN_MEMBERSHIP. */
export const MIN_MEMBERSHIP = 1200;
/** Pair cooldown after a decline or a veto. */
export const DECLINE_COOLDOWN = 1200;
/** Pair cooldown after the proposer cancels (anti-spam). */
export const CANCEL_COOLDOWN = 200;
/** A nation that left may not join any alliance for this long. */
export const REJOIN_COOLDOWN = 3600;
/** Most live outgoing proposals per nation. */
export const MAX_OUTGOING = 2;
/**
 * A nation left with no active seat (every seat sent SEAT_LEFT) is defeated this many ticks later
 * (abandonment, design (b) updateDiplomacy step 3).
 */
export const ABANDON_GRACE = 1200;
/**
 * A nation with no own structure and no MCV left (it can never build again) surrenders this many
 * ticks later (45 s): its last units are removed, so the winner never hunts stragglers for minutes
 * while they raze the winner's base (playtest 5). Any structure or MCV regained in time resets it.
 */
export const REMNANT_SURRENDER_TICKS = 900;
/**
 * A nation whose only way back is an MCV (no own structure left) surrenders this many ticks (2 min)
 * after losing its last structure unless it deploys (SIM_VERSION 33). Playtest 5: an idle MCV kept a
 * lost 1v1 open for 7+ minutes while the winner hunted it without radar.
 */
export const MCV_SURRENDER_TICKS = 2400;

// --- Production and economy guardrails (design (b) entity checks; backlog M1.10) ---
/** A guarded nation (more than one seat) sells at most one structure per this many ticks. */
export const SELL_INTERVAL = 20;
/** In a guarded nation each seat may have at most this many items queued per producer. */
export const MAX_QUEUED_PER_SEAT = 6;
