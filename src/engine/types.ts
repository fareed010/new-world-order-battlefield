/**
 * Engine state types and render-facing helpers. Pure TypeScript (no React / DOM).
 *
 * Coordinates:
 * - Tiles are integer grid cells, index = y * width + x.
 * - Positions are integer subtiles (SUBTILES_PER_TILE = 256 per tile).
 *   Units: x/y is the unit's centre point.
 *   Structures: x/y is the top-left corner of the footprint (tileX * 256, tileY * 256);
 *   the footprint covers tiles [tileX, tileX + tileW) x [tileY, tileY + tileH).
 */

import type { BlocId, CountryId, DiplomacyMode, EntityId, PartnerId, PlayerId, SeatKind, TilePos, UnitTypeId } from '@/shared/types';
import type { CountryTechTree } from '@/config/countries';
import type { TargetLayer, UnitCategory, WarheadId, WeaponDefinition } from '@/config/units';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { AbilityId } from '@/config/driving';
import type { DriveAim } from './drive';
import type { FlightState, LaunchOrder } from './drones';
import type { GuardState } from './protection';
import type { MapEvent } from './mapEvents';

// ---------------------------------------------------------------------------
// Terrain
// ---------------------------------------------------------------------------

export const Terrain = {
  Grass: 0,
  Rock: 1,
  Water: 2,
  Ore: 3,
  /** Coastal sand: passable, not buildable. */
  Beach: 4,
  /** River: impassable for ground units (like water). */
  River: 5,
  /** Shallow river crossing: passable, not buildable. */
  Ford: 6,
} as const;
export type TerrainType = (typeof Terrain)[keyof typeof Terrain];

/** Ground units may walk on grass, ore, beaches and fords. */
export function isTerrainPassable(t: number): boolean {
  return t === Terrain.Grass || t === Terrain.Ore || t === Terrain.Beach || t === Terrain.Ford;
}

/** Naval units sail on open water and rivers. */
export function isTerrainNavigable(t: number): boolean {
  return t === Terrain.Water || t === Terrain.River;
}

/** Structures may only be placed on grass. */
export function isTerrainBuildable(t: number): boolean {
  return t === Terrain.Grass;
}

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export type EntityKind = 'unit' | 'structure';

/** idle: guarding (auto-acquires). move: explicit MOVE. attack: chasing/shooting targetId. harvest: harvester automation. */
export type UnitOrder = 'idle' | 'move' | 'attack' | 'harvest' | 'capture' | 'board';

export type HarvestState =
  | 'none'
  | 'seek' // look for the nearest ore tile
  | 'to_ore' // travelling to ore
  | 'harvesting'
  | 'return' // look for the nearest refinery
  | 'to_refinery'
  | 'unloading'
  | 'waiting'; // no ore / no refinery: retries after harvestTimer ticks

/** A queued move leg; attackMove is set (only) when that leg is an attack-move. */
export interface Waypoint extends TilePos {
  attackMove?: true;
}

/** A unit under direct control (DRIVE / FIRE_AT). Held state: it lasts until the next command or a release. */
export interface DriveOrders {
  /** Index into SimState.seats of the seat at the controls. */
  seatIndex: number;
  /** 1 = forward along Entity.heading, -1 = reverse at half speed, 0 = stand. */
  throttle: -1 | 0 | 1;
  /** DrivePose.fracX / fracY. */
  fracX: number;
  fracY: number;
  /** Held trigger, or null. */
  aim: DriveAim | null;
  /** Tick of the seat's last DRIVE, FIRE_AT or USE_ABILITY for this unit (automatic brake). */
  heardTick: number;
  /** Ticks it has stood still, counted up to DRIVEN_BONUS.steadyTicks (steady aim). */
  stillTicks: number;
  /** Tick on which the seat took this unit (MatchConfig.bigFights; hashed when set). */
  sinceTick?: number;
  /** How well its enemies have its range, 0..FINAL_RULES.ranging.fullTicks (MatchConfig.finalRules; hashed when set). */
  ranged?: number;
  /** It goes at road speed (MatchConfig.finalRules; hashed when set). */
  road?: boolean;
}

/** The last use of a unit's ability. It works only while driven; the wait for the next use stays with the unit. */
export interface AbilityUse {
  id: AbilityId;
  /** Works on ticks before this one. */
  untilTick: number;
  readyTick: number;
}

export interface Entity {
  readonly id: EntityId;
  kind: EntityKind;
  typeId: string;
  ownerId: PlayerId;

  /** Subtiles. Units: centre. Structures: footprint top-left corner. */
  x: number;
  y: number;
  /** Position at the start of the current tick (render interpolation only). */
  prevX: number;
  prevY: number;
  /** Footprint in tiles (structures). Units are 1x1. */
  tileW: number;
  tileH: number;

  hp: number;
  maxHp: number;
  /** Damage reduction percent. */
  armor: number;
  sightTiles: number;
  /** 'air' for aircraft, everything else (incl. structures) is 'ground'. */
  layer: TargetLayer;

  // --- structures -------------------------------------------------------
  /** true once construction finished (always true for units). */
  complete: boolean;
  /** 0..buildTimeTicks while under construction. */
  constructionProgress: number;
  buildTimeTicks: number;
  /** FIFO of queued unit type ids; [0] is the item in progress. */
  productionQueue: UnitTypeId[];
  /**
   * ProductionItem.seatIndex (design (a)), parallel to productionQueue: the index into
   * SimState.seats of the seat that queued each item (queue caps and cancel rights).
   */
  productionSeats: number[];
  /** Ticks of progress on productionQueue[0]. */
  productionProgress: number;
  /** Cost of productionQueue[0] has been paid and it is progressing. */
  productionActive: boolean;
  /** Production structures: tile newly produced units move to (null = stay at the exit). */
  rallyPoint: TilePos | null;
  /**
   * Production structures: Mining Command's rally (design (b) SET_RALLY), used by newly produced
   * non-harvester MINING-duty units instead of rallyPoint (null = use rallyPoint). Harvesters
   * ignore both. Hashed in the 'diplomacy' part only when set.
   */
  miningRally: TilePos | null;
  /** Structures: repair in progress (clears itself at full hp). */
  repairing: boolean;
  /** Units: moves on water only (naval). */
  naval: boolean;
  /** Units: transport this unit is riding in (hidden, inert), or null. */
  transportId: EntityId | null;
  /** Border checkpoints: player currently taking it over (null = nobody) and their progress in ticks. */
  captureBy: PlayerId | null;
  captureProgress: number;

  // --- units ------------------------------------------------------------
  /** Enemy units/structures this unit destroyed. */
  kills: number;
  /** Tick this entity last took damage (NEVER_HIT_TICK = never); home repair waits REPAIR_UNDER_FIRE_TICKS after it (SIM_VERSION 73). */
  lastHitTick: number;
  /** Veterancy rank index into VETERANCY_RANKS (0 = Rookie). */
  rank: number;
  category: UnitCategory | null;
  order: UnitOrder;
  /** Attack target (order 'attack'), or refinery while returning (harvesters). */
  targetId: EntityId | null;
  /** true if targetId was auto-acquired (dropped when it leaves sight). */
  autoTarget: boolean;
  /** Final destination tile of the current move, if any. */
  moveTarget: TilePos | null;
  /** Queued (shift-click) move destinations. */
  waypoints: Waypoint[];
  /** Current path as tile indices; path[pathIndex] is the next tile to walk to. */
  path: number[];
  pathIndex: number;
  /** Tile index the current path was computed towards (-1 = none). */
  pathGoal: number;
  lastRepathTick: number;
  /**
   * A MOVE leg waiting for its A* search (SIM_VERSION 51): cmdMove no longer paths the whole group in
   * the command's tick; tickMove resolves at most PATH_SEARCHES_PER_TICK searches per tick in id order.
   */
  needsPath: boolean;
  /** Ticks until the weapon can fire again. */
  cooldown: number;
  /** Tick of the last shot (-1 = never) and its target, for muzzle flash / tracer rendering. */
  lastFireTick: number;
  lastFireTargetId: EntityId | null;
  /** Where the last shot went when it was fired at the ground (FIRE_AT; subtiles), else null. Render only. */
  lastFireAim: { readonly x: number; readonly y: number } | null;
  /** The last shot was stopped by the target's active protection. Render only. */
  lastShotStopped?: boolean;
  /** Tick this driven unit last ran over a soldier (-1 = never). Render only. */
  lastCrushTick: number;
  /** 0..7, 0 = east, increasing clockwise in screen space (y down): 2 = south, 4 = west, 6 = north. */
  facing: number;
  /**
   * The direction `facing` rounds, in 256 steps (0 = east, clockwise). For rendering, and the course a
   * driven unit keeps; hashed only while driven.
   */
  heading: number;

  // --- harvesters -------------------------------------------------------
  /** Ore units carried. */
  cargo: number;
  cargoCapacity: number;
  harvestState: HarvestState;
  harvestTimer: number;
  /** MOVE order on a harvester: resume automation on arrival. */
  resumeHarvest: boolean;
  /** Attack-move (MOVE with attackMove): engage hostiles met on the way, then walk on. */
  attackMove: boolean;
  /** Leg goal to resume after an attack-move engagement (null = none). */
  attackMoveGoal: TilePos | null;
  /**
   * Retaliation window (SIM_VERSION 19): an idle unit hit by a hostile unit attacks it back, and the
   * auto-target leash is lifted until this tick, so it can close on an attacker beyond its sight
   * (artillery). -1 = never retaliated.
   */
  retaliateUntil: number;
  /**
   * Hold position (SIM_VERSION 24): set by STOP, cleared by the next order for the unit. A holding
   * unit fires only at what is in weapon range: no auto-acquire chase, no retaliation chase.
   */
  holdPosition: boolean;
  /**
   * SIM_VERSION 64: the explicit ATTACK target (an unarmed one: a building, a harvester) the unit left
   * to answer an armed attacker; tickAttack goes back to it once that fight ends. Null = none.
   */
  resumeTargetId: EntityId | null;
  /**
   * SIM_VERSION 70: the tile (y * width + x) an idle unit stood on when it auto-acquired a target or
   * answered fire. Its chase is let go past GUARD_LEASH_EXTRA_TILES beyond its sight from here, and it
   * walks back (attack-move) instead of idling wherever the chase ended. Cleared by every explicit
   * order. -1 = none.
   */
  guardTile: number;
  /** SIM_VERSION 82: the free tile an attacker is stepping onto because another unit stood where it stopped to fire. -1 = none. */
  standTile: number;
  /**
   * SIM_VERSION 77: a player is at the controls (order stays 'idle'). The unit takes no automatic and no
   * group orders until it is released. Null = nobody.
   */
  drive: DriveOrders | null;
  /** Null until its driver first uses its ability (SIM_VERSION 79). */
  ability: AbilityUse | null;
  /** DriveOrders.ranged when its last driver left under fire: getting out and in again hides nobody (hashed when set). */
  rangedBefore?: number;

  /** Active protection, once hit (hashed when set). Read through chargesLeft (./protection). */
  guard?: GuardState;

  // --- MatchConfig.drones (hashed when set) ------------------------------
  /** A drone in the air; its target is `targetId`. */
  flight?: FlightState;
  /** A drone team's launches at its last ordered target. */
  launches?: LaunchOrder;
  /** The last shot of its drone gun. Render only. */
  droneShot?: { readonly tick: number; readonly targetId: EntityId };

  // --- World Crisis (MatchConfig.theatre; hashed when set) ---------------
  /** What it has loaded, by the index of FLIGHT_KINDS, and the tick each kind gets one more (0 = full). Absent = it launches nothing. */
  load?: number[];
  loadAt?: number[];
  battery?: BatteryState;
  /** A bit for each side's index whose people see it (Simulation.canSee). */
  seenBy?: number;
  /** A hidden unit gave itself away by launching or firing: seen like any other before this tick. */
  exposedUntil?: number;
  /** Sabotaged: down until this tick, whatever its hp. Absent once it is over. */
  downUntil?: number;
}

/** The interceptors of a structure or ship with air defence. */
export interface BatteryState {
  rounds: number;
  /** The next volley, and the next round loaded, no earlier than this. */
  readyAt: number;
  refillAt: number;
}

/** A timed area effect left by a power (damage zone or temporary vision). */
export interface PowerZone {
  kind: 'damage_over_time' | 'reveal';
  ownerId: PlayerId;
  /** Centre tile. */
  x: number;
  y: number;
  radiusTiles: number;
  /** damage_over_time only. */
  damagePerTick: number;
  /** Last tick the zone is active. */
  untilTick: number;
  /** Power that made it (render only: picks the field's look; not in the checksum, derived from the command). */
  powerId?: string;
  /** A superweapon field: damage is not cut by armour (SIM_VERSION 57; hashed when set). */
  ignoresArmor?: boolean;
  /**
   * A superweapon's field (SIM_VERSION 74; hashed when set): the ticks it damages. A structure takes at most
   * SUPERWEAPON_STRUCTURE_MAX_PCT of its max hp over the run (damagePerTick is cut to that share).
   */
  superweaponTicks?: number;
}

/** Render-only record of a power that just fired (flash / marker). */
export interface PowerEvent {
  kind: string;
  powerId: string;
  ownerId: PlayerId;
  x: number;
  y: number;
  radiusTiles: number;
  tick: number;
}

/**
 * A heavy shell in the air (MatchConfig.bigFights), aimed at a unit somebody drives: it bursts where that unit stood. Whoever
 * sees that place may be shown it; that it exists says nothing about where the gun is, so its owner must not be named.
 */
export interface IncomingShell {
  /** Subtiles. */
  x: number;
  y: number;
  radiusTiles: number;
  firedTick: number;
  landTick: number;
  ownerId: PlayerId;
  sourceId: EntityId;
  /** The driven unit it was aimed at. */
  targetId: EntityId;
  damage: number;
  warhead: WarheadId;
  /** WeaponDefinition.vs of the gun, which may be gone when the shell lands. */
  vs?: WeaponDefinition['vs'];
  /** Fired by hand: its burst spares what the shooter's nation does not see. */
  onlySeen: boolean;
}

// ---------------------------------------------------------------------------
// Players / state
// ---------------------------------------------------------------------------

export interface PlayerState {
  id: PlayerId;
  name: string;
  slot: number;
  /** Index into SimState.players (slot order). */
  index: number;
  countryId: CountryId;
  techTree: CountryTechTree;
  /** Spawn centre tile. */
  spawn: TilePos;
  credits: number;
  powerProduced: number;
  powerConsumed: number;
  /** powerConsumed > powerProduced: construction/production run at half speed, radar goes offline. */
  lowPower: boolean;
  /** Owns a completed radar structure (structure def providesRadar) and is not on low power. */
  radarOnline: boolean;
  defeated: boolean;
  /** Ticks charged since a completed superweapon structure exists, capped at superweaponChargeTicks. */
  superweaponCharge: number;
  superweaponChargeTicks: number;
  superweaponReady: boolean;
  /** Ticks until each support power (techTree.supportPowers order) is ready; 0 = ready. */
  powerCooldowns: number[];
  /** Total credits earned from ore deliveries (stat). */
  creditsHarvested: number;
  /** Total units produced (stat, excludes starting units). */
  unitsProduced: number;
  // --- post-match stats (all integer counters) ---
  /** Own units / structures destroyed (selling, MCV deploy and engineers entering do not count). */
  unitsLost: number;
  structuresLost: number;
  /** Enemy units / structures this player's weapons or powers destroyed. */
  unitsKilled: number;
  structuresKilled: number;
  /** Structures placed (incl. MCV deploys). */
  structuresBuilt: number;
  /** Territory tiles currently owned, and the most ever owned at once. */
  territoryTiles: number;
  peakTerritoryTiles: number;
  // --- alliances (design (a)/(d); hashed in the 'diplomacy' part unless noted) ---
  /** Starting bloc from MatchConfig (null = none). From config, covered by the content hash: not hashed. */
  blocId: BlocId | null;
  /** Partner whose grant is merged into techTree (backlog M2.9; null = none). From config, covered by the content hash: not hashed. */
  partnerId: PartnerId | null;
  /** Canonical alliance group id = the minimum nation index in the group (a solo nation: its own index). */
  allianceId: number;
  /** Tick the leave notice ends, or -1 when not leaving. */
  leaveAtTick: number;
  /** Tick the nation joined its current alliance (0 for starting groups and solo nations). */
  joinedTick: number;
  /** The nation may not join an alliance before this tick. */
  rejoinCooldownUntil: number;
  /** Tick every seat of the nation left, or -1. */
  abandonedAtTick: number;
  /** Tick of the nation's last SELL, or -1. */
  lastSellTick: number;
  /**
   * Tick the nation lost its last own structure, or -1 while it has one. It surrenders
   * REMNANT_SURRENDER_TICKS later (SIM_VERSION 31), or MCV_SURRENDER_TICKS later while it still has an
   * MCV and does not deploy it (SIM_VERSION 33). Hashed in 'players' once set.
   */
  baseLostAtTick: number;
  /** Alliances joined / left during the match (stats; starting groups do not count). */
  alliancesFormed: number;
  alliancesLeft: number;
}

/** Simulation.isHostile for two different owners' records (undefined = neutral or unknown). */
export function hostileNations(a: PlayerState | undefined, b: PlayerState | undefined): boolean {
  return !a || !b || a.allianceId !== b.allianceId || (b.leaveAtTick >= 0 && a.leaveAtTick < 0);
}

/**
 * A seat (design (a)): one human socket or AI controller commanding a nation. Commands carry the
 * seat id as playerId. Hashed in the 'diplomacy' part (see Simulation.stateHashParts).
 */
export interface SeatState {
  id: PlayerId;
  name: string;
  /** Index into SimState.players of the nation this seat commands. */
  nationIndex: number;
  /** Role bitmask (src/shared/roles.ts). */
  roles: number;
  /** Join order within the nation (from config; implicit seats: 0). */
  order: number;
  /** False once the relay reported SEAT_LEFT; inactive seats' commands are dropped. */
  active: boolean;
  kind: SeatKind;
  /** Tick of the last command the sim dispatched for this seat (0 at start). */
  lastCommandTick: number;
  /** Synthesised for a nation without a valid configured seat (id = nation id, all roles). */
  implicit: boolean;
}

export type MatchPhase = 'running' | 'finished';

export interface SimState {
  readonly width: number;
  readonly height: number;
  /** Terrain per tile (Terrain enum), width*height. Ore tiles become Grass when depleted. */
  readonly tiles: Uint8Array;
  /** Ore amount per tile, width*height. */
  readonly ore: Uint16Array;
  /** Structure entity id occupying each tile (0 = none). Useful for click picking. */
  readonly structureGrid: Int32Array;
  /** Sorted by ascending id. Read-only for renderers; never mutate. */
  readonly entities: readonly Entity[];
  /** Slot order. */
  readonly players: readonly PlayerState[];
  /** Every seat (valid configured ones plus implicit ones), sorted by id (code-unit order). */
  readonly seats: readonly SeatState[];
  /** Last simulated tick (-1 before the first step). */
  readonly tick: number;
  readonly phase: MatchPhase;
  /** Set when phase === 'finished'; null on a draw. Derived from winnerMask: the lowest-index winner. */
  readonly winnerId: PlayerId | null;
  /** Bit i set = nation index i won (0 while running or on a draw). At most 16 nations. */
  readonly winnerMask: number;
  /** Diplomacy mode from MatchConfig (invalid / absent = 'open'). */
  readonly diplomacy: DiplomacyMode;
  /** Largest alliance allowed: (n + 1) >> 1 for n nations. */
  readonly maxAllianceSize: number;
  /** Directed proposals, n*n indexed [from * n + to]: the tick the proposal expires (unusable from that tick on); 0 = none. */
  readonly proposalExpiry: Int32Array;
  /** Pair cooldowns, n*n indexed [a * n + b]: a may not propose to b before this tick. Decline and veto set both directions; cancel sets only canceller to target. */
  readonly pairCooldownUntil: Int32Array;
  /** What is going on on the map right now (src/engine/mapEvents.ts); always empty without MatchConfig.mapEvents. */
  readonly mapEvents: readonly MapEvent[];
  /** Heavy shells on their way to driven units, oldest first; always empty without MatchConfig.bigFights. */
  readonly incoming: readonly IncomingShell[];
}

export type { MapEvent, MapEventNews, SupplyCrate } from './mapEvents';

// ---------------------------------------------------------------------------
// Render helpers (isometric-independent)
// ---------------------------------------------------------------------------

export { SUBTILES_PER_TILE };

export function tileIndex(width: number, x: number, y: number): number {
  return y * width + x;
}

/** Tile under a unit's centre, or the top-left footprint tile of a structure. */
export function entityTile(e: Entity): TilePos {
  return { x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) };
}

/** Footprint rectangle in tiles (units: 1x1 at their tile). */
export function entityFootprint(e: Entity): { x: number; y: number; w: number; h: number } {
  const t = entityTile(e);
  return { x: t.x, y: t.y, w: e.tileW, h: e.tileH };
}

/** Centre point in subtiles (structures: centre of footprint). */
export function entityCenter(e: Entity): { x: number; y: number } {
  if (e.kind === 'structure') {
    return { x: e.x + Math.floor((e.tileW * SUBTILES_PER_TILE) / 2), y: e.y + Math.floor((e.tileH * SUBTILES_PER_TILE) / 2) };
  }
  return { x: e.x, y: e.y };
}

/** Interpolated render position in subtiles (alpha = LockstepLoop.renderAlpha). Render only. */
export function lerpPosition(e: Entity, alpha: number): { x: number; y: number } {
  return { x: e.prevX + (e.x - e.prevX) * alpha, y: e.prevY + (e.y - e.prevY) * alpha };
}

/** Ground-passable for units: terrain passable and no structure. */
export function isTilePassable(state: SimState, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= state.width || y >= state.height) return false;
  const i = y * state.width + x;
  return isTerrainPassable(state.tiles[i]) && state.structureGrid[i] === 0;
}

/** Fog values in getVisibility(). */
export const Visibility = {
  Unexplored: 0,
  Explored: 1,
  Visible: 2,
} as const;

/**
 * Why a PROPOSE_ALLIANCE from one nation to another would be dropped right now (read-only queries
 * Simulation.proposalBlock / leaveBlock, backlog M3.4: the HUD shows the reason on a disabled button).
 * The sim's own command path never reads these; it keeps its boolean checks.
 */
export type DiplomacyBlock =
  | 'locked'
  | 'unknown'
  | 'self'
  | 'defeated'
  | 'allied'
  | 'leaving'
  | 'rejoin_cooldown'
  | 'pair_cooldown'
  | 'both_grouped'
  | 'not_lead'
  | 'cap'
  | 'collusion'
  | 'pending'
  | 'max_outgoing';

/** Why a LEAVE_ALLIANCE would be dropped right now. */
export type LeaveBlock = 'locked' | 'defeated' | 'solo' | 'leaving' | 'min_membership';
