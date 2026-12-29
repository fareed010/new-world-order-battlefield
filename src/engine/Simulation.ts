/**
 * Deterministic lockstep RTS simulation. Pure TypeScript: no React, no DOM, no wall clock.
 *
 * Determinism rules (CLAUDE.md rule 3):
 * - Randomness only from Mulberry32 seeded by config.matchSeed; its state is hashed.
 * - All state is integers (subtile positions, tile coords, credits, ticks).
 *   Division is always floored/truncated; sqrt only via isqrt().
 * - Entities are processed in ascending id order. Maps are only iterated where
 *   insertion order is deterministic.
 * - Country behaviour is purely data driven (rule 4): the sim reads each player's
 *   CountryTechTree and never branches on a country id.
 *
 * Tick order (step): apply commands -> structures (construction, production) ->
 * units (orders, harvesting, combat, movement) -> remove dead -> power ->
 * superweapon charge -> defeat/victory -> fog of war. Diplomacy (proposal expiry, due leaves)
 * runs right after the commands (updateDiplomacy).
 *
 * MCV deploy: the protocol has no DEPLOY command. A BUILD_STRUCTURE whose
 * structureTypeId resolves to the 'construction' role structure (construction_yard)
 * is accepted ONLY as an MCV deploy: the player must own an idle MCV (order 'idle')
 * standing on a tile inside the requested footprint, and the footprint must be valid.
 * The MCV is removed and a completed construction yard is placed instantly, free of charge.
 */

import type {
  AskChairCommand,
  AttackCommand,
  CancelProposalCommand,
  ProposeAllianceCommand,
  RespondAllianceCommand,
  VetoProposalCommand,
  LoadCommand,
  RepairCommand,
  SellCommand,
  UnloadCommand,
  StopCommand,
  DriveCommand,
  FireAtCommand,
  ReleaseUnitCommand,
  UseAbilityCommand,
  UsePowerCommand,
  SetRallyCommand,
  BuildStructureCommand,
  BuildUnitCommand,
  CancelQueueItemCommand,
  EntityId,
  GameCommand,
  DiplomacyMode,
  MatchConfig,
  MoveCommand,
  PlayerId,
  SeatJoinedCommand,
  SeatLeftCommand,
  TilePos,
  UnitTypeId,
} from '@/shared/types';
import {
  PLAYABLE_COUNTRY_IDS,
  applyPct,
  getCountryTechTree,
  techRulesOf,
  isCountryId,
  isPartnerId,
  type ResolvedStructure,
  type ResolvedUnit,
} from '@/config/countries';
import { DRONE_RULES } from '@/config/arsenal';
import { BASE_UNITS, SUBTILES_PER_TILE, incomingOf, vsPct, type DamageClass, type Incoming, type Launch } from '@/config/units';
import { farthestAimed, farthestReach, mayHit, plainReach, reachTo } from '@/config/reach';
import { BASE_STRUCTURES, MAP_TECH_BUILDINGS, type StructureDefinition } from '@/config/structures';
import { COMMAND_TYPES, DIPLOMACY_MODES, RELAY_COMMAND_TYPES, RELAY_SEAT_ID, STATE_HASH_INTERVAL_TICKS } from '@/shared/types';
import {
  ROLE_MILITARY,
  ROLE_MINING,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  commandAllowed,
  effectiveRoles,
  isRoleMask,
  isRolePartition,
  IDLE_CHECK_TICKS,
  reduceIdle,
  reduceRoles,
  roleSetOf,
  type RoleCommand,
  type RoleMask,
  type RoleSeat,
  type RoleSet,
} from '@/shared/roles';
import { isMiningStructure, structureDuty, unitDuty } from '@/config/roles';
import { airliftRefusal, airliftUnit, landingSpot } from './airlift';
import { MapEvents, type MapEventNews } from './mapEvents';
import { Objective, validObjective, type ObjectiveStatus } from './objective';
import { placeTechSites } from './techSites';
import type { Intercept } from './theatre/airDefence';
import { otherSide, type SideIndex } from './theatre/state';
import { Theatre, isDown, type TheatreOrder, type TheatreOutcome } from './theatre/Theatre';
import type { TheatreNews } from './theatre/news';
import type { TheatreView } from './theatre/view';
import { VETERANCY_RANKS, rankForKills } from '@/config/veterancy';
import { BIG_FIGHTS } from '@/config/bigFights';
import { EXPOSED_TICKS, MAX_UNITS_PER_SIDE, THEATRE_STRUCTURES, TREASURY_INDEX, theatreFor, theatreTechTree, type TheatreDefinition, type TheatreStructureId } from '@/config/theatre';
import { FINAL_RULES, siegePct } from '@/config/finalRules';
import { ABILITIES, ABILITY_IDS, CRUSH_RADIUS, DRIVEN_BONUS, abilityOf, aimedPct, crushes, arcs, type HandGun } from '@/config/driving';
import { AIRLIFT, type PowerEffect } from '@/config/supportPowers';
import {
  AUTO_ACQUIRE_INTERVAL_TICKS,
  RETALIATE_GROUP_TILES,
  AIM_ASSIST,
  AIM_BODY_RADIUS,
  AIM_MAX_SUBTILES,
  DRIVE_ABANDON_TICKS,
  DRIVE_SILENCE_TICKS,
  HULL_TURN_SHIFT,
  BASE_ALERT_TILES,
  RETALIATE_TICKS,
  GUARD_LEASH_EXTRA_TILES,
  GUARD_RETURN_TILES,
  MUZZLE_REVEAL_ID,
  MUZZLE_REVEAL_TICKS,
  CANCEL_COOLDOWN,
  DECLINE_COOLDOWN,
  LEAVE_NOTICE,
  MAX_OUTGOING,
  MIN_MEMBERSHIP,
  PROPOSAL_TTL,
  REJOIN_COOLDOWN,
  ABANDON_GRACE,
  REMNANT_SURRENDER_TICKS,
  MCV_SURRENDER_TICKS,
  BUILD_RADIUS_TILES,
  CONSTRUCTION_YARD_BUILD_RADIUS_TILES,
  REPAIR_COST_PCT,
  REPAIR_HP_PERMILLE,
  REPAIR_UNDER_FIRE_TICKS,
  NEVER_HIT_TICK,
  SUPERWEAPON_STRUCTURE_MAX_PCT,
  REPAIR_INTERVAL_TICKS,
  SELL_REFUND_PCT,
  SELL_INTERVAL,
  MAX_QUEUED_PER_SEAT,
  CHASE_REPATH_TICKS,
  STAND_ROOM,
  STEADY_HARVEST_INTERVAL_TICKS,
  LASTING_HARVEST_INTERVAL_TICKS,
  HOME_ORE_FINAL,
  HOME_ORE_LASTING,
  HOME_ORE_REACH_TILES,
  STAND_SEARCH_TILES,
  CREDITS_PER_ORE,
  FOG_UPDATE_INTERVAL_TICKS,
  HARVESTER_CAPACITY,
  HARVEST_AMOUNT,
  HARVEST_INTERVAL_TICKS,
  HARVEST_RETRY_TICKS,
  MAP_HEIGHT,
  MAP_WIDTH,
  MAX_BUILD_COUNT,
  MAX_PRODUCTION_QUEUE,
  MAX_UNITS_PER_COMMAND,
  MAX_NATIONS,
  MAX_WAYPOINTS,
  MCV_UNIT_ID,
  NEUTRAL_OWNER_ID,
  CHECKPOINT_INTERVAL_TICKS,
  TERRITORY_INTERVAL_TICKS,
  TRANSPORT_PICKUP_SEARCH_TILES,
  TRANSPORT_REACH_TILES,
  PATH_BOX,
  PATH_MAX_EXPANSIONS,
  PATH_SEARCHES_PER_TICK,
  PATH_TILES_PER_TICK,
  UNLOAD_TICKS,
} from './constants';
import { enrichHomeOre, generateMap, loadMapDefinition } from './map';
import { assignSpawns, fieldsOf, getMapDefinition, isMapId, RANDOM_MAP_ID, startsOf } from '@/config/maps';
import { HASH_SEED, clampInt, finalizeHash, hashInt, hashString, isqrt } from './math';
import { Nearby } from './nearby';
import { Drones, forecast, hashFlight, hashLaunches, type Circle, type Forecast, type HitSide } from './drones';
import { meetHit } from './protection';
import { Pathfinder, computeComponents } from './pathfinding';
import { AIM_ONE, activeAbility, mendsAlone, sideHit, aimMiss, coverBetween, coverOf, drivePose, driveSpeed, facingOfHeading, fliesOver, handWeapon, hullsInWay, keepOff, turnHeading, headingCos, headingOf, headingSin, rangedPct, stepDrive, TRIG_ONE, type Cover, type DriveAim } from './drive';
import { Mulberry32 } from './prng';
import { Spacing } from './spacing';
import {
  Terrain,
  isTerrainBuildable,
  isTerrainNavigable,
  isTerrainPassable,
  hostileNations,
  type DiplomacyBlock,
  type DriveOrders,
  type Entity,
  type HarvestState,
  type IncomingShell,
  type LeaveBlock,
  type MapEvent,
  type MatchPhase,
  type PlayerState,
  type PowerEvent,
  type PowerZone,
  type SeatState,
  type SimState,
  type UnitOrder,
} from './types';

const S = SUBTILES_PER_TILE;
const HALF = Math.floor(S / 2);

const ORDER_CODES: Record<UnitOrder, number> = { idle: 0, move: 1, attack: 2, harvest: 3, capture: 4, board: 5 };
const HARVEST_CODES: Record<HarvestState, number> = {
  none: 0,
  seek: 1,
  to_ore: 2,
  harvesting: 3,
  return: 4,
  to_refinery: 5,
  unloading: 6,
  waiting: 7,
};

const hasOwn = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
/** In a player's hands with how far it does all its damage (handWeapon). */
type Weapon = NonNullable<ResolvedUnit['weapon']> & Partial<Pick<HandGun, 'full'>>;
/** Command types a seat may issue (everything except the relay-only ones). Lookup only. */
const SEAT_COMMAND_TYPES: ReadonlySet<string> = new Set(
  COMMAND_TYPES.filter((t) => !(RELAY_COMMAND_TYPES as readonly string[]).includes(t)),
);
const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

interface MutableSimState {
  width: number;
  height: number;
  tiles: Uint8Array;
  ore: Uint16Array;
  structureGrid: Int32Array;
  entities: Entity[];
  players: PlayerState[];
  seats: SeatState[];
  tick: number;
  phase: MatchPhase;
  winnerId: PlayerId | null;
  winnerMask: number;
  diplomacy: DiplomacyMode;
  maxAllianceSize: number;
  proposalExpiry: Int32Array;
  pairCooldownUntil: Int32Array;
  mapEvents: readonly MapEvent[];
  incoming: IncomingShell[];
}

export interface BuildableStructureInfo {
  def: ResolvedStructure;
  available: boolean;
  reason?: string;
}

export interface BuildableUnitInfo {
  def: ResolvedUnit;
  available: boolean;
  /** Suggested producer (own completed matching structure with the shortest queue), or null. */
  producerId: EntityId | null;
  reason?: string;
}

export interface ProductionQueueInfo {
  producerId: EntityId;
  producerTypeId: string;
  /** Queued unit type ids; [0] is the current item. */
  queue: readonly UnitTypeId[];
  /** Ticks of progress on queue[0] (0 when not started). */
  progress: number;
  /** buildTimeTicks of queue[0] (0 when the queue is empty). */
  total: number;
  /** queue[0] is waiting for credits before it can start. */
  waitingForFunds: boolean;
}

/** Per-tile placement preview for the build ghost (render-side; never affects the sim). */
export interface PlacementPreview {
  /** Whole placement would be accepted by BUILD_STRUCTURE right now. */
  ok: boolean;
  /** Why not, when !ok (e.g. 'Too far from base', 'Insufficient funds'). */
  reason: string | null;
  w: number;
  h: number;
  /** Row-major w*h: 1 = tile free (buildable terrain, in bounds, unoccupied), 0 = blocked/occupied. */
  tiles: Uint8Array;
}

export interface ConstructionInfo {
  structureId: EntityId;
  typeId: string;
  progress: number;
  total: number;
}

/** Periodic state hashes kept for late desync reports. */
const STATE_HASH_HISTORY = 16;
/** How many rings out findExitTile looks for a free tile on a producer's screen-down side. */
const EXIT_MAX_RING = 4;

export interface StateHashRecord {
  tick: number;
  hash: number;
  /** Section hashes in STATE_HASH_PARTS order. */
  parts: number[];
}

/** The trucks of an ore convoy belong to nobody, so no nation's tech tree changes them. Soft-skinned: a fast scout can hunt them. */
const CONVOY_TRUCK: ResolvedUnit = { ...BASE_UNITS.harvester, armor: 0, armorClass: 'light', name: 'Convoy Truck', description: 'Carries ore across the front. Destroy it to take the ore.', exclusive: false, replaces: null, appliedModifiers: [] };

/** ringWalkDistance for a refinery whose ring the BFS never reached. */
const UNREACHED_WALK = 0x7fffffff;

/** A unit with those it brings along. */
const unitSize = (u: ResolvedUnit | undefined): number => 1 + (u?.carries?.reduce((n, c) => n + c.count, 0) ?? 0);

export class Simulation {
  readonly config: MatchConfig;
  private readonly st: MutableSimState;
  private readonly prng: Mulberry32;
  private nextId = 1;
  private readonly byId = new Map<EntityId, Entity>();
  private readonly playersById = new Map<PlayerId, PlayerState>();
  /** Lookup only (never iterated): hashed/ordered walks use st.seats (sorted by id). */
  private readonly seatsById = new Map<PlayerId, SeatState>();
  /** Lookup only: seat id -> index into st.seats (ProductionItem.seatIndex). */
  private readonly seatIndexById = new Map<PlayerId, number>();
  /**
   * Seats per nation (index order), fixed at start. A nation with more than one seat is "guarded":
   * the seat-arbitration rules of M1.10 (queue priority and per-seat cap, SELL rate limit and the
   * last-yard rule) apply only there, so single-seat nations play exactly as before.
   */
  /**
   * True when a validated seat has kind 'ai' (online AI nations, M2.5): the hash then carries the
   * trailing 'ai' part, read from `aiHashSource` (the LocalAIDriver every client runs). Fixed at start.
   */
  private hasAiSeats = false;
  private aiHashSource: (() => number) | null = null;
  private readonly visibility = new Map<PlayerId, Uint8Array>();
  /** Buildings each nation has seen: they stay where they were, so it may order an attack on them later. Not hashed: it follows from the fog. */
  private readonly sighted = new Map<PlayerId, Set<EntityId>>();
  /** Hostile buildings that jam drones, as each nation last saw them: one that is gone stays until its place is seen again. */
  private readonly jamSites = new Map<PlayerId, Map<EntityId, { readonly place: Entity; readonly owner: PlayerId; readonly circle: Circle }>>();
  /** The free unit each building brought. Not hashed: it follows from the entities, which are. */
  private readonly freeUnitOf = new Map<EntityId, EntityId>();
  /** Territory owner per tile: 0 = nobody / contested, else player index + 1. */
  private territory: Uint8Array = new Uint8Array(0);
  private territoryScratch: Int32Array = new Int32Array(0);
  private territoryVersion = 0;
  /** Recent periodic state hashes (newest last); not part of the hashed state itself. */
  private stateHashes: StateHashRecord[] = [];
  /** Timed power zones (in checksum). */
  private zones: PowerZone[] = [];
  /** Recent power firings for rendering only (not part of the simulation state). */
  private powerEvents: PowerEvent[] = [];
  /** Only with MatchConfig.mapEvents. */
  private readonly mapEvents: MapEvents | null = null;
  private readonly objective: Objective | null = null;
  /** Only with MatchConfig.theatre. */
  private readonly theatre: Theatre | null = null;
  /** The four roles, or the eight chairs of a theatre. */
  private readonly roles: RoleSet;
  /** Ticks a harvester digs for one HARVEST_AMOUNT. */
  private readonly harvestInterval: number;
  /** Only with MatchConfig.spacing. */
  private readonly spacing: Spacing | null = null;
  /** Null without MatchConfig.drones. */
  private readonly drones: Drones | null = null;
  /** MatchConfig.bigFights. */
  private readonly big: boolean;
  /** MatchConfig.finalRules. */
  private readonly final: boolean;
  /** Units of all nations aiming at each entity, counted anew at the start of updateUnits (not state). */
  private readonly aimers = new Map<EntityId, number>();
  /** Where everybody stands, while updateUnits runs; null: look through the whole list. Built anew each tick, not state. */
  private near: Nearby | null = null;
  private readonly nearby: Nearby;
  private readonly pathfinder: Pathfinder;
  /** Static terrain connectivity per movement domain (computed once at map load; -1 = not traversable). */
  private readonly groundComp: Int32Array;
  private readonly waterComp: Int32Array;
  /** A* expansion cap: large enough to reach any goal in the start's component on this map. */
  private readonly pathMaxExpansions: number;
  /** Deferrable A* searches left this tick (PATH_SEARCHES_PER_TICK, reset in updateUnits; not state). */
  private pathBudget = 0;
  /** Tiles those searches may still look at this tick (PATH_TILES_PER_TICK); the last one may go past it. */
  private pathTiles = 0;
  /** Whose turn it is: whoever has looked for a tile to fire from gets his way there in the same tick, or he would look again in the next. */
  private pathTurn = -1;
  /** Unit types delivered as freeUnit by 'refinery' role structures (data driven). */
  private readonly harvesterTypes = new Set<string>();
  private readonly strHashCache = new Map<string, number>();
  // BFS scratch
  private readonly bfsSeen: Uint32Array;
  private bfsStamp = 0;
  private readonly bfsQueue: Int32Array;
  /** BFS steps from the start, valid where bfsSeen holds the current stamp (refineriesByDistance). */
  private readonly bfsDist: Int32Array;
  /** How many tiles of bfsQueue the last walkDistances reached. */
  private bfsTail = 0;
  /**
   * Own scratch for the placement pocket check (sealsPocket): placement previews run it from the UI
   * on one client only, so it never touches the BFS scratch the simulation itself uses.
   */
  private readonly pocketSeen: Uint32Array;
  private pocketStamp = 0;
  /** How many tiles the last flood fill that ended by itself found. */
  private pocketSize = 0;
  private readonly pocketQueue: Int32Array;

  constructor(config: MatchConfig) {
    this.config = config;
    this.prng = new Mulberry32(config.matchSeed >>> 0);
    const sorted = [...config.players].sort((a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const nations = sorted.filter((p, i) => p.id !== NEUTRAL_OWNER_ID && sorted.findIndex((o) => o.id === p.id) === i);
    // Country maps are static data; anything else (incl. unknown ids) falls back to the seeded procedural map.
    const map =
      isMapId(config.mapId) && config.mapId !== RANDOM_MAP_ID
        ? loadMapDefinition(
            getMapDefinition(config.mapId),
            startsOf(getMapDefinition(config.mapId), config.finalRules === true, nations.length),
            fieldsOf(getMapDefinition(config.mapId), config.finalRules === true, nations.length),
          )
        : generateMap(this.prng, MAP_WIDTH, MAP_HEIGHT);
    const n = map.width * map.height;
    this.pathfinder = new Pathfinder(map.width, map.height);
    this.nearby = new Nearby(map.width, map.height);
    this.roles = roleSetOf(config);
    this.harvestInterval = config.lastingOre === true ? LASTING_HARVEST_INTERVAL_TICKS : config.steadyWar === true ? STEADY_HARVEST_INTERVAL_TICKS : HARVEST_INTERVAL_TICKS;
    this.big = config.bigFights === true;
    this.final = config.finalRules === true;
    if (config.spacing === true) {
      this.spacing = new Spacing({
        width: map.width,
        height: map.height,
        passable: (e, i) => this.passFor(e)(i),
        fixed: (e) => this.isDriven(e) || (e.order === 'harvest' && (e.harvestState === 'harvesting' || e.harvestState === 'unloading')),
        mayStandAt: (e, x, y) => this.keepsRange(e, x, y),
      });
    }
    this.groundComp = computeComponents(map.width, map.height, (i) => isTerrainPassable(map.tiles[i]));
    this.waterComp = computeComponents(map.width, map.height, (i) => isTerrainNavigable(map.tiles[i]));
    this.pathMaxExpansions = Math.max(PATH_MAX_EXPANSIONS, n);
    this.bfsSeen = new Uint32Array(n);
    this.bfsQueue = new Int32Array(n);
    this.bfsDist = new Int32Array(n);
    this.pocketSeen = new Uint32Array(n);
    this.pocketQueue = new Int32Array(n);

    this.st = {
      width: map.width,
      height: map.height,
      tiles: map.tiles,
      ore: map.ore,
      structureGrid: new Int32Array(n),
      entities: [],
      players: [],
      seats: [],
      tick: -1,
      phase: 'running',
      winnerId: null,
      winnerMask: 0,
      diplomacy: (DIPLOMACY_MODES as readonly unknown[]).includes(config.diplomacy) ? (config.diplomacy as DiplomacyMode) : 'open',
      maxAllianceSize: 0,
      proposalExpiry: new Int32Array(0),
      pairCooldownUntil: new Int32Array(0),
      mapEvents: [],
      incoming: [],
    };
    const crisis = theatreFor(config);
    if (crisis) {
      this.st.ore.fill(0);
      this.theatre = new Theatre(
        {
          state: this.st,
          entity: (id) => this.byId.get(id),
          strHash: (s) => this.strHash(s),
          defOf: (e) => (e.kind === 'unit' ? this.getUnitDef(e) : this.getStructureDef(e)),
          inSight: (side, e) => this.seenBy(this.st.players[side].id, e),
          strike: (e, damage, side, capPct) => {
            const hit = this.warheadDamage(damage, { warhead: 'he_shell' }, e);
            this.damage(e, capPct !== undefined && e.kind === 'structure' ? Math.min(hit, applyPct(e.maxHp, capPct)) : hit, null, this.st.players[side].id);
          },
          cripple: (e, pct, side) => this.damage(e, Math.min(applyPct(e.maxHp, pct), e.hp - 1), null, this.st.players[side].id, true),
          transfer: (e, to) => this.transferBase(e, to < 0 ? NEUTRAL_OWNER_ID : this.st.players[to].id),
          sell: (e) => {
            const owner = this.playersById.get(e.ownerId)!;
            const unit = this.getUnitDef(e);
            if (!unit) return this.sell(owner, e);
            this.charge(owner, unitDuty(unit), -Math.floor((applyPct(unit.cost, SELL_REFUND_PCT) * e.hp) / Math.max(1, e.maxHp)));
            e.hp = 0;
          },
          restore: (site) => {
            const def = THEATRE_STRUCTURES[site.typeId as TheatreStructureId];
            if (this.footprintError(NEUTRAL_OWNER_ID, site.x, site.y, def.footprint.w, def.footprint.h, -1, undefined, def.placement === 'water')) return null;
            return this.placeStructure({ id: NEUTRAL_OWNER_ID }, def, site.x, site.y, true);
          },
          deliver: (side, typeId, at) => {
            const p = this.st.players[side];
            const def = p.techTree.units[typeId];
            if (!def || !this.hasRoomFor(p, def)) return false;
            this.produce(p, def, at);
            return true;
          },
          sail: (e, to) => {
            this.clearOrders(e);
            e.order = 'move';
            this.deferPath(e, to);
          },
          revealZones: (side) => [...this.theatre!.revealers(side), ...this.zones.filter((z) => z.kind === 'reveal' && z.ownerId === this.st.players[side].id)],
        },
        crisis.id,
        config.matchSeed,
      );
    }

    if (config.drones === true) {
      this.drones = new Drones({
        state: this.st,
        entity: (id) => this.byId.get(id),
        unitDef: (e) => this.getUnitDef(e),
        structureDef: (e) => this.getStructureDef(e),
        isHostile: (a, b) => this.isHostile(a, b),
        sees: (nation, e) => this.seenBy(nation, e) && !this.isHiddenFrom(nation, e),
        isTarget: (e) => e.hp > 0 && e.transportId === null && !this.isTechStructure(e),
        inSmoke: (e) => this.inSmoke(e),
        isFlown: (e) => this.isFlown(e),
        hasPower: (nation) => this.playersById.get(nation)?.lowPower === false,
        defeated: (nation) => this.playersById.get(nation)?.defeated !== false,
        strike: (drone, t, side) => this.strikeWithDrone(drone, t, side),
        giveBack: (team, seatIndex) => this.giveBack(team, seatIndex),
      });
    }

    const spawnOf = assignSpawns(map.spawns, nations);
    if (config.lastingOre === true) enrichHomeOre(map, nations.map((_, i) => map.spawns[spawnOf[i]]), HOME_ORE_REACH_TILES, config.finalRules === true ? HOME_ORE_FINAL : HOME_ORE_LASTING);
    const rules = techRulesOf(config);
    sorted.forEach((p, index) => {
      if (this.playersById.has(p.id) || p.id === NEUTRAL_OWNER_ID) return; // duplicate / reserved id: ignore
      const countryId = isCountryId(p.countryId) ? p.countryId : PLAYABLE_COUNTRY_IDS[0]; // unknown id: the first playable country (M4.1)
      // Partner grant (backlog M2.9): any known partner value is merged; absent / null / unknown = none.
      const partnerId = isPartnerId(p.partnerId) ? p.partnerId : null;
      const side = crisis?.sides[index];
      const tree = side ? theatreTechTree(countryId, config.drones === true) : getCountryTechTree(countryId, partnerId, rules);
      const techTree = config.airlift === true ? { ...tree, supportPowers: [...tree.supportPowers, AIRLIFT] } : tree;
      const spawn = side?.home ?? map.spawns[spawnOf[nations.indexOf(p)]];
      const player: PlayerState = {
        id: p.id,
        name: p.name,
        slot: p.slot,
        index,
        countryId,
        techTree,
        spawn: { x: spawn.x, y: spawn.y },
        credits: side ? side.purses[TREASURY_INDEX] : techTree.economy.startingCredits,
        powerProduced: 0,
        powerConsumed: 0,
        lowPower: false,
        radarOnline: side !== undefined, // in a theatre nothing switches it off
        defeated: false,
        superweaponCharge: 0,
        superweaponChargeTicks: techTree.superweapon.chargeTicks,
        superweaponReady: false,
        powerCooldowns: techTree.supportPowers.map((sp) => sp.cooldownTicks),
        creditsHarvested: 0,
        unitsLost: 0,
        structuresLost: 0,
        unitsKilled: 0,
        structuresKilled: 0,
        structuresBuilt: 0,
        territoryTiles: 0,
        peakTerritoryTiles: 0,
        unitsProduced: 0,
        blocId: typeof p.blocId === 'string' && p.blocId.length > 0 ? p.blocId : null,
        partnerId,
        allianceId: index,
        leaveAtTick: -1,
        joinedTick: 0,
        rejoinCooldownUntil: 0,
        abandonedAtTick: -1,
        lastSellTick: -1,
        baseLostAtTick: -1,
        alliancesFormed: 0,
        alliancesLeft: 0,
      };
      this.st.players.push(player);
      this.playersById.set(p.id, player);
      this.visibility.set(p.id, new Uint8Array(n));
      for (const sid of techTree.structureIds) {
        const sd = techTree.structures[sid];
        if (sd.role === 'refinery' && sd.freeUnit) this.harvesterTypes.add(sd.freeUnit);
      }
    });
    this.st.players.forEach((pl, i) => (pl.index = i));
    if (this.st.players.length > MAX_NATIONS) throw new Error(`Simulation: at most ${MAX_NATIONS} nations (got ${this.st.players.length})`);
    this.initAlliances();
    this.initSeats(config.seats);

    // Pre-placed construction yard + starting units.
    for (const player of this.st.players) {
      const yardDef = this.constructionDef(player);
      if (!yardDef) continue;
      const ax = clampInt(player.spawn.x - Math.floor(yardDef.footprint.w / 2), 0, this.st.width - yardDef.footprint.w);
      const ay = clampInt(player.spawn.y - Math.floor(yardDef.footprint.h / 2), 0, this.st.height - yardDef.footprint.h);
      const yard = this.placeStructure(player, yardDef, ax, ay, true);
      for (const su of player.techTree.startingUnits) {
        const ud = hasOwn(player.techTree.units, su.unitTypeId) ? player.techTree.units[su.unitTypeId] : null;
        if (!ud) continue;
        for (let k = 0; k < su.count; k++) this.spawnUnitNear(player, ud, yard);
      }
    }
    if (this.theatre) this.placeSites(this.theatre, crisis!);
    else this.placeNeutralTechBuildings();
    this.territory = new Uint8Array(this.st.width * this.st.height);
    this.territoryScratch = new Int32Array(this.st.width * this.st.height);
    if (!this.theatre) {
      this.updateTerritory();
      this.updatePower();
    }
    this.updateFog();
    if (config.mapEvents === true) {
      this.mapEvents = new MapEvents(
        {
          state: this.st,
          isHostile: (a, b) => this.isHostile(a, b),
          sendTruck: (route, hp) => this.sendTruck(route, hp),
          entity: (id) => this.byId.get(id),
          retire: (e) => (e.hp = 0),
          territoryAt: (i) => this.territory[i],
        },
        config.matchSeed,
      );
      this.st.mapEvents = this.mapEvents.active;
    }
    const goal = validObjective(config.objective, (id) => this.playersById.has(id));
    if (goal) this.objective = new Objective({ state: this.st, isAllied: (a, b) => this.isAllied(a, b), isHostile: (a, b) => this.isHostile(a, b) }, goal);
  }

  /** The bases and forces a theatre starts with. A state's own bases are neutral until it opens them to a side. */
  private placeSites(theatre: Theatre, { sites, sides }: TheatreDefinition): void {
    for (const site of sites) {
      const def = THEATRE_STRUCTURES[site.typeId as TheatreStructureId];
      const owner = this.st.players[theatre.startOwner(site)] ?? { id: NEUTRAL_OWNER_ID };
      const error = def ? this.footprintError(owner.id, site.x, site.y, def.footprint.w, def.footprint.h, -1, undefined, def.placement === 'water') : 'unknown type';
      if (error) throw new Error(`Theatre site ${site.id}: ${error}`);
      theatre.sitePlaced(site.id, this.placeStructure(owner, def, site.x, site.y, true));
    }
    sides.forEach((side, i) => {
      const p = this.st.players[i];
      for (const u of side.units) for (let k = 0; k < u.count; k++) this.produce(p, p.techTree.units[u.typeId], u);
    });
    // Where the bases stand is public geography.
    for (const e of this.st.entities) {
      if (e.kind !== 'structure') continue;
      const [x, y] = [Math.floor(e.x / S), Math.floor(e.y / S)];
      for (const p of this.st.players) for (let ty = y; ty < y + e.tileH; ty++) this.visibility.get(p.id)!.fill(1, ty * this.st.width + x, ty * this.st.width + x + e.tileW);
    }
    theatre.started();
  }

  /** The match's special goal and how far it is, or null when only defeating every rival wins. */
  get objectiveStatus(): ObjectiveStatus | null {
    return this.objective?.status ?? null;
  }

  /** What happened with the events on the map after `sinceTick`, for announcements. Render only. */
  getMapEventNews(sinceTick: number): readonly MapEventNews[] {
    return this.mapEvents?.news.filter((n) => n.tick > sinceTick) ?? [];
  }

  /** The tick until which this nation sees the whole map (a satellite it took), or -1. */
  mapIntelUntil(playerId: PlayerId): number {
    let until = -1;
    for (const i of this.mapEvents?.intel ?? []) if (this.sharesVision(i.playerId, playerId)) until = Math.max(until, i.untilTick);
    return until;
  }

  /** A neutral ore truck on its way along `route`, full to the brim. */
  private sendTruck(route: readonly TilePos[], hp: number): Entity | null {
    const def = CONVOY_TRUCK;
    const e = this.baseEntity({ id: NEUTRAL_OWNER_ID }, 'unit', def.id);
    e.x = e.prevX = route[0].x * S + HALF;
    e.y = e.prevY = route[0].y * S + HALF;
    e.hp = e.maxHp = hp;
    e.armor = def.armor;
    e.sightTiles = def.sightTiles;
    e.category = def.category;
    e.cargo = e.cargoCapacity = HARVESTER_CAPACITY;
    e.order = 'move';
    this.setPath(e, route[1]);
    if (e.path.length === 0) return null;
    e.waypoints = route.slice(2).map(({ x, y }) => ({ x, y }));
    return this.addEntity(e);
  }

  // -------------------------------------------------------------------------
  // Hostility (design (d)). O(1), deterministic: derived only from hashed nation state.
  // Without starting blocs or diplomacy every nation is its own alliance, so these reduce to
  // isAllied = (a === b), isHostile = (a !== b), sharesVision = (a === b): the free-for-all.
  // -------------------------------------------------------------------------

  /**
   * Starting alliances (design (d)). 'blocs' and 'locked': nations in slot (= index) order join their
   * bloc's group while it is below maxAllianceSize, otherwise they start solo. 'open': all solo.
   * Group ids are canonical (minimum member index); no RNG draws.
   */
  private initAlliances(): void {
    const st = this.st;
    const n = st.players.length;
    st.maxAllianceSize = (n + 1) >> 1;
    st.proposalExpiry = new Int32Array(n * n);
    st.pairCooldownUntil = new Int32Array(n * n);
    for (const p of st.players) p.allianceId = p.index;
    if (st.diplomacy === 'open') return;
    for (const p of st.players) {
      if (p.blocId === null) continue;
      // Earlier nations of the same bloc (index order); the first one founded the bloc's group.
      let group = -1;
      let size = 0;
      for (let j = 0; j < p.index; j++) {
        const q = st.players[j];
        if (q.blocId !== p.blocId) continue;
        if (group < 0) group = q.allianceId;
        if (q.allianceId === group) size++;
      }
      if (group >= 0 && size < st.maxAllianceSize) p.allianceId = group;
    }
    this.canonicalizeAlliances();
  }

  /**
   * Seats (design (a)), validated identically on every client and independently of the order of
   * MatchConfig.seats:
   * - an entry is dropped unless it is an object with a string id that is not '', not
   *   RELAY_SEAT_ID and not any nation's id; a known nationId; roles an integer in 0..ALL_ROLES;
   *   order an integer >= 0; kind 'human' or 'ai' (a non-string name becomes the id);
   * - every entry whose id occurs more than once in the list is dropped (all copies);
   * - per nation, seats are ranked by (order, id); those past MAX_SEATS_PER_NATION are dropped;
   * - if a nation's remaining roles are not a partition of ALL_ROLES, they are replaced by
   *   effectiveRoles(the configured roles as claims, in rank order);
   * - every nation left without a seat gets an implicit seat {id: nationId, roles: ALL_ROLES, order: 0}.
   * With `seats` absent or empty every seat is implicit, which behaves (and hashes) exactly like
   * the pre-seat engine.
   */
  private initSeats(raw: unknown): void {
    const st = this.st;
    const entries: unknown[] = Array.isArray(raw) ? raw : [];
    const idCount = new Map<string, number>();
    for (const e of entries) {
      const id = e !== null && typeof e === 'object' ? (e as { id?: unknown }).id : undefined;
      if (typeof id === 'string') idCount.set(id, (idCount.get(id) ?? 0) + 1);
    }
    const perNation: SeatState[][] = st.players.map(() => []);
    for (const e of entries) {
      if (e === null || typeof e !== 'object') continue;
      const c = e as Record<string, unknown>;
      const id = c.id;
      if (typeof id !== 'string' || id === '' || id === RELAY_SEAT_ID || id === NEUTRAL_OWNER_ID) continue;
      if (idCount.get(id) !== 1 || this.playersById.has(id)) continue;
      const nation = typeof c.nationId === 'string' ? this.playersById.get(c.nationId) : undefined;
      const vacant = this.roles.botHeir && c.vacant === true && c.kind === 'human';
      if (!nation || !isRoleMask(c.roles, this.roles) || (vacant && c.roles !== 0) || !isInt(c.order) || c.order < 0) continue;
      if (c.kind !== 'human' && c.kind !== 'ai') continue;
      perNation[nation.index].push({
        id,
        name: typeof c.name === 'string' ? c.name : id,
        nationIndex: nation.index,
        roles: c.roles,
        order: c.order,
        active: !vacant,
        kind: c.kind,
        lastCommandTick: 0,
        implicit: false,
      });
    }
    const seats: SeatState[] = [];
    for (const p of st.players) {
      const list = perNation[p.index].sort((a, b) => a.order - b.order || byCodeUnits(a.id, b.id));
      list.length = Math.min(list.length, this.roles.maxSeats);
      if (list.length === 0) {
        list.push({
          id: p.id,
          name: p.name,
          nationIndex: p.index,
          roles: this.roles.all,
          order: 0,
          active: true,
          kind: 'human',
          lastCommandTick: 0,
          implicit: true,
        });
      } else if (!isRolePartition(list.map((s) => s.roles), this.roles)) {
        const roles = effectiveRoles(list.map((s) => s.roles), this.roles);
        list.forEach((s, i) => (s.roles = roles[i]));
      }
      seats.push(...list);
    }
    seats.sort((a, b) => byCodeUnits(a.id, b.id));
    st.seats = seats;
    for (const s of seats) this.seatsById.set(s.id, s);
    seats.forEach((s, i) => this.seatIndexById.set(s.id, i));
    this.hasAiSeats = seats.some((s) => s.kind === 'ai' && !s.implicit);
  }

  /**
   * Source of the 'ai' hash part (design (j)): the private state of the AI controllers that run
   * outside the sim. Only consulted in matches with AI seats; with none registered the part is a
   * constant. The source must be deterministic (same value on every client at the same tick).
   */
  setAiHashSource(source: (() => number) | null): void {
    this.aiHashSource = source;
  }

  /** Re-labels every group with its minimum member index (call after any membership change). */
  private canonicalizeAlliances(): void {
    const players = this.st.players;
    const minOf = new Int32Array(players.length).fill(-1);
    for (const p of players) if (minOf[p.allianceId] < 0) minOf[p.allianceId] = p.index;
    for (const p of players) p.allianceId = minOf[p.allianceId];
  }

  /** Alliance group of a nation, or null for the neutral owner and unknown ids. */
  private allianceOf(id: PlayerId): number | null {
    const p = id === NEUTRAL_OWNER_ID ? undefined : this.playersById.get(id);
    return p ? p.allianceId : null;
  }

  /** True while the nation is serving a leave notice (leaveAtTick >= 0; defeat resets it to -1). */
  private isLeaving(id: PlayerId): boolean {
    const p = id === NEUTRAL_OWNER_ID ? undefined : this.playersById.get(id);
    return p !== undefined && p.leaveAtTick >= 0;
  }

  /** Same nation, or both non-neutral nations in the same alliance. */
  isAllied(a: PlayerId, b: PlayerId): boolean {
    if (a === b) return true;
    if (a === NEUTRAL_OWNER_ID || b === NEUTRAL_OWNER_ID) return false;
    const ga = this.allianceOf(a);
    return ga !== null && ga === this.allianceOf(b);
  }

  /**
   * May `a` attack `b`? Asymmetric betrayal rule: the remaining members may fire on a nation in its
   * leave notice at once; the leaver may not fire on them until the notice ends.
   */
  isHostile(a: PlayerId, b: PlayerId): boolean {
    // A crisis is between two sides: a neutral state's bases are nobody's enemy.
    if (this.theatre && (a === NEUTRAL_OWNER_ID || b === NEUTRAL_OWNER_ID)) return false;
    return a !== b && hostileNations(this.playersById.get(a), this.playersById.get(b));
  }

  /** Does `b` see what `a`'s entities see? Same nation, or allied with neither leaving. */
  sharesVision(a: PlayerId, b: PlayerId): boolean {
    return a === b || (this.isAllied(a, b) && !this.isLeaving(a) && !this.isLeaving(b));
  }

  /** True when some pair of the given nations is hostile in either direction (a contested hold). */
  private hasHostilePair(ids: readonly PlayerId[]): boolean {
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        if (this.isHostile(ids[i], ids[j]) || this.isHostile(ids[j], ids[i])) return true;
      }
    }
    return false;
  }

  /** Units of `ownerId` that do not block `placer`'s footprints and are pushed out like own units. */
  private placementFriendly(placer: PlayerId, ownerId: PlayerId): boolean {
    return placer === ownerId || (this.isAllied(placer, ownerId) && !this.isLeaving(ownerId));
  }

  // -------------------------------------------------------------------------
  // Diplomacy (design (b)). Proposals are stored lead/solo -> solo/lead in proposalExpiry
  // [from * n + to]; a proposal is live iff its expiry > tick. Group ids are canonical, so the lead
  // of group g is players[g]. No RNG draws; every loop runs in nation index order.
  // (PRES-only gating arrives with seats and roles in M1.7/M1.8: today every nation is its own
  // implicit seat holding every role.)
  // -------------------------------------------------------------------------

  /** A known, non-neutral nation by id (any value), or null. */
  private nationById(id: unknown): PlayerState | null {
    if (typeof id !== 'string' || id === NEUTRAL_OWNER_ID) return null;
    return this.playersById.get(id) ?? null;
  }

  private groupSize(g: number): number {
    let n = 0;
    for (const p of this.st.players) if (p.allianceId === g) n++;
    return n;
  }

  /**
   * Non-defeated members of group g. A defeated member keeps its frozen membership (it shares the
   * group's win) but fills no alliance slot: proposals and the size cap count only the living
   * (polish loop 39: a survivor whose ally died could never ally again).
   */
  private liveGroupSize(g: number): number {
    let n = 0;
    for (const p of this.st.players) if (p.allianceId === g && !p.defeated) n++;
    return n;
  }

  /**
   * The nation itself when solo, else the lead of its group: the lowest-index non-defeated member
   * (a defeated member keeps its frozen membership, so allianceId stays the minimum index including
   * it, but it can no longer speak for the group). If every member is defeated, the canonical id.
   */
  private leadOf(p: PlayerState): PlayerState {
    for (const q of this.st.players) if (q.allianceId === p.allianceId && !q.defeated) return q;
    return this.st.players[p.allianceId];
  }

  private proposalLive(from: PlayerState, to: PlayerState): boolean {
    return this.st.proposalExpiry[from.index * this.st.players.length + to.index] > this.st.tick;
  }

  private clearProposal(from: PlayerState, to: PlayerState): void {
    this.st.proposalExpiry[from.index * this.st.players.length + to.index] = 0;
  }

  /** Sets the (symmetric) pair cooldown to at least `until`. */
  private setPairCooldown(a: PlayerState, b: PlayerState, until: number): void {
    const n = this.st.players.length;
    const t = this.st.pairCooldownUntil;
    t[a.index * n + b.index] = Math.max(t[a.index * n + b.index], until);
    t[b.index * n + a.index] = Math.max(t[b.index * n + a.index], until);
  }

  /**
   * Every PROPOSE condition except the outgoing-proposal limit (design (b)), for a proposal between
   * `a` and `b` in either direction:
   * - both alive, different groups, neither leaving or in its rejoin cooldown, pair cooldown over;
   * - at least one side solo, a grouped side is its group's lead (groups never merge; the design's
   *   "exactly one side is solo" is read as "not both grouped", or two solo nations could never ally);
   * - merged size <= maxAllianceSize;
   * - no collusion: some non-defeated nation stays outside the merged group.
   */
  private pairAllowed(a: PlayerState, b: PlayerState): boolean {
    const st = this.st;
    const tick = st.tick;
    if (a === b || a.defeated || b.defeated || a.allianceId === b.allianceId) return false;
    if (a.leaveAtTick >= 0 || b.leaveAtTick >= 0) return false;
    if (tick < a.rejoinCooldownUntil || tick < b.rejoinCooldownUntil) return false;
    if (tick < st.pairCooldownUntil[a.index * st.players.length + b.index]) return false;
    const sa = this.liveGroupSize(a.allianceId);
    const sb = this.liveGroupSize(b.allianceId);
    if (sa > 1 && sb > 1) return false;
    if ((sa > 1 && a !== this.leadOf(a)) || (sb > 1 && b !== this.leadOf(b))) return false;
    if (sa + sb > st.maxAllianceSize) return false;
    for (const q of st.players) {
      if (!q.defeated && q.allianceId !== a.allianceId && q.allianceId !== b.allianceId) return true;
    }
    return false;
  }

  /** Drops every live proposal that no longer satisfies pairAllowed (after any membership change). */
  private sweepProposals(): void {
    const st = this.st;
    const n = st.players.length;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const k = i * n + j;
        if (st.proposalExpiry[k] === 0) continue;
        if (st.proposalExpiry[k] <= st.tick || !this.pairAllowed(st.players[i], st.players[j])) st.proposalExpiry[k] = 0;
      }
    }
  }

  /**
   * `from`'s proposal to `to` is accepted (pairAllowed already holds): the solo side joins the other
   * side's group. Only newcomers get joinedTick = tick (both sides when two solo nations ally).
   */
  private acceptProposal(from: PlayerState, to: PlayerState): void {
    // Solo by live members (a defeated member's membership stays frozen; only the living nation moves).
    const fromSolo = this.liveGroupSize(from.allianceId) === 1;
    const toSolo = this.liveGroupSize(to.allianceId) === 1;
    // Two living solos: the one with no frozen defeated partners moves, so a survivor keeps its fallen
    // ally's membership (and its share of the win) when it takes a new partner.
    const solo = fromSolo && !(toSolo && this.groupSize(from.allianceId) > 1 && this.groupSize(to.allianceId) === 1) ? from : to;
    const group = solo === from ? to : from;
    solo.allianceId = group.allianceId;
    this.canonicalizeAlliances();
    if (fromSolo) from.joinedTick = this.st.tick;
    if (toSolo) to.joinedTick = this.st.tick;
    this.clearProposal(from, to);
    this.clearProposal(to, from);
    from.alliancesFormed++;
    to.alliancesFormed++;
    this.sweepProposals();
  }

  /**
   * The nation `id` names, redirected to its group's lead when it is in a group (proposals address
   * leads; a frozen defeated member redirects to the surviving lead). Null for a defeated lead-less
   * target (a defeated solo nation, or a group with no survivor).
   */
  private proposalTarget(id: unknown): PlayerState | null {
    const t = this.nationById(id);
    if (!t) return null;
    const lead = this.leadOf(t);
    return lead.defeated ? null : lead;
  }

  private cmdProposeAlliance(player: PlayerState, cmd: ProposeAllianceCommand): void {
    if (this.st.diplomacy === 'locked') return;
    const target = this.proposalTarget(cmd.to);
    if (!target || !this.pairAllowed(player, target)) return;
    if (this.proposalLive(target, player)) {
      this.acceptProposal(target, player); // crossed propose = accept
      return;
    }
    if (this.proposalLive(player, target)) return;
    let outgoing = 0;
    for (const q of this.st.players) if (this.proposalLive(player, q)) outgoing++;
    if (outgoing >= MAX_OUTGOING) return;
    this.st.proposalExpiry[player.index * this.st.players.length + target.index] = this.st.tick + PROPOSAL_TTL;
  }

  private cmdRespondAlliance(player: PlayerState, cmd: RespondAllianceCommand): void {
    if (this.st.diplomacy === 'locked' || typeof cmd.accept !== 'boolean') return;
    const from = this.nationById(cmd.from);
    if (!from || from === player || from.defeated || !this.proposalLive(from, player)) return;
    if (cmd.accept) {
      if (this.pairAllowed(from, player)) this.acceptProposal(from, player);
      return;
    }
    this.clearProposal(from, player);
    this.setPairCooldown(from, player, this.st.tick + DECLINE_COOLDOWN);
  }

  private cmdCancelProposal(player: PlayerState, cmd: CancelProposalCommand): void {
    if (this.st.diplomacy === 'locked') return;
    const target = this.proposalTarget(cmd.to);
    if (!target || target === player || !this.proposalLive(player, target)) return;
    this.clearProposal(player, target);
    // Directed (design (b): pairCooldownUntil[i,j]): only the canceller is held back; the target may propose.
    const k = player.index * this.st.players.length + target.index;
    this.st.pairCooldownUntil[k] = Math.max(this.st.pairCooldownUntil[k], this.st.tick + CANCEL_COOLDOWN);
  }

  private cmdVetoProposal(player: PlayerState, cmd: VetoProposalCommand): void {
    // A member serving its leave notice cannot be pulled into anything, so it has no veto (polish loop 31).
    if (this.st.diplomacy === 'locked' || this.liveGroupSize(player.allianceId) < 2 || player.leaveAtTick >= 0) return;
    const lead = this.leadOf(player);
    const other = this.proposalTarget(cmd.to);
    if (!other || other.allianceId === lead.allianceId) return;
    if (!this.proposalLive(lead, other) && !this.proposalLive(other, lead)) return;
    this.clearProposal(lead, other);
    this.clearProposal(other, lead);
    this.setPairCooldown(lead, other, this.st.tick + DECLINE_COOLDOWN);
  }

  private cmdLeaveAlliance(player: PlayerState): void {
    const st = this.st;
    if (st.diplomacy === 'locked' || player.leaveAtTick >= 0) return;
    if (this.liveGroupSize(player.allianceId) < 2 || st.tick < player.joinedTick + MIN_MEMBERSHIP) return;
    player.leaveAtTick = st.tick + LEAVE_NOTICE;
    this.sweepProposals(); // a leaving lead's proposals die with the notice
  }

  // -------------------------------------------------------------------------
  // Read-only diplomacy queries (backlog M3.4: DiplomacyPanel buttons and their disabled reasons).
  // They mirror the command checks above without touching state; the command path never calls them,
  // so they cannot change the simulation or its hash.
  // -------------------------------------------------------------------------

  /** pairAllowed broken down into the first failing condition (null = allowed; same order of checks). */
  private pairBlock(a: PlayerState, b: PlayerState): DiplomacyBlock | null {
    const st = this.st;
    const tick = st.tick;
    if (a === b) return 'self';
    if (a.defeated || b.defeated) return 'defeated';
    if (a.allianceId === b.allianceId) return 'allied';
    if (a.leaveAtTick >= 0 || b.leaveAtTick >= 0) return 'leaving';
    if (tick < a.rejoinCooldownUntil || tick < b.rejoinCooldownUntil) return 'rejoin_cooldown';
    if (tick < st.pairCooldownUntil[a.index * st.players.length + b.index]) return 'pair_cooldown';
    const sa = this.liveGroupSize(a.allianceId);
    const sb = this.liveGroupSize(b.allianceId);
    if (sa > 1 && sb > 1) return 'both_grouped';
    if ((sa > 1 && a !== this.leadOf(a)) || (sb > 1 && b !== this.leadOf(b))) return 'not_lead';
    if (sa + sb > st.maxAllianceSize) return 'cap';
    for (const q of st.players) {
      if (!q.defeated && q.allianceId !== a.allianceId && q.allianceId !== b.allianceId) return null;
    }
    return 'collusion';
  }

  /**
   * Why PROPOSE_ALLIANCE{to: toId} from nation `fromId` would be dropped on the next tick, or null
   * when it would be applied (as a new proposal, or as an acceptance of a crossed live proposal).
   */
  proposalBlock(fromId: PlayerId, toId: PlayerId): DiplomacyBlock | null {
    if (this.st.diplomacy === 'locked') return 'locked';
    const from = this.nationById(fromId);
    if (!from) return 'unknown';
    if (from.defeated) return 'defeated';
    const named = this.nationById(toId);
    if (!named) return 'unknown';
    if (named === from) return 'self';
    if (named.allianceId === from.allianceId) return 'allied';
    const target = this.proposalTarget(toId);
    if (!target) return 'defeated';
    const block = this.pairBlock(from, target);
    if (block) return block;
    if (this.proposalLive(target, from)) return null;
    if (this.proposalLive(from, target)) return 'pending';
    let outgoing = 0;
    for (const q of this.st.players) if (this.proposalLive(from, q)) outgoing++;
    return outgoing >= MAX_OUTGOING ? 'max_outgoing' : null;
  }

  /** Ticks until the live proposal `fromId` -> `toId` (exact pair, no lead redirect) expires; 0 = none. */
  proposalTicksLeft(fromId: PlayerId, toId: PlayerId): number {
    const from = this.nationById(fromId);
    const to = this.nationById(toId);
    if (!from || !to || from === to) return 0;
    const exp = this.st.proposalExpiry[from.index * this.st.players.length + to.index];
    // 0 = no proposal (a live expiry is always >= PROPOSAL_TTL); before the first step tick is -1.
    return exp > 0 && exp > this.st.tick ? exp - this.st.tick : 0;
  }

  /** Ticks until the pair cooldown between two nations ends (in the a -> b direction); 0 = none. */
  pairCooldownTicks(aId: PlayerId, bId: PlayerId): number {
    const a = this.nationById(aId);
    const b = this.nationById(bId);
    if (!a || !b || a === b) return 0;
    return Math.max(0, this.st.pairCooldownUntil[a.index * this.st.players.length + b.index] - this.st.tick);
  }

  /** The nation that speaks for `id`'s alliance (itself when solo), or null for unknown ids. */
  allianceLeadId(id: PlayerId): PlayerId | null {
    const p = this.nationById(id);
    return p ? this.leadOf(p).id : null;
  }

  /** Members of `id`'s alliance in nation index order (itself included; defeated members too). */
  allianceMembers(id: PlayerId): PlayerId[] {
    const p = this.nationById(id);
    if (!p) return [];
    return this.st.players.filter((q) => q.allianceId === p.allianceId).map((q) => q.id);
  }

  /** Nations with a live proposal to or from `id`'s lead that a member of `id`'s group may veto. */
  vetoableWith(id: PlayerId): PlayerId[] {
    const p = this.nationById(id);
    if (!p || this.st.diplomacy === 'locked' || p.defeated || p.leaveAtTick >= 0 || this.liveGroupSize(p.allianceId) < 2) return [];
    const lead = this.leadOf(p);
    const out: PlayerId[] = [];
    for (const q of this.st.players) {
      if (q.allianceId === lead.allianceId) continue;
      if (this.proposalLive(lead, q) || this.proposalLive(q, lead)) out.push(q.id);
    }
    return out;
  }

  /** Why LEAVE_ALLIANCE from nation `id` would be dropped on the next tick, or null. */
  leaveBlock(id: PlayerId): LeaveBlock | null {
    const p = this.nationById(id);
    if (this.st.diplomacy === 'locked') return 'locked';
    if (!p || p.defeated) return 'defeated';
    if (p.leaveAtTick >= 0) return 'leaving';
    if (this.liveGroupSize(p.allianceId) < 2) return 'solo';
    // The command runs on a later tick; compare with the tick it would run at the earliest.
    return this.st.tick + 1 < p.joinedTick + MIN_MEMBERSHIP ? 'min_membership' : null;
  }

  /** Ticks until a nation may serve its leave notice (0 = may leave now or not in a group). */
  leaveWaitTicks(id: PlayerId): number {
    const p = this.nationById(id);
    return p ? Math.max(0, p.joinedTick + MIN_MEMBERSHIP - (this.st.tick + 1)) : 0;
  }

  /**
   * Runs right after the commands of every tick:
   * 1. drop proposals with expiry <= tick, involving defeated nations, or otherwise no longer valid;
   * 2. apply due leaves in index order: the nation becomes solo with a rejoin cooldown against its former
   *    partners (a pair cooldown; SIM_VERSION 73), its group is
   *    re-canonicalised and its proposals are cleared;
   * 3. abandonment (index order): a non-defeated nation with no active seat gets
   *    abandonedAtTick = tick (once); at tick >= abandonedAtTick + ABANDON_GRACE it is defeated
   *    (see abandonNation), or at once when every nation still manned is in one alliance.
   * Defeat (updateVictory) resets leaveAtTick to -1, so a defeated leaver's membership is frozen.
   */
  private updateDiplomacy(): void {
    const st = this.st;
    const n = st.players.length;
    this.sweepProposals();
    let changed = false;
    for (const p of st.players) {
      if (p.defeated || p.leaveAtTick < 0 || st.tick < p.leaveAtTick) continue;
      // SIM_VERSION 73: the rejoin cooldown holds only between the leaver and its former partners (it
      // blocked every nation, AIs never allied with included). rejoinCooldownUntil stays 0.
      for (const q of st.players) if (q !== p && q.allianceId === p.allianceId) this.setPairCooldown(p, q, st.tick + REJOIN_COOLDOWN);
      this.detachFromGroup(p);
      p.leaveAtTick = -1;
      p.alliancesLeft++;
      for (let k = 0; k < n; k++) {
        st.proposalExpiry[p.index * n + k] = 0;
        st.proposalExpiry[k * n + p.index] = 0;
      }
      changed = true;
    }
    // Abandonment. Active seats are counted per nation index (seat order never matters here).
    const activeSeats = new Int32Array(n);
    for (const seat of st.seats) if (seat.active) activeSeats[seat.nationIndex]++;
    for (const p of st.players) {
      if (p.defeated) continue;
      if (p.abandonedAtTick < 0) {
        if (activeSeats[p.index] > 0) continue;
        p.abandonedAtTick = st.tick;
      }
    }
    // Waiting out the grace only matters while the others still fight each other. When every nation
    // still manned is in one alliance (a 1v1's survivor), the abandoned ones go now (SIM_VERSION 26).
    const manned = st.players.filter((p) => !p.defeated && p.abandonedAtTick < 0);
    const decided =
      manned.length > 0 && manned.every((p) => p.allianceId === manned[0].allianceId && (manned.length < 2 || p.leaveAtTick < 0));
    for (const p of st.players) {
      if (p.defeated || p.abandonedAtTick < 0) continue;
      if (decided || st.tick >= p.abandonedAtTick + ABANDON_GRACE) {
        this.abandonNation(p);
        changed = true;
      }
    }
    if (changed) this.sweepProposals();
  }

  /**
   * Makes `p` solo: the rest of its group keeps one id (its lowest remaining member after
   * canonicalisation) and every id is re-canonicalised.
   */
  private detachFromGroup(p: PlayerState): void {
    const g = p.allianceId;
    let newLead = -1;
    for (const q of this.st.players) {
      if (q === p || q.allianceId !== g) continue;
      if (newLead < 0) newLead = q.index;
      q.allianceId = newLead;
    }
    p.allianceId = p.index;
    this.canonicalizeAlliances();
  }

  /** Defeat through the shared path (updateVictory uses it too): membership freezes at defeat. */
  private defeatNation(p: PlayerState): void {
    p.defeated = true;
    p.leaveAtTick = -1;
  }

  /**
   * Abandonment ends (design (b) step 3): the nation is defeated through the shared defeat path
   * and leaves its alliance, so it is never part of a winnerMask (unlike a nation destroyed while
   * allied, whose membership freezes). Its units are removed (removeDead, this tick) and its
   * structures stay on the map as inert husks: queues (no refund) and repairs stop, and every system that
   * acts for a nation already skips a defeated one. Its captured tech buildings return to neutral
   * in updateVictory, as for any defeat. Proposals involving it are swept by the caller.
   */
  private abandonNation(p: PlayerState): void {
    this.defeatNation(p);
    this.detachFromGroup(p);
    for (const e of this.st.entities) {
      if (e.ownerId !== p.id || e.hp <= 0) continue;
      if (e.kind === 'unit') {
        e.hp = 0;
        // Counted as lost (SIM_VERSION 50), passengers too (removeDead skips units already at 0 hp).
        if (!e.flight) p.unitsLost++;
        continue;
      }
      e.repairing = false;
      e.productionQueue = [];
      e.productionSeats = [];
      e.productionActive = false;
    }
  }

  // -------------------------------------------------------------------------
  // Neutral tech buildings
  // -------------------------------------------------------------------------

  /** Tech building blueprint by type id (global data: tech buildings are not country specific). */
  private techDef(typeId: string): StructureDefinition | undefined {
    const known: Readonly<Record<string, StructureDefinition>> = this.theatre ? THEATRE_STRUCTURES : BASE_STRUCTURES;
    const d = hasOwn(known, typeId) ? known[typeId] : undefined;
    return d && d.role === 'tech' ? d : undefined;
  }

  /** True for neutral tech buildings (whoever owns them now). */
  isTechStructure(e: Readonly<Entity>): boolean {
    return e.kind === 'structure' && this.techDef(e.typeId) !== undefined;
  }

  /**
   * True for tech buildings an engineer can take over. Territory buildings (border checkpoints)
   * are only held with ground units (updateCheckpoints), never captured by an engineer.
   */
  isEngineerCapturable(e: Readonly<Entity>): boolean {
    const d = e.kind === 'structure' ? this.techDef(e.typeId) : undefined;
    return d !== undefined && d.tech?.kind !== 'territory';
  }

  private placeNeutralTechBuildings(): void {
    const req = (id: string) => {
      const d = this.techDef(id);
      return d ? { typeId: d.id, w: d.footprint.w, h: d.footprint.h } : null;
    };
    const central = MAP_TECH_BUILDINGS.central.map(req).filter((r): r is NonNullable<typeof r> => r !== null);
    const sites = placeTechSites(
      this.st.width,
      this.st.height,
      this.st.tiles,
      this.st.players.map((p) => p.spawn),
      req(MAP_TECH_BUILDINGS.derrickId),
      central,
      req(MAP_TECH_BUILDINGS.checkpointId),
    );
    const W = this.st.width;
    for (const site of sites) {
      const d = this.techDef(site.typeId)!;
      const e = this.baseEntity({ id: NEUTRAL_OWNER_ID }, 'structure', d.id);
      e.x = e.prevX = site.x * S;
      e.y = e.prevY = site.y * S;
      e.tileW = d.footprint.w;
      e.tileH = d.footprint.h;
      e.hp = e.maxHp = d.hp;
      e.armor = d.armor;
      e.sightTiles = d.sightTiles;
      e.complete = true;
      this.addEntity(e);
      for (let ty = site.y; ty < site.y + e.tileH; ty++) for (let tx = site.x; tx < site.x + e.tileW; tx++) this.st.structureGrid[ty * W + tx] = e.id;
    }
  }

  /** Owned tech buildings: cash drip and infantry healing. */
  private updateTechBuildings(): void {
    const tick = this.st.tick;
    for (const b of this.st.entities) {
      if (b.kind !== 'structure' || b.hp <= 0 || b.ownerId === NEUTRAL_OWNER_ID) continue;
      const fx = this.techDef(b.typeId)?.tech;
      if (!fx || fx.kind === 'vision' || fx.kind === 'territory') continue;
      const p = this.playersById.get(b.ownerId);
      if (!p || p.defeated || tick % fx.intervalTicks !== 0) continue;
      if (fx.kind === 'income') {
        p.credits += fx.credits;
        continue;
      }
      const c = this.centerOf(b);
      const r = fx.radiusTiles * S;
      for (const u of this.st.entities) {
        if (u.kind !== 'unit' || u.ownerId !== p.id || u.hp <= 0 || u.hp >= u.maxHp || u.category !== fx.category) continue;
        const dx = u.x - c.x;
        const dy = u.y - c.y;
        if (dx * dx + dy * dy > r * r) continue;
        u.hp = Math.min(u.maxHp, u.hp + Math.max(1, Math.floor((u.maxHp * fx.permille) / 1000)));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Naval transports
  // -------------------------------------------------------------------------

  /** Whether a transport at this tile could put its troops ashore. */
  canLandFrom({ x, y }: TilePos): boolean {
    return this.findFreeTileAround(x, y, 1, 1, 'ground', TRANSPORT_REACH_TILES) !== null;
  }

  /** Units currently riding in this transport. */
  passengersOf(transportId: EntityId): Entity[] {
    return this.st.entities.filter((e) => e.transportId === transportId && e.hp > 0);
  }

  private canBoard(u: Entity, def: ResolvedUnit | undefined): boolean {
    return (
      !!def &&
      !u.naval &&
      u.layer !== 'air' &&
      (def.category === 'infantry' || def.category === 'vehicle') &&
      !this.harvesterTypes.has(u.typeId)
    );
  }

  /** LOAD (design (b)): the seat must be allowed to command both the transport and each boarder. */
  private cmdLoad(player: PlayerState, cmd: LoadCommand, roles: RoleMask, seatIndex: number): void {
    if (!isInt(cmd.transportId)) return;
    const tr = this.byId.get(cmd.transportId);
    if (!tr || tr.kind !== 'unit' || tr.ownerId !== player.id || tr.hp <= 0 || tr.transportId !== null) return;
    if (!this.getUnitDef(tr)?.transportCapacity || !this.mayCommandUnit(tr, roles)) return;
    // A driver may board the unit it drives by naming it alone; other LOADs leave driven units out.
    const alone = Array.isArray(cmd.unitIds) && cmd.unitIds.length === 1;
    const boarders = this.ownUnits(player, cmd.unitIds, roles, (e) => alone && e.drive?.seatIndex === seatIndex).filter((u) => u.id !== tr.id && this.canBoard(u, this.getUnitDef(u)));
    if (!boarders.length) return;
    // An idle transport sails to the water tile closest to the first boarder (the pickup point).
    if (tr.order === 'idle' && !this.isDriven(tr)) {
      const W = this.st.width;
      const first = Math.floor(boarders[0].y / S) * W + Math.floor(boarders[0].x / S);
      const pickup = this.pathfinder.nearestPassable(first, this.passableWater, TRANSPORT_PICKUP_SEARCH_TILES);
      if (pickup >= 0) {
        tr.order = 'move';
        tr.waypoints = [];
        tr.attackMove = false;
        tr.attackMoveGoal = null;
        this.setPath(tr, { x: pickup % W, y: Math.floor(pickup / W) });
      }
    }
    for (const u of boarders) {
      u.drive = null;
      u.holdPosition = false;
      u.resumeTargetId = null;
      u.guardTile = -1;
      u.order = 'board';
      u.targetId = tr.id;
      u.autoTarget = false;
      u.waypoints = [];
      u.attackMove = false;
      u.attackMoveGoal = null;
      u.resumeHarvest = false;
      this.clearPath(u);
    }
  }

  /** Walk to the transport; step in once within 2 tiles of it if there is room. */
  private tickBoard(e: Entity, def: ResolvedUnit): void {
    const tr = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    const cap = tr ? (this.getUnitDef(tr)?.transportCapacity ?? 0) : 0;
    const stop = () => this.endOrder(e);
    if (!tr || tr.hp <= 0 || tr.ownerId !== e.ownerId || cap <= 0 || !this.canBoard(e, def)) return stop();
    const dx = tr.x - e.x;
    const dy = tr.y - e.y;
    const reach = TRANSPORT_REACH_TILES * S;
    if (dx * dx + dy * dy <= reach * reach) {
      if (this.passengersOf(tr.id).length >= cap) return stop();
      e.transportId = tr.id;
      e.x = e.prevX = tr.x;
      e.y = e.prevY = tr.y;
      // Aboard, the boat goes where it is told: the way queued on foot is over.
      e.waypoints = [];
      return stop();
    }
    const W = this.st.width;
    const tTile = Math.floor(tr.y / S) * W + Math.floor(tr.x / S);
    // Head for a land tile within boarding reach of the transport, nearest on foot (SIM_VERSION 35:
    // aiming at the water tile let findPath retarget it to the west / north bank by scan order, so a
    // boarder on the other bank of a narrow river walked round through a ford), and wait at the
    // shore, re-pathing on the chase interval while the transport is on its way.
    const exhausted = e.pathIndex >= e.path.length;
    const goalOk = e.pathGoal >= 0 && this.boardSpotInReach(tr, e.pathGoal);
    // SIM_VERSION 51: re-paths on the unit's own slot, so a squad boarding together spreads its searches.
    if ((exhausted || !goalOk) && (e.pathGoal < 0 || (this.st.tick + e.id) % CHASE_REPATH_TICKS === 0)) {
      const spot = this.boardSpot(e, tr);
      this.setPath(e, spot === -1 ? { x: tTile % W, y: Math.floor(tTile / W) } : { x: spot % W, y: Math.floor(spot / W) });
    }
    this.moveAlongPath(e, def.speed);
  }

  /** The centre of tile i is within boarding reach of the transport (the tickBoard test). */
  private boardSpotInReach(tr: Entity, i: number): boolean {
    const W = this.st.width;
    const dx = (i % W) * S + HALF - tr.x;
    const dy = Math.floor(i / W) * S + HALF - tr.y;
    const reach = TRANSPORT_REACH_TILES * S;
    return dx * dx + dy * dy <= reach * reach;
  }

  /**
   * The passable tile within boarding reach of the transport nearest the boarder on foot (BFS steps;
   * unreached last), then nearest the transport, then scan order; -1 when there is none.
   */
  private boardSpot(e: Entity, tr: Entity): number {
    const st = this.st;
    const W = st.width;
    const tx = Math.floor(tr.x / S);
    const ty = Math.floor(tr.y / S);
    const R = TRANSPORT_REACH_TILES;
    const cands: number[] = [];
    for (let y = ty - R; y <= ty + R; y++) {
      if (y < 0 || y >= st.height) continue;
      for (let x = tx - R; x <= tx + R; x++) {
        if (x < 0 || x >= W) continue;
        const i = y * W + x;
        if (this.passable(i) && this.boardSpotInReach(tr, i)) cands.push(i);
      }
    }
    if (cands.length <= 1) return cands.length ? cands[0] : -1;
    this.walkDistances(Math.floor(e.y / S) * W + Math.floor(e.x / S));
    const stamp = this.bfsStamp;
    const walk = (i: number) => (this.bfsSeen[i] === stamp ? this.bfsDist[i] : 0x7fffffff);
    const near = (i: number) => ((i % W) - tx) * ((i % W) - tx) + (Math.floor(i / W) - ty) * (Math.floor(i / W) - ty);
    let best = cands[0];
    for (let k = 1; k < cands.length; k++) {
      const c = cands[k];
      const dw = walk(c) - walk(best);
      if (dw < 0 || (dw === 0 && near(c) < near(best))) best = c;
    }
    return best;
  }

  /** Drop passengers onto free land tiles near the transport (within TRANSPORT_REACH_TILES). */
  private cmdUnload(player: PlayerState, cmd: UnloadCommand, roles: RoleMask): void {
    for (const tr of this.ownUnits(player, cmd.transportIds, roles, () => true)) {
      const riders = this.passengersOf(tr.id);
      if (!riders.length) continue;
      const tx = Math.floor(tr.x / S);
      const ty = Math.floor(tr.y / S);
      // SIM_VERSION 35: the whole load lands on the first rider's bank. Later riders take only tiles
      // a short walk from the first one's (a transport touching both banks of a narrow river
      // alternated riders between them); the plain scan is the fallback when that bank has no tile.
      let sameBank: ((i: number) => boolean) | undefined;
      for (const u of riders) {
        const spot =
          (sameBank && this.findFreeTileAround(tx, ty, 1, 1, 'ground', TRANSPORT_REACH_TILES, undefined, sameBank)) ||
          this.findFreeTileAround(tx, ty, 1, 1, 'ground', TRANSPORT_REACH_TILES);
        if (!spot) break; // not at the shore (or shore crowded): the rest stay aboard
        if (!sameBank) {
          this.walkDistances(spot.y * this.st.width + spot.x);
          const stamp = this.bfsStamp;
          const seen = this.bfsSeen.slice();
          const dist = this.bfsDist.slice();
          const limit = 2 * TRANSPORT_REACH_TILES + 1; // any two same-bank tiles in reach: <= 2R steps in the open
          sameBank = (i) => seen[i] === stamp && dist[i] <= limit;
        }
        u.transportId = null;
        u.x = u.prevX = spot.x * S + HALF;
        u.y = u.prevY = spot.y * S + HALF;
        u.order = 'idle';
        u.targetId = null;
        this.clearPath(u);
      }
    }
  }

  /** Engineer capture order: walk next to the tech building, then take it over (engineer is consumed). */
  private tickCapture(e: Entity, def: ResolvedUnit): void {
    const t = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    if (!def.canCapture || !t || t.hp <= 0 || !this.isEngineerCapturable(t) || !this.isHostile(e.ownerId, t.ownerId)) return this.endOrder(e);
    const cp = this.closestPoint(t, e.x, e.y);
    const dx = cp.x - e.x;
    const dy = cp.y - e.y;
    const reach = S + HALF;
    if (dx * dx + dy * dy <= reach * reach) {
      t.ownerId = e.ownerId;
      t.repairing = false;
      e.hp = 0; // the engineer goes inside; removed in removeDead
      e.order = 'idle';
      e.targetId = null;
      this.clearPath(e);
      return;
    }
    const W = this.st.width;
    const c = this.centerOf(t);
    const tTile = Math.floor(c.y / S) * W + Math.floor(c.x / S);
    // Same goal with an exhausted path means the building is unreachable from here: re-path only
    // on the chase interval instead of running A* every tick.
    if (tTile !== e.pathGoal || (e.pathIndex >= e.path.length && (this.st.tick + e.id) % CHASE_REPATH_TICKS === 0)) {
      this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
    }
    this.moveAlongPath(e, def.speed);
  }

  // =========================================================================
  // Public API
  // =========================================================================

  /** Last simulated tick, -1 before the first step. */
  get tick(): number {
    return this.st.tick;
  }

  /** Read-only view for rendering / HUD. Never mutate. */
  get state(): SimState {
    return this.st;
  }

  /** Simulate tick (this.tick + 1) with the given commands (already in canonical order). */
  step(commands: readonly GameCommand[]): void {
    const st = this.st;
    st.tick++;
    if (st.phase === 'running' && Array.isArray(commands)) {
      for (const cmd of commands) {
        try {
          this.applyCommand(cmd);
        } catch {
          // Never throw on bad input. Validation happens before mutation, so this is a safety net.
        }
      }
      if (!this.theatre) this.updateDiplomacy();
      else if (st.tick % IDLE_CHECK_TICKS === 0) this.applyRoles(reduceIdle(this.roleSeats(), st.tick));
    }
    this.updateStructures();
    this.updateRepairs();
    this.updateVeterancyHeal();
    this.updateTechBuildings();
    this.updateUnits();
    this.spacing?.update(st.entities);
    this.updateDefences();
    this.drones?.shoot();
    this.landShells();
    this.theatre?.update();
    this.updateZones();
    this.mapEvents?.update();
    this.removeDead();
    if (this.theatre) this.endTheatre(this.theatre);
    else {
      this.updatePower();
      this.updateSuperweapons();
      this.updateSupportPowers();
      this.updateVictory();
    }
    if (st.tick % CHECKPOINT_INTERVAL_TICKS === 0) this.updateCheckpoints();
    if (!this.theatre && st.tick % TERRITORY_INTERVAL_TICKS === 0) this.updateTerritory();
    if (st.tick % FOG_UPDATE_INTERVAL_TICKS === 0) this.updateFog();
    // Periodic state hash for desync detection (read-only: never changes state).
    if (st.tick % STATE_HASH_INTERVAL_TICKS === 0) this.recordStateHash();
  }

  // -------------------------------------------------------------------------
  // World Crisis: what the outside may know of it
  // -------------------------------------------------------------------------

  /** What this nation may know of the crisis, or null in any other match. The same object for a whole tick. */
  theatreView(nationId: PlayerId): TheatreView | null {
    return this.theatre?.view(nationId) ?? null;
  }

  /** What happened after `sinceTick`, for both sides; TheatreView.news is one side's part. Render only. */
  getTheatreNews(sinceTick: number): TheatreNews[] {
    return this.theatre?.newsSince(sinceTick) ?? [];
  }

  /** How a crisis ended, or null. */
  theatreOutcome(): TheatreOutcome | null {
    return this.theatre?.outcome ?? null;
  }

  /** Why this order of a seat would do nothing right now, or null: the very rules the command is held to. */
  theatreRefusal(seatId: PlayerId, cmd: TheatreOrder): string | null {
    const seat = this.seatsById.get(seatId);
    if (!seat?.active || !this.theatre || this.st.phase !== 'running') return 'Not in this match';
    if (!commandAllowed(cmd.type, seat.roles, this.roles)) return 'Not for your chair';
    return this.theatre.refusal(seat, cmd);
  }

  /** Why this seat's request to another chair would be refused, or null. */
  askRefusal(seatId: PlayerId, { chair, ask }: Pick<AskChairCommand, 'chair' | 'ask'>): string | null {
    return this.theatreRefusal(seatId, { type: 'ASK_CHAIR', chair, ask, target: { x: 0, y: 0 } });
  }

  /** Interceptors that ended after `sinceTick`. Render only. */
  getIntercepts(sinceTick: number): readonly Intercept[] {
    return this.theatre?.intercepts(sinceTick) ?? [];
  }

  /** A launcher or submarine that this nation does not see although its ground is in sight: nothing may draw or name it. */
  isHiddenFrom(nationId: PlayerId, e: Readonly<Entity>): boolean {
    return !!this.theatre && this.st.phase === 'running' && e.kind === 'unit' && this.getUnitDef(e as Entity)?.stealth === true && !this.canSee(nationId, e);
  }

  /**
   * Whether this nation sees the entity now. The one question for everybody (targets, drawing, sound, bots): in a crisis,
   * launchers and submarines stay hidden on ground that is in sight (src/engine/theatre/sight.ts).
   */
  canSee(nationId: PlayerId, e: Readonly<Entity>): boolean {
    if (this.sharesVision(e.ownerId, nationId)) return true;
    const side = this.theatre && this.byId.has(e.id) && e.ownerId !== NEUTRAL_OWNER_ID ? this.st.players.findIndex((p) => p.id === nationId) : -1;
    return side >= 0 ? ((e.seenBy ?? 0) & (1 << side)) !== 0 : this.seenBy(nationId, e as Entity);
  }

  /** In a theatre: a state's base changes hands. What it was building is paid back; nothing of the old side stays in it. */
  private transferBase(e: Entity, to: PlayerId): void {
    this.dropQueue(e);
    e.ownerId = to;
    e.repairing = false;
    e.productionProgress = 0;
    e.rallyPoint = null;
    e.miningRally = null;
    e.seenBy = undefined;
    // A state's own base is full at the start; whoever comes brings his own.
    if (to !== NEUTRAL_OWNER_ID) this.theatre!.arm(e);
  }

  private endTheatre(theatre: Theatre): void {
    if (this.st.phase !== 'running') return;
    const side = theatre.winner();
    if (side !== null) this.finish(side < 0 ? null : this.st.players[side].allianceId);
  }

  // -------------------------------------------------------------------------
  // Border checkpoints and territory
  // -------------------------------------------------------------------------

  /**
   * Presence capture: ground units within captureRadiusTiles of a checkpoint are counted per nation.
   * - Any hostile pair present: contested, progress freezes.
   * - Nobody present, or every present nation allied with the current owner: the owner holds and
   *   progress decays.
   * - Otherwise (one nation, or one alliance not the owner's) the nation with the most units makes
   *   progress; ties go to the lowest nation index. Full progress transfers ownership.
   */
  private updateCheckpoints(): void {
    const st = this.st;
    for (const b of st.entities) {
      if (b.kind !== 'structure' || b.hp <= 0) continue;
      const fx = this.techDef(b.typeId)?.tech;
      if (!fx || fx.kind !== 'territory') continue;
      const bx = Math.floor(b.x / S);
      const by = Math.floor(b.y / S);
      const r = fx.captureRadiusTiles;
      const present: PlayerId[] = [];
      const count = new Int32Array(st.players.length);
      for (const u of st.entities) {
        if (u.kind !== 'unit' || u.hp <= 0 || u.layer === 'air' || u.naval || u.transportId !== null) continue;
        const owner = this.playersById.get(u.ownerId);
        if (!owner || owner.defeated) continue;
        const ux = Math.floor(u.x / S);
        const uy = Math.floor(u.y / S);
        const gx = Math.max(0, bx - ux, ux - (bx + b.tileW - 1));
        const gy = Math.max(0, by - uy, uy - (by + b.tileH - 1));
        if (Math.max(gx, gy) > r) continue;
        if (count[owner.index]++ === 0) present.push(u.ownerId);
      }
      if (this.hasHostilePair(present)) continue; // contested: freeze
      if (present.length === 0 || present.every((o) => this.isAllied(o, b.ownerId))) {
        b.captureProgress = Math.max(0, b.captureProgress - CHECKPOINT_INTERVAL_TICKS);
        if (b.captureProgress === 0) b.captureBy = null;
        continue;
      }
      // Most units wins the progress; ties go to the lowest index (index order, strict >).
      let best = -1;
      for (let k = 0; k < count.length; k++) if (count[k] > 0 && (best < 0 || count[k] > count[best])) best = k;
      const who = st.players[best].id;
      if (b.captureBy !== who) {
        // SIM_VERSION 47: allies taking it together keep the progress when the majority passes between
        // them (reinforcements, losses); only a non-allied new majority starts over.
        if (b.captureBy === null || !this.isAllied(b.captureBy, who)) b.captureProgress = 0;
        b.captureBy = who;
      }
      b.captureProgress += CHECKPOINT_INTERVAL_TICKS;
      if (b.captureProgress >= fx.captureTicks) {
        b.ownerId = who;
        b.captureBy = null;
        b.captureProgress = 0;
      }
    }
  }

  /**
   * Territory: every completed own structure claims tiles within its build radius and every held
   * checkpoint within its territory radius (Chebyshev gap to the footprint). Each tile goes to the
   * closest claim; equally close claims of different players leave it unowned (the border).
   */
  private updateTerritory(): void {
    const st = this.st;
    const W = st.width;
    const H = st.height;
    const best = this.territoryScratch;
    const next = new Uint8Array(W * H);
    best.fill(0x7fffffff);
    const byCode: (PlayerState | undefined)[] = [];
    for (const q of st.players) byCode[q.index + 1] = q;
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete) continue;
      const p = this.playersById.get(e.ownerId);
      if (!p || p.defeated) continue;
      const fx = this.techDef(e.typeId)?.tech;
      let r: number;
      if (fx) {
        if (fx.kind !== 'territory') continue; // other tech buildings claim nothing
        r = fx.radiusTiles;
      } else if (this.isDefence(p, e)) continue; // defences claim no ground (no tower creep)
      else r = this.buildRadiusOf(p, e);
      const owner = p.index + 1;
      const ex = Math.floor(e.x / S);
      const ey = Math.floor(e.y / S);
      const x0 = Math.max(0, ex - r);
      const y0 = Math.max(0, ey - r);
      const x1 = Math.min(W - 1, ex + e.tileW - 1 + r);
      const y1 = Math.min(H - 1, ey + e.tileH - 1 + r);
      for (let y = y0; y <= y1; y++) {
        const gy = Math.max(0, ey - y, y - (ey + e.tileH - 1));
        for (let x = x0; x <= x1; x++) {
          const gx = Math.max(0, ex - x, x - (ex + e.tileW - 1));
          const d = Math.max(gx, gy);
          const i = y * W + x;
          if (d < best[i]) {
            best[i] = d;
            next[i] = owner;
          } else if (d === best[i] && next[i] !== owner && next[i] !== 0) {
            // Tie: allies -> the lower index keeps it; hostile -> border / no man's land (0 stays 0).
            const other = byCode[next[i]];
            next[i] = other && this.isAllied(other.id, p.id) ? Math.min(next[i], owner) : 0;
          }
        }
      }
    }
    // Water is never territory (keeps the border lines on the coastline readable).
    for (let i = 0; i < next.length; i++) if (st.tiles[i] === Terrain.Water) next[i] = 0;
    let changed = false;
    for (let i = 0; i < next.length; i++) {
      if (next[i] !== this.territory[i]) {
        changed = true;
        break;
      }
    }
    if (changed) {
      this.territory = next;
      this.territoryVersion++;
      const counts = new Array<number>(st.players.length).fill(0);
      for (let i = 0; i < next.length; i++) if (next[i] > 0) counts[next[i] - 1]++;
      st.players.forEach((p, k) => {
        p.territoryTiles = counts[k];
        if (counts[k] > p.peakTerritoryTiles) p.peakTerritoryTiles = counts[k];
      });
    }
  }

  /**
   * Territory owner per tile (0 = nobody / contested, else st.players index + 1) and a version that
   * changes whenever the map changes (for render caches). Do not mutate.
   */
  getTerritory(): { owners: Uint8Array; version: number } {
    return { owners: this.territory, version: this.territoryVersion };
  }

  /** Whole footprint inside the player's own territory. */
  private inOwnTerritory(p: PlayerState, x: number, y: number, w: number, h: number): boolean {
    const W = this.st.width;
    const me = p.index + 1;
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) if (this.territory[ty * W + tx] !== me) return false;
    return true;
  }

  /** uint32 hash of the full simulation state (combines stateHashParts()). */
  checksum(): number {
    let h = HASH_SEED;
    for (const p of this.stateHashParts()) h = hashInt(h, p);
    return finalizeHash(h);
  }

  /**
   * Per-section uint32 hashes in STATE_HASH_PARTS order (core, players, zones, entities, ore,
   * diplomacy, derived, and 'ai' only in matches with AI seats), so a desync report can say which
   * part of the state diverged.
   */
  stateHashParts(): number[] {
    const st = this.st;
    let h = HASH_SEED;
    h = hashInt(h, st.tick);
    h = hashInt(h, this.prng.state);
    h = hashInt(h, this.nextId);
    h = hashInt(h, st.phase === 'running' ? 0 : 1);
    h = hashInt(h, st.winnerId === null ? -1 : (this.playersById.get(st.winnerId)?.index ?? -2));
    const core = finalizeHash(h);
    h = HASH_SEED;
    for (const p of st.players) {
      h = hashInt(h, p.credits);
      h = hashInt(h, p.powerProduced);
      h = hashInt(h, p.powerConsumed);
      h = hashInt(h, p.radarOnline ? 1 : 0);
      h = hashInt(h, p.defeated ? 1 : 0);
      h = hashInt(h, p.superweaponCharge);
      for (const c of p.powerCooldowns) h = hashInt(h, c);
      h = hashInt(h, p.creditsHarvested);
      h = hashInt(h, p.unitsProduced);
      h = hashInt(hashInt(hashInt(h, p.unitsLost), p.structuresLost), p.unitsKilled);
      h = hashInt(hashInt(hashInt(h, p.structuresKilled), p.structuresBuilt), p.territoryTiles);
      h = hashInt(h, p.peakTerritoryTiles);
      // Only once set (SIM_VERSION 31): runs where no nation loses its base hash as before.
      if (p.baseLostAtTick >= 0) h = hashInt(hashInt(h, 0x6261), p.baseLostAtTick);
    }
    const players = finalizeHash(h);
    h = HASH_SEED;
    h = hashInt(h, this.zones.length);
    for (const z of this.zones) {
      h = hashInt(hashInt(hashInt(h, z.kind === 'reveal' ? 1 : 2), this.strHash(z.ownerId)), z.x);
      h = hashInt(hashInt(hashInt(hashInt(h, z.y), z.radiusTiles), z.damagePerTick), z.untilTick);
      if (z.ignoresArmor) h = hashInt(h, 0x4941); // SIM_VERSION 57; only when set
      if (z.superweaponTicks !== undefined) h = hashInt(hashInt(h, 0x5357), z.superweaponTicks); // SIM_VERSION 74; only when set
    }
    if (this.mapEvents) h = this.mapEvents.hash(h); // SIM_VERSION 81; only in matches with events
    if (this.objective) h = this.objective.hash(h); // SIM_VERSION 87; only in matches with an objective
    if (this.theatre) h = this.theatre.hash(h); // SIM_VERSION 101; only in a theatre
    // SIM_VERSION 93; only while shells are in the air.
    for (const s of st.incoming) {
      h = hashInt(hashInt(hashInt(hashInt(h, 0x5348), s.x), s.y), s.landTick);
      h = hashInt(hashInt(hashInt(h, s.sourceId), s.targetId), s.damage);
    }
    const zones = finalizeHash(h);
    h = HASH_SEED;
    h = hashInt(h, st.entities.length);
    for (const e of st.entities) {
      h = hashInt(h, e.id);
      h = hashInt(h, e.kind === 'unit' ? 0 : 1);
      h = hashInt(h, this.strHash(e.typeId));
      h = hashInt(h, this.playersById.get(e.ownerId)?.index ?? -1);
      h = hashInt(h, e.x);
      h = hashInt(h, e.y);
      h = hashInt(h, e.hp);
      h = hashInt(h, e.complete ? 1 : 0);
      h = hashInt(h, e.constructionProgress);
      h = hashInt(h, e.productionQueue.length);
      for (const q of e.productionQueue) h = hashInt(h, this.strHash(q));
      h = hashInt(h, e.productionProgress);
      h = hashInt(h, e.productionActive ? 1 : 0);
      if (e.rallyPoint) h = hashInt(hashInt(hashInt(h, 1), e.rallyPoint.x), e.rallyPoint.y);
      else h = hashInt(h, -1);
      h = hashInt(h, e.repairing ? 1 : 0);
      h = hashInt(hashInt(h, e.naval ? 1 : 0), e.transportId ?? -1);
      h = hashInt(hashInt(h, e.captureBy === null ? -1 : this.strHash(e.captureBy)), e.captureProgress);
      h = hashInt(hashInt(h, e.kills), e.rank);
      h = hashInt(h, ORDER_CODES[e.order]);
      h = hashInt(h, e.targetId ?? -1);
      h = hashInt(h, e.autoTarget ? 1 : 0);
      h = hashInt(h, e.cooldown);
      h = hashInt(h, e.cargo);
      h = hashInt(h, HARVEST_CODES[e.harvestState]);
      h = hashInt(h, e.harvestTimer);
      h = hashInt(h, e.path.length);
      for (const ti of e.path) h = hashInt(h, ti);
      h = hashInt(h, e.pathIndex);
      h = hashInt(h, e.pathGoal);
      h = hashInt(h, e.waypoints.length);
      for (const w of e.waypoints) {
        h = hashInt(hashInt(h, w.x), w.y);
        if (w.attackMove) h = hashInt(h, 0x414d); // only when set: legacy states hash as before
      }
      if (e.moveTarget) h = hashInt(hashInt(hashInt(h, 1), e.moveTarget.x), e.moveTarget.y);
      else h = hashInt(h, -1);
      h = hashInt(h, e.lastRepathTick);
      // A deferred MOVE search (SIM_VERSION 51), mixed in only when set.
      if (e.needsPath) h = hashInt(h, 0x4e50);
      h = hashInt(h, e.resumeHarvest ? 1 : 0);
      // Attack-move state, mixed in only when set so legacy states hash exactly as before.
      if (e.attackMove) {
        h = hashInt(h, 0x414d);
        if (e.attackMoveGoal) h = hashInt(hashInt(h, e.attackMoveGoal.x), e.attackMoveGoal.y);
        else h = hashInt(h, -1);
      }
      // Retaliation window (SIM_VERSION 19), mixed in only when ever set.
      if (e.retaliateUntil !== -1) h = hashInt(hashInt(h, 0x5254), e.retaliateUntil);
      // Hold position (SIM_VERSION 24), mixed in only when set.
      if (e.holdPosition) h = hashInt(h, 0x484c);
      // Explicit target to go back to after answering fire (SIM_VERSION 64), mixed in only when set.
      if (e.resumeTargetId !== null) h = hashInt(hashInt(h, 0x5254 + 1), e.resumeTargetId);
      // Guard post of an auto-acquired chase (SIM_VERSION 70), mixed in only when set.
      if (e.guardTile !== -1) h = hashInt(hashInt(h, 0x4754), e.guardTile);
      // The tile a crowded attacker is stepping onto (SIM_VERSION 82), mixed in only when set.
      if (e.standTile !== -1) h = hashInt(hashInt(h, 0x5354), e.standTile);
      // Direct control (SIM_VERSION 77), mixed in only while driven.
      if (e.drive) {
        const d = e.drive;
        h = hashInt(hashInt(hashInt(h, 0x4452), d.seatIndex), d.throttle);
        h = hashInt(hashInt(hashInt(h, e.heading), d.fracX), d.fracY);
        if (d.aim === null) h = hashInt(h, 0);
        else if (typeof d.aim === 'number') h = hashInt(hashInt(h, 1), d.aim);
        else h = hashInt(hashInt(hashInt(h, 2), d.aim.x), d.aim.y);
        h = hashInt(hashInt(h, d.heardTick), d.stillTicks);
        if (d.sinceTick !== undefined) h = hashInt(hashInt(h, 0x5349), d.sinceTick); // SIM_VERSION 95
        if (d.ranged !== undefined) h = hashInt(hashInt(hashInt(h, 0x524e), d.ranged), d.road ? 1 : 0); // SIM_VERSION 96
      }
      if (e.flight) h = hashFlight(h, e.flight); // SIM_VERSION 114
      if (e.launches) h = hashLaunches(h, e.launches);
      if (e.guard) h = hashInt(hashInt(hashInt(h, 0x4744), e.guard.left), e.guard.fullAt); // only once hit
      if (e.rangedBefore !== undefined) h = hashInt(hashInt(h, 0x5242), e.rangedBefore); // SIM_VERSION 96
      // SIM_VERSION 102; only in a theatre.
      if (e.load && e.loadAt) {
        h = hashInt(h, 0x4c44);
        for (const n of e.load) h = hashInt(h, n);
        for (const n of e.loadAt) h = hashInt(h, n);
      }
      if (e.battery) h = hashInt(hashInt(hashInt(hashInt(h, 0x4241), e.battery.rounds), e.battery.readyAt), e.battery.refillAt);
      if (e.seenBy) h = hashInt(hashInt(h, 0x5342), e.seenBy);
      if (e.downUntil !== undefined) h = hashInt(hashInt(h, 0x444e), e.downUntil); // SIM_VERSION 103
      if (e.exposedUntil !== undefined) h = hashInt(hashInt(h, 0x4558), e.exposedUntil);
      // SIM_VERSION 79; only once used.
      if (e.ability) h = hashInt(hashInt(hashInt(hashInt(h, 0x4142), ABILITY_IDS.indexOf(e.ability.id)), e.ability.untilTick), e.ability.readyTick);
      h = hashInt(h, e.cargoCapacity);
      h = hashInt(h, e.facing);
    }
    const entities = finalizeHash(h);
    h = HASH_SEED;
    const ore = st.ore;
    for (let i = 0; i < ore.length; i++) if (ore[i] !== 0) h = hashInt(hashInt(h, i), ore[i]);
    const oreHash = finalizeHash(h);
    // 'diplomacy' (design (j)): alliance state per nation in index order, then the pair tables.
    // blocId is per-match config (MatchConfig, not covered by SIM_CONTENT_HASH) that only seeds the
    // starting groups, which allianceId hashes from tick 0. Core keeps the derived winner index.
    h = HASH_SEED;
    h = hashInt(hashInt(h, st.winnerMask), st.maxAllianceSize);
    // Diplomacy mode, mixed in only when not 'open' so legacy matches hash exactly as before.
    if (st.diplomacy !== 'open') h = hashInt(h, st.diplomacy === 'blocs' ? 11 : 12);
    for (const p of st.players) {
      h = hashInt(hashInt(hashInt(h, p.allianceId), p.leaveAtTick), p.joinedTick);
      h = hashInt(hashInt(hashInt(h, p.rejoinCooldownUntil), p.abandonedAtTick), p.lastSellTick);
      h = hashInt(hashInt(h, p.alliancesFormed), p.alliancesLeft);
    }
    for (let i = 0; i < st.proposalExpiry.length; i++) h = hashInt(h, st.proposalExpiry[i]);
    for (let i = 0; i < st.pairCooldownUntil.length; i++) h = hashInt(h, st.pairCooldownUntil[i]);
    // Seats in id order (design (j)). Appended only once any seat is explicit or inactive: with
    // implicit seats only (one active all-roles seat per nation, id = nation id) nothing reads seat
    // state but the active flag, so pre-seat configs keep hashing exactly as before (golden).
    if (st.seats.some((seat) => !seat.implicit || !seat.active)) {
      h = hashInt(h, st.seats.length);
      for (const seat of st.seats) {
        h = hashInt(hashInt(hashInt(h, this.strHash(seat.id)), seat.nationIndex), seat.roles);
        h = hashInt(hashInt(h, seat.active ? 1 : 0), seat.lastCommandTick);
        // order picks the SEAT_LEFT heir and kind gates ASSIGN_ROLE: config the sim reads.
        h = hashInt(hashInt(h, seat.order), seat.kind === 'ai' ? 1 : 0);
      }
      // ProductionItem.seatIndex (design (j)), entities in id order. With implicit seats only every
      // item's seat is its owner's single seat (fully determined by the entities part).
      for (const e of st.entities) {
        if (e.productionSeats.length === 0) continue;
        h = hashInt(hashInt(h, e.id), e.productionSeats.length);
        for (const si of e.productionSeats) h = hashInt(h, si);
      }
    }
    // miningRally per producer (design (j)), entities in id order; only set ones are mixed in, so
    // a match where Mining Command never set one hashes exactly as before.
    for (const e of st.entities) {
      if (e.miningRally) h = hashInt(hashInt(hashInt(hashInt(h, 7), e.id), e.miningRally.x), e.miningRally.y);
    }
    const diplomacy = finalizeHash(h);
    const parts = [core, players, zones, entities, oreHash, diplomacy, this.derivedHash()];
    // 'ai' (M2.5), last and only with AI seats: every other match keeps its SIM_HASH_PART_COUNT parts.
    if (this.hasAiSeats) parts.push(this.aiHashSource ? this.aiHashSource() >>> 0 : finalizeHash(HASH_SEED));
    return parts;
  }

  /**
   * 'derived' part (design (j)): state the sim recomputes from entities (fog, territory) but also
   * reads back (vision gates, placement, checkpoints), so a divergence there gets its own part.
   * Per nation in index order: a digest of the indices of tiles with vis === 2 (explored-but-fogged
   * tiles are not hashed); then the territory grid as (index, owner) for every owned tile.
   * Typed arrays only, iterated by index; never the visibility Map's insertion order. It costs one
   * pass over width*height per nation, so it is only computed with the other parts on hash ticks.
   */
  private derivedHash(): number {
    const st = this.st;
    let h = HASH_SEED;
    h = hashInt(h, st.players.length);
    for (const p of st.players) {
      const vis = this.visibility.get(p.id);
      let v = HASH_SEED;
      let count = 0;
      if (vis) {
        for (let i = 0; i < vis.length; i++) {
          if (vis[i] !== 2) continue;
          v = hashInt(v, i);
          count++;
        }
      }
      h = hashInt(hashInt(hashInt(h, p.index), count), finalizeHash(v));
    }
    let t = HASH_SEED;
    const terr = this.territory;
    for (let i = 0; i < terr.length; i++) if (terr[i] !== 0) t = hashInt(hashInt(t, i), terr[i]);
    h = hashInt(hashInt(h, terr.length), finalizeHash(t));
    return finalizeHash(h);
  }

  /**
   * State hash recorded at the end of `tick` if it was a STATE_HASH_INTERVAL_TICKS boundary
   * (kept for the last STATE_HASH_HISTORY boundaries), else undefined.
   */
  getStateHash(tick: number): StateHashRecord | undefined {
    return this.stateHashes.find((r) => r.tick === tick);
  }

  private recordStateHash(): void {
    const parts = this.stateHashParts();
    let h = HASH_SEED;
    for (const p of parts) h = hashInt(h, p);
    this.stateHashes.push({ tick: this.st.tick, hash: finalizeHash(h), parts });
    if (this.stateHashes.length > STATE_HASH_HISTORY) this.stateHashes.shift();
  }

  /** width*height: 0 = unexplored, 1 = explored (fogged), 2 = visible. Unknown player: all zeros. */
  getVisibility(playerId: PlayerId): Uint8Array {
    return this.visibility.get(playerId) ?? new Uint8Array(this.st.width * this.st.height);
  }

  /** Throws for an unknown player id; use findPlayer() when unsure (e.g. spectators). */
  getPlayer(playerId: PlayerId): PlayerState {
    const p = this.playersById.get(playerId);
    if (!p) throw new Error(`Unknown player ${playerId}`);
    return p;
  }

  findPlayer(playerId: PlayerId): PlayerState | undefined {
    return this.playersById.get(playerId);
  }

  /** Seat by id (commands carry it as playerId), or undefined. */
  findSeat(seatId: PlayerId): SeatState | undefined {
    return this.seatsById.get(seatId);
  }

  /** Nation a seat commands, or undefined for unknown seats. */
  nationOfSeat(seatId: PlayerId): PlayerState | undefined {
    const seat = this.seatsById.get(seatId);
    return seat ? this.st.players[seat.nationIndex] : undefined;
  }

  getEntity(id: EntityId): Entity | undefined {
    return this.byId.get(id);
  }

  /** Resolved unit stats for a unit entity (owner's tech tree). */
  getUnitDef(e: Entity): ResolvedUnit | undefined {
    if (e.kind !== 'unit') return undefined;
    if (e.ownerId === NEUTRAL_OWNER_ID) return e.typeId === CONVOY_TRUCK.id ? CONVOY_TRUCK : undefined;
    const p = this.playersById.get(e.ownerId);
    if (!p || !hasOwn(p.techTree.units, e.typeId)) return undefined;
    return p.techTree.units[e.typeId];
  }

  /** Resolved structure stats for a structure entity (owner's tech tree). */
  getStructureDef(e: Entity): ResolvedStructure | undefined {
    if (e.kind !== 'structure') return undefined;
    const p = this.playersById.get(e.ownerId);
    if (!p) return this.theatre ? THEATRE_STRUCTURES[e.typeId as TheatreStructureId] : this.techDef(e.typeId); // neutral tech building, or a state's own base
    if (!hasOwn(p.techTree.structures, e.typeId)) return undefined;
    return p.techTree.structures[e.typeId];
  }

  /** Buildable structures (structureIds order) with availability for the build menu. */
  getBuildableStructures(playerId: PlayerId): BuildableStructureInfo[] {
    const p = this.playersById.get(playerId);
    if (!p) return [];
    const out: BuildableStructureInfo[] = [];
    const hasYard = this.theatre !== null || this.hasCompletedRole(p, 'construction');
    for (const sid of p.techTree.structureIds) {
      const def = p.techTree.structures[sid];
      if (!def.buildable) continue;
      let reason: string | undefined;
      if (p.defeated) reason = 'Defeated';
      else if (!hasYard) reason = 'Requires Construction Yard';
      else {
        const missing = this.missingPrereqs(p, def.prerequisites);
        if (missing.length) reason = `Requires ${missing.map((m) => this.structureName(p, m)).join(', ')}`;
        else if (this.funds(p, structureDuty(def)) < def.cost) reason = 'Insufficient funds';
      }
      out.push(reason ? { def, available: false, reason } : { def, available: true });
    }
    return out;
  }

  /** Units in the player's tech tree (unitIds order) with availability and a suggested producer. */
  getBuildableUnits(playerId: PlayerId): BuildableUnitInfo[] {
    const p = this.playersById.get(playerId);
    if (!p) return [];
    const out: BuildableUnitInfo[] = [];
    for (const uid of p.techTree.unitIds) {
      const def = p.techTree.units[uid];
      if (def.flight) continue; // only a team launches one
      const producer = this.pickProducer(p, def);
      const producerId = producer ? producer.id : null;
      let reason: string | undefined;
      const missing = this.missingPrereqs(p, def.prerequisites);
      if (p.defeated) reason = 'Defeated';
      else if (missing.length) reason = `Requires ${missing.map((m) => this.structureName(p, m)).join(', ')}`;
      else if (!producer) reason = this.theatre ? 'No base of yours builds it' : `Requires ${this.structureName(p, def.producedBy)}`;
      else if (this.ownable(p, def) <= 0) reason = this.mostOwnedReason(p, def);
      else if (producer.productionQueue.length >= MAX_PRODUCTION_QUEUE) reason = 'Queue full';
      else if (this.funds(p, unitDuty(def)) < def.cost) reason = 'Insufficient funds';
      out.push(reason ? { def, available: false, producerId, reason } : { def, available: true, producerId });
    }
    return out;
  }

  /**
   * Full placement check (prereqs, credits, terrain, overlap, build radius / MCV deploy).
   * `unitBlocks` (UI only, e.g. fog-aware ghosts) decides which non-own ground units count as
   * blockers; omitted = all of them, exactly as the simulation checks BUILD_STRUCTURE.
   */
  canPlaceStructure(
    playerId: PlayerId,
    structureTypeId: string,
    pos: TilePos,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
  ): boolean {
    const p = this.playersById.get(playerId);
    if (!p || p.defeated || this.st.phase !== 'running') return false;
    if (typeof structureTypeId !== 'string' || !hasOwn(p.techTree.structures, structureTypeId)) return false;
    if (!pos || !isInt(pos.x) || !isInt(pos.y)) return false;
    const def = p.techTree.structures[structureTypeId];
    if (def.role === 'construction') return this.findDeployableMcv(p, def, pos.x, pos.y, unitBlocks) !== null;
    return this.placementError(p, def, pos.x, pos.y, unitBlocks) === null;
  }

  /**
   * Read-only (polish loop 53): whether tiles a and b lie in the same static ground region (a river
   * or strait between them makes it false; so does an impassable or off-map tile). For UI hints such
   * as placementHint's mcvDeploySpot, which cannot read the private component map.
   */
  sameGroundRegion(a: TilePos, b: TilePos): boolean {
    const W = this.st.width;
    const H = this.st.height;
    if (a.x < 0 || a.y < 0 || a.x >= W || a.y >= H || b.x < 0 || b.y < 0 || b.x >= W || b.y >= H) return false;
    const ca = this.groundComp[a.y * W + a.x];
    return ca >= 0 && ca === this.groundComp[b.y * W + b.x];
  }

  /**
   * Read-only (polish loop 53): whether a land structure on (x, y, w, h) would seal a pocket of ground
   * (the rule placementError and findDeployableMcv apply), for hints that suggest a spot up front.
   */
  wouldSealPocket(playerId: PlayerId, x: number, y: number, w: number, h: number): boolean {
    return this.sealsPocket(playerId, x, y, w, h);
  }

  /**
   * canPlaceStructure without the credits check: whether the ground, prerequisites and build zone
   * take the structure. Placement hints (placementHint.ts) use it so a short purse never reads as
   * "no room"; affordability stays on the Build button and on BUILD_STRUCTURE itself.
   */
  canPlaceStructureIgnoringFunds(
    playerId: PlayerId,
    structureTypeId: string,
    pos: TilePos,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
  ): boolean {
    const p = this.playersById.get(playerId);
    if (!p || p.defeated || this.st.phase !== 'running') return false;
    if (typeof structureTypeId !== 'string' || !hasOwn(p.techTree.structures, structureTypeId)) return false;
    if (!pos || !isInt(pos.x) || !isInt(pos.y)) return false;
    const def = p.techTree.structures[structureTypeId];
    if (def.role === 'construction') return this.findDeployableMcv(p, def, pos.x, pos.y, unitBlocks) !== null;
    return this.placementError(p, def, pos.x, pos.y, unitBlocks, true) === null;
  }

  /**
   * Placement preview for the build ghost: overall validity plus which footprint tiles are
   * blocked. `unitBlocks` filters which enemy units count (e.g. only visible ones). null when the
   * player or structure type is unknown.
   */
  getPlacementPreview(
    playerId: PlayerId,
    structureTypeId: string,
    pos: TilePos,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
  ): PlacementPreview | null {
    const p = this.playersById.get(playerId);
    if (!p || typeof structureTypeId !== 'string' || !hasOwn(p.techTree.structures, structureTypeId)) return null;
    if (!pos || !isInt(pos.x) || !isInt(pos.y)) return null;
    const def = p.techTree.structures[structureTypeId];
    const { w, h } = def.footprint;
    const st = this.st;
    const tiles = new Uint8Array(w * h);
    const enemyOn = new Set<number>();
    for (const e of st.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.layer === 'air' || this.placementFriendly(p.id, e.ownerId) || e.transportId !== null) continue;
      if (unitBlocks && !unitBlocks(e)) continue;
      enemyOn.add(Math.floor(e.y / S) * st.width + Math.floor(e.x / S));
    }
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const x = pos.x + dx;
        const y = pos.y + dy;
        if (x < 0 || y < 0 || x >= st.width || y >= st.height) continue;
        const i = y * st.width + x;
        const terrainOk = def.placement === 'water' ? st.tiles[i] === Terrain.Water : isTerrainBuildable(st.tiles[i]);
        if (terrainOk && st.structureGrid[i] === 0 && !enemyOn.has(i)) tiles[dy * w + dx] = 1;
      }
    }
    let reason: string | null;
    if (p.defeated || st.phase !== 'running') reason = 'Match is over';
    else if (def.role === 'construction') {
      reason = this.mcvDeployReason(p, def, pos.x, pos.y, unitBlocks);
    } else reason = this.placementError(p, def, pos.x, pos.y, unitBlocks);
    return { ok: reason === null, reason, w, h, tiles };
  }

  /**
   * width*height grid, 1 where a 1x1 footprint would satisfy the proximity rule (near an own
   * completed Construction Yard or adjacent to another own completed structure). For the
   * placement overlay; terrain/occupancy are not considered here.
   */
  getBuildZone(playerId: PlayerId): Uint8Array {
    const st = this.st;
    const zone = new Uint8Array(st.width * st.height);
    const p = this.playersById.get(playerId);
    if (!p) return zone;
    if (this.theatre) return this.theatre.buildZone(p);
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || e.hp <= 0 || !e.complete || this.isTechStructure(e) || this.isDefence(p, e)) continue;
      const r = this.buildRadiusOf(p, e);
      const ex = Math.floor(e.x / S);
      const ey = Math.floor(e.y / S);
      const x0 = Math.max(0, ex - r);
      const y0 = Math.max(0, ey - r);
      const x1 = Math.min(st.width - 1, ex + e.tileW - 1 + r);
      const y1 = Math.min(st.height - 1, ey + e.tileH - 1 + r);
      for (let y = y0; y <= y1; y++) zone.fill(1, y * st.width + x0, y * st.width + x1 + 1);
    }
    const me = p.index + 1;
    for (let i = 0; i < zone.length; i++) if (this.territory[i] === me) zone[i] = 1;
    return zone;
  }

  /** Base defences (role 'defense', backlog F1): never build-zone anchors and claim no territory. */
  private isDefence(p: PlayerState, e: Entity): boolean {
    return p.techTree.structures[e.typeId]?.role === 'defense';
  }

  /** Proximity radius a completed structure grants for new placements. */
  private buildRadiusOf(p: PlayerState, e: Entity): number {
    return p.techTree.structures[e.typeId]?.role === 'construction' ? CONSTRUCTION_YARD_BUILD_RADIUS_TILES : BUILD_RADIUS_TILES;
  }

  /** Per-producer unit queues for the HUD (producers in id order). */
  getProductionQueues(playerId: PlayerId): ProductionQueueInfo[] {
    const p = this.playersById.get(playerId);
    if (!p) return [];
    const out: ProductionQueueInfo[] = [];
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || e.hp <= 0) continue;
      const def = p.techTree.structures[e.typeId];
      if (!def || !def.productionQueue) continue;
      const head = e.productionQueue.length ? p.techTree.units[e.productionQueue[0]] : undefined;
      out.push({
        producerId: e.id,
        producerTypeId: e.typeId,
        queue: e.productionQueue,
        progress: e.productionActive ? e.productionProgress : 0,
        total: head ? head.buildTimeTicks : 0,
        waitingForFunds: !!head && !e.productionActive && this.funds(p, unitDuty(head)) < head.cost,
      });
    }
    return out;
  }

  /** Own structures still under construction (for HUD progress). */
  getConstructionInfo(playerId: PlayerId): ConstructionInfo[] {
    const out: ConstructionInfo[] = [];
    for (const e of this.st.entities) {
      if (e.kind === 'structure' && e.ownerId === playerId && !e.complete && e.hp > 0) {
        out.push({ structureId: e.id, typeId: e.typeId, progress: e.constructionProgress, total: e.buildTimeTicks });
      }
    }
    return out;
  }

  // =========================================================================
  // Commands
  // =========================================================================

  /**
   * Design (b), in order:
   * 0. From RELAY_SEAT_ID only SEAT_LEFT is accepted (even for a defeated nation); SEAT_LEFT from
   *    anyone else is dropped.
   * 1. The sender must be a known, active seat.
   * 2. Its nation must not be defeated.
   * 3. The seat must hold a role in COMMAND_ROLE_MASK[type] (coarse gate, design (c)).
   * 4. lastCommandTick = tick, then dispatch for the seat's nation; the handlers apply the fine
   *    per-entity duty rules with the seat's roles.
   */
  private applyCommand(cmd: GameCommand): void {
    if (!cmd || typeof cmd !== 'object') return;
    const pid = (cmd as { playerId?: unknown }).playerId;
    if (typeof pid !== 'string') return;
    const type = (cmd as { type?: unknown }).type;
    if (pid === RELAY_SEAT_ID) {
      if (type === 'SEAT_LEFT') this.cmdSeatLeft(cmd as SeatLeftCommand);
      else if (type === 'SEAT_JOINED' && this.theatre) this.cmdSeatJoined(cmd as SeatJoinedCommand);
      return;
    }
    if (typeof type !== 'string' || !SEAT_COMMAND_TYPES.has(type)) return;
    const seat = this.seatsById.get(pid);
    if (!seat || !seat.active) return;
    const player = this.st.players[seat.nationIndex];
    if (!player || player.defeated) return;
    const roles = seat.roles;
    if (!commandAllowed(type, roles, this.roles)) return;
    seat.lastCommandTick = this.st.tick;
    switch (type) {
      case 'MOVE':
        this.cmdMove(player, cmd as MoveCommand, roles);
        return;
      case 'ATTACK':
        this.cmdAttack(player, cmd as AttackCommand, roles);
        return;
      case 'BUILD_UNIT':
        this.cmdBuildUnit(player, cmd as BuildUnitCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'CANCEL_QUEUE_ITEM':
        this.cmdCancelQueueItem(player, cmd as CancelQueueItemCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'BUILD_STRUCTURE':
        this.cmdBuildStructure(player, cmd as BuildStructureCommand, roles);
        return;
      case 'SET_RALLY':
        this.cmdSetRally(player, cmd as SetRallyCommand, roles);
        return;
      case 'REPAIR':
        this.cmdRepair(player, cmd as RepairCommand, roles);
        return;
      case 'SELL':
        this.cmdSell(player, cmd as SellCommand);
        return;
      case 'LOAD':
        this.cmdLoad(player, cmd as LoadCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'STOP':
        this.cmdStop(player, cmd as StopCommand, roles);
        return;
      case 'UNLOAD':
        this.cmdUnload(player, cmd as UnloadCommand, roles);
        return;
      case 'DRIVE':
        this.cmdDrive(player, cmd as DriveCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'FIRE_AT':
        this.cmdFireAt(player, cmd as FireAtCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'RELEASE_UNIT':
        this.cmdReleaseUnit(cmd as ReleaseUnitCommand, this.seatIndexById.get(pid)!);
        return;
      case 'USE_ABILITY':
        this.cmdUseAbility(player, cmd as UseAbilityCommand, roles, this.seatIndexById.get(pid)!);
        return;
      case 'USE_POWER':
        if (this.theatre) this.theatre.command(player, seat, this.seatIndexById.get(pid)!, cmd);
        else this.cmdUsePower(player, cmd as UsePowerCommand, pid);
        return;
      case 'PROPOSE_ALLIANCE':
        this.cmdProposeAlliance(player, cmd as ProposeAllianceCommand);
        return;
      case 'RESPOND_ALLIANCE':
        this.cmdRespondAlliance(player, cmd as RespondAllianceCommand);
        return;
      case 'CANCEL_PROPOSAL':
        this.cmdCancelProposal(player, cmd as CancelProposalCommand);
        return;
      case 'VETO_PROPOSAL':
        this.cmdVetoProposal(player, cmd as VetoProposalCommand);
        return;
      case 'LEAVE_ALLIANCE':
        this.cmdLeaveAlliance(player);
        return;
      case 'ASSIGN_ROLE':
      case 'CLAIM_VACANT_ROLE':
      case 'RELEASE_ROLE':
        this.applyRoleCommand(cmd as RoleCommand, player.defeated);
        return;
      default:
        this.theatre?.command(player, seat, this.seatIndexById.get(pid)!, cmd);
        return;
    }
  }

  /**
   * Relay-only: the seat becomes inactive and its roles pass to the active seat of its nation with
   * the lowest order; with none left they stay and abandonment starts (updateDiplomacy), or, for a
   * surrender (deliberate leave), the nation is abandoned at once.
   */
  private cmdSeatLeft(cmd: SeatLeftCommand): void {
    const id = (cmd as { seat?: unknown }).seat;
    if (typeof id !== 'string') return;
    const seat = this.seatsById.get(id);
    if (!seat) return;
    const nation = this.st.players[seat.nationIndex];
    this.applyRoleCommand(cmd, nation.defeated);
    // A deliberate leave (SIM_VERSION 17) by the nation's last active seat is a surrender: defeat now
    // rather than after ABANDON_GRACE, so the remaining players are not left waiting on an empty base.
    if (cmd.surrender !== true || nation.defeated || this.theatre) return;
    if (this.st.seats.some((s) => s.active && s.nationIndex === nation.index)) return;
    if (nation.abandonedAtTick < 0) nation.abandonedAtTick = this.st.tick;
    this.abandonNation(nation);
  }

  /** Relay-only, in a theatre: somebody sits down on an inactive seat of a running match (reduceRoles). */
  private cmdSeatJoined(cmd: SeatJoinedCommand): void {
    const seat = typeof cmd.seat === 'string' ? this.seatsById.get(cmd.seat) : undefined;
    if (!seat || seat.active || seat.kind !== 'human') return;
    this.applyRoleCommand(cmd, this.st.players[seat.nationIndex].defeated);
    if (seat.active && typeof cmd.name === 'string' && cmd.name !== '') seat.name = cmd.name;
  }

  /**
   * ASSIGN_ROLE, CLAIM_VACANT_ROLE and SEAT_LEFT all go through the shared pure reducer (the relay
   * mirror runs the same one), so the sim and the relay can never disagree on who holds a role.
   * The reducer sees the seats in id order; roles, the active flag and lastCommandTick are copied back.
   */
  private applyRoleCommand(cmd: RoleCommand, nationDefeated: boolean): void {
    this.applyRoles(reduceRoles(this.roleSeats(), cmd, nationDefeated, this.st.tick, this.roles));
  }

  private roleSeats(): RoleSeat[] {
    return this.st.seats.map((s) => ({
      id: s.id,
      nation: s.nationIndex,
      roles: s.roles,
      order: s.order,
      active: s.active,
      kind: s.kind,
      lastCommandTick: s.lastCommandTick,
    }));
  }

  private applyRoles(out: { seats: readonly RoleSeat[]; changed: boolean }): void {
    if (!out.changed) return;
    const { seats } = this.st;
    const gained: { side: number; chairs: number; to: SeatState }[] = [];
    for (let i = 0; i < seats.length; i++) {
      const chairs = out.seats[i].roles & ~seats[i].roles;
      if (chairs !== 0) gained.push({ side: seats[i].nationIndex, chairs, to: seats[i] });
      seats[i].roles = out.seats[i].roles;
      seats[i].active = out.seats[i].active;
      seats[i].lastCommandTick = out.seats[i].lastCommandTick;
    }
    if (this.theatre) for (const g of gained) for (const chair of this.roles.order) if (g.chairs & chair) this.theatre.chairMoved(g.side, chair, g.to);
  }

  /** Money for something of this duty: the nation's, or in a theatre the purse of its chair. */
  private funds(p: PlayerState, duty: RoleMask): number {
    return this.theatre ? this.theatre.funds(p, duty) : p.credits;
  }

  /** The money there is for a unit of this type and for what it launches. */
  fundsFor(playerId: PlayerId, unitTypeId: UnitTypeId): number {
    const p = this.playersById.get(playerId);
    return p && hasOwn(p.techTree.units, unitTypeId) ? this.funds(p, unitDuty(p.techTree.units[unitTypeId])) : 0;
  }

  private repairFunds(p: PlayerState, duty: RoleMask): number {
    return this.theatre ? this.theatre.repairFunds(p, duty) : p.credits;
  }

  /** Takes money for something of this duty; a negative amount gives it back. */
  private charge(p: PlayerState, duty: RoleMask, amount: number): void {
    if (this.theatre) this.theatre.charge(p, duty, amount);
    else p.credits -= amount;
  }

  /** True when a seat holding `roles` may command this unit (its duty, design (b) entity checks). */
  private mayCommandUnit(e: Entity, roles: RoleMask): boolean {
    const def = this.getUnitDef(e);
    return !!def && (unitDuty(def) & roles) !== 0;
  }

  /**
   * The nation's live, unloaded units among `ids` (deduped, capped, sorted by id) that a seat
   * holding `roles` may command (unit duty, design (b)). A unit somebody drives takes no group orders:
   * it is left out unless `allowDriven` says otherwise, and so is a drone in the air unless `allowFlight`.
   */
  private ownUnits(player: PlayerState, ids: unknown, roles: RoleMask, allowDriven?: (e: Entity) => boolean, allowFlight = false): Entity[] {
    if (!Array.isArray(ids)) return [];
    const uniq: number[] = [];
    const seen = new Set<number>();
    for (const v of ids) {
      if (!isInt(v) || seen.has(v)) continue;
      seen.add(v);
      uniq.push(v);
      if (uniq.length >= MAX_UNITS_PER_COMMAND) break;
    }
    uniq.sort((a, b) => a - b);
    const out: Entity[] = [];
    for (const id of uniq) {
      const e = this.byId.get(id);
      // A STOP hold ends only where a unit actually gets a new order (cmdMove, cmdAttack, cmdLoad;
      // SIM_VERSION 29): a unit the command skips keeps holding, and its ATTACK-resume target (SIM_VERSION 65).
      if (e && e.kind === 'unit' && e.ownerId === player.id && e.hp > 0 && e.transportId === null && this.mayCommandUnit(e, roles) && (!this.isDriven(e) || allowDriven?.(e)) && (!e.flight || (allowFlight && !e.flight.end))) out.push(e);
    }
    return out;
  }

  // -------------------------------------------------------------------------
  // Direct control (SIM_VERSION 77)
  // -------------------------------------------------------------------------

  /**
   * True while a seat is at this unit's controls. The one place that ends control when the driver is
   * gone or no longer entitled (seat left, role passed on, unit changed hands or boarded): such a unit is
   * released here, whoever asks first.
   */
  private isDriven(e: Entity): boolean {
    if (!e.drive) return false;
    const seat = this.st.seats[e.drive.seatIndex];
    const nation = this.st.players[seat.nationIndex];
    if (seat.active && nation.id === e.ownerId && !nation.defeated && e.transportId === null && this.mayCommandUnit(e, seat.roles)) return true;
    this.releaseUnit(e);
    return false;
  }

  /** Drops whatever the unit was doing: it stands idle, free to auto-acquire. */
  private clearOrders(u: Entity): void {
    u.order = 'idle';
    u.targetId = null;
    u.autoTarget = false;
    u.waypoints = [];
    u.attackMove = false;
    u.attackMoveGoal = null;
    u.resumeHarvest = false;
    u.holdPosition = false;
    u.resumeTargetId = null;
    u.guardTile = -1;
    u.retaliateUntil = -1;
    this.clearPath(u);
  }

  private releaseUnit(e: Entity): void {
    if (e.drive?.ranged) e.rangedBefore = e.drive.ranged;
    e.drive = null;
    if (e.flight) {
      // Let go, it flies on to what it was sent at.
      e.flight.backTo = -1;
      e.flight.want = null;
      return;
    }
    this.clearOrders(e);
    if (this.harvesterTypes.has(e.typeId)) {
      e.order = 'harvest';
      e.harvestState = e.cargo >= e.cargoCapacity ? 'return' : 'seek';
    }
  }

  /** Puts the seat at the unit's controls (it leaves any other unit). Null when it may not drive it. */
  private takeControls(player: PlayerState, unitId: unknown, roles: RoleMask, seatIndex: number): NonNullable<Entity['drive']> | null {
    const e = this.ownUnits(player, [unitId], roles, (u) => u.drive?.seatIndex === seatIndex, true)[0];
    if (!e || this.drones?.isAway(e.id, seatIndex)) return null;
    if (e.drive) {
      e.drive.heardTick = this.st.tick;
      return e.drive;
    }
    for (const o of this.st.entities) if (o.drive?.seatIndex === seatIndex) this.releaseUnit(o);
    if (!e.flight) this.clearOrders(e);
    const ranged = this.st.tick - e.lastHitTick < FINAL_RULES.ranging.quietTicks ? (e.rangedBefore ?? 0) : 0;
    e.rangedBefore = undefined;
    e.drive = { seatIndex, throttle: 0, fracX: 0, fracY: 0, aim: null, heardTick: this.st.tick, stillTicks: 0, ...(this.big ? { sinceTick: this.st.tick } : {}), ...(this.final ? { ranged, road: false } : {}) };
    return e.drive;
  }

  private cmdDrive(player: PlayerState, cmd: DriveCommand, roles: RoleMask, seatIndex: number): void {
    const { heading, throttle } = cmd;
    if (heading !== null && !(isInt(heading) && heading >= 0 && heading <= 255)) return;
    if (throttle !== -1 && throttle !== 0 && throttle !== 1) return;
    const drive = this.takeControls(player, cmd.unitId, roles, seatIndex);
    if (!drive) return;
    drive.throttle = throttle;
    if (heading === null) return;
    const e = this.byId.get(cmd.unitId)!;
    if (e.flight) {
      e.flight.want = heading;
      return;
    }
    e.heading = heading;
    e.facing = facingOfHeading(heading);
  }

  private cmdFireAt(player: PlayerState, cmd: FireAtCommand, roles: RoleMask, seatIndex: number): void {
    const aim: unknown = cmd.aim;
    const e = isInt(cmd.unitId) ? this.byId.get(cmd.unitId) : undefined;
    if (!e) return;
    if (aim === null) {
      if (e.drive?.seatIndex !== seatIndex) return;
      e.drive.aim = null;
      e.drive.heardTick = this.st.tick;
      return;
    }
    let to: DriveAim;
    if (isInt(aim)) to = aim;
    else {
      if (!aim || typeof aim !== 'object') return;
      const { x, y } = aim as { x?: unknown; y?: unknown };
      if (!isInt(x) || !isInt(y) || Math.abs(x) > AIM_MAX_SUBTILES || Math.abs(y) > AIM_MAX_SUBTILES) return;
      to = { x, y };
    }
    if (!this.getUnitDef(e)?.weapon) return;
    const drive = this.takeControls(player, e.id, roles, seatIndex);
    if (!drive) return;
    if (e.flight) this.drones!.press(e);
    else drive.aim = to;
  }

  private cmdReleaseUnit(cmd: ReleaseUnitCommand, seatIndex: number): void {
    const e = isInt(cmd.unitId) ? this.byId.get(cmd.unitId) : undefined;
    // He leaves his team while he flies its drone: he lets go of that.
    const held = e && this.drones?.isAway(e.id, seatIndex) ? this.drones.ofTeam(e.id) : e;
    if (held?.drive?.seatIndex === seatIndex) this.releaseUnit(held);
  }

  /** Starts the unit's ability (config abilityOf); refused, and the controls left alone, while it is not ready. */
  private cmdUseAbility(player: PlayerState, cmd: UseAbilityCommand, roles: RoleMask, seatIndex: number): void {
    const e = isInt(cmd.unitId) ? this.byId.get(cmd.unitId) : undefined;
    const def = e && e.kind === 'unit' ? this.getUnitDef(e) : undefined;
    const { tick } = this.st;
    if (!e || !def || (e.ability && tick < e.ability.readyTick) || (def.flight && (e.flight?.committed || def.flight.boostSpeed === null))) return;
    if (!this.takeControls(player, e.id, roles, seatIndex)) return;
    const id = abilityOf(def);
    e.ability = { id, untilTick: tick + ABILITIES[id].durationTicks, readyTick: tick + ABILITIES[id].cooldownTicks };
  }

  /** Field repair: the unit itself and its nation's machines and structures around it (soldiers have the Hospital). */
  private tickFieldRepair(e: Entity, heal: { pctOfMax: number; radiusTiles: number }): void {
    const r = heal.radiusTiles * S + HALF;
    for (const o of this.st.entities) {
      if (o.ownerId !== e.ownerId || o.hp <= 0 || o.hp >= o.maxHp || o.transportId !== null || !o.complete || this.isTechStructure(o)) continue;
      if (o !== e && (this.distSq(e, o) > r * r || (o.kind === 'unit' && this.getUnitDef(o)?.category === 'infantry'))) continue;
      o.hp = Math.min(o.maxHp, o.hp + Math.max(1, applyPct(o.maxHp, heal.pctOfMax)));
    }
  }

  /** The unit this seat is driving, or undefined (also right after the sim released it). */
  drivenUnitOf(seatId: PlayerId): Entity | undefined {
    const si = this.seatIndexById.get(seatId);
    return si === undefined ? undefined : this.st.entities.find((e) => e.drive?.seatIndex === si);
  }

  /** SIM_VERSION 96: how well the enemy has its range by now, and whether its road is clear (FINAL_RULES). */
  private findRange(e: Entity, drive: DriveOrders): void {
    const { tick } = this.st;
    const { fullTicks, standingStep, underFireTicks, quietTicks } = FINAL_RULES.ranging;
    const calm = tick - e.lastHitTick;
    if (calm >= quietTicks) drive.ranged = 0;
    else if (calm <= underFireTicks) drive.ranged = Math.min(fullTicks, (drive.ranged ?? 0) + (drive.throttle === 0 ? standingStep : 1));
    const { road } = FINAL_RULES;
    if (tick - Math.max(e.lastHitTick, e.lastFireTick) < road.quietTicks || e.layer === 'air') drive.road = false;
    else if (tick % road.everyTicks === 0) {
      const r = road.clearTiles * S;
      drive.road = !this.st.entities.some((o) => o.hp > 0 && o.transportId === null && this.threatens(o, e) && this.isHostile(e.ownerId, o.ownerId) && this.distSq(e, o) <= r * r && this.seenBy(e.ownerId, o));
    }
  }

  private tickDriven(e: Entity, def: ResolvedUnit): void {
    const drive = e.drive!;
    const { tick } = this.st;
    const silence = tick - drive.heardTick;
    if (silence >= DRIVE_ABANDON_TICKS) {
      this.releaseUnit(e);
      return;
    }
    if (this.final) this.findRange(e, drive);
    // The automatic brake: what the seat held counts again as soon as it speaks.
    const braked = silence >= DRIVE_SILENCE_TICKS;
    const speed = driveSpeed(e, def.speed, tick);
    const throttle = braked || speed <= 0 ? 0 : drive.throttle;
    const heal = activeAbility(e, tick)?.heal;
    if (heal && (e.ability!.untilTick - tick) % heal.everyTicks === 0) this.tickFieldRepair(e, heal);
    const { everyTicks, permille } = BIG_FIGHTS.repair;
    if (this.big && tick % everyTicks === 0 && mendsAlone(e, tick)) e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.floor((e.maxHp * permille) / 1000)));
    const from = drivePose(e);
    let pose = stepDrive(this.st, e, from, speed, null, throttle);
    const moves = pose.x !== from.x || pose.y !== from.y;
    if (moves) pose = keepOff(this.st, e, from, pose, hullsInWay(this.st, e, from, (o) => this.isHostile(e.ownerId, o), true));
    drive.stillTicks = throttle === 0 ? Math.min(DRIVEN_BONUS.steadyTicks, drive.stillTicks + 1) : 0;
    e.x = pose.x;
    e.y = pose.y;
    drive.fracX = pose.fracX;
    drive.fracY = pose.fracY;
    if (moves && crushes(def)) this.runOver(e, pose.x - from.x, pose.y - from.y);
    const aim = drive.aim;
    if (!def.weapon || aim === null || braked || e.cooldown > 0) return;
    // A launch is no shot of his hand: it reaches no further.
    const w: Weapon = def.weapon.sends ? def.weapon : handWeapon(e, def.weapon, tick);
    if (typeof aim === 'number') {
      const t = this.byId.get(aim);
      if (!t || t.hp <= 0) drive.aim = null;
      else if (this.canShootNow(e, t, w)) {
        const cover = coverOf(this.st, e, w, t);
        if (cover) this.hitCover(e, w, cover);
        else this.fire(e, t, w, true);
      }
      return;
    }
    let dx = aim.x - e.x;
    let dy = aim.y - e.y;
    let dist = isqrt(dx * dx + dy * dy);
    if (dist === 0) {
      dx = headingCos(e.heading);
      dy = headingSin(e.heading);
      dist = TRIG_ONE;
    }
    const ux = Math.trunc((dx * AIM_ONE) / dist);
    const uy = Math.trunc((dy * AIM_ONE) / dist);
    const t = this.aimedHostile(e, w, ux, uy);
    if (t) {
      this.fire(e, t, w, true);
      return;
    }
    if (w.sends) return;
    const reach = plainReach(w) * S + HALF;
    const far = dist > reach;
    const x = far ? e.x + Math.trunc((ux * reach) / AIM_ONE) : aim.x;
    const y = far ? e.y + Math.trunc((uy * reach) / AIM_ONE) : aim.y;
    const at = { x: clampInt(x, 0, this.st.width * S - 1), y: clampInt(y, 0, this.st.height * S - 1) };
    const cover = coverOf(this.st, e, w, at);
    if (cover) this.hitCover(e, w, cover);
    else this.fireAtGround(e, w, at.x, at.y);
  }

  /** A straight shot stopped on its way: it hurts a hostile building it meets, and only marks anything else. */
  private hitCover(e: Entity, w: Weapon, cover: Cover): void {
    const wall = this.byId.get(cover.structureId);
    if (wall && this.canShootNow(e, wall, w)) this.fire(e, wall, w, true);
    else this.fireAtGround(e, w, cover.x, cover.y);
  }

  /** Hostile soldiers under a driven unit that moved by (dx, dy): crushed, unless it rolls away from them. */
  private runOver(e: Entity, dx: number, dy: number): void {
    for (const o of this.st.entities) {
      if (o.kind !== 'unit' || o.category !== 'infantry' || o.hp <= 0 || o.transportId !== null) continue;
      const ox = o.x - e.x;
      const oy = o.y - e.y;
      if (ox * ox + oy * oy > CRUSH_RADIUS * CRUSH_RADIUS || ox * dx + oy * dy < 0 || !this.isHostile(e.ownerId, o.ownerId)) continue;
      e.lastCrushTick = this.st.tick;
      this.damage(o, o.hp, e, e.ownerId, true);
    }
  }

  /**
   * An automatic gun has a clear shot at t from (x, y). Only a driven target can take cover from it: matches
   * nobody drives in play as they always did. `own`: the structure that fires.
   */
  private clearShot(e: Entity, t: Entity, w: Weapon, x = e.x, y = e.y, own = 0): boolean {
    return !t.drive || fliesOver(w, e, t) || !coverBetween(this.st, x, y, t.x, t.y, own);
  }

  /** The nation of `ownerId` sees this entity right now (a structure: any tile of its footprint). */
  private seenBy(ownerId: PlayerId, t: Entity): boolean {
    const vis = this.visibility.get(ownerId);
    if (!vis) return false;
    const tx = Math.floor(t.x / S);
    const ty = Math.floor(t.y / S);
    for (let y = ty; y < ty + t.tileH; y++) for (let x = tx; x < tx + t.tileW; x++) if (vis[y * this.st.width + x] === 2) return true;
    return false;
  }

  /** A driven unit may hit t from where it stands: hostile, of a layer its weapon hits, in range and in sight. */
  private canShootNow(e: Entity, t: Entity, w: Weapon): boolean {
    if (t.hp <= 0 || t.transportId !== null || !this.isHostile(e.ownerId, t.ownerId) || !mayHit(w, t) || this.isTechStructure(t)) return false;
    const r = reachTo(w, t) * S + HALF;
    return this.distSq(e, t) <= r * r && this.seenBy(e.ownerId, t) && this.mayAim(e, t);
  }

  /** In a crisis: hidden units are no target until they are seen, and a submarine's torpedoes are for ships. */
  private mayAim(e: Entity, t: Entity): boolean {
    if (!this.theatre) return true;
    if (!t.naval && this.getUnitDef(e)?.naturalPrey === 'ships') return false;
    return this.canSee(e.ownerId, t);
  }

  /** The hostile it may shoot nearest the aim line (within AIM_ASSIST); of those on the line, the closest one. */
  private aimedHostile(e: Entity, w: Weapon, ux: number, uy: number): Entity | null {
    let best: Entity | null = null;
    let bestMiss = 0;
    let bestD = 0;
    for (const t of this.st.entities) {
      if (!this.canShootNow(e, t, w)) continue;
      const x = t.x - e.x;
      const y = t.y - e.y;
      const structure = t.kind === 'structure';
      const raw = aimMiss(ux, uy, x, y, structure ? x + t.tileW * S : x, structure ? y + t.tileH * S : y);
      if (raw < 0) continue;
      const miss = structure ? raw : Math.max(0, raw - AIM_BODY_RADIUS);
      if (miss > AIM_ASSIST) continue;
      const d = this.distSq(e, t);
      if ((!best || miss < bestMiss || (miss === bestMiss && d < bestD)) && !coverOf(this.st, e, w, t)) {
        best = t;
        bestMiss = miss;
        bestD = d;
      }
    }
    return best;
  }

  private validTile(pos: unknown): pos is TilePos {
    if (!pos || typeof pos !== 'object') return false;
    const { x, y } = pos as { x?: unknown; y?: unknown };
    return isInt(x) && isInt(y) && x >= 0 && y >= 0 && x < this.st.width && y < this.st.height;
  }

  private cmdMove(player: PlayerState, cmd: MoveCommand, roles: RoleMask): void {
    if (!this.validTile(cmd.target)) return;
    const units = this.ownUnits(player, cmd.unitIds, roles);
    if (!units.length) return;
    const target = { x: cmd.target.x, y: cmd.target.y };
    const attackMove = cmd.attackMove === true;
    const navalCount = units.filter((u) => u.naval).length;
    const airCount = units.filter((u) => u.layer === 'air').length;
    // The ground unit nearest the target picks the bank when the target itself is impassable.
    let lead: Entity | null = null;
    let leadD = 0;
    for (const u of units) {
      if (u.naval || u.layer === 'air') continue;
      const d = (Math.floor(u.x / S) - target.x) ** 2 + (Math.floor(u.y / S) - target.y) ** 2;
      if (!lead || d < leadD) {
        lead = u;
        leadD = d;
      }
    }
    const leadTile = lead ? Math.floor(lead.y / S) * this.st.width + Math.floor(lead.x / S) : -1;
    const groundSlots = this.formationTiles(target, units.length - navalCount - airCount, 'ground', leadTile);
    const navalSlots = this.formationTiles(target, navalCount, 'water');
    const airSlots = this.formationTiles(target, airCount, 'any');
    let gi = 0;
    let ni = 0;
    let ai = 0;
    for (const u of units) {
      // A new order ends any explicit target the unit meant to go back to (SIM_VERSION 64), only where
      // the unit actually gets one (SIM_VERSION 65: a skipped or refused unit keeps it, as its STOP hold).
      // SIM_VERSION 71: the automatic walk back to a guard post (tickAttack's drop), or a fight on the
      // way back, is not a player move: a queued MOVE replaces it instead of going after it.
      const W = this.st.width;
      const autoReturn =
        u.guardTile !== -1 &&
        ((u.order === 'move' && u.moveTarget !== null && u.moveTarget.y * W + u.moveTarget.x === u.guardTile && u.waypoints.length === 0) ||
          (u.order === 'attack' && u.autoTarget && u.attackMove && u.attackMoveGoal !== null && u.attackMoveGoal.y * W + u.attackMoveGoal.x === u.guardTile));
      // SIM_VERSION 111: an order somebody gave (attack, capture, board) comes first, then the queued way.
      const busy = u.order === 'capture' || u.order === 'board' || (u.order === 'attack' && (!u.autoTarget || u.resumeTargetId !== null));
      const queued = cmd.queue === true && busy;
      u.holdPosition = false;
      if (!queued) u.resumeTargetId = null;
      u.guardTile = -1;
      const dest = u.layer === 'air' ? airSlots[ai++] : u.naval ? navalSlots[ni++] : groundSlots[gi++];
      // An attack-move engagement (order 'attack', auto-acquired on the way) is still a move for queuing.
      const moving = !autoReturn && (u.order === 'move' || (u.order === 'attack' && u.autoTarget && u.attackMove));
      if (queued || (cmd.queue === true && moving)) {
        if (u.waypoints.length < MAX_WAYPOINTS) {
          const am = attackMove && !this.harvesterTypes.has(u.typeId) && !!this.getUnitDef(u)?.weapon;
          u.waypoints.push(am ? { x: dest.x, y: dest.y, attackMove: true } : dest);
        }
        continue;
      }
      u.waypoints = [];
      u.targetId = null;
      u.autoTarget = false;
      u.order = 'move';
      u.resumeHarvest = this.harvesterTypes.has(u.typeId);
      // Attack-move: armed units engage what they meet on the way (tickMove), then walk on.
      u.attackMove = attackMove && !u.resumeHarvest && !!this.getUnitDef(u)?.weapon;
      u.attackMoveGoal = null;
      // Air legs need no A*; ground and naval searches are spread over the next ticks (SIM_VERSION 51).
      if (u.layer === 'air') this.setPath(u, dest);
      else this.deferPath(u, dest);
    }
  }

  /**
   * STOP (SIM_VERSION 23): the units drop every order (move, attack, chase, attack-move, waypoints)
   * and hold where they stand; harvesters keep resumeHarvest. Same unit and role checks as MOVE.
   * SIM_VERSION 24: they keep holding (holdPosition) until their next order: they fire at what is in
   * weapon range but neither auto-acquire nor retaliate against anything they would have to walk to.
   * SIM_VERSION 28: a harvester only pauses (harvest order, 'waiting' for HARVEST_RETRY_TICKS) and
   * then picks its automation up again; an idle harvester never harvested again.
   */
  private cmdStop(player: PlayerState, cmd: StopCommand, roles: RoleMask): void {
    const units = this.ownUnits(player, cmd.unitIds, roles);
    for (const u of units) {
      u.resumeTargetId = null;
      u.guardTile = -1;
      if (this.harvesterTypes.has(u.typeId)) {
        u.waypoints = [];
        u.targetId = null;
        u.autoTarget = false;
        u.attackMove = false;
        u.attackMoveGoal = null;
        u.resumeHarvest = false;
        u.order = 'harvest';
        u.harvestState = 'waiting';
        u.harvestTimer = HARVEST_RETRY_TICKS;
        this.clearPath(u);
        continue;
      }
      u.waypoints = [];
      u.targetId = null;
      u.autoTarget = false;
      u.attackMove = false;
      u.attackMoveGoal = null;
      u.order = 'idle';
      // Called off: no leash-free chase of the last attacker either.
      u.retaliateUntil = -1;
      u.holdPosition = true;
      this.clearPath(u);
      // SIM_VERSION 41: STOP during placeStructure's push-out walk (the unit still stands on the new
      // footprint) finishes the push-out first, as placeStructure's own no-way-out fallback does;
      // holding there left the unit inside the building for good.
      if (u.layer !== 'air' && u.transportId === null) {
        const W = this.st.width;
        const tx = Math.floor(u.x / S);
        const ty = Math.floor(u.y / S);
        if (this.st.structureGrid[ty * W + tx] !== 0) {
          // SIM_VERSION 47: stay in the unit's own ground / water region (never across a river).
          const domain = u.naval ? 'water' : 'ground';
          const own = this.sameRegion(ty * W + tx, domain);
          const free = (own && this.findFreeTileAround(tx, ty, 1, 1, domain, 12, undefined, own)) || this.findFreeTileAround(tx, ty, 1, 1, domain, 12);
          if (free) {
            u.x = u.prevX = free.x * S + HALF;
            u.y = u.prevY = free.y * S + HALF;
          }
        }
      }
    }
  }

  /**
   * Rally point for own production structures (under construction too). null target clears it.
   * Design (b): MIL sets the producer rally; MINING sets miningRally (used by non-harvester
   * MINING-duty units). A seat holding both sets one shared rally: the producer rally, with
   * miningRally cleared so mining units fall back to it (implicit all-role seats: as before).
   */
  private cmdSetRally(player: PlayerState, cmd: SetRallyCommand, roles: RoleMask): void {
    const mil = (roles & ROLE_MILITARY) !== 0;
    const mining = (roles & ROLE_MINING) !== 0;
    if (!mil && !mining && !this.theatre) return;
    const target = cmd.target === null ? null : this.validTile(cmd.target) ? { x: cmd.target.x, y: cmd.target.y } : undefined;
    if (target === undefined || !Array.isArray(cmd.structureIds)) return;
    const seen = new Set<number>();
    for (const id of cmd.structureIds) {
      if (!isInt(id) || seen.has(id)) continue;
      seen.add(id);
      if (seen.size > MAX_UNITS_PER_COMMAND) break;
      const e = this.byId.get(id);
      if (!e || e.kind !== 'structure' || e.ownerId !== player.id || e.hp <= 0) continue;
      if (!player.techTree.structures[e.typeId]?.productionQueue) continue;
      if (this.theatre && !this.producedAt(player, e).some((id) => (unitDuty(player.techTree.units[id]) & roles) !== 0)) continue;
      if (mil || this.theatre) {
        e.rallyPoint = target ? { x: target.x, y: target.y } : null;
        if (mining) e.miningRally = null;
      } else {
        e.miningRally = target ? { x: target.x, y: target.y } : null;
      }
    }
  }

  /** REPAIR (design (b)): PREM on any own structure; MINING on mining-duty and captured tech structures. */
  private cmdRepair(player: PlayerState, cmd: RepairCommand, roles: RoleMask): void {
    if (!Array.isArray(cmd.structureIds) || typeof cmd.enabled !== 'boolean') return;
    const seen = new Set<number>();
    for (const id of cmd.structureIds) {
      if (!isInt(id) || seen.has(id)) continue;
      seen.add(id);
      if (seen.size > MAX_UNITS_PER_COMMAND) break;
      const e = this.byId.get(id);
      if (!e || e.kind !== 'structure' || e.ownerId !== player.id || e.hp <= 0 || !e.complete) continue;
      if (!this.mayRepair(player, e, roles)) continue;
      e.repairing = cmd.enabled && e.hp < e.maxHp;
    }
  }

  private mayRepair(player: PlayerState, e: Entity, roles: RoleMask): boolean {
    if (this.theatre) return (structureDuty(player.techTree.structures[e.typeId]) & roles) !== 0;
    if ((roles & ROLE_PREMIER) !== 0) return true;
    if ((roles & ROLE_MINING) === 0) return false;
    if (this.isTechStructure(e)) return true;
    const def = player.techTree.structures[e.typeId];
    return !!def && isMiningStructure(def);
  }

  /** What selling this own structure would refund right now (0 if not sellable). Pure query. */
  sellValue(e: Readonly<Entity>): number {
    if (e.kind !== 'structure' || e.hp <= 0 || this.isTechStructure(e)) return 0;
    const p = this.playersById.get(e.ownerId);
    const def = p?.techTree.structures[e.typeId];
    if (!p || !def || (this.theatre && !this.theatre.mayBeSold(p, e))) return 0;
    // Cancel a foundation: refund scaled by its remaining hp (an undamaged cancel refunds in full),
    // so a foundation is not a free damage sponge / wall sold back just before it falls.
    if (!e.complete) return Math.floor((def.cost * e.hp) / Math.max(1, e.maxHp));
    return Math.floor((Math.max(0, applyPct(def.cost, SELL_REFUND_PCT) - this.keptFreeUnitCost(e)) * e.hp) / Math.max(1, e.maxHp));
  }

  /**
   * The price of the free unit this building brought (a refinery's harvester) while that unit lives, else 0. Its owner
   * keeps the unit, so it comes off the refund (SIM_VERSION 111): refineries built and sold gave harvesters at a discount.
   * Once the unit is lost the building sells for half its price again, which is how a broke nation buys another one.
   */
  keptFreeUnitCost(e: Readonly<Entity>): number {
    const unit = this.byId.get(this.freeUnitOf.get(e.id) ?? -1);
    return unit && unit.hp > 0 ? (this.getUnitDef(unit)?.cost ?? 0) : 0;
  }

  /**
   * More than one *active* seat commands this nation: the seat-arbitration guardrails apply (M1.10).
   * A seat that left (SEAT_LEFT) no longer counts, so a nation whose partners all left plays like a
   * single-seat nation again (design (b)). seat.active is hashed whenever any seat is inactive.
   */
  private isGuarded(player: PlayerState): boolean {
    let n = 0;
    for (const s of this.st.seats) if (s.active && s.nationIndex === player.index && ++n > 1) return true;
    return false;
  }

  /**
   * SELL (design (b)): in a guarded (multi-seat) nation at most one structure per SELL_INTERVAL
   * ticks, and never the nation's last construction yard; single-seat nations sell as before.
   * Captured tech buildings can never be sold (they only change hands). Invalid targets do not use
   * up the interval.
   */
  private cmdSell(player: PlayerState, cmd: SellCommand): void {
    if (!isInt(cmd.structureId)) return;
    const e = this.byId.get(cmd.structureId);
    if (!e || e.kind !== 'structure' || e.ownerId !== player.id || e.hp <= 0 || this.isTechStructure(e)) return;
    if (this.theatre && !this.theatre.mayBeSold(player, e)) return;
    if (this.isGuarded(player) && !this.theatre) {
      if (player.lastSellTick >= 0 && this.st.tick - player.lastSellTick < SELL_INTERVAL) return;
      if (player.techTree.structures[e.typeId]?.role === 'construction' && this.countLiveRole(player, 'construction') <= 1) return;
    }
    player.lastSellTick = this.st.tick;
    this.sell(player, e);
  }

  private sell(player: PlayerState, e: Entity): void {
    this.charge(player, structureDuty(player.techTree.structures[e.typeId]), -this.sellValue(e));
    e.repairing = false;
    e.hp = 0; // removed (footprint freed, paid production refunded) in removeDead at the end of this tick
  }

  /** True when `e` stands in an active damage-over-time zone of a nation hostile to its owner. */
  private inHostileDamageZone(e: Entity): boolean {
    for (const z of this.zones) {
      if (z.kind !== 'damage_over_time' || z.untilTick <= this.st.tick || !this.isHostile(z.ownerId, e.ownerId)) continue;
      const cx = z.x * S + HALF;
      const cy = z.y * S + HALF;
      const cp = this.closestPoint(e, cx, cy);
      const rr = z.radiusTiles * S;
      if ((cp.x - cx) ** 2 + (cp.y - cy) ** 2 <= rr * rr) return true;
    }
    return false;
  }

  /** Repairing structures: heal a step every REPAIR_INTERVAL_TICKS if the owner can pay for it. */
  private updateRepairs(): void {
    if (this.st.tick % REPAIR_INTERVAL_TICKS !== 0) return;
    for (const e of this.st.entities) {
      if (!e.repairing || e.kind !== 'structure' || e.hp <= 0) continue;
      const p = this.playersById.get(e.ownerId);
      const def = p?.techTree.structures[e.typeId];
      if (!p || !def || p.defeated || !e.complete || e.hp >= e.maxHp) {
        e.repairing = false;
        continue;
      }
      if (!this.canProgress(p)) continue; // low power: half speed
      // Under a hostile damage field (a damage-over-time superweapon or power): no repair crews out in
      // it (SIM_VERSION 24), so the field is not simply healed away. The order resumes when it ends.
      if (this.zones.length && this.inHostileDamageZone(e)) continue;
      const heal = Math.min(e.maxHp - e.hp, Math.max(1, Math.floor((e.maxHp * REPAIR_HP_PERMILLE) / 1000)));
      // Cost proportional to hp restored. Telescoping integer form: summed over a full repair it equals
      // exactly REPAIR_COST_PCT% of the structure cost, with no per-step rounding loss.
      const total = applyPct(def.cost, REPAIR_COST_PCT);
      const cost = Math.floor((total * (e.hp + heal)) / e.maxHp) - Math.floor((total * e.hp) / e.maxHp);
      if (this.repairFunds(p, structureDuty(def)) < cost) continue; // wait for funds, keep the order
      if (this.theatre) this.theatre.chargeRepair(p, structureDuty(def), cost);
      else this.charge(p, structureDuty(def), cost);
      e.hp += heal;
      if (e.hp >= e.maxHp) {
        e.hp = e.maxHp;
        e.repairing = false;
      }
    }
    this.updateUnitRepairs();
  }

  /**
   * Home repair (SIM_VERSION 64): an idle (or parked harvester, SIM_VERSION 67), damaged unit within repairsUnitsTiles of an own complete
   * structure that has it (Construction Yard, War Factory) heals like a structure under repair and
   * pays REPAIR_COST_PCT of its cost pro rata. `repairing` marks a unit healed this step (the renderer's
   * badge). Pulled-back units otherwise stayed damaged for good.
   */
  private updateUnitRepairs(): void {
    let depots: Map<PlayerId, Entity[]> | null = null;
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete) continue;
      const tiles = this.repairReach(e);
      if (tiles <= 0 || (this.theatre && isDown(e))) continue;
      depots ??= new Map();
      const list = depots.get(e.ownerId);
      if (list) list.push(e);
      else depots.set(e.ownerId, [e]);
    }
    // SIM_VERSION 65: a nation with no live or paid-for harvester keeps the price of one (the AI stops
    // its REPAIR drain then too); home repair spent a collapsed economy's sale before it bought one.
    // SIM_VERSION 66: a harvester earns nothing without a complete own refinery; a nation without one
    // keeps the refinery's price (it comes with a free harvester), as the AI's collapsed() rule does.
    let harvesting: Set<PlayerId> | null = null;
    let refining: Set<PlayerId> | null = null;
    if (depots) {
      harvesting = new Set();
      refining = new Set();
      for (const e of this.st.entities) {
        if (e.hp <= 0) continue;
        if (e.kind === 'unit' ? this.harvesterTypes.has(e.typeId) : e.productionActive && this.harvesterTypes.has(e.productionQueue[0])) harvesting.add(e.ownerId);
        if (e.kind === 'structure' && e.complete && this.getStructureDef(e)?.role === 'refinery') refining.add(e.ownerId);
      }
    }
    for (const e of this.st.entities) {
      if (e.kind !== 'unit') continue;
      const was = e.repairing;
      e.repairing = false;
      if (!depots || e.hp <= 0 || e.hp >= e.maxHp || !this.parkedForRepair(e) || e.transportId !== null) continue;
      // SIM_VERSION 73: not while under fire (the bank paid for the attacker's damage until the unit died).
      if (this.st.tick - e.lastHitTick < REPAIR_UNDER_FIRE_TICKS) continue;
      const list = depots.get(e.ownerId);
      if (!list || !this.inRepairDepotReach(e, list)) continue;
      const p = this.playersById.get(e.ownerId);
      const def = this.getUnitDef(e);
      if (!p || !def || p.defeated) continue;
      if (!this.canProgress(p)) {
        // Low power: half speed, as for structures; the badge stays on.
        e.repairing = was;
        continue;
      }
      if (this.zones.length && this.inHostileDamageZone(e)) continue;
      const heal = Math.min(e.maxHp - e.hp, Math.max(1, Math.floor((e.maxHp * REPAIR_HP_PERMILLE) / 1000)));
      const total = applyPct(def.cost, REPAIR_COST_PCT);
      const cost = Math.floor((total * (e.hp + heal)) / e.maxHp) - Math.floor((total * e.hp) / e.maxHp);
      if (this.funds(p, unitDuty(def)) < cost) continue;
      const hasRefinery = refining!.has(p.id);
      if (!this.theatre && !(hasRefinery && harvesting!.has(p.id))) {
        const floor = hasRefinery ? this.cheapestHarvesterCost(p) : this.cheapestRefineryCost(p);
        if (p.credits - cost < floor) continue;
      }
      this.charge(p, unitDuty(def), cost);
      e.hp += heal;
      e.repairing = e.hp < e.maxHp;
    }
  }

  private repairReach(e: Entity): number {
    const tiles = this.getStructureDef(e)?.repairsUnitsTiles ?? 0;
    return this.theatre ? this.theatre.repairsTiles(e, tiles) : tiles;
  }

  /**
   * Whether `e` is within repairsUnitsTiles of one of `depots` that is an own, live, complete
   * structure with home repair (shared by updateUnitRepairs and the harvester's repair stop).
   */
  private inRepairDepotReach(e: Entity, depots: Iterable<Entity>): boolean {
    for (const d of depots) {
      if (d.kind !== 'structure' || d.ownerId !== e.ownerId || d.hp <= 0 || !d.complete) continue;
      const r = this.repairReach(d) * S;
      if (r > 0 && this.distSq(e, d) <= r * r) return true;
    }
    return false;
  }

  /**
   * A unit that may take home repair: idle, or (SIM_VERSION 67) a harvester parked in its harvest
   * cycle (unloading or waiting). A harvester's order is never 'idle', so it was never repaired.
   */
  private parkedForRepair(e: Entity): boolean {
    if (e.order === 'idle') return !e.drive || e.drive.throttle === 0;
    return this.harvesterTypes.has(e.typeId) && e.order === 'harvest' && (e.harvestState === 'unloading' || e.harvestState === 'waiting');
  }

  /** The cheapest harvester in `p`'s tech tree (0 with none). */
  private cheapestHarvesterCost(p: PlayerState): number {
    let min = 0;
    for (const id of p.techTree.unitIds) {
      if (!this.harvesterTypes.has(id)) continue;
      const c = p.techTree.units[id].cost;
      if (min === 0 || c < min) min = c;
    }
    return min;
  }

  /** The cheapest refinery in `p`'s tech tree (0 with none). */
  private cheapestRefineryCost(p: PlayerState): number {
    let min = 0;
    for (const id of p.techTree.structureIds) {
      const def = p.techTree.structures[id];
      if (def.role !== 'refinery') continue;
      if (min === 0 || def.cost < min) min = def.cost;
    }
    return min;
  }

  /**
   * Whether an attack on this target can have been ordered by somebody who sees only what the fog leaves him (SIM_VERSION 111;
   * ids can be guessed, and units marched to an enemy nobody had found). A building counts once it was seen; a unit while it is
   * in sight or was a moment ago: it goes on while the order is on its way. A crisis has its own rule (mayAim).
   */
  private mayKnowOf(playerId: PlayerId, t: Entity): boolean {
    if (this.theatre || this.seenBy(playerId, t)) return true;
    if (t.kind === 'structure') return this.sighted.get(playerId)?.has(t.id) === true;
    const vis = this.visibility.get(playerId);
    const { width: W, height: H } = this.st;
    const tx = Math.floor(t.x / S);
    const ty = Math.floor(t.y / S);
    for (let y = Math.max(0, ty - LATE_ORDER_TILES); y <= Math.min(H - 1, ty + LATE_ORDER_TILES); y++) {
      for (let x = Math.max(0, tx - LATE_ORDER_TILES); x <= Math.min(W - 1, tx + LATE_ORDER_TILES); x++) if (vis?.[y * W + x] === 2) return true;
    }
    return false;
  }

  private cmdAttack(player: PlayerState, cmd: AttackCommand, roles: RoleMask): void {
    if (!isInt(cmd.targetId)) return;
    const target = this.byId.get(cmd.targetId);
    if (!target || target.hp <= 0 || !this.isHostile(player.id, target.ownerId) || target.transportId !== null) return;
    if (this.isTechStructure(target)) {
      // Only capture-capable units (engineers) react; tech buildings cannot be attacked, and
      // territory buildings (checkpoints) are held with ground units, not captured.
      if (!this.isEngineerCapturable(target)) return;
      for (const u of this.ownUnits(player, cmd.unitIds, roles)) {
        if (!this.getUnitDef(u)?.canCapture) continue;
        u.holdPosition = false;
        u.resumeTargetId = null;
        u.guardTile = -1;
        u.order = 'capture';
        u.targetId = target.id;
        u.autoTarget = false;
        u.waypoints = [];
        u.attackMove = false;
        u.attackMoveGoal = null;
        u.resumeHarvest = false;
        this.clearPath(u);
      }
      return;
    }
    if (!this.mayKnowOf(player.id, target)) return;
    for (const u of this.ownUnits(player, cmd.unitIds, roles)) {
      const def = this.getUnitDef(u);
      if (!def || !def.weapon || !mayHit(def.weapon, target)) continue;
      if (!this.mayAim(u, target)) continue;
      // SIM_VERSION 61 (polish loop 52): a unit that can never reach the target (a tank told to attack
      // a ship offshore) keeps its order; it froze at the shore for good, deaf to anyone shooting it.
      if (!this.canEngage(u, target)) continue;
      u.holdPosition = false;
      u.resumeTargetId = null;
      u.guardTile = -1;
      if (def.weapon.sends) u.launches = { targetId: target.id, sent: 0, waitingSince: -1 };
      u.order = 'attack';
      u.targetId = target.id;
      u.autoTarget = false;
      u.waypoints = [];
      u.attackMove = false;
      u.attackMoveGoal = null;
      u.resumeHarvest = false;
      this.clearPath(u);
    }
  }

  /** Own live structures (complete or not) whose def has this role. */
  private countLiveRole(p: PlayerState, role: ResolvedStructure['role']): number {
    let n = 0;
    for (const e of this.st.entities) {
      if (e.kind === 'structure' && e.ownerId === p.id && e.hp > 0 && p.techTree.structures[e.typeId]?.role === role) n++;
    }
    return n;
  }

  /**
   * BUILD_UNIT (design (b)): the seat must be allowed to command the unit (duty). In a guarded nation
   * each seat may hold at most MAX_QUEUED_PER_SEAT items per producer (the excess of `count` is
   * rejected), and non-MIL-duty units get priority insertion: right behind the active item and any
   * priority items already waiting there, ahead of the remaining (military) queue.
   */
  private cmdBuildUnit(player: PlayerState, cmd: BuildUnitCommand, roles: RoleMask, seatIndex: number): void {
    if (!isInt(cmd.producerId) || typeof cmd.unitTypeId !== 'string') return;
    const count = cmd.count === undefined ? 1 : cmd.count;
    if (!isInt(count) || count < 1 || count > MAX_BUILD_COUNT) return;
    const producer = this.byId.get(cmd.producerId);
    if (!producer || producer.kind !== 'structure' || producer.ownerId !== player.id || producer.hp <= 0 || !producer.complete) return;
    const sdef = player.techTree.structures[producer.typeId];
    if (!hasOwn(player.techTree.units, cmd.unitTypeId)) return;
    const udef = player.techTree.units[cmd.unitTypeId];
    if ((unitDuty(udef) & roles) === 0) return; // only a seat that may command the unit queues it
    if (!sdef || !this.produces(player, producer, udef)) return;
    if (this.missingPrereqs(player, udef.prerequisites).length) return;
    const queue = producer.productionQueue;
    let room = MAX_PRODUCTION_QUEUE - queue.length;
    let at = queue.length;
    if (this.isGuarded(player)) {
      let mine = 0;
      for (const si of producer.productionSeats) if (si === seatIndex) mine++;
      room = Math.min(room, MAX_QUEUED_PER_SEAT - mine);
      if (!this.theatre && (unitDuty(udef) & ROLE_MILITARY) === 0) {
        at = producer.productionActive ? 1 : 0;
        while (at < queue.length && this.isPriorityItem(player, queue[at])) at++;
      }
    }
    if (this.theatre) room = Math.min(room, this.unitRoom(player.id, udef.id));
    room = Math.min(room, this.ownable(player, udef));
    const n = Math.max(0, Math.min(count, room));
    for (let k = 0; k < n; k++) {
      queue.splice(at + k, 0, udef.id);
      producer.productionSeats.splice(at + k, 0, seatIndex);
    }
  }

  /**
   * Read-only, for the HUD: how many more items seat `seatId` may add to `producerId`'s queue, and
   * which cap binds ('queue': MAX_PRODUCTION_QUEUE, 'seat': MAX_QUEUED_PER_SEAT in a guarded
   * nation), mirroring cmdBuildUnit (which drops the excess without a word).
   */
  queueRoomFor(seatId: PlayerId, producerId: EntityId): { room: number; cap: 'queue' | 'seat' } {
    const producer = this.byId.get(producerId);
    const player = this.nationOfSeat(seatId) ?? this.playersById.get(seatId);
    if (!producer || !player) return { room: 0, cap: 'queue' };
    const room = MAX_PRODUCTION_QUEUE - producer.productionQueue.length;
    const seatIndex = this.seatIndexById.get(seatId);
    if (seatIndex !== undefined && this.isGuarded(player)) {
      let mine = 0;
      for (const si of producer.productionSeats) if (si === seatIndex) mine++;
      const seatRoom = MAX_QUEUED_PER_SEAT - mine;
      if (seatRoom < room) return { room: Math.max(0, seatRoom), cap: 'seat' };
    }
    return { room: Math.max(0, room), cap: 'queue' };
  }

  /** A queued unit type that gets priority insertion: its duty lacks MIL (harvester, MCV, ...). */
  private isPriorityItem(p: PlayerState, unitTypeId: UnitTypeId): boolean {
    if (!hasOwn(p.techTree.units, unitTypeId)) return false;
    return (unitDuty(p.techTree.units[unitTypeId]) & ROLE_MILITARY) === 0;
  }

  /**
   * CANCEL_QUEUE_ITEM (design (b)): the seat that queued the item, or a Premier / President, removes
   * it. A paid item in progress (index 0 while active) is refunded in full, as when its producer is
   * destroyed; the next item starts (and pays) in updateStructures as usual.
   */
  private cmdCancelQueueItem(player: PlayerState, cmd: CancelQueueItemCommand, roles: RoleMask, seatIndex: number): void {
    if (!isInt(cmd.producerId) || !isInt(cmd.index)) return;
    const producer = this.byId.get(cmd.producerId);
    if (!producer || producer.kind !== 'structure' || producer.ownerId !== player.id || producer.hp <= 0) return;
    const q = producer.productionQueue;
    const over = (k: number) => (this.theatre ? unitDuty(player.techTree.units[q[k]]) : ROLE_PREMIER | ROLE_PRESIDENT);
    const may = (k: number) => producer.productionSeats[k] === seatIndex || (roles & over(k)) !== 0;
    let i = cmd.index;
    if (typeof cmd.unitTypeId === 'string') {
      // Resolve at execution time: the queue may have moved since the client picked the index
      // (the head finished, another seat's priority insert, a second quick cancel).
      if (!(i >= 0 && i < q.length && q[i] === cmd.unitTypeId && may(i))) {
        i = -1;
        for (let k = q.length - 1; k >= 0; k--) {
          if (q[k] === cmd.unitTypeId && may(k)) {
            i = k;
            break;
          }
        }
      }
    }
    if (i < 0 || i >= q.length) return;
    if (!may(i)) return;
    if (i === 0 && producer.productionActive) {
      const id = producer.productionQueue[0];
      if (hasOwn(player.techTree.units, id)) this.charge(player, unitDuty(player.techTree.units[id]), -player.techTree.units[id].cost);
      producer.productionActive = false;
      producer.productionProgress = 0;
    }
    producer.productionQueue.splice(i, 1);
    producer.productionSeats.splice(i, 1);
  }

  private cmdBuildStructure(player: PlayerState, cmd: BuildStructureCommand, roles: RoleMask): void {
    if (typeof cmd.structureTypeId !== 'string' || !this.validTile(cmd.position)) return;
    if (!hasOwn(player.techTree.structures, cmd.structureTypeId)) return;
    const def = player.techTree.structures[cmd.structureTypeId];
    const { x, y } = cmd.position;
    if (def.role === 'construction') {
      // MCV deploy (see file header): Premier only (design (b)).
      if ((roles & ROLE_PREMIER) === 0) return;
      const mcv = this.findDeployableMcv(player, def, x, y);
      if (!mcv) return;
      mcv.hp = 0; // removed at end of tick; ignored by every system meanwhile
      this.placeStructure(player, def, x, y, true);
      player.structuresBuilt++;
      return;
    }
    if ((structureDuty(def) & roles) === 0) return; // structure duty (design (c))
    if (this.placementError(player, def, x, y) !== null) return;
    this.charge(player, structureDuty(def), def.cost);
    const built = this.placeStructure(player, def, x, y, def.buildTimeTicks <= 0);
    this.theatre?.bought(player, built);
    player.structuresBuilt++;
  }

  // =========================================================================
  // Placement
  // =========================================================================

  private constructionDef(p: PlayerState): ResolvedStructure | undefined {
    for (const sid of p.techTree.structureIds) {
      if (p.techTree.structures[sid].role === 'construction') return p.techTree.structures[sid];
    }
    return undefined;
  }

  private hasCompletedRole(p: PlayerState, role: ResolvedStructure['role']): boolean {
    for (const e of this.st.entities) {
      if (e.kind === 'structure' && e.ownerId === p.id && e.complete && e.hp > 0 && p.techTree.structures[e.typeId]?.role === role) {
        return true;
      }
    }
    return false;
  }

  private missingPrereqs(p: PlayerState, prereqs: readonly string[]): string[] {
    const missing: string[] = [];
    for (const req of prereqs) {
      let ok = false;
      for (const e of this.st.entities) {
        if (e.kind === 'structure' && e.ownerId === p.id && e.complete && e.hp > 0 && e.typeId === req) {
          ok = true;
          break;
        }
      }
      if (!ok) missing.push(req);
    }
    return missing;
  }

  /** Whether this structure builds that unit. */
  private produces(p: PlayerState, e: Entity, unit: ResolvedUnit): boolean {
    if (unit.flight) return false;
    const queue = p.techTree.structures[e.typeId]?.productionQueue;
    return this.theatre ? this.producedAt(p, e).includes(unit.id) : !!queue && queue === unit.producedBy;
  }

  /** In a theatre: what this base builds. An air base in a state that opened it also takes in ground forces. */
  producedAt(p: PlayerState, e: Readonly<Entity>): readonly UnitTypeId[] {
    const abroad = this.theatre?.isAbroad(p, Math.floor(e.x / S), Math.floor(e.y / S)) ? p.techTree.buildsAbroad?.[e.typeId] : undefined;
    return abroad ?? p.techTree.builds?.[e.typeId] ?? [];
  }

  /** Own completed structure that builds this unit, with the shortest queue (ties: lowest id). */
  private pickProducer(p: PlayerState, unit: ResolvedUnit): Entity | null {
    let best: Entity | null = null;
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || !e.complete || e.hp <= 0) continue;
      if (!this.produces(p, e, unit)) continue;
      if (!best || e.productionQueue.length < best.productionQueue.length) best = e;
    }
    return best;
  }

  private structureName(p: PlayerState, id: string): string {
    return hasOwn(p.techTree.structures, id) ? p.techTree.structures[id].name : id;
  }

  /** Terrain + overlap check. Own units on the footprint are allowed (they get pushed out). */
  private footprintError(
    placer: PlayerId,
    x: number,
    y: number,
    w: number,
    h: number,
    ignoreId: EntityId,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
    onWater = false,
  ): string | null {
    const st = this.st;
    if (x < 0 || y < 0 || x + w > st.width || y + h > st.height) return 'Out of bounds';
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        const i = ty * st.width + tx;
        if (onWater ? st.tiles[i] !== Terrain.Water : !isTerrainBuildable(st.tiles[i])) {
          return onWater ? 'Must be placed on open water' : terrainBlockReason(st.tiles[i]);
        }
        if (st.structureGrid[i] !== 0) return 'Overlaps a structure';
      }
    }
    for (const e of st.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.id === ignoreId || e.layer === 'air' || this.placementFriendly(placer, e.ownerId) || e.transportId !== null) continue;
      if (unitBlocks && !unitBlocks(e)) continue;
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      if (tx >= x && tx < x + w && ty >= y && ty < y + h) return 'Unit in the way';
    }
    return null;
  }

  private placementError(
    p: PlayerState,
    def: ResolvedStructure,
    x: number,
    y: number,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
    ignoreFunds = false,
  ): string | null {
    if (!def.buildable) return 'Not buildable';
    if (!this.theatre && !this.hasCompletedRole(p, 'construction')) return 'Requires Construction Yard';
    if (this.missingPrereqs(p, def.prerequisites).length) return 'Missing prerequisites';
    if (!ignoreFunds && this.funds(p, structureDuty(def)) < def.cost) return 'Insufficient funds';
    const w = def.footprint.w;
    const h = def.footprint.h;
    const fe = this.footprintError(p.id, x, y, w, h, -1, unitBlocks, def.placement === 'water');
    if (fe) return fe;
    // SIM_VERSION 43 (playtest 7): never close the last gap around a pocket of ground (a harvester,
    // the MCV and infantry sat walled in for 4 minutes with funds frozen and nothing on screen).
    // SIM_VERSION 111: the same at sea. A Naval Yard across the mouth of a bay shut in every ship it built.
    if (def.placement === 'water') {
      if (this.sealsPocket(p.id, x, y, w, h, true)) return 'Would shut your ships in: leave the way to the sea open';
      if (!this.hasOpenWaterBeside(x, y, w, h)) return 'Too little water here: ships could not get out';
    } else if (this.sealsPocket(p.id, x, y, w, h)) return 'Would wall in your base: leave a gap';
    if (this.theatre) return this.theatre.placementError(p, x, y, w, h);
    // Proximity: gap between footprints within the anchor's radius for some own COMPLETED structure
    // (Construction Yards reach further; foundations under construction are not anchors, so a base
    // cannot creep tick by tick).
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || e.hp <= 0 || !e.complete) continue;
      // Captured tech buildings are not anchors (checkpoints extend building via territory below),
      // nor are defences (a turret line must not creep a base across the map).
      if (this.isTechStructure(e) || this.isDefence(p, e)) continue;
      const ex = Math.floor(e.x / S);
      const ey = Math.floor(e.y / S);
      const gx = Math.max(0, ex - (x + w - 1), x - (ex + e.tileW - 1));
      const gy = Math.max(0, ey - (y + h - 1), y - (ey + e.tileH - 1));
      if (Math.max(gx, gy) <= this.buildRadiusOf(p, e)) return null;
    }
    // Captured border checkpoints extend where you may build: anywhere fully inside own territory.
    if (this.inOwnTerritory(p, x, y, w, h)) return null;
    // Say which line the player crossed (playtest 6: "Too far from base" inside the drawn outline,
    // which merges with an ally's ground). The reason text is UI only; the sim only tests for null.
    return this.placementOutsideReason(p, x, y, w, h);
  }

  /**
   * Whether a structure on (x, y, w, h) would cut a small pocket of ground off from the rest of its
   * landmass (SIM_VERSION 43). The passable tiles of the ring around the footprint form runs; one run
   * cannot be split by the footprint. With several, a capped flood fill (8-dir, no corner cutting,
   * the footprint blocked) from each run must reach every other run of the same landmass, or hit
   * POCKET_TILES first (a big region: open ground, not a pocket). Pockets that were already closed
   * before the placement do not count against it. With `water`, the same for the water round a Naval Yard.
   * SIM_VERSION 111: a nook of one or two empty tiles beside a wall or a cliff is no pocket. Nobody is shut in, and
   * nothing is set down there later (findExitTile, findFreeTileAround).
   */
  private sealsPocket(placer: PlayerId, x: number, y: number, w: number, h: number, water = false): boolean {
    const passable = water ? this.passableWater : this.passable;
    const comp = water ? this.waterComp : this.groundComp;
    const W = this.st.width;
    const H = this.st.height;
    // The ring, clockwise from the top-left corner; off-map tiles are closed (-1).
    const ring: number[] = [];
    const at = (tx: number, ty: number) => ring.push(tx >= 0 && ty >= 0 && tx < W && ty < H ? ty * W + tx : -1);
    for (let tx = x - 1; tx <= x + w; tx++) at(tx, y - 1);
    for (let ty = y; ty < y + h; ty++) at(x + w, ty);
    for (let tx = x + w; tx >= x - 1; tx--) at(tx, y + h);
    for (let ty = y + h - 1; ty >= y; ty--) at(x - 1, ty);
    const open = ring.map((i) => i >= 0 && passable(i));
    // Runs of open ring tiles (cyclic); one tile of each run starts its flood fill.
    const starts: number[] = [];
    const n = ring.length;
    for (let k = 0; k < n; k++) if (open[k] && !open[(k + n - 1) % n]) starts.push(ring[k]);
    if (starts.length <= 1) return false;
    const inFoot = (i: number) => {
      const tx = i % W;
      const ty = (i - tx) / W;
      return tx >= x && tx < x + w && ty >= y && ty < y + h;
    };
    const outside = (i: number) => passable(i) && !inFoot(i);
    const kept = water ? starts : starts.filter((i) => !this.isNook(i, outside) || this.nookInUse(placer));
    for (const a of kept) {
      const others = kept.filter((b) => b !== a && comp[b] === comp[a]);
      if (others.length === 0) continue;
      if (this.floodReaches(a, others, outside)) continue;
      // Cut off now: a new pocket only if the footprint's ground did connect it before.
      if (this.floodReaches(a, others, passable)) return true;
    }
    return false;
  }

  /** Whether tile `i` lies on closed-off ground of at most NOOK_TILES tiles; they are then the first in pocketQueue. */
  private isNook(i: number, ok: (i: number) => boolean): boolean {
    return ok(i) && !this.floodReaches(i, null, ok, NOOK_TILES + 1);
  }

  /** Whether the nook that isNook has just found holds ore, or a ground unit of the placer or his allies. */
  private nookInUse(placer: PlayerId): boolean {
    const tiles = this.pocketQueue.subarray(0, this.pocketSize);
    if (tiles.some((i) => this.st.tiles[i] === Terrain.Ore)) return true;
    return this.st.entities.some((e) => e.kind === 'unit' && e.hp > 0 && e.layer !== 'air' && e.transportId === null && this.placementFriendly(placer, e.ownerId) &&
      tiles.includes(Math.floor(e.y / S) * this.st.width + Math.floor(e.x / S)));
  }

  /**
   * Flood fill (8-dir, no corner cutting) from tile `from` over the tiles that are `ok`: true when it
   * reaches every target, or `big` tiles (a big region). Without targets: whether the region is big.
   */
  private floodReaches(from: number, targets: readonly number[] | null, ok: (i: number) => boolean, big = POCKET_TILES): boolean {
    const W = this.st.width;
    const H = this.st.height;
    this.pocketStamp = (this.pocketStamp + 1) >>> 0;
    if (this.pocketStamp === 0) {
      this.pocketSeen.fill(0);
      this.pocketStamp = 1;
    }
    const stamp = this.pocketStamp;
    const seen = this.pocketSeen;
    const q = this.pocketQueue;
    let head = 0;
    let tail = 0;
    q[tail++] = from;
    seen[from] = stamp;
    let left = targets ? targets.filter((t) => t !== from).length : 1;
    while (head < tail) {
      if (left <= 0 || tail >= big) return true;
      const cur = q[head++];
      const cx = cur % W;
      const cy = (cur - cx) / W;
      for (let d = 0; d < 8; d++) {
        const nx = cx + BFS_DX[d];
        const ny = cy + BFS_DY[d];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (seen[ni] === stamp || !ok(ni)) continue;
        if (BFS_DX[d] !== 0 && BFS_DY[d] !== 0 && (!ok(cy * W + nx) || !ok(ny * W + cx))) continue;
        seen[ni] = stamp;
        q[tail++] = ni;
        if (targets?.includes(ni)) left--;
      }
    }
    this.pocketSize = tail;
    return left <= 0 || tail >= big;
  }

  /** Whether a ship on water tile `i` could sail away: the water it can reach past the buildings is no mere pool. */
  private readonly openWater = (i: number): boolean => this.floodReaches(i, null, this.passableWater);

  /** Whether a building on (x, y, w, h) would have open water at its side, the building itself in the way. */
  private hasOpenWaterBeside(x: number, y: number, w: number, h: number): boolean {
    const { width, height } = this.st;
    const ok = (i: number) => {
      const tx = i % width;
      const ty = (i - tx) / width;
      return this.passableWater(i) && !(tx >= x && tx < x + w && ty >= y && ty < y + h);
    };
    for (let ty = Math.max(0, y - 1); ty <= Math.min(height - 1, y + h); ty++)
      for (let tx = Math.max(0, x - 1); tx <= Math.min(width - 1, x + w); tx++) if (ok(ty * width + tx) && this.floodReaches(ty * width + tx, null, ok)) return true;
    return false;
  }

  private placementOutsideReason(p: PlayerState, x: number, y: number, w: number, h: number): string {
    const W = this.st.width;
    const me = p.index + 1;
    let own = false;
    let ally = false;
    for (let ty = y; ty < y + h; ty++)
      for (let tx = x; tx < x + w; tx++) {
        const o = this.territory[ty * W + tx];
        if (o === me) own = true;
        else if (o !== 0 && this.st.players[o - 1] && this.isAllied(this.st.players[o - 1].id, p.id)) ally = true;
      }
    if (ally) return "Ally's ground: build inside your own border";
    if (own) return 'Must be fully inside your border';
    return 'Too far from base';
  }

  private findDeployableMcv(
    p: PlayerState,
    def: ResolvedStructure,
    x: number,
    y: number,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
  ): Entity | null {
    const w = def.footprint.w;
    const h = def.footprint.h;
    let mcv: Entity | null = null;
    for (const e of this.st.entities) {
      if (e.kind !== 'unit' || e.ownerId !== p.id || e.hp <= 0 || e.typeId !== MCV_UNIT_ID || e.order !== 'idle') continue;
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      if (tx >= x && tx < x + w && ty >= y && ty < y + h) {
        mcv = e;
        break;
      }
    }
    if (!mcv) return null;
    if (this.footprintError(p.id, x, y, w, h, mcv.id, unitBlocks) !== null) return null;
    // SIM_VERSION 46 (polish loop 37): a deploy obeys the same pocket rule as placementError (a
    // relocated MCV unpacking into the last gap of a frame sealed units inside it).
    if (def.placement !== 'water' && this.sealsPocket(p.id, x, y, w, h)) return null;
    return mcv;
  }

  /** Why an MCV cannot deploy on (x, y): null when it can (findDeployableMcv finds one). UI text only. */
  private mcvDeployReason(p: PlayerState, def: ResolvedStructure, x: number, y: number, unitBlocks?: (unit: Readonly<Entity>) => boolean): string | null {
    if (this.findDeployableMcv(p, def, x, y, unitBlocks)) return null;
    const w = def.footprint.w;
    const h = def.footprint.h;
    for (const e of this.st.entities) {
      if (e.kind !== 'unit' || e.ownerId !== p.id || e.hp <= 0 || e.typeId !== MCV_UNIT_ID || e.order !== 'idle') continue;
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      if (tx >= x && tx < x + w && ty >= y && ty < y + h) {
        if (this.footprintError(p.id, x, y, w, h, e.id, unitBlocks) === null) return 'Would wall in your base: leave a gap';
        break;
      }
    }
    return 'Needs an idle MCV inside the footprint';
  }

  // =========================================================================
  // Entity creation / removal
  // =========================================================================

  private baseEntity(owner: Pick<PlayerState, 'id'>, kind: Entity['kind'], typeId: string): Entity {
    return {
      id: this.nextId++,
      kind,
      typeId,
      ownerId: owner.id,
      x: 0,
      y: 0,
      prevX: 0,
      prevY: 0,
      tileW: 1,
      tileH: 1,
      hp: 1,
      maxHp: 1,
      armor: 0,
      sightTiles: 1,
      layer: 'ground',
      complete: true,
      constructionProgress: 0,
      buildTimeTicks: 0,
      productionQueue: [],
      productionSeats: [],
      productionProgress: 0,
      productionActive: false,
      rallyPoint: null,
      miningRally: null,
      repairing: false,
      naval: false,
      transportId: null,
      captureBy: null,
      captureProgress: 0,
      kills: 0,
      lastHitTick: NEVER_HIT_TICK,
      rank: 0,
      category: null,
      order: 'idle',
      targetId: null,
      autoTarget: false,
      moveTarget: null,
      waypoints: [],
      path: [],
      pathIndex: 0,
      pathGoal: -1,
      lastRepathTick: -1,
      needsPath: false,
      cooldown: 0,
      lastFireTick: -1,
      lastFireTargetId: null,
      lastFireAim: null,
      lastCrushTick: -1,
      facing: 2,
      heading: 64,
      cargo: 0,
      cargoCapacity: 0,
      harvestState: 'none',
      harvestTimer: 0,
      resumeHarvest: false,
      attackMove: false,
      attackMoveGoal: null,
      retaliateUntil: -1,
      holdPosition: false,
      resumeTargetId: null,
      guardTile: -1,
      standTile: -1,
      drive: null,
      ability: null,
    };
  }

  private addEntity(e: Entity): Entity {
    this.st.entities.push(e); // ids are monotonically increasing -> stays sorted
    this.byId.set(e.id, e);
    this.theatre?.arm(e);
    return e;
  }

  private placeStructure(p: Pick<PlayerState, 'id'>, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity {
    const e = this.baseEntity(p, 'structure', def.id);
    e.x = e.prevX = x * S;
    e.y = e.prevY = y * S;
    e.tileW = def.footprint.w;
    e.tileH = def.footprint.h;
    e.hp = e.maxHp = def.hp;
    e.armor = def.armor;
    e.sightTiles = def.sightTiles;
    e.buildTimeTicks = def.buildTimeTicks;
    e.complete = complete;
    e.constructionProgress = complete ? def.buildTimeTicks : 0;
    this.addEntity(e);
    const W = this.st.width;
    for (let ty = y; ty < y + e.tileH; ty++) for (let tx = x; tx < x + e.tileW; tx++) this.st.structureGrid[ty * W + tx] = e.id;
    // Push own (and allied, non-leaving) ground units off the footprint. Each pushed unit gets its own
    // free tile (reserved), and keeps what it was doing: a move resumes its leg after the detour, an
    // attack / capture / board order is kept and re-paths from outside.
    const reserved = new Set<number>();
    const onFootprint = (t: TilePos) => t.x >= x && t.x < x + e.tileW && t.y >= y && t.y < y + e.tileH;
    for (const u of this.st.entities) {
      if (u.kind !== 'unit' || u.hp <= 0 || u.layer === 'air' || u.transportId !== null || !this.placementFriendly(p.id, u.ownerId)) continue;
      const tx = Math.floor(u.x / S);
      const ty = Math.floor(u.y / S);
      if (tx < x || tx >= x + e.tileW || ty < y || ty >= y + e.tileH) continue;
      // Each unit leaves into its own movement domain (ships to water, everything else to land).
      // SIM_VERSION 47: the free tile is in the unit's own region (a river beside the footprint no longer
      // teleports it to the far bank); any region only when its own has no tile at all.
      const domain = u.naval ? 'water' : 'ground';
      const own = this.sameRegion(ty * W + tx, domain);
      const free = (own && this.findFreeTileAround(x, y, e.tileW, e.tileH, domain, 12, reserved, own)) || this.findFreeTileAround(x, y, e.tileW, e.tileH, domain, 12, reserved);
      if (!free) continue;
      reserved.add(free.y * W + free.x);
      if (u.order === 'attack' || u.order === 'capture' || u.order === 'board' || this.isDriven(u)) {
        // Keep the order (target, auto-target, attack-move leg): step out onto the free tile and let
        // the order logic re-path from there.
        u.x = u.prevX = free.x * S + HALF;
        u.y = u.prevY = free.y * S + HALF;
        this.clearPath(u);
        continue;
      }
      // Pushed off a new footprint onto a new tile: that is its post now (SIM_VERSION 70).
      u.guardTile = -1;
      if (u.order === 'harvest') {
        // keep automation; it will re-seek after this detour
        u.order = 'move';
        u.resumeHarvest = true;
      } else if (u.order === 'move') {
        // Walk the current leg on after the detour (queued legs stay behind it).
        const leg = u.moveTarget;
        if (leg && !onFootprint(leg)) {
          u.waypoints.unshift(u.attackMove ? { x: leg.x, y: leg.y, attackMove: true } : { x: leg.x, y: leg.y });
          if (u.waypoints.length > MAX_WAYPOINTS) u.waypoints.length = MAX_WAYPOINTS;
        }
      } else {
        u.order = 'move';
        u.targetId = null;
        u.autoTarget = false;
      }
      u.attackMove = false;
      u.attackMoveGoal = null;
      this.setPath(u, free);
      if (u.path.length === 0) {
        // No walkable way out (e.g. the centre tile of a 3x3 footprint: every neighbour is now
        // structure): place the unit directly on the free tile instead of leaving it inside.
        u.x = u.prevX = free.x * S + HALF;
        u.y = u.prevY = free.y * S + HALF;
        this.clearPath(u);
      }
    }
    const owner = this.playersById.get(p.id);
    if (complete && owner) this.onStructureComplete(owner, e);
    return e;
  }

  private onStructureComplete(p: PlayerState, e: Entity): void {
    const def = p.techTree.structures[e.typeId];
    if (def && def.freeUnit && hasOwn(p.techTree.units, def.freeUnit)) {
      this.freeUnitOf.set(e.id, this.spawnUnitNear(p, p.techTree.units[def.freeUnit], e).id);
    }
  }

  /** A new unit of this type with whatever comes aboard: beside a building, or at a tile. */
  private produce(p: PlayerState, def: ResolvedUnit, at: Entity | TilePos): Entity {
    const near = 'ownerId' in at ? at : { x: at.x * S, y: at.y * S, tileW: 1, tileH: 1 };
    const e = this.spawnUnitNear(p, def.carries ? p.techTree.units.hover_transport : def, near);
    for (const { unitTypeId, count } of def.carries ?? []) {
      for (let k = 0; k < count; k++) {
        const rider = this.spawnUnitNear(p, p.techTree.units[unitTypeId], near);
        rider.transportId = e.id;
        rider.x = rider.prevX = e.x;
        rider.y = rider.prevY = e.y;
      }
    }
    return e;
  }

  private freshUnit(p: PlayerState, def: ResolvedUnit, x: number, y: number): Entity {
    const e = this.baseEntity(p, 'unit', def.id);
    e.x = e.prevX = x;
    e.y = e.prevY = y;
    e.hp = e.maxHp = def.hp;
    e.armor = def.armor;
    e.sightTiles = def.sightTiles;
    e.layer = def.armorClass === 'air' || def.category === 'aircraft' ? 'air' : 'ground';
    e.naval = def.movement === 'naval';
    e.category = def.category;
    return e;
  }

  private spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Pick<Entity, 'x' | 'y' | 'tileW' | 'tileH'>): Entity {
    const air = def.category === 'aircraft';
    const naval = def.movement === 'naval';
    const ntx = Math.floor(near.x / S);
    const nty = Math.floor(near.y / S);
    const domain = air ? 'any' : naval ? 'water' : 'ground';
    // SIM_VERSION 47: the fallback also stays in the producer's region (as findExitTile's `home`).
    const own = ntx >= 0 && nty >= 0 && ntx < this.st.width && nty < this.st.height ? this.sameRegion(nty * this.st.width + ntx, domain) : null;
    // SIM_VERSION 111: a ship leaves onto water it can sail away from, not into a pool between the yard and the shore.
    const tile = (naval && this.findExitTile(ntx, nty, near.tileW, near.tileH, domain, this.openWater)) ||
      (naval && own && this.findFreeTileAround(ntx, nty, near.tileW, near.tileH, domain, 12, undefined, (i) => own(i) && this.openWater(i))) ||
      this.findExitTile(ntx, nty, near.tileW, near.tileH, domain) ||
      (own && this.findFreeTileAround(ntx, nty, near.tileW, near.tileH, domain, 12, undefined, own)) ||
      this.findFreeTileAround(ntx, nty, near.tileW, near.tileH, domain) || {
      x: clampInt(ntx + near.tileW, 0, this.st.width - 1),
      y: clampInt(nty + near.tileH, 0, this.st.height - 1),
    };
    const e = this.freshUnit(p, def, tile.x * S + HALF, tile.y * S + HALF);
    if (this.harvesterTypes.has(def.id)) {
      e.order = 'harvest';
      e.harvestState = 'seek';
      e.cargoCapacity = HARVESTER_CAPACITY;
    }
    return this.addEntity(e);
  }

  /**
   * Exit tile for a unit leaving a producer (SIM_VERSION 13): the nearest free, valid tile on the
   * producer's screen-down side, i.e. with x + y >= the footprint's front corner (rx + w) + (ry + h),
   * so the renderer (painter's order on x + y) always draws the unit in front of the building.
   * Rings around the footprint are scanned outwards (up to EXIT_MAX_RING); within a ring the tile
   * nearest the straight-down axis wins (ties: y, then x). A tile whose screen-down neighbours hold a
   * structure would be hidden behind that structure, so such tiles are only a fallback. Null when no
   * free front tile exists (the caller then uses findFreeTileAround).
   */
  private findExitTile(rx: number, ry: number, rw: number, rh: number, domain: 'ground' | 'water' | 'any', accept?: (i: number) => boolean): TilePos | null {
    const st = this.st;
    const W = st.width;
    const occupied = new Set<number>();
    for (const e of st.entities) {
      if (e.kind === 'unit' && e.hp > 0 && e.transportId === null) occupied.add(Math.floor(e.y / S) * W + Math.floor(e.x / S));
    }
    const fx = rx + rw;
    const fy = ry + rh;
    const axis = fx - fy;
    const hasStructure = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < st.height && st.structureGrid[y * W + x] !== 0;
    // Units stay in the producer's own region: ground units never exit across a river from it, ships
    // never into a river pocket a ford cuts off from the yard's water body.
    const comp = domain === 'water' ? this.waterComp : this.groundComp;
    const home = domain !== 'any' && rx >= 0 && ry >= 0 && rx < W && ry < st.height ? comp[ry * W + rx] : -1;
    let hidden: TilePos | null = null;
    for (let d = 1; d <= EXIT_MAX_RING; d++) {
      let best: TilePos | null = null;
      let bestScore = 0;
      for (let y = ry - d; y <= ry + rh - 1 + d; y++) {
        if (y < 0 || y >= st.height) continue;
        for (let x = rx - d; x <= rx + rw - 1 + d; x++) {
          if (x < 0 || x >= W || x + y < fx + fy) continue;
          const onRing = y === ry - d || y === ry + rh - 1 + d || x === rx - d || x === rx + rw - 1 + d;
          if (!onRing) continue;
          const i = y * W + x;
          if (st.structureGrid[i] !== 0 || occupied.has(i)) continue;
          if (domain === 'ground' && !isTerrainPassable(st.tiles[i])) continue;
          if (domain === 'water' && !isTerrainNavigable(st.tiles[i])) continue;
          if (home >= 0 && comp[i] !== home) continue;
          if (accept && !accept(i)) continue;
          if (domain === 'ground' && this.isNook(i, this.passable)) continue;
          if (hasStructure(x + 1, y) || hasStructure(x, y + 1) || hasStructure(x + 1, y + 1)) {
            if (!hidden) hidden = { x, y };
            continue;
          }
          const off = x - y - axis;
          const score = off < 0 ? -off : off;
          if (!best || score < bestScore) {
            best = { x, y };
            bestScore = score;
          }
        }
      }
      if (best) return best;
    }
    return hidden;
  }

  /**
   * A findFreeTileAround filter for tiles in the same ground (or water) region as tile `i`; null when
   * `i` is in none (or the domain is 'any').
   */
  private sameRegion(i: number, domain: 'ground' | 'water' | 'any'): ((j: number) => boolean) | null {
    if (domain === 'any') return null;
    const comp = domain === 'water' ? this.waterComp : this.groundComp;
    const c = comp[i];
    return c >= 0 ? (j: number) => comp[j] === c : null;
  }

  /**
   * Nearest tile around a rectangle (Chebyshev rings, scan order y then x) that is valid
   * (ground: passable & no structure; air: in bounds & no structure) and preferably not
   * occupied by another unit.
   */
  /**
   * SIM_VERSION 61 (polish loop 52): where a unit produced to `rally` stops. Every unit stopped on the
   * rally tile itself and a rallied army drew as one sprite. The rally tile when no own unit stands
   * there or is heading there, else the nearest such free tile within 4 rings in the rally's region;
   * the rally tile itself when none (or the rally is not valid ground / water for the unit).
   */
  private rallySlot(unit: Entity, rally: TilePos): TilePos {
    const st = this.st;
    const W = st.width;
    const at = { x: rally.x, y: rally.y };
    if (rally.x < 0 || rally.y < 0 || rally.x >= W || rally.y >= st.height) return at;
    const domain: 'ground' | 'water' | 'any' = unit.layer === 'air' ? 'any' : unit.naval ? 'water' : 'ground';
    const i0 = rally.y * W + rally.x;
    if (st.structureGrid[i0] !== 0) return at;
    if (domain === 'ground' && !isTerrainPassable(st.tiles[i0])) return at;
    if (domain === 'water' && !isTerrainNavigable(st.tiles[i0])) return at;
    const taken = new Set<number>();
    for (const e of st.entities) {
      if (e === unit || e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null || e.ownerId !== unit.ownerId) continue;
      if ((e.layer === 'air') !== (domain === 'any')) continue;
      taken.add(Math.floor(e.y / S) * W + Math.floor(e.x / S));
      if (e.order === 'move' && e.moveTarget) taken.add(e.moveTarget.y * W + e.moveTarget.x);
    }
    if (!taken.has(i0)) return at;
    const region = this.sameRegion(i0, domain);
    const accept = (j: number) => !taken.has(j) && (!region || region(j));
    return this.findFreeTileAround(rally.x, rally.y, 1, 1, domain, 4, taken, accept) ?? at;
  }

  private findFreeTileAround(
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    domain: 'ground' | 'water' | 'any',
    maxRing = 12,
    reserved?: ReadonlySet<number>,
    accept?: (i: number) => boolean,
  ): TilePos | null {
    const st = this.st;
    const occupied = new Set<number>(reserved);
    for (const e of st.entities) {
      if (e.kind === 'unit' && e.hp > 0 && e.transportId === null) occupied.add(Math.floor(e.y / S) * st.width + Math.floor(e.x / S));
    }
    let fallback: TilePos | null = null;
    let nook: TilePos | null = null;
    for (let d = 1; d <= maxRing; d++) {
      for (let y = ry - d; y <= ry + rh - 1 + d; y++) {
        if (y < 0 || y >= st.height) continue;
        for (let x = rx - d; x <= rx + rw - 1 + d; x++) {
          if (x < 0 || x >= st.width) continue;
          const onRing = y === ry - d || y === ry + rh - 1 + d || x === rx - d || x === rx + rw - 1 + d;
          if (!onRing) continue;
          const i = y * st.width + x;
          if (st.structureGrid[i] !== 0) continue;
          if (domain === 'ground' && !isTerrainPassable(st.tiles[i])) continue;
          if (domain === 'water' && !isTerrainNavigable(st.tiles[i])) continue;
          if (accept && !accept(i)) continue;
          if (domain === 'ground' && this.isNook(i, this.passable)) {
            nook ??= { x, y };
            continue;
          }
          if (!occupied.has(i)) return { x, y };
          if (!fallback) fallback = { x, y };
        }
      }
    }
    return fallback ?? nook;
  }

  private removeDead(): void {
    const st = this.st;
    const list = st.entities;
    // Passengers of a transport removed without damage() (defeat, abandonment) go down with it;
    // damage() already sank (and counted) the riders of a destroyed transport.
    for (const e of list) {
      if (e.transportId === null || e.hp <= 0) continue;
      const tr = this.byId.get(e.transportId);
      if (!tr || tr.hp <= 0) {
        e.hp = 0;
        const owner = this.playersById.get(e.ownerId);
        if (owner) owner.unitsLost++;
      }
    }
    let w = 0;
    for (let r = 0; r < list.length; r++) {
      const e = list[r];
      if (e.hp > 0) {
        list[w++] = e;
        continue;
      }
      this.byId.delete(e.id);
      if (e.kind === 'structure') {
        this.dropQueue(e);
        this.theatre?.removed(e);
        const x0 = Math.floor(e.x / S);
        const y0 = Math.floor(e.y / S);
        for (let ty = y0; ty < y0 + e.tileH; ty++) {
          for (let tx = x0; tx < x0 + e.tileW; tx++) {
            const i = ty * st.width + tx;
            if (st.structureGrid[i] === e.id) st.structureGrid[i] = 0;
          }
        }
      }
    }
    list.length = w;
  }

  // =========================================================================
  // Structures: construction + production
  // =========================================================================

  /** Refunds the already-paid head of a production queue; queued (unpaid) items are dropped. */
  private dropQueue(e: Entity): void {
    if (e.productionActive && e.productionQueue.length) {
      const owner = this.playersById.get(e.ownerId);
      const paid = owner && hasOwn(owner.techTree.units, e.productionQueue[0]) ? owner.techTree.units[e.productionQueue[0]] : undefined;
      if (owner && paid) this.charge(owner, unitDuty(paid), -paid.cost);
    }
    e.productionQueue = [];
    e.productionSeats = [];
    e.productionActive = false;
  }

  private canProgress(p: PlayerState): boolean {
    // Low power: progress only on even ticks (half speed, deterministic).
    return !p.lowPower || this.st.tick % 2 === 0;
  }

  private updateStructures(): void {
    const list = this.st.entities;
    const n = list.length; // units spawned this phase act from next tick... they are appended after n
    for (let i = 0; i < n; i++) {
      const e = list[i];
      if (e.kind !== 'structure' || e.hp <= 0) continue;
      const p = this.playersById.get(e.ownerId);
      if (!p || p.defeated) continue;
      if (!e.complete) {
        if (this.canProgress(p)) e.constructionProgress++;
        if (e.constructionProgress >= e.buildTimeTicks) {
          e.constructionProgress = e.buildTimeTicks;
          e.complete = true;
          this.onStructureComplete(p, e);
        }
        continue;
      }
      if (e.productionQueue.length === 0 || (this.theatre && isDown(e))) continue;
      const udef = hasOwn(p.techTree.units, e.productionQueue[0]) ? p.techTree.units[e.productionQueue[0]] : undefined;
      if (!udef) {
        e.productionQueue.shift();
        e.productionSeats.shift();
        continue;
      }
      if (this.missingPrereqs(p, udef.prerequisites).length) {
        // A prerequisite was lost after queueing: drop the item and refund it if already paid.
        if (e.productionActive) this.charge(p, unitDuty(udef), -udef.cost);
        e.productionQueue.shift();
        e.productionSeats.shift();
        e.productionActive = false;
        e.productionProgress = 0;
        continue;
      }
      if (!e.productionActive) {
        if (this.funds(p, unitDuty(udef)) < udef.cost) continue; // wait for funds
        if (this.theatre && !this.hasRoomFor(p, udef)) continue;
        this.charge(p, unitDuty(udef), udef.cost);
        e.productionActive = true;
        e.productionProgress = 0;
      }
      if (this.canProgress(p)) e.productionProgress += this.theatre?.buildStep(p, unitDuty(udef)) ?? 1;
      if (e.productionProgress >= udef.buildTimeTicks) {
        const unit = this.produce(p, udef, e);
        // Harvesters keep their automation (they ignore both rallies); non-harvester MINING-duty
        // units head for Mining Command's rally when set, everything else for the producer rally.
        const rally = e.miningRally && (unitDuty(udef) & ROLE_MINING) !== 0 ? e.miningRally : e.rallyPoint;
        if (rally && unit.order !== 'harvest') {
          unit.order = 'move';
          // SIM_VERSION 57: a rally is not a force move; armed units fight what they meet on the way.
          unit.attackMove = !!udef.weapon && !this.harvesterTypes.has(udef.id);
          unit.attackMoveGoal = null;
          this.setPath(unit, this.rallySlot(unit, rally));
        }
        p.unitsProduced++;
        e.productionQueue.shift();
        e.productionSeats.shift();
        e.productionActive = false;
        e.productionProgress = 0;
      }
    }
  }

  /** Units a side has or has ordered in a theatre, those aboard and those a transport brings along included. */
  unitsOf(nationId: PlayerId): number {
    const p = this.playersById.get(nationId);
    if (!p) return 0;
    let n = 0;
    for (const e of this.st.entities) {
      if (e.ownerId !== p.id || e.hp <= 0) continue;
      if (e.kind === 'unit') n += e.flight ? 0 : 1;
      else for (const u of e.productionQueue) n += unitSize(p.techTree.units[u]);
    }
    return n;
  }

  /** How many more of this type a side may order in a theatre. */
  unitRoom(nationId: PlayerId, unitTypeId: UnitTypeId): number {
    const p = this.playersById.get(nationId);
    return p ? Math.max(0, Math.floor((MAX_UNITS_PER_SIDE - this.unitsOf(nationId)) / unitSize(p.techTree.units[unitTypeId]))) : 0;
  }

  /** In a theatre a side has at most MAX_UNITS_PER_SIDE units, those aboard and in production included. */
  private hasRoomFor(p: PlayerState, unit: ResolvedUnit): boolean {
    let n = unitSize(unit);
    for (const e of this.st.entities) {
      if (e.ownerId !== p.id || e.hp <= 0) continue;
      if (e.kind === 'unit') n++;
      else if (e.productionActive) n += unitSize(p.techTree.units[e.productionQueue[0]]);
    }
    return n <= MAX_UNITS_PER_SIDE;
  }

  // =========================================================================
  // Units
  // =========================================================================

  private readonly passable = (i: number): boolean =>
    isTerrainPassable(this.st.tiles[i]) && this.st.structureGrid[i] === 0;

  private readonly passableWater = (i: number): boolean =>
    isTerrainNavigable(this.st.tiles[i]) && this.st.structureGrid[i] === 0;

  /** Passability for this unit's movement domain (air units don't path). */
  private passFor(e: Entity): (i: number) => boolean {
    return e.naval ? this.passableWater : this.passable;
  }

  private clearPath(e: Entity): void {
    e.path = [];
    e.pathIndex = 0;
    e.pathGoal = -1;
    e.moveTarget = null;
    e.needsPath = false;
    e.standTile = -1;
  }

  /**
   * A MOVE leg whose A* search is deferred to tickMove (SIM_VERSION 51), so a big group order spreads
   * its searches over a few ticks (PATH_SEARCHES_PER_TICK) instead of running them all in one tick.
   */
  private deferPath(e: Entity, dest: TilePos): void {
    e.moveTarget = { x: dest.x, y: dest.y };
    e.pathGoal = dest.y * this.st.width + dest.x;
    e.path = [];
    e.pathIndex = 0;
    e.needsPath = true;
    e.standTile = -1;
  }

  /** Takes one deferrable A* search from this tick's budget (false: none left, try next tick). */
  private takePathSearch(e: Entity): boolean {
    if (this.pathTurn !== e.id && (this.pathBudget <= 0 || this.pathTiles <= 0)) return false;
    this.pathTurn = e.id;
    this.pathBudget--;
    return true;
  }

  /** A way for a unit, paid for in tiles whoever asked for it. */
  private findWay(e: Entity, start: number, goal: number, most: number): number[] {
    const way = this.pathfinder.findPath(start, goal, this.passFor(e), most);
    this.pathTiles -= this.pathfinder.expanded;
    return way;
  }

  /**
   * Chase refresh (SIM_VERSION 51): a path to the target's new tile with A* capped at
   * PATH_MAX_EXPANSIONS. The unit already walks a full path towards the target's old tile, so when
   * the cap cuts the search short that path is kept (a full search runs when it is exhausted).
   */
  private refreshChasePath(e: Entity, goal: number): void {
    const W = this.st.width;
    if (e.layer === 'air') {
      this.setPath(e, { x: goal % W, y: Math.floor(goal / W) });
      return;
    }
    const start = Math.floor(e.y / S) * W + Math.floor(e.x / S);
    const aim = this.reachableGoal(e, start, goal);
    const path = this.findWay(e, start, aim, PATH_MAX_EXPANSIONS);
    if (!path.length || path[path.length - 1] !== aim) return;
    e.moveTarget = { x: goal % W, y: Math.floor(goal / W) };
    e.pathGoal = goal;
    e.path = path;
    e.pathIndex = 0;
    e.lastRepathTick = this.st.tick;
    e.needsPath = false;
    e.standTile = -1;
  }

  private setPath(e: Entity, dest: TilePos): void {
    const W = this.st.width;
    const goal = dest.y * W + dest.x;
    const start = Math.floor(e.y / S) * W + Math.floor(e.x / S);
    e.moveTarget = { x: dest.x, y: dest.y };
    e.pathGoal = goal;
    e.pathIndex = 0;
    e.lastRepathTick = this.st.tick;
    e.needsPath = false;
    e.standTile = -1;
    if (e.layer === 'air') {
      e.path = start === goal ? [] : [goal];
      // still walk to the exact tile centre if we're already on it
      if (start === goal && (e.x !== dest.x * S + HALF || e.y !== dest.y * S + HALF)) e.path = [goal];
      return;
    }
    e.path = this.findWay(e, start, this.reachableGoal(e, start, goal), this.pathMaxExpansions);
    if (e.path.length === 0 && (e.x !== dest.x * S + HALF || e.y !== dest.y * S + HALF) && start === goal) e.path = [goal];
  }

  /**
   * The goal A* should aim for. A blocked goal is retargeted to the nearest passable tile (the same
   * ring search findPath does). If that tile is in a different static component than the start, it is
   * retargeted again to the nearest passable tile of the start's component, so an unreachable goal
   * never makes A* flood the whole component.
   */
  private reachableGoal(e: Entity, start: number, goal: number): number {
    const pass = this.passFor(e);
    const comp = e.naval ? this.waterComp : this.groundComp;
    if (!pass(goal)) {
      const alt = this.pathfinder.nearestPassable(goal, pass);
      if (alt !== -1) goal = alt;
    }
    const sc = comp[start];
    if (sc < 0 || comp[goal] === sc) return goal;
    const st = this.st;
    const alt = this.pathfinder.nearestPassable(goal, (i) => comp[i] === sc && pass(i), Math.max(st.width, st.height));
    return alt !== -1 ? alt : goal;
  }

  /** Advance along the path. Returns true when the path is exhausted. */
  private moveAlongPath(e: Entity, speed: number): boolean {
    const W = this.st.width;
    if (e.pathIndex >= e.path.length) return true;
    const loose = this.spacing !== null && e.layer !== 'air';
    if (loose) while (e.pathIndex < e.path.length - 1 && this.nearPathTile(e, e.path[e.pathIndex])) e.pathIndex++;
    let ti = e.path[e.pathIndex];
    if (e.layer !== 'air' && !this.passFor(e)(ti) && ti !== Math.floor(e.y / S) * W + Math.floor(e.x / S)) {
      // Path blocked by a new structure: repath to the destination.
      if (e.moveTarget) this.setPath(e, e.moveTarget);
      else this.clearPath(e);
      if (e.pathIndex >= e.path.length) return true;
      ti = e.path[e.pathIndex];
    }
    let gx = (ti % W) * S + HALF;
    let gy = Math.floor(ti / W) * S + HALF;
    if (loose && e.pathIndex < e.path.length - 1) {
      gx = clampInt(e.x, gx - PATH_BOX, gx + PATH_BOX);
      gy = clampInt(e.y, gy - PATH_BOX, gy + PATH_BOX);
    }
    const dx = gx - e.x;
    const dy = gy - e.y;
    const dist = isqrt(dx * dx + dy * dy);
    if (dist <= speed) {
      e.x = gx;
      e.y = gy;
      e.pathIndex++;
    } else {
      e.x += Math.trunc((dx * speed) / dist);
      e.y += Math.trunc((dy * speed) / dist);
    }
    this.face(e, dx, dy);
    return e.pathIndex >= e.path.length;
  }

  /** SIM_VERSION 90: near enough to a path tile's centre to go on to the next, so units side by side need not file through it. */
  private nearPathTile(e: Entity, ti: number): boolean {
    const W = this.st.width;
    return Math.abs(e.x - (ti % W) * S - HALF) <= PATH_BOX && Math.abs(e.y - Math.floor(ti / W) * S - HALF) <= PATH_BOX;
  }

  /** SIM_VERSION 90: a unit moved to (x, y) still reaches the target it is firing at, if it has one in range now. */
  private keepsRange(e: Entity, x: number, y: number): boolean {
    const t = e.order === 'attack' && e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    const w = t && this.getUnitDef(e)?.weapon;
    if (!t || !w) return true;
    const reach = (reachTo(w, t) * S + HALF) ** 2;
    const p = this.closestPoint(t, x, y);
    return (p.x - x) ** 2 + (p.y - y) ** 2 <= reach || this.distSq(e, t) > reach;
  }

  /** Turns e towards (dx, dy); (0, 0) keeps its direction. */
  private face(e: Entity, dx: number, dy: number): void {
    if (dx === 0 && dy === 0) return;
    e.facing = facingOf(dx, dy);
    e.heading = headingOf(dx, dy);
  }

  private updateUnits(): void {
    const list = this.st.entities;
    this.drones?.begin();
    this.near = this.nearby.build(list);
    this.pathBudget = PATH_SEARCHES_PER_TICK;
    this.pathTiles = PATH_TILES_PER_TICK;
    this.pathTurn = -1;
    if (this.big) {
      this.aimers.clear();
      for (const e of list) if (e.kind === 'unit' && e.order === 'attack' && e.targetId !== null && !e.flight) this.aimers.set(e.targetId, (this.aimers.get(e.targetId) ?? 0) + 1);
    }
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.kind !== 'unit') continue;
      e.prevX = e.x;
      e.prevY = e.y;
      if (e.hp <= 0) continue;
      if (e.transportId !== null) {
        // Riding: inert, carried along with the transport.
        const tr = this.byId.get(e.transportId);
        if (tr) {
          e.x = e.prevX = tr.x;
          e.y = e.prevY = tr.y;
        }
        continue;
      }
      const def = this.getUnitDef(e);
      if (!def) continue;
      if (e.cooldown > 0) e.cooldown--;
      if (e.flight) {
        if (def.flight) this.drones!.fly(e, { ...def, flight: def.flight });
        continue;
      }
      if (this.isDriven(e)) {
        this.tickDriven(e, def);
        continue;
      }
      switch (e.order) {
        case 'move':
          this.tickMove(e, def);
          break;
        case 'attack':
          this.tickAttack(e, def);
          break;
        case 'harvest':
          this.tickHarvest(e, def);
          break;
        case 'capture':
          this.tickCapture(e, def);
          break;
        case 'board':
          this.tickBoard(e, def);
          break;
        default:
          this.tickIdle(e, def);
      }
    }
    this.near = null;
  }

  /** Within two tiles of an own refinery: where an order onto the refinery ends, for each unit of a group. */
  private byOwnRefinery(e: Entity): boolean {
    const p = this.playersById.get(e.ownerId);
    const near = 2 * S + HALF;
    return this.st.entities.some((s) => s.kind === 'structure' && s.ownerId === e.ownerId && s.complete && s.hp > 0 && p?.techTree.structures[s.typeId]?.role === 'refinery' && this.distSq(e, s) <= near * near);
  }

  /** Takes the next queued leg, with its own attack-move flag: where to go now, or null when none is left. */
  private nextLeg(e: Entity): TilePos | null {
    const next = e.waypoints.shift();
    if (!next) return null;
    e.attackMove = next.attackMove === true;
    e.attackMoveGoal = null;
    return { x: next.x, y: next.y };
  }

  /** An explicit order is over: on along the queued way (SIM_VERSION 111), or idle. */
  private endOrder(e: Entity): void {
    e.targetId = null;
    this.clearPath(e);
    const next = this.nextLeg(e);
    e.order = next ? 'move' : 'idle';
    if (next) this.deferPath(e, next);
  }

  private tickMove(e: Entity, def: ResolvedUnit): void {
    // A deferred MOVE search (SIM_VERSION 51): wait here until this tick's budget has room.
    if (e.needsPath) {
      if (!e.moveTarget || !this.takePathSearch(e)) return;
      this.setPath(e, e.moveTarget);
    }
    if (e.attackMove && def.weapon && (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS === 0) {
      const t = this.acquireTarget(e, def);
      if (t) {
        // Remember the leg being walked; tickAttack resumes it when the target is dropped.
        e.attackMoveGoal = e.moveTarget ? { x: e.moveTarget.x, y: e.moveTarget.y } : null;
        // SIM_VERSION 52: drop the leg's path, so tickAttack searches towards the target at once
        // instead of walking the leg until its chase-refresh slot (a SIM 51 regression).
        this.clearPath(e);
        this.aimAt(e, t);
        this.tickAttack(e, def);
        return;
      }
    }
    if (!this.moveAlongPath(e, def.speed)) return;
    const next = this.nextLeg(e);
    if (next) {
      this.setPath(e, next);
      return;
    }
    this.clearPath(e);
    e.attackMove = false;
    e.attackMoveGoal = null;
    if (e.resumeHarvest) {
      e.resumeHarvest = false;
      e.order = 'harvest';
      // SIM_VERSION 111: sent to its refinery with part of a load, it delivers that first.
      e.harvestState = e.cargo >= e.cargoCapacity || (e.cargo > 0 && this.byOwnRefinery(e)) ? 'return' : 'seek';
    } else {
      e.order = 'idle';
    }
  }

  /**
   * True when unit `e` can walk to target `t` (static movement components, so no hashed state):
   * air units always; ground units when the target's tile (any footprint or ring tile of a
   * structure) is in e's groundComp, naval units likewise in waterComp. Unknown start: true.
   */
  private canWalkTo(e: Entity, t: Entity): boolean {
    if (e.layer === 'air') return true;
    const comp = e.naval ? this.waterComp : this.groundComp;
    const W = this.st.width;
    const H = this.st.height;
    const sc = comp[Math.floor(e.y / S) * W + Math.floor(e.x / S)];
    if (sc === undefined || sc < 0) return true;
    if (t.kind !== 'structure') return comp[Math.floor(t.y / S) * W + Math.floor(t.x / S)] === sc;
    const tx = Math.floor(t.x / S);
    const ty = Math.floor(t.y / S);
    for (let y = ty - 1; y <= ty + t.tileH; y++) {
      if (y < 0 || y >= H) continue;
      for (let x = tx - 1; x <= tx + t.tileW; x++) {
        if (x >= 0 && x < W && comp[y * W + x] === sc) return true;
      }
    }
    return false;
  }

  /**
   * True when unit `e` can reach a firing spot on target `t` (static components only, so no hashed
   * state): it can walk to t, or some tile of its own ground / water region lies within `rangeTiles`
   * of t's closest point (SIM_VERSION 62: a tank shooting a boat moored off the coast, a destroyer
   * shelling a rifleman on the shore). Bounded scan of the (2R+1)^2 box around t's footprint.
   */
  private canReachFiringSpot(e: Entity, t: Entity, rangeTiles: number): boolean {
    if (this.canWalkTo(e, t)) return true;
    const comp = e.naval ? this.waterComp : this.groundComp;
    const W = this.st.width;
    const H = this.st.height;
    const sc = comp[Math.floor(e.y / S) * W + Math.floor(e.x / S)];
    const r = rangeTiles * S + HALF;
    const r2 = r * r;
    const tx = Math.floor(t.x / S);
    const ty = Math.floor(t.y / S);
    const tw = t.kind === 'structure' ? t.tileW : 1;
    const th = t.kind === 'structure' ? t.tileH : 1;
    for (let y = Math.max(0, ty - rangeTiles); y <= Math.min(H - 1, ty + th - 1 + rangeTiles); y++) {
      for (let x = Math.max(0, tx - rangeTiles); x <= Math.min(W - 1, tx + tw - 1 + rangeTiles); x++) {
        if (comp[y * W + x] !== sc) continue;
        const cx = x * S + HALF;
        const cy = y * S + HALF;
        const p = this.closestPoint(t, cx, cy);
        const dx = p.x - cx;
        const dy = p.y - cy;
        if (dx * dx + dy * dy <= r2) return true;
      }
    }
    return false;
  }

  /** Nothing but open tiles on the line from e to t, and no corner cut: no need to search for a way. */
  private straightWay(e: Entity, t: Entity): boolean {
    if (e.layer === 'air') return true;
    const W = this.st.width;
    const pass = this.passFor(e);
    const to = this.closestPoint(t, e.x, e.y);
    const own = this.tileOf(e);
    const goal = Math.floor(to.y / S) * W + Math.floor(to.x / S);
    const open = (i: number) => i === own || i === goal || pass(i);
    const n = Math.floor((2 * Math.max(Math.abs(to.x - e.x), Math.abs(to.y - e.y))) / S) + 1;
    let px = Math.floor(e.x / S);
    let py = Math.floor(e.y / S);
    for (let k = 1; k <= n; k++) {
      const x = Math.floor((e.x + Math.floor(((to.x - e.x) * k) / n)) / S);
      const y = Math.floor((e.y + Math.floor(((to.y - e.y) * k) / n)) / S);
      if (!open(y * W + x) || (x !== px && y !== py && (!open(py * W + x) || !open(y * W + px)))) return false;
      px = x;
      py = y;
    }
    return true;
  }

  /**
   * Which targets e gets to without breaking a leash (tickAttack): few enough steps past the water and the buildings, and
   * never farther from the target on the way than the chase allows. One it cannot walk to at all (a ship, for a tank)
   * counts when such a step brings it within range.
   */
  private walkWithin(e: Entity, def: ResolvedUnit): (t: Entity) => boolean {
    const W = this.st.width;
    const w = def.weapon;
    this.walkDistances(this.tileOf(e), this.passFor(e), def.sightTiles + GUARD_LEASH_EXTRA_TILES + (w ? farthestReach(w) : 0));
    const stamp = this.bfsStamp;
    const near = (i: number, t: Entity) => {
      const x = (i % W) * S + HALF;
      const y = Math.floor(i / W) * S + HALF;
      return this.distSqFrom(x, y, t);
    };
    // Back from the target step by step.
    const staysNear = (end: number, t: Entity): boolean => {
      const leash = (Math.max(def.sightTiles, w ? reachTo(w, t) : 0) + 2) * S - HALF;
      let at = end;
      while (this.bfsDist[at] > 0) {
        if (near(at, t) > leash * leash) return false;
        let next = -1;
        for (let d = 0; d < 8 && next < 0; d++) {
          const x = (at % W) + BFS_DX[d];
          const i = at + BFS_DY[d] * W + BFS_DX[d];
          if (x >= 0 && x < W && i >= 0 && i < this.bfsSeen.length && this.bfsSeen[i] === stamp && this.bfsDist[i] === this.bfsDist[at] - 1) next = i;
        }
        if (next < 0) return false;
        at = next;
      }
      return true;
    };
    const reached = this.bfsTail;
    return (t) => {
      const tx = Math.floor(t.x / S);
      const ty = Math.floor(t.y / S);
      if (this.canWalkTo(e, t)) {
        // The tile of a unit; for a building the ring round it.
        const m = t.kind === 'structure' ? 1 : 0;
        for (let y = Math.max(0, ty - m); y < Math.min(this.st.height, ty + t.tileH + m); y++)
          for (let x = Math.max(0, tx - m); x < Math.min(W, tx + t.tileW + m); x++) if (this.bfsSeen[y * W + x] === stamp && staysNear(y * W + x, t)) return true;
        return false;
      }
      const r = (w ? reachTo(w, t) : 0) * S + HALF;
      for (let k = 0; k < reached; k++) if (near(this.bfsQueue[k], t) <= r * r) return staysNear(this.bfsQueue[k], t);
      return false;
    };
  }

  /**
   * The tile a chase of t walks to: t's own, or for a target e cannot walk to (a ship, for a tank) the first one it can fire
   * from. The way to t's own tile would end on the bank nearest to t, often out of range or round a headland. One that no longer
   * serves is kept until the end of the path or the unit's next `slot`, so a chase does not search on every tick.
   */
  private chaseTile(e: Entity, t: Entity, w: Weapon, slot: boolean): number {
    const W = this.st.width;
    const c = this.centerOf(t);
    const own = Math.floor(c.y / S) * W + Math.floor(c.x / S);
    if (this.canWalkTo(e, t)) return own;
    const comp = e.naval ? this.waterComp : this.groundComp;
    const reach = reachTo(w, t) * S + HALF;
    const serves = (i: number): boolean => {
      const x = (i % W) * S + HALF;
      const y = Math.floor(i / W) * S + HALF;
      return this.distSqFrom(x, y, t) <= reach * reach && this.clearShot(e, t, w, x, y);
    };
    if (e.pathGoal !== -1 && comp[e.pathGoal] === comp[this.tileOf(e)] && serves(e.pathGoal)) return e.pathGoal;
    if (e.pathGoal !== -1 && !slot && (e.pathGoal === own || e.pathIndex < e.path.length)) return e.pathGoal;
    if (!this.canReachFiringSpot(e, t, reachTo(w, t))) return own;
    // As dear as a way: a large group takes turns.
    if (!this.takePathSearch(e)) return e.pathGoal === -1 ? own : e.pathGoal;
    const spot = this.walkDistances(this.tileOf(e), this.passFor(e), undefined, serves);
    this.pathTiles -= this.bfsTail;
    return spot === -1 ? own : spot;
  }

  /**
   * Read-only: can `unit` engage `target` (in weapon range right now, or able to reach a firing spot)?
   * Its weapon must hit the target's layer. Used by the AI to skip unreachable targets (a ship or a
   * parked transport for a ground army); acquireTarget applies the same rule.
   */
  canEngage(unit: Readonly<Entity>, target: Readonly<Entity>): boolean {
    const def = this.getUnitDef(unit as Entity);
    const w = def?.weapon;
    if (!w || !mayHit(w, target) || (def.naturalPrey === 'ships' && !target.naval)) return false;
    const tiles = reachTo(w, target);
    const r = tiles * S + HALF;
    if (this.distSq(unit as Entity, target as Entity) <= r * r) return true;
    return this.canReachFiringSpot(unit as Entity, target as Entity, tiles);
  }

  /**
   * Nearest hostile target within max(sight, weapon range), or null (the idle auto-acquire scan).
   * A target beyond the unit's own sight is taken only on a tile its owner sees right now (an ally or
   * a recon unit spotting it; SIM_VERSION 23), so long-range units never fire into fog.
   */
  private acquireTarget(e: Entity, def: ResolvedUnit, inReachOnly = false): Entity | null {
    const w = def.weapon;
    if (!w || w.sends) return null; // nothing is launched without an order
    // Holding position: only what it can shoot from where it stands.
    const looks = (tiles: number) => (inReachOnly ? tiles * S + HALF : Math.max(def.sightTiles, tiles) * S);
    const farthest = farthestReach(w);
    const range = looks(farthest) ** 2;
    const sight = def.sightTiles * S + HALF;
    const vis = this.visibility.get(e.ownerId);
    const W = this.st.width;
    // SIM_VERSION 71: a unit with a guard post takes only what it can shoot without breaking its home
    // leash (tickAttack). A target parked just beyond that was taken one step inside the leash and let
    // go one step outside it, and the unit shook at the edge forever instead of walking home.
    const guarded = e.guardTile !== -1 && !inReachOnly;
    const gx = guarded ? (e.guardTile % W) * S + HALF : 0;
    const gy = guarded ? Math.floor(e.guardTile / W) * S + HALF : 0;
    let best: Entity | null = null;
    let bestD = 0;
    let bestScore = 0;
    let walk: ((t: Entity) => boolean) | null = null;
    for (const t of this.near?.around(e.x, e.y, looks(farthest)) ?? this.st.entities) {
      // The distance first: it costs least and rules out nearly all of them.
      const d = this.distSq(e, t);
      if (d > range || t.hp <= 0 || t.transportId !== null || !mayHit(w, t) || !this.isHostile(e.ownerId, t.ownerId) || this.isTechStructure(t)) continue;
      // A defeated nation's inert husks are not worth an auto-target (an explicit ATTACK still works).
      if (this.playersById.get(t.ownerId)?.defeated || !this.mayAim(e, t)) continue;
      const tiles = reachTo(w, t);
      if (tiles < farthest && d > looks(tiles) ** 2) continue;
      const reach = tiles * S + HALF;
      if (guarded) {
        const g = this.closestPoint(t, gx, gy);
        const gdx = g.x - gx;
        const gdy = g.y - gy;
        const guardReach = (def.sightTiles + GUARD_LEASH_EXTRA_TILES) * S + reach;
        if (gdx * gdx + gdy * gdy > guardReach * guardReach) continue;
      }
      // Out of weapon reach and no firing spot it can reach (a ship far offshore, a unit across a wide
      // strait): chasing it would only pace the shoreline (and stall an attack-move), so it is not acquired.
      if (d > reach * reach && !this.canReachFiringSpot(e, t, tiles)) continue;
      // SIM_VERSION 111: nor one across a river with the ford far away: the unit set off for the ford, let go at its
      // leash and saw the same target again, for ever.
      if (d > reach * reach && !this.straightWay(e, t)) {
        walk ??= this.walkWithin(e, def);
        if (!walk(t)) continue;
      }
      if (d > sight * sight) {
        const c = this.closestPoint(t, e.x, e.y);
        if (!vis || vis[Math.floor(c.y / S) * W + Math.floor(c.x / S)] !== 2) continue;
      }
      const score = this.big ? this.targetScore(e, t, d) : 0;
      // As good and as near: the older one, in whatever order they come.
      if ((!best || score < bestScore || (score === bestScore && (d < bestD || (d === bestD && t.id < best.id)))) && this.clearShot(e, t, w)) {
        best = t;
        bestD = d;
        bestScore = score;
      }
    }
    return best;
  }

  /** SIM_VERSION 93: how good a target t is for e at this squared distance, lower is better (BIG_FIGHTS.shareFree). */
  private targetScore(e: Entity, t: Entity, dSq: number): number {
    const aiming = (this.aimers.get(t.id) ?? 0) - (e.order === 'attack' && e.targetId === t.id ? 1 : 0);
    const crowd = Math.max(0, aiming - BIG_FIGHTS.shareFree) * BIG_FIGHTS.shareStep;
    const w = this.getUnitDef(e)?.weapon;
    const moving = t.drive && t.drive.throttle !== 0 && w && arcs(w) ? BIG_FIGHTS.movingStep : 0;
    return isqrt(dSq) + crowd + moving + (this.inSmoke(t) ? BIG_FIGHTS.smokeStep : 0) + (this.threatens(t, e) ? 0 : BIG_FIGHTS.unarmedStep);
  }

  private inSmoke(t: Entity): boolean {
    return activeAbility(t, this.st.tick) === ABILITIES.smoke;
  }

  /** Points e's gun at t, on e's own account. */
  private aimAt(e: Entity, t: Entity): void {
    if (this.big) {
      if (e.order === 'attack' && e.targetId !== null) this.aimers.set(e.targetId, (this.aimers.get(e.targetId) ?? 1) - 1);
      this.aimers.set(t.id, (this.aimers.get(t.id) ?? 0) + 1);
    }
    e.order = 'attack';
    e.targetId = t.id;
    e.autoTarget = true;
  }

  /** The tile an entity's centre is on (y * width + x). */
  private tileOf(e: Entity): number {
    return Math.floor(e.y / S) * this.st.width + Math.floor(e.x / S);
  }

  /** Squared subtile distance from the unit to the centre of its guard tile (SIM_VERSION 70). */
  private guardDistSq(e: Entity): number {
    const W = this.st.width;
    const dx = e.x - ((e.guardTile % W) * S + HALF);
    const dy = e.y - (Math.floor(e.guardTile / W) * S + HALF);
    return dx * dx + dy * dy;
  }

  private tickIdle(e: Entity, def: ResolvedUnit): void {
    if (!def.weapon || (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS !== 0) return;
    const best = this.acquireTarget(e, def, e.holdPosition);
    if (best) {
      this.aimAt(e, best);
      // SIM_VERSION 71: keep an existing post, so the post does not creep forward a fight at a time.
      if (e.guardTile === -1) e.guardTile = this.tileOf(e);
      this.tickAttack(e, def);
    }
  }

  private tickAttack(e: Entity, def: ResolvedUnit): void {
    const w = def.weapon;
    const t = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    const drop = () => {
      // SIM_VERSION 64: done answering fire; back to the explicit ATTACK target it left, if still there.
      const back = e.resumeTargetId !== null && e.autoTarget ? this.byId.get(e.resumeTargetId) : undefined;
      e.resumeTargetId = null;
      if (back && back.hp > 0 && back.transportId === null && this.isHostile(e.ownerId, back.ownerId) && back !== t) {
        this.clearPath(e);
        e.order = 'attack';
        e.targetId = back.id;
        e.autoTarget = false;
        return;
      }
      const resume = e.attackMove && e.autoTarget ? e.attackMoveGoal : null;
      e.order = 'idle';
      e.targetId = null;
      e.autoTarget = false;
      this.clearPath(e);
      e.attackMoveGoal = null;
      if (resume) {
        // Attack-move: back on the way to the saved leg goal (and any queued waypoints).
        e.order = 'move';
        this.setPath(e, resume);
      } else if (e.waypoints.length > 0) {
        this.endOrder(e);
      } else if (e.guardTile !== -1 && this.guardDistSq(e) > GUARD_RETURN_TILES * GUARD_RETURN_TILES * S * S) {
        // SIM_VERSION 70: a guard that chased away from its post walks back to it (attack-move, so it
        // still answers what it meets) instead of idling wherever the chase ended.
        const W = this.st.width;
        e.order = 'move';
        e.attackMove = true;
        this.deferPath(e, { x: e.guardTile % W, y: Math.floor(e.guardTile / W) });
      } else {
        e.attackMove = false;
      }
    };
    if (!w || !t || t.hp <= 0 || !this.isHostile(e.ownerId, t.ownerId) || !mayHit(w, t) || this.isTechStructure(t) || t.transportId !== null || !this.mayAim(e, t)) {
      drop();
      return;
    }
    if (w.sends) {
      const wait = this.waitToLaunch(e, t, w, w.sends);
      if (wait === 'over') drop();
      if (wait) return;
    }
    // An auto target whose nation was defeated since it was acquired (abandoned, surrendered) is an
    // inert husk: let it go like acquireTarget would (SIM_VERSION 40). An explicit ATTACK still works.
    if (e.autoTarget && this.playersById.get(t.ownerId)?.defeated) {
      drop();
      return;
    }
    const d = this.distSq(e, t);
    // A driver behind rock or a building: come round it for a clear shot, as if out of range.
    const tiles = reachTo(w, t);
    const reach = tiles * S + HALF;
    const hits = d <= reach * reach && this.clearShot(e, t, w);
    // SIM_VERSION 93: a target of its own choosing that got away, or is in smoke, is left for one it can hit now.
    if (this.big && e.autoTarget && (!hits || this.inSmoke(t)) && (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS === 0) {
      const other = this.acquireTarget(e, def, true);
      if (other && other !== t) {
        this.clearPath(e);
        this.aimAt(e, other);
        this.tickAttack(e, def);
        return;
      }
    }
    // Holding position (STOP): an auto target that moved out of weapon range is let go, never chased.
    if (e.holdPosition && e.autoTarget) {
      if (!hits) {
        drop();
        return;
      }
    }
    // The leash is lifted while answering an attacker (retaliate): it may be shooting from beyond sight.
    if (e.autoTarget && this.st.tick >= e.retaliateUntil) {
      const leash = (Math.max(def.sightTiles, tiles) + 2) * S;
      if (d > leash * leash) {
        drop();
        return;
      }
      // SIM_VERSION 70: the home leash. A target retreating at the chaser's speed stayed inside the
      // leash above forever, and an idle defender followed it across the map into the enemy base.
      // SIM_VERSION 71: not while the target is in weapon range (it fires instead of turning away).
      if (e.guardTile !== -1 && !hits) {
        const home = (def.sightTiles + GUARD_LEASH_EXTRA_TILES) * S;
        if (this.guardDistSq(e) > home * home) {
          drop();
          return;
        }
      }
    }
    if (hits) {
      if (e.standTile === -1) {
        if (e.path.length) this.clearPath(e);
        if (!e.holdPosition && (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS === 0) this.makeRoom(e, t, w);
      }
      if (e.standTile !== -1) {
        // Stepping aside, still firing.
        if (this.moveAlongPath(e, def.speed)) this.clearPath(e);
      } else {
        const c = this.centerOf(t);
        const hull = e.heading;
        this.face(e, c.x - e.x, c.y - e.y);
        // SIM_VERSION 79: the gun is on it at once, a vehicle's hull (the sides a driver aims for) follows slowly.
        if (def.category === 'vehicle') e.heading = turnHeading(hull, e.heading, Math.max(1, def.speed >> HULL_TURN_SHIFT));
        if (this.big && def.category === 'vehicle') this.standOff(e, def, t, d, reach);
      }
      if (e.cooldown === 0) this.fire(e, t, w);
      return;
    }
    // Chase.
    const W = this.st.width;
    const exhausted = e.pathIndex >= e.path.length;
    const slot = (this.st.tick + e.id) % CHASE_REPATH_TICKS === 0;
    const tTile = this.chaseTile(e, t, w, slot);
    const sameGoal = tTile === e.pathGoal;
    if (exhausted && sameGoal) {
      // Walked to the end of a path to the target's tile and still out of range: the target is
      // unreachable (findPath returned a partial path). An auto-acquired target is dropped; an
      // ordered one keeps the order but re-paths only on the chase interval, not every tick.
      // SIM_VERSION 61: an ordered target it can never reach a firing spot on (a ship that sailed far
      // offshore) is let go too (SIM_VERSION 62: a firing spot, not the target's own tile).
      if (e.autoTarget || !this.canReachFiringSpot(e, t, reachTo(w, t))) {
        drop();
        return;
      }
      if (slot && this.takePathSearch(e)) this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
    } else if (exhausted) {
      // SIM_VERSION 51: searches share this tick's budget; without one the unit waits a tick.
      if (!this.takePathSearch(e)) return;
      this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
    } else if (
      !sameGoal &&
      // SIM_VERSION 51: each unit refreshes on its own slot (a group no longer re-paths in one tick),
      // only once the target is 2+ tiles from the path's goal, with a capped search.
      slot &&
      Math.max(Math.abs((tTile % W) - (e.pathGoal % W)), Math.abs(Math.floor(tTile / W) - Math.floor(e.pathGoal / W))) >= 2 &&
      this.takePathSearch(e)
    ) {
      this.refreshChasePath(e, tTile);
    }
    this.moveAlongPath(e, def.speed);
  }

  /** SIM_VERSION 93: a vehicle backs away from an armed enemy who came too close, its front to him (BIG_FIGHTS.standOffPct). */
  private standOff(e: Entity, def: ResolvedUnit, t: Entity, dSq: number, reach: number): void {
    if (e.holdPosition || e.layer === 'air' || t.kind !== 'unit' || !this.threatens(t, e)) return;
    const least = Math.floor((reach * BIG_FIGHTS.standOffPct) / 100);
    if (dSq >= least * least || sideHit(e.heading, e.x - t.x, e.y - t.y) !== 'front') return;
    const pose = stepDrive(this.st, e, { x: e.x, y: e.y, heading: e.heading, fracX: 0, fracY: 0 }, def.speed, null, -1);
    e.x = pose.x;
    e.y = pose.y;
  }

  /**
   * SIM_VERSION 82: an attacker that stopped to fire inside another unit takes the nearest free tile it can
   * still hit `t` from (within STAND_SEARCH_TILES): a dozen tanks sent at one building stood in one spot. Of
   * two attackers the later id gives way; a unit that would not move by itself never does.
   */
  private makeRoom(e: Entity, t: Entity, w: Weapon): void {
    const W = this.st.width;
    const H = this.st.height;
    const near: { x: number; y: number; gap: number }[] = [];
    const search = this.big ? BIG_FIGHTS.standSearchTiles : STAND_SEARCH_TILES;
    const span = (search + 2) * S;
    let crowded = false;
    for (const o of this.st.entities) {
      if (o === e || o.kind !== 'unit' || o.hp <= 0 || o.transportId !== null || o.layer !== e.layer) continue;
      if (Math.abs(o.x - e.x) > span || Math.abs(o.y - e.y) > span) continue;
      const claims = o.standTile !== -1;
      if (!claims && (o.path.length > 0 || o.needsPath || (o.drive && o.drive.throttle !== 0))) continue;
      const x = claims ? (o.standTile % W) * S + HALF : o.x;
      const y = claims ? Math.floor(o.standTile / W) * S + HALF : o.y;
      const room = Math.floor((STAND_ROOM[e.category!] + STAND_ROOM[o.category!]) / 2);
      const gap = this.big ? applyPct(room, BIG_FIGHTS.standRoomPct) : room;
      near.push({ x, y, gap });
      const yields = !claims && o.order === 'attack' && !o.holdPosition && o.id > e.id;
      if (!yields && (x - e.x) ** 2 + (y - e.y) ** 2 < gap * gap) crowded = true;
    }
    if (!crowded) return;
    const reach = reachTo(w, t) * S + HALF;
    const pass = this.passFor(e);
    const comp = e.naval ? this.waterComp : this.groundComp;
    const start = this.tileOf(e);
    const cx = start % W;
    const cy = Math.floor(start / W);
    let best = -1;
    let bestD = 0;
    for (let y = Math.max(0, cy - search); y <= Math.min(H - 1, cy + search); y++) {
      for (let x = Math.max(0, cx - search); x <= Math.min(W - 1, cx + search); x++) {
        const i = y * W + x;
        if (e.layer !== 'air' && (!pass(i) || comp[i] !== comp[start])) continue;
        const px = x * S + HALF;
        const py = y * S + HALF;
        const d = (px - e.x) ** 2 + (py - e.y) ** 2;
        if (best !== -1 && d >= bestD) continue;
        const p = this.closestPoint(t, px, py);
        if ((p.x - px) ** 2 + (p.y - py) ** 2 > reach * reach || !this.clearShot(e, t, w, px, py)) continue;
        if (near.some((o) => (o.x - px) ** 2 + (o.y - py) ** 2 < o.gap * o.gap)) continue;
        best = i;
        bestD = d;
      }
    }
    if (best === -1 || !this.takePathSearch(e)) return;
    this.setPath(e, { x: best % W, y: Math.floor(best / W) });
    // Behind a wall it is no step aside.
    if (e.path.length === 0 || e.path.length > 2 * search) this.clearPath(e);
    else e.standTile = best;
  }

  // -------------------------------------------------------------------------
  // Base defences (backlog F1)
  // -------------------------------------------------------------------------

  /**
   * Every completed, live defence (a structure whose def has a weapon) of a nation still in the
   * match keeps a target and fires on it: the current target while it stays hostile, hittable and in
   * range, else (on its AUTO_ACQUIRE slot) the nearest hostile unit in range (armed units first, SIM_VERSION 39), ties to the lowest id
   * (entities are in id order). Only units are targeted, never structures. Range is measured from
   * the footprint point nearest the target to the target's centre (as units measure range to a
   * structure), in integer subtiles. Low power: the cooldown runs
   * at half speed (canProgress), like construction and production. Before F1 no structure had a
   * weapon, so this changes nothing in a match without defences.
   */
  private updateDefences(): void {
    const list = this.st.entities;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const e = list[i];
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete) continue;
      const p = this.playersById.get(e.ownerId);
      if (!p || p.defeated) continue;
      const w = hasOwn(p.techTree.structures, e.typeId) ? p.techTree.structures[e.typeId].weapon : undefined;
      if (!w) continue;
      if (e.cooldown > 0 && this.canProgress(p)) e.cooldown--;
      const c = this.centerOf(e);
      // Measured from the defence's footprint point nearest the target, exactly like a unit's range
      // to a structure (distSq), so an equal-range unit can never outrange a defence.
      const reachSq = (t: Entity): number => {
        const p = this.closestPoint(e, t.x, t.y);
        const dx = t.x - p.x;
        const dy = t.y - p.y;
        return dx * dx + dy * dy;
      };
      const farthest = (farthestReach(w) * S + HALF) ** 2;
      const inRange = (t: Entity): boolean => {
        const d = reachSq(t);
        return d <= farthest && d <= (reachTo(w, t) * S + HALF) ** 2;
      };
      const sees = (t: Entity): boolean => {
        const p = this.closestPoint(e, t.x, t.y);
        return this.clearShot(e, t, w, p.x, p.y, e.id);
      };
      const valid = (t: Entity | undefined): t is Entity =>
        !!t && t.kind === 'unit' && t.hp > 0 && t.transportId === null && this.isHostile(e.ownerId, t.ownerId) && mayHit(w, t) && inRange(t) && sees(t);
      let t = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
      const slot = (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS === 0;
      // SIM_VERSION 39: armed units in range come before unarmed ones (a harvester driving past no
      // longer shields the tanks shelling the defence). An unarmed target is re-checked on its slot.
      const retarget = valid(t) && slot && !this.threatens(t, e);
      if (!valid(t) || retarget) {
        // Lost its target (killed, left range): pick the next one at once, else scan on its slot.
        const hadTarget = e.targetId !== null;
        const keep = retarget ? t : undefined;
        t = undefined;
        e.targetId = null;
        e.autoTarget = false;
        if (hadTarget || slot) {
          let bestD = 0;
          let bestArmed = false;
          for (let k = 0; k < list.length; k++) {
            const o = list[k];
            if (!valid(o)) continue;
            const d = reachSq(o);
            const armed = this.threatens(o, e);
            if (!t || (armed && !bestArmed) || (armed === bestArmed && d < bestD)) {
              t = o;
              bestD = d;
              bestArmed = armed;
            }
          }
          // No armed unit in range: stay on the unarmed target it already had.
          if (keep && !bestArmed) t = keep;
          if (t) {
            e.targetId = t.id;
            e.autoTarget = true;
          }
        }
      }
      if (!t) continue;
      this.face(e, t.x - c.x, t.y - c.y);
      if (e.cooldown === 0) this.fire(e, t, w);
    }
  }

  /** `onlySeen` (a driven unit): the splash too spares what the shooter's nation does not see. */
  private fire(e: Entity, t: Entity, w: Weapon, onlySeen = false): void {
    if (w.sends) {
      this.launchDrones(e, t, w, w.sends);
      return;
    }
    if (this.big && t.drive && t.layer === 'ground' && arcs(w)) {
      this.lobShell(e, t, w, onlySeen);
      return;
    }
    const dmg = applyPct(this.startShot(e, w, t.id, null), this.longShotPct(w, this.distSq(e, t), t));
    this.revealShooter(e, t);
    const direct = applyPct(this.warheadDamage(dmg, w, t), this.getUnitDef(e)?.hunts?.[t.typeId] ?? 100);
    const duel = !e.drive && t.drive && e.category === 'infantry' && t.category === 'infantry';
    const side = e.drive || (this.big && !arcs(w)) ? this.facingDamagePct(e, t, w) : 100;
    const stopped = this.damage(t, e.drive ? applyPct(applyPct(direct, this.handPct(e, w, t)), side) : duel ? applyPct(direct, DRIVEN_BONUS.duelTakenPct) : applyPct(direct, side), e, e.ownerId, false, incomingOf(w, this.classOf(t)));
    if (stopped) e.lastShotStopped = true;
    if (stopped || w.splashTiles <= 0) return;
    const c = this.centerOf(t);
    const layer = t.layer;
    for (const o of this.st.entities) {
      if (o !== t && this.inSplash(e, o, w, c.x, c.y, layer) && (!onlySeen || this.seenBy(e.ownerId, o))) this.damage(o, this.warheadDamage(dmg, w, o), e);
    }
  }

  // -------------------------------------------------------------------------
  // FPV drones (MatchConfig.drones, ./drones)
  // -------------------------------------------------------------------------

  /**
   * An ordered team between two launches: null = go on (walk into reach, or launch when loaded), 'stay' = wait where it is,
   * 'over' = it has waited long enough. It never walks after a unit nobody sees: where that went is not for it to know.
   */
  private waitToLaunch(e: Entity, t: Entity, w: Weapon, sends: Launch): 'stay' | 'over' | null {
    const order = (e.launches ??= { targetId: t.id, sent: 0, waitingSince: -1 });
    const reach = reachTo(w, t) * S + HALF;
    const inReach = this.distSq(e, t) <= reach * reach;
    const sees = this.seenBy(e.ownerId, t);
    const owner = this.playersById.get(e.ownerId)!;
    const stuck = inReach ? !sees || this.funds(owner, unitDuty(this.getUnitDef(e)!)) < sends.cost : !sees && t.kind === 'unit';
    if (!stuck) {
      order.waitingSince = -1;
      return null;
    }
    if (order.waitingSince < 0) order.waitingSince = this.st.tick;
    if (inReach) this.clearPath(e);
    return this.st.tick - order.waitingSince >= DRONE_RULES.waitTicks ? 'over' : 'stay';
  }

  /** One launch at t, if its nation sees t, can pay and has room in the air. By hand, the controls go with the first drone. */
  private launchDrones(e: Entity, t: Entity, w: Weapon, sends: Launch): void {
    const drones = this.drones;
    const owner = this.playersById.get(e.ownerId);
    const duty = unitDuty(this.getUnitDef(e)!);
    const def = owner?.techTree.units[sends.unit];
    if (!drones || !owner || !def?.flight || drones.ofTeam(e.id) || drones.aloft(owner.id) + sends.count > sends.aloft) return;
    if (!this.seenBy(owner.id, t) || this.funds(owner, duty) < sends.cost) return;
    this.charge(owner, duty, sends.cost);
    this.startShot(e, w, t.id, null);
    // A radio gives its place away.
    if (def.flight.linkTicks !== null) this.revealShooter(e, t);
    const { drive } = e;
    for (let k = 0; k < sends.count; k++) {
      const d = this.addEntity(this.freshUnit(owner, def, e.x, e.y));
      drones.launch(d, e, t, def.flight, k);
      if (k > 0 || !drive) continue;
      d.flight!.backTo = drive.seatIndex;
      d.drive = { ...drive, throttle: 0, aim: null, heardTick: this.st.tick, stillTicks: 0 };
      e.drive = null;
    }
    if (!e.launches || e.order !== 'attack') return;
    e.launches.sent++;
    if (e.launches.sent >= sends.most) this.endOrder(e);
  }

  /** The nation loses no unit when it goes off; its team gets the kill, and nobody can shoot back at where it came from. */
  private strikeWithDrone(d: Entity, t: Entity, side: HitSide): boolean {
    const def = this.getUnitDef(d)!;
    const w = def.weapon!;
    const plated = this.big && t.kind === 'unit' && t.layer === 'ground' && !t.naval && this.getUnitDef(t)?.armorClass !== 'none';
    const plate = !plated ? 100 : side === 'rear' ? BIG_FIGHTS.rearDamagePct : side === 'flank' ? BIG_FIGHTS.flankDamagePct : BIG_FIGHTS.frontDamagePct;
    const hit = applyPct(this.warheadDamage(w.damage, w, t), def.hunts?.[t.typeId] ?? 100);
    d.lastFireTick = this.st.tick;
    d.lastFireTargetId = t.id;
    const stopped = this.damage(t, applyPct(hit, plate), null, d.ownerId, false, 'drone');
    if (stopped) d.lastShotStopped = true;
    const team = this.byId.get(d.flight!.teamId);
    if (t.hp <= 0 && team && team.hp > 0) this.creditKill(team);
    return stopped;
  }

  /** isDriven for a drone, which has no brake: a pilot who has been silent for long has let go. */
  private isFlown(d: Entity): boolean {
    if (d.drive && this.st.tick - d.drive.heardTick >= DRIVE_ABANDON_TICKS) this.releaseUnit(d);
    return this.isDriven(d);
  }

  private giveBack(team: Entity, seatIndex: number): void {
    const seat = this.st.seats[seatIndex];
    const nation = this.st.players[seat.nationIndex];
    if (seat.active && nation.id === team.ownerId && !nation.defeated) this.takeControls(nation, team.id, seat.roles, seatIndex);
  }

  /** The nation of its target sees a drone that is about to arrive, and the ground just under it. */
  private lightDrone(d: Entity, tileX: number, tileY: number): void {
    const target = d.targetId === null ? undefined : this.byId.get(d.targetId);
    if (!target) return;
    this.light(this.st.players.filter((p) => this.sharesVision(target.ownerId, p.id)).map((p) => this.visibility.get(p.id)!), tileX, tileY, 1);
  }

  /** UnitDefinition.mostOwned: how many more of these p may order; those alive and those ordered count. */
  private ownable(p: PlayerState, unit: ResolvedUnit): number {
    const limit = this.unitLimit(p.id, unit.id);
    return limit ? Math.max(0, limit.most - limit.have) : MAX_PRODUCTION_QUEUE;
  }

  /** How many of this type the nation has or has ordered, and how many it may have now; null = as many as it likes. */
  unitLimit(playerId: PlayerId, unitTypeId: UnitTypeId): { have: number; most: number } | null {
    const p = this.playersById.get(playerId);
    const limit = p && hasOwn(p.techTree.units, unitTypeId) ? p.techTree.units[unitTypeId].mostOwned : undefined;
    if (!p || !limit) return null;
    let have = 0;
    for (const e of this.st.entities) {
      if (e.ownerId !== p.id || e.hp <= 0) continue;
      if (e.kind === 'unit') have += e.typeId === unitTypeId ? 1 : 0;
      else for (const id of e.productionQueue) if (id === unitTypeId) have++;
    }
    return { have, most: limit.with && this.hasCompletedStructure(p, limit.with.structure) ? limit.with.most : limit.most };
  }

  private mostOwnedReason(p: PlayerState, unit: ResolvedUnit): string {
    const { most } = this.unitLimit(p.id, unit.id)!;
    const more = unit.mostOwned!.with;
    return more && most < more.most ? `${most} at most without ${this.structureName(p, more.structure)}` : `${most} at most`;
  }

  /**
   * The jammers this nation knows of: units it sees, buildings it has seen (in a crisis: those it has a contact of). One out of sight
   * counts as working: what has become of it, or that it is gone, is not known. A drone is jammed up to half a tile further out than `tiles`, as every weapon reaches.
   */
  knownJammers(nationId: PlayerId): Circle[] {
    const { drones } = this;
    if (!drones) return [];
    const out: Circle[] = [];
    for (const e of this.st.entities) {
      if (e.hp <= 0 || !e.complete || e.transportId !== null || e.ownerId === NEUTRAL_OWNER_ID || !this.isHostile(nationId, e.ownerId)) continue;
      const circle = drones.circleOf(e);
      if (circle && this.canSee(nationId, e)) out.push(circle);
    }
    if (this.theatre) return [...out, ...this.contactJammers(nationId, this.theatre)];
    for (const { place, owner, circle } of this.jamSites.get(nationId)?.values() ?? []) if (this.isHostile(nationId, owner) && !this.seenBy(nationId, place)) out.push(circle);
    return out;
  }

  /** In a crisis, those out of sight: from the contact alone, so that nothing changes when the battery behind it does. */
  private contactJammers(nationId: PlayerId, theatre: Theatre): Circle[] {
    const side = this.st.players.findIndex((p) => p.id === nationId);
    if (side < 0) return [];
    const enemy = this.st.players[otherSide(side as SideIndex)];
    return theatre.s.sides[side as SideIndex].contacts.flatMap(({ id, typeId, x, y }) => {
      const def = enemy.techTree.structures[typeId];
      const live = this.byId.get(id);
      if (def?.jamsTiles === undefined || (live && this.canSee(nationId, live))) return [];
      const { w, h } = def.footprint; // the contact is the tile of its middle
      return [{ x: x * S + (w % 2) * HALF, y: y * S + (h % 2) * HALF, tiles: def.jamsTiles }];
    });
  }

  private rememberJammers(nationId: PlayerId, drones: Drones): void {
    let known = this.jamSites.get(nationId);
    if (!known) this.jamSites.set(nationId, (known = new Map()));
    for (const [id, { place }] of known) if (this.seenBy(nationId, place)) known.delete(id);
    for (const e of this.st.entities) {
      const circle = e.kind === 'structure' && e.hp > 0 && e.ownerId !== NEUTRAL_OWNER_ID && this.isHostile(nationId, e.ownerId) ? drones.circleOf(e) : null;
      if (circle && this.seenBy(nationId, e)) known.set(e.id, { place: e, owner: e.ownerId, circle });
    }
  }

  /**
   * How a drone of this team would fare against this target, from what the team's nation knows (./drones, forecast): nothing else may go
   * into it, or the cursor would give hidden jammers away. Null = no such team, or no target its nation sees.
   */
  droneForecast(teamId: EntityId, targetId: EntityId): Forecast | null {
    const team = this.byId.get(teamId);
    const t = this.byId.get(targetId);
    const w = team && this.getUnitDef(team)?.weapon;
    const drone = w?.sends && this.playersById.get(team!.ownerId)?.techTree.units[w.sends.unit];
    if (!team || !t || !w || !drone || !drone.flight || t.hp <= 0 || t.transportId !== null) return null;
    if (!mayHit(w, t) || !this.isHostile(team.ownerId, t.ownerId) || this.isTechStructure(t) || !this.canSee(team.ownerId, t)) return null;
    return forecast(this.st, team, t, w, { speed: drone.speed, flight: drone.flight }, this.knownJammers(team.ownerId));
  }

  /** SIM_VERSION 93: a heavy shell at a driven unit takes its time. SIM_VERSION 95: it is aimed ahead on the unit's course. */
  private lobShell(e: Entity, t: Entity, w: Weapon, onlySeen: boolean): void {
    const lead = BIG_FIGHTS.shellTicks * BIG_FIGHTS.shellLeadPct;
    const at = {
      x: clampInt(t.x + Math.trunc(((t.x - t.prevX) * lead) / 100), 0, this.st.width * S - 1),
      y: clampInt(t.y + Math.trunc(((t.y - t.prevY) * lead) / 100), 0, this.st.height * S - 1),
    };
    const damage = applyPct(this.startShot(e, w, null, at), this.longShotPct(w, this.distSq(e, t), t));
    this.revealShooter(e, t);
    this.launch(e, w, at, t, damage, onlySeen);
  }

  private launch(e: Entity, w: Weapon, { x, y }: { x: number; y: number }, t: Entity, damage: number, onlySeen: boolean): void {
    const { tick } = this.st;
    this.st.incoming.push({ x, y, radiusTiles: Math.max(1, w.splashTiles), firedTick: tick, landTick: tick + BIG_FIGHTS.shellTicks, ownerId: e.ownerId, sourceId: e.id, targetId: t.id, damage, warhead: w.warhead, ...(w.vs && { vs: w.vs }), onlySeen });
  }

  private landShells(): void {
    const { st } = this;
    if (!st.incoming.length || st.incoming[0].landTick > st.tick) return;
    for (const s of st.incoming) {
      if (s.landTick > st.tick) continue;
      const r = s.radiusTiles * S;
      for (const o of st.entities) {
        if (o.hp <= 0 || o.layer !== 'ground' || o.transportId !== null || !this.isHostile(s.ownerId, o.ownerId) || (s.onlySeen && !this.seenBy(s.ownerId, o))) continue;
        const p = this.closestPoint(o, s.x, s.y);
        if ((p.x - s.x) ** 2 + (p.y - s.y) ** 2 <= r * r) this.damage(o, this.warheadDamage(s.damage, s, o), this.byId.get(s.sourceId) ?? null, s.ownerId);
      }
    }
    st.incoming = st.incoming.filter((s) => s.landTick > st.tick);
  }

  /** What is left of a shot over this distance, percent: only a player's own long shots lose any of it. */
  private longShotPct(w: Weapon, dSq: number, t: Entity | null): number {
    return w.full ? aimedPct(w, isqrt(dSq), t) : 100;
  }

  /**
   * What a driver's own aim adds to a direct hit (SIM_VERSION 82), percent of the damage its warhead does: a
   * soldier or a truck in the sights falls in a few good shots, an armed equal is as hard to beat as before.
   */
  private handPct(e: Entity, w: Weapon, t: Entity): number {
    if (t.kind !== 'unit') return 100;
    const def = this.getUnitDef(t);
    if (def && !def.weapon) return Math.floor((DRIVEN_BONUS.unarmedDamagePct * 100) / Math.max(1, vsPct(w, def.armorClass)));
    if (t.category !== 'infantry') return 100;
    return e.category === 'infantry' ? DRIVEN_BONUS.duelDamagePct : DRIVEN_BONUS.soldierDamagePct;
  }

  /** A driver who gets round a vehicle hits it harder: percent by the side of t that e's shot meets. */
  private facingDamagePct(e: Entity, t: Entity, w: Weapon): number {
    if (w.topAttack || t.kind !== 'unit' || t.layer !== 'ground' || t.naval || (this.getUnitDef(t)?.armorClass ?? 'none') === 'none') return 100;
    const side = sideHit(t.heading, t.x - e.x, t.y - e.y);
    const hand = side === 'rear' ? DRIVEN_BONUS.rearDamagePct : side === 'flank' ? DRIVEN_BONUS.flankDamagePct : 100;
    if (!this.big) return hand;
    const plate = side === 'rear' ? BIG_FIGHTS.rearDamagePct : side === 'flank' ? BIG_FIGHTS.flankDamagePct : BIG_FIGHTS.frontDamagePct;
    return e.drive && hand > 100 ? hand : plate;
  }

  /**
   * A driven unit's shot at a ground point: only splash weapons do damage there, to the hostiles its
   * nation sees. Who is hit from beyond its sight sees the shooter, as with an aimed shot.
   */
  private fireAtGround(e: Entity, w: Weapon, x: number, y: number): void {
    const dmg = applyPct(this.startShot(e, w, null, { x, y }), this.longShotPct(w, (x - e.x) ** 2 + (y - e.y) ** 2, null));
    if (w.splashTiles <= 0 || !w.targets.includes('ground')) return;
    // SIM_VERSION 95: aimed at the ground beside a driver, a heavy shell is as slow as one aimed at him.
    const driven = this.big && arcs(w) ? this.st.entities.find((o) => o.drive && this.inSplash(e, o, { ...w, splashTiles: Math.max(1, w.splashTiles) }, x, y, 'ground')) : undefined;
    if (driven) {
      this.revealShooter(e, driven);
      this.launch(e, w, { x, y }, driven, dmg, true);
      return;
    }
    for (const o of this.st.entities) {
      if (!this.inSplash(e, o, w, x, y, 'ground') || this.isTechStructure(o) || !this.seenBy(e.ownerId, o)) continue;
      this.revealShooter(e, o);
      this.damage(o, this.warheadDamage(dmg, w, o), e);
    }
  }

  private inSplash(e: Entity, o: Entity, w: Weapon, x: number, y: number, layer: Entity['layer']): boolean {
    if (o.hp <= 0 || !this.isHostile(e.ownerId, o.ownerId) || o.layer !== layer || o.transportId !== null) return false;
    const p = this.closestPoint(o, x, y);
    const dx = p.x - x;
    const dy = p.y - y;
    const r = w.splashTiles * S;
    return dx * dx + dy * dy <= r * r;
  }

  /** Starts the cooldown and records the shot; returns its damage at the shooter's rank. */
  private startShot(e: Entity, w: Weapon, targetId: EntityId | null, aim: Entity['lastFireAim']): number {
    const rank = VETERANCY_RANKS[e.rank] ?? VETERANCY_RANKS[0];
    const steady = e.drive && e.drive.stillTicks >= DRIVEN_BONUS.steadyTicks;
    const dmg = applyPct(applyPct(w.damage, rank.damagePct), steady ? DRIVEN_BONUS.steadyDamagePct : 100);
    e.cooldown = Math.max(1, applyPct(w.cooldownTicks, rank.cooldownPct));
    e.lastFireTick = this.st.tick;
    if (this.theatre && this.getUnitDef(e)?.stealth) e.exposedUntil = this.st.tick + EXPOSED_TICKS;
    e.lastFireTargetId = targetId;
    e.lastFireAim = aim;
    if (e.lastShotStopped) e.lastShotStopped = false;
    return dmg;
  }

  /**
   * Muzzle flash (SIM_VERSION 24): a shot from beyond the target's own sight briefly reveals the shooter
   * to the target's side (a 3x3 reveal zone for MUZZLE_REVEAL_TICKS, refreshed while it keeps firing from
   * the same tile), so a base shelled out of the fog can see, and answer, what is hitting it.
   */
  private revealShooter(e: Entity, t: Entity): void {
    if (t.ownerId === e.ownerId || !this.playersById.has(t.ownerId)) return;
    const sight = t.sightTiles * S + (t.kind === 'structure' ? (Math.max(t.tileW, t.tileH) * S) >> 1 : 0) + HALF;
    if (this.distSq(e, t) <= sight * sight) return;
    const x = Math.floor(e.x / S);
    const y = Math.floor(e.y / S);
    const until = this.st.tick + MUZZLE_REVEAL_TICKS;
    for (const z of this.zones) {
      if (z.kind === 'reveal' && z.powerId === MUZZLE_REVEAL_ID && z.ownerId === t.ownerId && z.x === x && z.y === y) {
        z.untilTick = until;
        return;
      }
    }
    this.zones.push({ kind: 'reveal', ownerId: t.ownerId, x, y, radiusTiles: 1, damagePerTick: 0, untilTick: until, powerId: MUZZLE_REVEAL_ID });
  }

  private classOf(t: Entity): DamageClass {
    return t.kind === 'structure' ? (this.getStructureDef(t)?.armorClass ?? 'structure') : (this.getUnitDef(t)?.armorClass ?? 'none');
  }

  /** A shot's damage against t scaled for t's class (config vsPct; integer percent). */
  private warheadDamage(dmg: number, w: Pick<Weapon, 'warhead' | 'vs'>, t: Entity): number {
    const hit = applyPct(dmg, vsPct(w, this.classOf(t)));
    // SIM_VERSION 79: a driver behind smoke, or whose flares draw the rockets off.
    const guard = activeAbility(t, this.st.tick);
    return guard && (!guard.against || guard.against.includes(w.warhead)) ? applyPct(hit, guard.damageTakenPct) : hit;
  }

  /**
   * Apply armor-reduced damage; `source` (a firing unit) is credited with the kill if this one finishes t.
   * `ignoreArmor` (superweapons, SIM_VERSION 57) applies dmg in full. `incoming`: what was aimed at t itself, where its active
   * protection can stop that. True = stopped: no damage, but an attack like any other, which is answered and sounds the alarm.
   */
  private damage(t: Entity, dmg: number, source: Entity | null = null, byPlayer: PlayerId | null = source?.ownerId ?? null, ignoreArmor = false, incoming: Incoming | null = null): boolean {
    if (dmg <= 0 || this.isTechStructure(t)) return false; // tech buildings can only change hands, never fall
    // Defence in depth: another nation's damage never lands on a non-hostile (allied) target.
    if (byPlayer !== null && byPlayer !== t.ownerId && !this.isHostile(byPlayer, t.ownerId)) return false;
    if (t.flight) {
      this.drones!.hurt(t, applyPct(dmg, 100 - t.armor), source?.id);
      return false;
    }
    const wasAlive = t.hp > 0;
    const force = this.final && source && t.kind === 'structure' ? applyPct(dmg, siegePct(this.st.tick)) : dmg;
    const through = ignoreArmor ? force : applyPct(force, 100 - t.armor);
    const stopped = t.kind === 'unit' && meetHit(t, this.getUnitDef(t)?.guards, incoming, this.st.tick);
    if (!stopped) t.hp -= Math.max(1, t.drive ? applyPct(applyPct(through, DRIVEN_BONUS.damageTakenPct), source?.kind === 'unit' && !source.drive ? rangedPct(t.drive) : 100) : through);
    t.lastHitTick = this.st.tick;
    if (wasAlive && t.hp > 0) {
      // Still standing: an idle unit (and its idle neighbours) answers a hostile unit's fire.
      // Neighbours also answer when t cannot shoot back itself (a shelled harvester, MCV, engineer, or
      // an armed unit whose weapon cannot hit the attacker: a tank under a helicopter; SIM_VERSION 23).
      const answered = !!source && t.kind === 'unit' && this.retaliate(t, source);
      // A driven unit answers only when its driver does, so its neighbours do it.
      if (source && t.kind === 'unit' && (answered || t.drive || !!this.getUnitDef(t)?.weapon?.sends || !this.canEngage(t, source))) {
        const rr = RETALIATE_GROUP_TILES * S;
        for (const o of this.st.entities) {
          if (o === t || o.kind !== 'unit' || o.ownerId !== t.ownerId || o.hp <= 0) continue;
          const dx = o.x - t.x;
          const dy = o.y - t.y;
          if (dx * dx + dy * dy <= rr * rr) this.retaliate(o, source);
        }
      } else if (source && t.kind === 'structure' && this.playersById.has(t.ownerId)) {
        // SIM_VERSION 28: a shelled structure alerts its owner's idle units next to its footprint (a
        // gun shelling the base from beyond their sight went unanswered; retaliate filters the source).
        // SIM_VERSION 50: within BASE_ALERT_TILES, so an army parked elsewhere in the base answers too.
        const rr = BASE_ALERT_TILES * S;
        for (const o of this.st.entities) {
          if (o.kind !== 'unit' || o.ownerId !== t.ownerId || o.hp <= 0) continue;
          const p = this.closestPoint(t, o.x, o.y);
          const dx = o.x - p.x;
          const dy = o.y - p.y;
          if (dx * dx + dy * dy <= rr * rr) this.retaliate(o, source);
        }
      }
      return stopped;
    }
    if (!wasAlive) return stopped;
    // Destroyed this hit: match stats for both sides, veterancy for the firing unit.
    const owner = this.playersById.get(t.ownerId);
    if (owner) {
      if (t.kind === 'unit') owner.unitsLost++;
      else owner.structuresLost++;
    }
    this.theatre?.lost(t);
    const killer = byPlayer !== null && byPlayer !== t.ownerId ? this.playersById.get(byPlayer) : undefined;
    if (killer) {
      if (t.kind === 'unit') killer.unitsKilled++;
      else killer.structuresKilled++;
    }
    if (t.kind === 'unit' && t.ownerId === NEUTRAL_OWNER_ID) this.mapEvents?.truckLost(t, byPlayer, !!source?.drive);
    if (source && source.kind === 'unit' && source.hp > 0 && source.ownerId !== t.ownerId) this.creditKill(source);
    // SIM_VERSION 29: passengers go down with their transport, and each counts as a kill for the
    // killer (stats and veterancy). removeDead still sinks riders of transports removed otherwise.
    if (t.kind === 'unit') {
      for (const p of this.passengersOf(t.id)) {
        p.hp = 0;
        this.theatre?.lost(p);
        const pOwner = this.playersById.get(p.ownerId);
        if (pOwner) pOwner.unitsLost++;
        if (killer && byPlayer !== p.ownerId) killer.unitsKilled++;
        if (source && source.kind === 'unit' && source.hp > 0 && source.ownerId !== p.ownerId) this.creditKill(source);
      }
    }
    return false;
  }

  /**
   * Point unit u at the hostile unit `src` that shot it (or a neighbour), when u is idle or on an
   * auto-acquired target it cannot currently hit, and its weapon can engage src. Returns true when
   * u was given the retaliation order.
   */
  private retaliate(u: Entity, src: Entity): boolean {
    // Sources: hostile units, and armed defences (backlog F1; structures never fired before F1).
    if (u.hp <= 0 || u.transportId !== null || src.hp <= 0 || src.transportId !== null || u.drive) return false;
    if (src.kind !== 'unit' && !this.getStructureDef(src)?.weapon) return false;
    if (!this.isHostile(u.ownerId, src.ownerId)) return false;
    const def = this.getUnitDef(u);
    const w = def?.weapon;
    // A drone in the air keeps to what it was sent at.
    if (!def || !w || w.sends || def.flight) return false;
    if (u.order === 'attack') {
      // SIM_VERSION 57: already answering this attacker, and it fired again: refresh the window so
      // the leash does not drop the chase halfway to an attacker that outranges its sight.
      if (u.autoTarget && u.targetId === src.id) {
        if (!u.holdPosition) u.retaliateUntil = this.st.tick + RETALIATE_TICKS;
        return false;
      }
      const cur = u.targetId !== null ? this.byId.get(u.targetId) : undefined;
      if (!u.autoTarget) {
        // SIM_VERSION 64: an explicit ATTACK on a target that cannot shoot back (a building, a
        // harvester) answers an armed attacker first, then goes back to it (drop). An ordered target
        // that is itself armed keeps the focus fire.
        if (!cur || cur.hp <= 0 || this.threatens(cur, u) || !this.canEngage(u, src)) return false;
        if (u.holdPosition) {
          const r = reachTo(w, src) * S + HALF;
          if (this.distSq(u, src) > r * r) return false;
        }
        this.clearPath(u);
        u.resumeTargetId = cur.id;
        u.targetId = src.id;
        u.autoTarget = true;
        u.retaliateUntil = this.st.tick + RETALIATE_TICKS;
        return true;
      }
      if (cur && cur.hp > 0) {
        const r = reachTo(w, cur) * S + HALF;
        // Busy shooting something it can hit, and that can hit back. SIM_VERSION 39: an auto target
        // that is no threat (a power plant, a harvester) is dropped for the armed attacker.
        if (this.distSq(u, cur) <= r * r && this.threatens(cur, u)) return false;
      }
    } else if (u.order !== 'idle' && !(u.order === 'move' && u.attackMove)) {
      // SIM_VERSION 45: a unit on an attack-move leg answers too (an attacker that outranges its
      // acquire scan, such as artillery or a Missile Emplacement, was never fired back at). A plain
      // MOVE (force move) still walks on.
      return false;
    }
    if (!this.canEngage(u, src)) return false;
    // SIM_VERSION 93: enough of them go after a gun out of reach already.
    if (this.big && (this.aimers.get(src.id) ?? 0) >= BIG_FIGHTS.answerMost && this.distSq(u, src) > (reachTo(w, src) * S + HALF) ** 2) return false;
    // Holding position (STOP): answer fire only from where it stands.
    if (u.holdPosition) {
      const r = reachTo(w, src) * S + HALF;
      if (this.distSq(u, src) > r * r) return false;
    }
    // Remember the leg being walked; tickAttack's drop() resumes it (and queued waypoints).
    if (u.order === 'move') u.attackMoveGoal = u.moveTarget ? { x: u.moveTarget.x, y: u.moveTarget.y } : null;
    // SIM_VERSION 70: answering fire from where it stood: that is the post it comes back to.
    if (u.order === 'idle' && u.guardTile === -1) u.guardTile = this.tileOf(u);
    // SIM_VERSION 52: stop walking the leg (tickAttack then paths to the attacker at once). SIM_VERSION
    // 53: also the chase path of a dropped auto target, which it otherwise followed for up to
    // CHASE_REPATH_TICKS away from whoever shoots it.
    this.clearPath(u);
    // SIM_VERSION 93: with the attacker in reach, the whole squad does not have to answer the same gun.
    const near = this.big && this.distSq(u, src) <= (reachTo(w, src) * S + HALF) ** 2 ? this.acquireTarget(u, def, true) : null;
    this.aimAt(u, near ?? src);
    u.retaliateUntil = this.st.tick + RETALIATE_TICKS;
    return true;
  }

  /** Does t carry a weapon that can hit `by` (an armed unit or an armed defence)? */
  private threatens(t: Entity, by: Pick<Entity, 'layer' | 'flight'>): boolean {
    const w = t.kind === 'unit' ? this.getUnitDef(t)?.weapon : this.getStructureDef(t)?.weapon;
    return !!w && mayHit(w, by);
  }

  /** Count a kill and promote: max hp (and current hp by the same amount) follow the new rank. */
  private creditKill(u: Entity): void {
    u.kills++;
    const next = rankForKills(u.kills);
    if (next <= u.rank) return;
    u.rank = next;
    const def = this.getUnitDef(u);
    if (!def) return;
    const newMax = applyPct(def.hp, VETERANCY_RANKS[next].hpPct);
    if (newMax > u.maxHp) {
      u.hp += newMax - u.maxHp;
      u.maxHp = newMax;
    }
  }

  /** Ranked units with self-repair heal once per second. */
  private updateVeterancyHeal(): void {
    const hz = this.config.tickRateHz > 0 ? this.config.tickRateHz : 20;
    if (this.st.tick % hz !== 0) return;
    for (const e of this.st.entities) {
      if (e.kind !== 'unit' || e.rank === 0 || e.hp <= 0 || e.hp >= e.maxHp) continue;
      const pm = VETERANCY_RANKS[e.rank]?.healPermillePerSecond ?? 0;
      if (pm > 0) e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.floor((e.maxHp * pm) / 1000)));
    }
  }

  private centerOf(t: Entity): { x: number; y: number } {
    if (t.kind === 'structure') return { x: t.x + Math.floor((t.tileW * S) / 2), y: t.y + Math.floor((t.tileH * S) / 2) };
    return { x: t.x, y: t.y };
  }

  /** Closest point of t (structure footprint rect or unit centre) to (px, py). */
  private closestPoint(t: Entity, px: number, py: number): { x: number; y: number } {
    if (t.kind === 'structure') {
      return { x: clampInt(px, t.x, t.x + t.tileW * S - 1), y: clampInt(py, t.y, t.y + t.tileH * S - 1) };
    }
    return { x: t.x, y: t.y };
  }

  private distSq(e: Entity, t: Entity): number {
    return this.distSqFrom(e.x, e.y, t);
  }

  /** From (x, y) to the closestPoint of t, without an object for each of the thousands of calls a tick. */
  private distSqFrom(x: number, y: number, t: Entity): number {
    const structure = t.kind === 'structure';
    const dx = (structure ? clampInt(x, t.x, t.x + t.tileW * S - 1) : t.x) - x;
    const dy = (structure ? clampInt(y, t.y, t.y + t.tileH * S - 1) : t.y) - y;
    return dx * dx + dy * dy;
  }

  // --- harvesting -----------------------------------------------------------

  private tickHarvest(e: Entity, def: ResolvedUnit): void {
    const st = this.st;
    const W = st.width;
    const here = Math.floor(e.y / S) * W + Math.floor(e.x / S);
    switch (e.harvestState) {
      case 'seek': {
        const oreTile = this.findNearestOre(here, this.harvesterTiles(e));
        if (oreTile === -1) {
          if (e.cargo > 0) e.harvestState = 'return';
          else {
            e.harvestState = 'waiting';
            e.harvestTimer = HARVEST_RETRY_TICKS;
          }
          return;
        }
        this.setPath(e, { x: oreTile % W, y: Math.floor(oreTile / W) });
        e.harvestState = 'to_ore';
        return;
      }
      case 'to_ore': {
        if (!this.moveAlongPath(e, def.speed)) return;
        this.clearPath(e);
        const h2 = Math.floor(e.y / S) * W + Math.floor(e.x / S);
        if (st.tiles[h2] === Terrain.Ore && st.ore[h2] > 0) {
          e.harvestState = 'harvesting';
          e.harvestTimer = this.harvestInterval;
        } else {
          e.harvestState = 'seek';
        }
        return;
      }
      case 'harvesting': {
        if (st.tiles[here] !== Terrain.Ore || st.ore[here] === 0) {
          e.harvestState = e.cargo >= e.cargoCapacity ? 'return' : 'seek';
          return;
        }
        if (--e.harvestTimer > 0) return;
        e.harvestTimer = this.harvestInterval;
        const take = Math.min(HARVEST_AMOUNT, st.ore[here], e.cargoCapacity - e.cargo);
        st.ore[here] -= take;
        e.cargo += take;
        if (st.ore[here] === 0) st.tiles[here] = Terrain.Grass;
        if (e.cargo >= e.cargoCapacity) e.harvestState = 'return';
        return;
      }
      case 'return': {
        // Nearest refinery whose ring the harvester can reach; when A* cannot get to the nearest one
        // (walled off by buildings), the next one is tried before falling back to the nearest.
        const refs = this.refineriesByDistance(e);
        if (!refs.length) {
          e.harvestState = 'waiting';
          e.harvestTimer = HARVEST_RETRY_TICKS;
          return;
        }
        // refineriesByDistance left walkDistances from the harvester in bfsSeen / bfsDist: a refinery
        // with no ring tile reached by the BFS is skipped without an A* run (a walled-off refinery
        // made every retry flood the region with one doomed search per ring tile).
        let ref = refs.find((r) => this.ringWalkDistance(r) !== UNREACHED_WALK && this.setPathToRefinery(e, r));
        if (!ref) {
          ref = refs[0];
          this.setPathToRefinery(e, ref);
        }
        e.targetId = ref.id;
        e.harvestState = 'to_refinery';
        return;
      }
      case 'to_refinery': {
        const ref = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
        if (!ref || ref.hp <= 0 || !ref.complete) {
          e.harvestState = 'return';
          return;
        }
        if (!this.moveAlongPath(e, def.speed)) return;
        this.clearPath(e);
        if (this.adjacentToRect(here, ref) || this.adjacentToRect(Math.floor(e.y / S) * W + Math.floor(e.x / S), ref)) {
          e.harvestState = 'unloading';
          e.harvestTimer = UNLOAD_TICKS;
        } else {
          e.targetId = null;
          e.harvestState = 'waiting';
          e.harvestTimer = HARVEST_RETRY_TICKS;
        }
        return;
      }
      case 'unloading': {
        const ref = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
        if (!ref || ref.hp <= 0) {
          e.harvestState = 'return';
          return;
        }
        if (--e.harvestTimer > 0) return;
        const p = this.playersById.get(e.ownerId);
        if (p) {
          const credits = applyPct(e.cargo * CREDITS_PER_ORE, p.techTree.economy.harvestYieldPct);
          p.credits += credits;
          p.creditsHarvested += credits;
        }
        e.cargo = 0;
        e.targetId = null;
        // SIM_VERSION 69 (polish loop 61): a damaged harvester unloading within reach of a home-repair
        // depot stops there for service (a repair bay); unloading alone parked it for two repair steps
        // a trip, about 1% hp. It waits a repair step at a time while each step heals it (updateUnitRepairs).
        if (e.hp < e.maxHp && p && p.credits > 0 && this.inRepairDepotReach(e, this.st.entities)) {
          e.harvestState = 'waiting';
          e.harvestTimer = REPAIR_INTERVAL_TICKS;
          return;
        }
        e.harvestState = 'seek';
        return;
      }
      case 'waiting': {
        if (--e.harvestTimer > 0) return;
        // Being home-repaired (healed on the last step, still damaged): wait another step (SIM_VERSION 69).
        if (e.repairing && e.hp < e.maxHp) {
          e.harvestTimer = REPAIR_INTERVAL_TICKS;
          return;
        }
        e.harvestState = e.cargo >= e.cargoCapacity ? 'return' : 'seek';
        return;
      }
      default:
        e.harvestState = 'seek';
    }
  }

  /**
   * Path to a passable tile on the ring directly around the refinery footprint (so the
   * harvester ends adjacent and can unload). Candidates are tried nearest-first (squared
   * distance from the harvester, ties by ring scan order); the first one A* actually reaches
   * wins (tiles walkDistances did not reach are skipped: the caller runs it first). If none is
   * reachable, the nearest candidate's partial path is used.
   */
  private setPathToRefinery(e: Entity, ref: Entity): boolean {
    const st = this.st;
    const W = st.width;
    const rx = Math.floor(ref.x / S);
    const ry = Math.floor(ref.y / S);
    const ex = Math.floor(e.x / S);
    const ey = Math.floor(e.y / S);
    const here = ey * W + ex;
    const taken = this.harvesterTiles(e);
    const busy = (c: { x: number; y: number }) => (taken.has(c.y * W + c.x) ? 1 : 0);
    if (this.adjacentToRect(here, ref) && this.passable(here) && !taken.has(here)) {
      this.setPath(e, { x: ex, y: ey });
      return true;
    }
    const cands: { x: number; y: number; d: number; order: number }[] = [];
    let order = 0;
    for (let y = ry - 1; y <= ry + ref.tileH; y++) {
      if (y < 0 || y >= st.height) continue;
      for (let x = rx - 1; x <= rx + ref.tileW; x++) {
        if (x < 0 || x >= W) continue;
        if (y !== ry - 1 && y !== ry + ref.tileH && x !== rx - 1 && x !== rx + ref.tileW) continue;
        if (!this.passable(y * W + x)) continue;
        cands.push({ x, y, d: (x - ex) * (x - ex) + (y - ey) * (y - ey), order: order++ });
      }
    }
    if (!cands.length) {
      // Fully boxed in: head for the centre (findPath retargets to the nearest passable tile).
      const c = this.centerOf(ref);
      this.setPath(e, { x: Math.floor(c.x / S), y: Math.floor(c.y / S) });
      return false;
    }
    cands.sort((a, b) => busy(a) - busy(b) || a.d - b.d || a.order - b.order);
    const stamp = this.bfsStamp;
    for (const c of cands) {
      // BFS and A* share the 8-dir no-corner-cut rule and A* may expand the whole map, so a tile the
      // BFS did not reach is one A* cannot reach either: skip the search.
      if (this.bfsSeen[c.y * W + c.x] !== stamp) continue;
      this.setPath(e, c);
      const goal = c.y * W + c.x;
      if (e.path.length ? e.path[e.path.length - 1] === goal : here === goal) return true;
    }
    this.setPath(e, cands[0]);
    return false;
  }

  private adjacentToRect(tile: number, r: Entity): boolean {
    const W = this.st.width;
    const x = tile % W;
    const y = Math.floor(tile / W);
    const rx = Math.floor(r.x / S);
    const ry = Math.floor(r.y / S);
    const gx = Math.max(0, rx - x, x - (rx + r.tileW - 1));
    const gy = Math.max(0, ry - y, y - (ry + r.tileH - 1));
    return Math.max(gx, gy) <= 1;
  }

  /**
   * The owner's complete refineries, nearest first, leaving out those with no ring tile the harvester
   * could stand on: passable now (no structure) and in the harvester's static ground component
   * (cheap, like canWalkTo). SIM_VERSION 34: with two or more, "nearest" is walking distance (BFS
   * steps from the harvester to the refinery's nearest ring tile; unreached last), then squared centre
   * distance, then entity order. Straight-line distance alone sent harvesters across a river (one
   * component through a distant ford) to a refinery much further away on foot.
   */
  private refineriesByDistance(e: Entity): Entity[] {
    const p = this.playersById.get(e.ownerId);
    if (!p) return [];
    const found: { s: Entity; d: number }[] = [];
    for (const s of this.st.entities) {
      if (s.kind !== 'structure' || s.ownerId !== p.id || !s.complete || s.hp <= 0) continue;
      if (p.techTree.structures[s.typeId]?.role !== 'refinery') continue;
      if (!this.refineryRingReachable(e, s)) continue;
      const c = this.centerOf(s);
      found.push({ s, d: (c.x - e.x) * (c.x - e.x) + (c.y - e.y) * (c.y - e.y) });
    }
    if (!found.length) return [];
    // Always run: setPathToRefinery reads the BFS to skip ring tiles it cannot reach.
    this.walkDistances(Math.floor(e.y / S) * this.st.width + Math.floor(e.x / S));
    if (found.length < 2) return [found[0].s];
    const walk = found.map((f) => this.ringWalkDistance(f.s));
    const order = found.map((_, k) => k);
    // Ties keep entity (id) order: found is in entity order and k breaks the last tie.
    order.sort((a, b) => walk[a] - walk[b] || found[a].d - found[b].d || a - b);
    return order.map((k) => found[k].s);
  }

  /**
   * BFS (8-dir, no corner cutting, `pass` tiles, at most `most` steps) from `start` filling bfsSeen / bfsDist. Stops at the
   * first tile that is what `wanted` asks for and returns it (-1: none).
   */
  private walkDistances(start: number, pass = this.passable, most = 0x7fffffff, wanted?: (i: number) => boolean): number {
    const st = this.st;
    const W = st.width;
    const H = st.height;
    this.bfsStamp = (this.bfsStamp + 1) >>> 0;
    if (this.bfsStamp === 0) {
      this.bfsSeen.fill(0);
      this.bfsStamp = 1;
    }
    const stamp = this.bfsStamp;
    const q = this.bfsQueue;
    const dist = this.bfsDist;
    let head = 0;
    let tail = 0;
    q[tail++] = start;
    this.bfsSeen[start] = stamp;
    dist[start] = 0;
    while (head < tail) {
      const cur = q[head++];
      if (wanted?.(cur)) {
        this.bfsTail = tail;
        return cur;
      }
      if (dist[cur] >= most) break;
      const cx = cur % W;
      const cy = Math.floor(cur / W);
      for (let d = 0; d < 8; d++) {
        const dx = BFS_DX[d];
        const dy = BFS_DY[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.bfsSeen[ni] === stamp || !pass(ni)) continue;
        if (dx !== 0 && dy !== 0 && (!pass(cy * W + nx) || !pass(ny * W + cx))) continue;
        this.bfsSeen[ni] = stamp;
        dist[ni] = dist[cur] + 1;
        q[tail++] = ni;
      }
    }
    this.bfsTail = tail;
    return -1;
  }

  /** Fewest BFS steps (walkDistances) to a ring tile of `ref`; unreached: a large sentinel. */
  private ringWalkDistance(ref: Entity): number {
    const st = this.st;
    const W = st.width;
    const stamp = this.bfsStamp;
    const rx = Math.floor(ref.x / S);
    const ry = Math.floor(ref.y / S);
    let best = UNREACHED_WALK;
    for (let y = ry - 1; y <= ry + ref.tileH; y++) {
      if (y < 0 || y >= st.height) continue;
      for (let x = rx - 1; x <= rx + ref.tileW; x++) {
        if (x < 0 || x >= W) continue;
        if (y !== ry - 1 && y !== ry + ref.tileH && x !== rx - 1 && x !== rx + ref.tileW) continue;
        const i = y * W + x;
        if (this.bfsSeen[i] === stamp && this.bfsDist[i] < best) best = this.bfsDist[i];
      }
    }
    return best;
  }

  /** Some ring tile around `ref` is passable now and in e's ground component (unknown start: true). */
  private refineryRingReachable(e: Entity, ref: Entity): boolean {
    const st = this.st;
    const W = st.width;
    const sc = this.groundComp[Math.floor(e.y / S) * W + Math.floor(e.x / S)];
    const rx = Math.floor(ref.x / S);
    const ry = Math.floor(ref.y / S);
    for (let y = ry - 1; y <= ry + ref.tileH; y++) {
      if (y < 0 || y >= st.height) continue;
      for (let x = rx - 1; x <= rx + ref.tileW; x++) {
        if (x < 0 || x >= W) continue;
        if (y !== ry - 1 && y !== ry + ref.tileH && x !== rx - 1 && x !== rx + ref.tileW) continue;
        const i = y * W + x;
        if (!this.passable(i)) continue;
        if (sc === undefined || sc < 0 || this.groundComp[i] === sc) return true;
      }
    }
    return false;
  }

  /** SIM_VERSION 90 (MatchConfig.spacing): the tiles other harvesters dig or unload on, or are on their way to. */
  private harvesterTiles(e: Entity): ReadonlySet<number> {
    const taken = new Set<number>();
    if (!this.spacing) return taken;
    for (const o of this.st.entities) {
      if (o === e || o.kind !== 'unit' || o.hp <= 0 || o.order !== 'harvest' || o.transportId !== null) continue;
      if (o.harvestState === 'harvesting' || o.harvestState === 'unloading') taken.add(this.tileOf(o));
      else if ((o.harvestState === 'to_ore' || o.harvestState === 'to_refinery') && o.pathGoal !== -1) taken.add(o.pathGoal);
    }
    return taken;
  }

  /** BFS over passable tiles (8-dir, no corner cutting) for the nearest tile with ore, leaving out `taken`. */
  private findNearestOre(start: number, taken: ReadonlySet<number>): number {
    const st = this.st;
    const W = st.width;
    const H = st.height;
    const hasOre = (i: number) => st.tiles[i] === Terrain.Ore && st.ore[i] > 0 && !taken.has(i);
    if (hasOre(start)) return start;
    this.bfsStamp = (this.bfsStamp + 1) >>> 0;
    if (this.bfsStamp === 0) {
      this.bfsSeen.fill(0);
      this.bfsStamp = 1;
    }
    const stamp = this.bfsStamp;
    const q = this.bfsQueue;
    let head = 0;
    let tail = 0;
    q[tail++] = start;
    this.bfsSeen[start] = stamp;
    while (head < tail) {
      const cur = q[head++];
      const cx = cur % W;
      const cy = Math.floor(cur / W);
      for (let d = 0; d < 8; d++) {
        const dx = BFS_DX[d];
        const dy = BFS_DY[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (this.bfsSeen[ni] === stamp || !this.passable(ni)) continue;
        if (dx !== 0 && dy !== 0 && (!this.passable(cy * W + nx) || !this.passable(ny * W + cx))) continue;
        this.bfsSeen[ni] = stamp;
        if (hasOre(ni)) return ni;
        q[tail++] = ni;
      }
    }
    return -1;
  }

  // --- formation -----------------------------------------------------------

  /**
   * Like pathfinder.nearestPassable (ground), but among the passable tiles of the first non-empty
   * Chebyshev ring around `goal` it takes the one fewest BFS steps from `from` (unreached last), then
   * nearest the goal, then scan order (SIM_VERSION 35). A 1-wide river tile has both banks in ring 1;
   * scan order alone always chose the west / north bank, sending units on the east bank round a ford.
   */
  private nearestPassableOnFoot(goal: number, from: number, maxRadius: number): number {
    const st = this.st;
    const W = st.width;
    const gx = goal % W;
    const gy = Math.floor(goal / W);
    for (let d = 1; d <= maxRadius; d++) {
      const cands: number[] = [];
      for (let y = gy - d; y <= gy + d; y++) {
        if (y < 0 || y >= st.height) continue;
        const edgeRow = y === gy - d || y === gy + d;
        for (let x = gx - d; x <= gx + d; x += edgeRow ? 1 : 2 * d) {
          if (x < 0 || x >= W) continue;
          if (this.passable(y * W + x)) cands.push(y * W + x);
        }
      }
      if (!cands.length) continue;
      if (cands.length === 1) return cands[0];
      this.walkDistances(from);
      const stamp = this.bfsStamp;
      const walk = (i: number) => (this.bfsSeen[i] === stamp ? this.bfsDist[i] : 0x7fffffff);
      const near = (i: number) => ((i % W) - gx) ** 2 + (Math.floor(i / W) - gy) ** 2;
      let best = cands[0];
      for (let k = 1; k < cands.length; k++) {
        const c = cands[k];
        const dw = walk(c) - walk(best);
        if (dw < 0 || (dw === 0 && near(c) < near(best))) best = c;
      }
      return best;
    }
    return -1;
  }

  /**
   * n distinct destination tiles around target (deterministic order). Air ('any'): the spiral out
   * from target, ring by ring (then y, then x). Ground / water (SIM_VERSION 34): only tiles connected
   * to the anchor (target, or its nearest tile of the domain) inside the Chebyshev-8 box, found by an
   * 8-dir BFS with no corner cutting, ordered by BFS steps, then ring, y, x. In open ground that is
   * the old spiral; a river or lake next to the target no longer puts slots on its far bank (units
   * given those slots walked round through a distant ford). Fewer tiles than n: the anchor repeats.
   */
  private formationTiles(target: TilePos, n: number, domain: 'ground' | 'water' | 'any', from = -1): TilePos[] {
    const st = this.st;
    const out: TilePos[] = [];
    if (n <= 0) return out;
    if (domain === 'any') {
      for (let d = 0; d <= FORMATION_RADIUS && out.length < n; d++) {
        for (let y = target.y - d; y <= target.y + d && out.length < n; y++) {
          if (y < 0 || y >= st.height) continue;
          for (let x = target.x - d; x <= target.x + d && out.length < n; x++) {
            if (x < 0 || x >= st.width) continue;
            if (Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) !== d) continue;
            out.push({ x, y });
          }
        }
      }
      while (out.length < n) out.push({ x: target.x, y: target.y });
      return out;
    }
    const W = st.width;
    const H = st.height;
    const pass = domain === 'water' ? this.passableWater : this.passable;
    const ti = target.y * W + target.x;
    const found =
      domain === 'ground' && from >= 0 && !pass(ti) ? this.nearestPassableOnFoot(ti, from, FORMATION_RADIUS) : this.pathfinder.nearestPassable(ti, pass, FORMATION_RADIUS);
    const anchor = found === -1 ? ti : found;
    const inBox = (x: number, y: number) => Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) <= FORMATION_RADIUS;
    this.bfsStamp = (this.bfsStamp + 1) >>> 0;
    if (this.bfsStamp === 0) {
      this.bfsSeen.fill(0);
      this.bfsStamp = 1;
    }
    const stamp = this.bfsStamp;
    const q = this.bfsQueue;
    const tiles: { i: number; steps: number; ring: number }[] = [];
    // BFS level by level (steps), so each tile records its walking distance from the anchor.
    let head = 0;
    let tail = 0;
    q[tail++] = anchor;
    this.bfsSeen[anchor] = stamp;
    let levelEnd = tail;
    let steps = 0;
    while (head < tail) {
      const cur = q[head++];
      const cx = cur % W;
      const cy = Math.floor(cur / W);
      if (pass(cur)) tiles.push({ i: cur, steps, ring: Math.max(Math.abs(cx - target.x), Math.abs(cy - target.y)) });
      for (let d = 0; d < 8; d++) {
        const dx = BFS_DX[d];
        const dy = BFS_DY[d];
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H || !inBox(nx, ny)) continue;
        const ni = ny * W + nx;
        if (this.bfsSeen[ni] === stamp || !pass(ni)) continue;
        if (dx !== 0 && dy !== 0 && (!pass(cy * W + nx) || !pass(ny * W + cx))) continue;
        this.bfsSeen[ni] = stamp;
        q[tail++] = ni;
      }
      if (head === levelEnd) {
        levelEnd = tail;
        steps++;
      }
    }
    tiles.sort((a, b) => a.steps - b.steps || a.ring - b.ring || a.i - b.i);
    for (let k = 0; k < tiles.length && out.length < n; k++) out.push({ x: tiles[k].i % W, y: Math.floor(tiles[k].i / W) });
    while (out.length < n) out.push({ x: anchor % W, y: Math.floor(anchor / W) });
    return out;
  }

  // =========================================================================
  // Power, superweapons, victory, fog
  // =========================================================================

  private updatePower(): void {
    for (const p of this.st.players) {
      p.powerProduced = 0;
      p.powerConsumed = 0;
      p.radarOnline = false; // set to "has radar" below, then cleared by low power
    }
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || !e.complete || e.hp <= 0) continue;
      const p = this.playersById.get(e.ownerId);
      const def = p?.techTree.structures[e.typeId];
      if (!p || !def) continue;
      if (def.power > 0) p.powerProduced += def.power;
      else p.powerConsumed -= def.power;
      if (def.providesRadar) p.radarOnline = true;
    }
    for (const p of this.st.players) {
      p.lowPower = p.powerConsumed > p.powerProduced;
      if (p.lowPower) p.radarOnline = false;
    }
  }

  // -------------------------------------------------------------------------
  // Support powers and superweapon firing
  // -------------------------------------------------------------------------

  private hasCompletedStructure(p: PlayerState, typeId: string): boolean {
    for (const e of this.st.entities) {
      if (e.kind === 'structure' && e.ownerId === p.id && e.complete && e.hp > 0 && e.typeId === typeId) return true;
    }
    return false;
  }

  /** Cooldowns run while the required structure stands (half speed on low power), then hold at 0. */
  private updateSupportPowers(): void {
    for (const p of this.st.players) {
      if (p.defeated) continue;
      p.techTree.supportPowers.forEach((sp, i) => {
        if (p.powerCooldowns[i] > 0 && this.canProgress(p) && this.hasCompletedStructure(p, sp.requiresStructure)) {
          p.powerCooldowns[i]--;
        }
      });
    }
  }

  /** A power is usable when charged and its structure still stands. */
  isPowerReady(playerId: PlayerId, powerId: string): boolean {
    const p = this.playersById.get(playerId);
    if (!p || p.defeated) return false;
    // Re-check the site: a SELL earlier in this tick's command list zeroes its hp
    // before superweaponReady is recomputed at the end of the tick.
    if (powerId === p.techTree.superweapon.id) {
      return p.superweaponReady && this.hasCompletedStructure(p, p.techTree.superweapon.requiresStructure);
    }
    const i = p.techTree.supportPowers.findIndex((sp) => sp.id === powerId);
    if (i < 0) return false;
    return p.powerCooldowns[i] === 0 && this.hasCompletedStructure(p, p.techTree.supportPowers[i].requiresStructure);
  }

  /** AIRLIFT: the unit is taken up and set down in one tick, facing as before; its driver stays at the controls. */
  private airlift(player: PlayerState, seatId: PlayerId, target: TilePos): boolean {
    if (airliftRefusal(this, player.id, seatId, target) !== null) return false;
    const u = airliftUnit(this, player.id, seatId, target);
    const spot = landingSpot(this, player.id, target);
    if (!u || !spot) return false;
    player.credits -= AIRLIFT.cost;
    if (!u.drive) this.clearOrders(u);
    u.x = u.prevX = spot.x * S + HALF;
    u.y = u.prevY = spot.y * S + HALF;
    u.standTile = -1;
    u.cooldown = Math.max(u.cooldown, AIRLIFT.landedTicks);
    this.powerEvents.push({ kind: AIRLIFT.kind, powerId: AIRLIFT.id, ownerId: player.id, x: spot.x, y: spot.y, radiusTiles: AIRLIFT.radiusTiles, tick: this.st.tick });
    return true;
  }

  /** The body of land (not water, not rock) tile (x, y) belongs to, or -1: units walk only within one. */
  groundRegionAt(x: number, y: number): number {
    const { width, height } = this.st;
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : this.groundComp[y * width + x];
  }

  /** The body of water (sea, lake or river) tile (x, y) belongs to, or -1: ships sail only within one. */
  waterRegionAt(x: number, y: number): number {
    const { width, height } = this.st;
    return x < 0 || y < 0 || x >= width || y >= height ? -1 : this.waterComp[y * width + x];
  }

  /** A border checkpoint: a building that gives its holder land. */
  isTerritoryPost(e: Readonly<Entity>): boolean {
    return e.kind === 'structure' && this.techDef(e.typeId)?.tech?.kind === 'territory';
  }

  /** Own damaged units and buildings in this circle: what a repair power aimed there would mend. */
  hurtNear(playerId: PlayerId, at: TilePos, radiusTiles: number): Entity[] {
    const cx = at.x * S + HALF;
    const cy = at.y * S + HALF;
    return this.st.entities.filter((e) => {
      if (e.ownerId !== playerId || e.hp <= 0 || e.hp >= e.maxHp || e.transportId !== null) return false;
      const cp = this.closestPoint(e, cx, cy);
      return (cp.x - cx) ** 2 + (cp.y - cy) ** 2 <= (radiusTiles * S) ** 2;
    });
  }

  private cmdUsePower(player: PlayerState, cmd: UsePowerCommand, seatId: PlayerId): void {
    if (typeof cmd.powerId !== 'string' || !this.validTile(cmd.target)) return;
    if (!this.isPowerReady(player.id, cmd.powerId)) return;
    const tree = player.techTree;
    const isSuper = cmd.powerId === tree.superweapon.id;
    const def: PowerEffect & { id: string; ignoresArmor?: boolean } = isSuper ? tree.superweapon : tree.supportPowers.find((sp) => sp.id === cmd.powerId)!;
    if (!(def.kind === 'airlift' ? this.airlift(player, seatId, cmd.target) : this.applyPowerEffect(player, def, cmd.target, isSuper))) return; // invalid target: nothing spent
    if (isSuper) {
      player.superweaponCharge = 0;
      player.superweaponReady = false;
    } else {
      const i = tree.supportPowers.findIndex((sp) => sp.id === cmd.powerId);
      player.powerCooldowns[i] = tree.supportPowers[i].cooldownTicks;
    }
  }

  /**
   * Resolve a power effect at a tile. Returns false (nothing happens) for an invalid target.
   * Alliances (design (d)): strikes and damage zones (support powers and superweapon alike) never
   * hurt allied nations (the damage() guard); the firer's own units are still hit, as before alliances.
   */
  private applyPowerEffect(p: PlayerState, fx: PowerEffect & { id: string; ignoresArmor?: boolean }, t: TilePos, isSuper: boolean): boolean {
    const ignoreArmor = fx.ignoresArmor === true;
    const st = this.st;
    const W = st.width;
    const cx = t.x * S + HALF;
    const cy = t.y * S + HALF;
    const inRadius = (e: Entity, r: number) => {
      const cp = this.closestPoint(e, cx, cy);
      const dx = cp.x - cx;
      const dy = cp.y - cy;
      return dx * dx + dy * dy <= r * S * (r * S);
    };
    switch (fx.kind) {
      case 'strike':
        for (const e of st.entities) {
          if (e.hp <= 0 || e.transportId !== null || !inRadius(e, fx.radiusTiles)) continue;
          // Own units are hit as before alliances; damage() spares allied nations. SIM_VERSION 73: a
          // superweapon strike takes at most SUPERWEAPON_STRUCTURE_MAX_PCT of a structure's max hp
          // (SIM_VERSION 74: keyed on the superweapon, not on ignoresArmor).
          const dmg = isSuper && e.kind === 'structure' ? Math.min(fx.damage, applyPct(e.maxHp, SUPERWEAPON_STRUCTURE_MAX_PCT)) : fx.damage;
          this.damage(e, dmg, null, p.id, ignoreArmor);
        }
        break;
      case 'damage_over_time':
      case 'reveal':
        this.zones.push({
          kind: fx.kind,
          ownerId: p.id,
          x: t.x,
          y: t.y,
          radiusTiles: fx.radiusTiles,
          damagePerTick: fx.kind === 'damage_over_time' ? fx.damagePerTick : 0,
          untilTick: st.tick + fx.durationTicks,
          powerId: fx.id,
          ...(ignoreArmor ? { ignoresArmor: true } : {}),
          // Ticks it damages: this one through untilTick (updateZones drops it after untilTick's hit).
          ...(isSuper && fx.kind === 'damage_over_time' ? { superweaponTicks: fx.durationTicks + 1 } : {}),
        });
        break;
      case 'spawn': {
        // Only onto open ground the player can currently see.
        const vis = this.visibility.get(p.id);
        const i = t.y * W + t.x;
        if (!vis || vis[i] !== 2 || !this.passable(i)) return false;
        // SIM_VERSION 46 (polish loop 37): troopers land only on ground a short walk from the aim tile
        // (the ring scan put some across a river or on a one-tile islet with no way off), the first
        // one on the aim tile itself when it is free. Same idea as cmdUnload's sameBank.
        const ring = Math.max(1, fx.radiusTiles + 2);
        this.walkDistances(i);
        const stamp = this.bfsStamp;
        const seen = this.bfsSeen.slice();
        const dist = this.bfsDist.slice();
        const limit = 2 * ring + 1;
        const sameGround = (j: number) => seen[j] === stamp && dist[j] <= limit;
        let aimFree = !st.entities.some((e) => e.kind === 'unit' && e.hp > 0 && e.transportId === null && Math.floor(e.y / S) * W + Math.floor(e.x / S) === i);
        for (const su of fx.units) {
          const ud = hasOwn(p.techTree.units, su.unitTypeId) ? p.techTree.units[su.unitTypeId] : undefined;
          if (!ud) continue;
          for (let k = 0; k < su.count; k++) {
            const spot = aimFree ? t : (this.findFreeTileAround(t.x, t.y, 1, 1, 'ground', ring, undefined, sameGround) ?? t);
            aimFree = false;
            const u = this.spawnUnitNear(p, ud, { x: spot.x * S, y: spot.y * S, tileW: 1, tileH: 1 } as Entity);
            u.x = u.prevX = spot.x * S + HALF;
            u.y = u.prevY = spot.y * S + HALF;
          }
        }
        break;
      }
      case 'repair': {
        const hurt = this.hurtNear(p.id, t, fx.radiusTiles);
        if (!hurt.length) return false; // SIM_VERSION 111: with nothing to mend, nothing is spent
        for (const e of hurt) e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.floor((e.maxHp * fx.permille) / 1000)));
        break;
      }
    }
    this.powerEvents.push({ kind: fx.kind, powerId: fx.id, ownerId: p.id, x: t.x, y: t.y, radiusTiles: fx.radiusTiles, tick: st.tick });
    if (this.powerEvents.length > 32) this.powerEvents.splice(0, this.powerEvents.length - 32);
    return true;
  }

  /** Damage zones tick; expired zones are dropped. Runs before removeDead. */
  private updateZones(): void {
    const st = this.st;
    if (!this.zones.length) return;
    for (const z of this.zones) {
      if (z.kind !== 'damage_over_time') continue;
      const cx = z.x * S + HALF;
      const cy = z.y * S + HALF;
      const rr = z.radiusTiles * S;
      for (const e of st.entities) {
        if (e.hp <= 0 || e.transportId !== null) continue;
        const cp = this.closestPoint(e, cx, cy);
        const dx = cp.x - cx;
        const dy = cp.y - cy;
        if (dx * dx + dy * dy > rr * rr) continue;
        // SIM_VERSION 74: a superweapon field takes at most SUPERWEAPON_STRUCTURE_MAX_PCT of a structure's
        // max hp over its whole run, like a superweapon strike (Iran's field removed full-hp yards).
        // SIM_VERSION 75: tick k of T takes floor(cap*(k+1)/T) - floor(cap*k/T), so the shares add up to
        // exactly the cap (flooring an even share dropped up to 70% of it on a long field).
        let dmg = z.damagePerTick;
        if (z.superweaponTicks !== undefined && e.kind === 'structure') {
          const T = Math.max(1, z.superweaponTicks);
          const k = Math.min(T - 1, Math.max(0, T - 1 - (z.untilTick - st.tick)));
          const cap = applyPct(e.maxHp, SUPERWEAPON_STRUCTURE_MAX_PCT);
          dmg = Math.min(dmg, Math.floor((cap * (k + 1)) / T) - Math.floor((cap * k) / T));
        }
        if (dmg > 0) this.damage(e, dmg, null, z.ownerId, z.ignoresArmor === true); // damage() spares allied nations
      }
    }
    this.zones = this.zones.filter((z) => z.untilTick > st.tick);
  }

  /** Active power zones (render: damage fields, recon circles). Do not mutate. */
  getPowerZones(): readonly PowerZone[] {
    return this.zones;
  }

  /** Powers fired at or after `sinceTick` (render-only flashes). */
  getPowerEvents(sinceTick: number): readonly PowerEvent[] {
    return this.powerEvents.filter((e) => e.tick >= sinceTick);
  }

  private updateSuperweapons(): void {
    for (const p of this.st.players) {
      const req = p.techTree.superweapon.requiresStructure;
      let has = false;
      for (const e of this.st.entities) {
        if (e.kind === 'structure' && e.ownerId === p.id && e.complete && e.hp > 0 && e.typeId === req) {
          has = true;
          break;
        }
      }
      // Low power slows charging like construction/production (canProgress: half speed).
      p.superweaponCharge = has ? Math.min(p.superweaponCharge + (this.canProgress(p) ? 1 : 0), p.superweaponChargeTicks) : 0;
      p.superweaponReady = has && p.superweaponCharge >= p.superweaponChargeTicks;
    }
  }

  private updateVictory(): void {
    const st = this.st;
    // Key entities keep a nation alive (SIM_VERSION 17): its own structures (not captured tech
    // buildings), armed units and MCVs. A lone harvester, engineer or unarmed transport does not, so
    // the winner never has to hunt a straggler across the map; it is removed with the defeat.
    // Remnants (SIM_VERSION 31): a nation with no own structure surrenders after losing the last one
    // (baseLostAtTick): REMNANT_SURRENDER_TICKS later with no MCV (it can never build again), or
    // MCV_SURRENDER_TICKS later while an MCV is left, unless it deploys (SIM_VERSION 33: an idle MCV
    // kept a lost match open forever).
    const counts = new Map<PlayerId, number>();
    const based = new Set<PlayerId>();
    const mobile = new Set<PlayerId>();
    for (const e of st.entities) {
      if (e.hp <= 0 || !this.isKeyEntity(e)) continue;
      counts.set(e.ownerId, (counts.get(e.ownerId) ?? 0) + 1);
      if (e.kind === 'structure' && (!this.final || this.mayRecover(e))) based.add(e.ownerId);
      else if (e.typeId === MCV_UNIT_ID) mobile.add(e.ownerId);
    }
    for (const p of st.players) {
      if (p.defeated) continue;
      if (based.has(p.id)) p.baseLostAtTick = -1;
      else if (p.baseLostAtTick < 0) p.baseLostAtTick = st.tick;
      const grace = mobile.has(p.id) ? MCV_SURRENDER_TICKS : REMNANT_SURRENDER_TICKS;
      const surrendered = p.baseLostAtTick >= 0 && st.tick >= p.baseLostAtTick + grace;
      // A nation defeated during its leave notice stays in the alliance: membership freezes.
      if (counts.get(p.id) && !surrendered) continue;
      this.defeatNation(p);
      // SIM_VERSION 50: units removed with the defeat count as lost (the results footnote promises
      // starting forces; playtest 8 showed 'Units lost 0' after the riflemen and MCV were removed).
      for (const e of st.entities) {
        if (e.ownerId === p.id && e.kind === 'unit' && e.hp > 0) {
          e.hp = 0;
          if (!e.flight) p.unitsLost++;
        }
      }
    }
    // Tech buildings of defeated players return to neutral, ready to be captured again.
    for (const e of st.entities) {
      if (e.ownerId === NEUTRAL_OWNER_ID || !this.isTechStructure(e)) continue;
      if (this.playersById.get(e.ownerId)?.defeated) {
        e.ownerId = NEUTRAL_OWNER_ID;
        e.repairing = false;
      }
    }
    if (st.phase !== 'running' || st.players.length < 2) return;
    const alive = st.players.filter((p) => !p.defeated);
    // Victory by alliance: 0 alive = draw; every alive nation in one alliance = that alliance wins,
    // defeated members included (their membership is frozen at defeat). With two or more alive, a
    // nation serving its leave notice does not count as part of its group (it is already hostile):
    // the match goes on until the notice ends (the two then fight) or one side is defeated.
    const oneGroup = alive.every((p) => p.allianceId === alive[0].allianceId && (alive.length < 2 || p.leaveAtTick < 0));
    if (alive.length === 0 || oneGroup) {
      this.finish(alive.length > 0 ? alive[0].allianceId : null);
      return;
    }
    const nation = this.objective && this.playersById.get(this.objective.status.goal.nationId);
    if (nation && this.objective?.update(nation)) this.finish(nation.allianceId);
  }

  /**
   * SIM_VERSION 96: this building can bring its nation back: a Construction Yard, the factory that builds an MCV, or a refinery
   * that a harvester still serves. A nation left with others only counts as one that lost its base (updateVictory).
   */
  private mayRecover(e: Entity): boolean {
    const role = this.getStructureDef(e)?.role;
    if (role === 'construction') return true;
    if (role === 'refinery') return this.st.entities.some((o) => o.ownerId === e.ownerId && o.hp > 0 && this.harvesterTypes.has(o.typeId));
    return this.playersById.get(e.ownerId)?.techTree.units[MCV_UNIT_ID]?.producedBy === e.typeId;
  }

  /** Ends the match with a win for one alliance, or a draw. */
  private finish(allianceId: number | null): void {
    const { st } = this;
    let mask = 0;
    for (const p of st.players) if (p.allianceId === allianceId) mask |= 1 << p.index;
    st.phase = 'finished';
    st.winnerMask = mask;
    st.winnerId = this.winnerFromMask(mask);
  }

  /**
   * The tick a nation with no own structure surrenders at (updateVictory), or -1 while it has one.
   * `hasMcv`: whether one of its MCVs is still alive (the longer MCV_SURRENDER_TICKS grace).
   */
  surrenderAt(p: Readonly<PlayerState>): { tick: number; hasMcv: boolean } {
    if (p.defeated || p.baseLostAtTick < 0) return { tick: -1, hasMcv: false };
    const hasMcv = this.st.entities.some((e) => e.ownerId === p.id && e.hp > 0 && e.kind === 'unit' && e.typeId === MCV_UNIT_ID);
    return { tick: p.baseLostAtTick + (hasMcv ? MCV_SURRENDER_TICKS : REMNANT_SURRENDER_TICKS), hasMcv };
  }

  /** True for an entity that keeps its nation in the match (updateVictory): see the rule there. */
  isKeyEntity(e: Readonly<Entity>): boolean {
    if (e.kind === 'structure') return !this.isTechStructure(e);
    if (e.typeId === MCV_UNIT_ID) return true;
    // A drone and its team take no ground: a beaten nation does not live on in them.
    const def = this.getUnitDef(e as Entity);
    return !!def?.weapon && !def.weapon.sends && !def.flight;
  }

  /** The lowest-index nation in `mask`, or null for an empty mask (a draw). */
  private winnerFromMask(mask: number): PlayerId | null {
    for (const p of this.st.players) if (mask & (1 << p.index)) return p.id;
    return null;
  }

  /** Lights the tiles within `r` of (cx, cy) on each of these maps, row by row: how far a row goes is worked out once, not tile by tile. */
  private light(maps: readonly Uint8Array[], cx: number, cy: number, r: number): void {
    const { width: W, height: H } = this.st;
    for (let y = Math.max(0, cy - r); y <= Math.min(H - 1, cy + r); y++) {
      const half = isqrt(r * r + r - (y - cy) * (y - cy));
      const from = y * W + Math.max(0, cx - half);
      const to = y * W + Math.min(W - 1, cx + half);
      for (const vis of maps) for (let i = from; i <= to; i++) vis[i] = 2;
    }
  }

  private updateFog(): void {
    const st = this.st;
    for (const p of st.players) {
      const vis = this.visibility.get(p.id);
      if (!vis) continue;
      for (let i = 0; i < vis.length; i++) if (vis[i] === 2) vis[i] = 1;
    }
    for (const z of this.zones) {
      // Recon zones, and damage zones (a superweapon's owner watches what it hits, SIM_VERSION 16).
      if (z.kind !== 'reveal' && z.kind !== 'damage_over_time') continue;
      const zoneTargets: Uint8Array[] = [];
      for (const p of st.players) {
        const v = this.visibility.get(p.id);
        if (v && this.sharesVision(z.ownerId, p.id)) zoneTargets.push(v);
      }
      this.light(zoneTargets, z.x, z.y, z.radiusTiles);
    }
    if (this.theatre) {
      for (const p of st.players) {
        const own = [this.visibility.get(p.id)!];
        for (const { x, y, radiusTiles } of this.theatre.revealers(p.index as SideIndex)) this.light(own, x, y, radiusTiles);
      }
    }
    if (this.mapEvents?.intel.length) for (const p of st.players) if (this.mapIntelUntil(p.id) >= 0) this.visibility.get(p.id)?.fill(2);
    // Membership is recomputed on every call (no cached lists): an entity lights every nation that
    // shares its owner's vision, in slot order.
    let lastOwner: PlayerId | null = null;
    let targets: Uint8Array[] = [];
    for (const e of st.entities) {
      if (e.hp <= 0 || e.transportId !== null) continue;
      if (e.ownerId !== lastOwner) {
        lastOwner = e.ownerId;
        targets = [];
        for (const p of st.players) {
          const v = this.visibility.get(p.id);
          if (v && this.sharesVision(e.ownerId, p.id)) targets.push(v);
        }
      }
      if (!targets.length) continue;
      const c = this.centerOf(e);
      const cx = Math.floor(c.x / S);
      const cy = Math.floor(c.y / S);
      // A driver sees a tile further than his own aim carries.
      const gun = e.drive ? this.getUnitDef(e)?.weapon : null;
      const driven = e.drive && !e.flight ? Math.max(e.sightTiles + DRIVEN_BONUS.sightTiles, (gun ? farthestAimed(gun) : 0) + 1) : e.sightTiles;
      const r = driven + (e.kind === 'structure' ? Math.floor(Math.max(e.tileW, e.tileH) / 2) : 0);
      this.light(targets, cx, cy, r);
      if (e.flight?.lit && !e.flight.end) this.lightDrone(e, cx, cy);
    }
    for (const p of st.players) {
      let known = this.sighted.get(p.id);
      if (!known) this.sighted.set(p.id, (known = new Set()));
      for (const e of st.entities) if (e.kind === 'structure' && !known.has(e.id) && this.seenBy(p.id, e)) known.add(e.id);
      if (this.drones && !this.theatre) this.rememberJammers(p.id, this.drones);
    }
  }

  private strHash(s: string): number {
    let v = this.strHashCache.get(s);
    if (v === undefined) {
      v = hashString(HASH_SEED, s);
      this.strHashCache.set(s, v);
    }
    return v;
  }
}

/** Formation slots stay within this Chebyshev distance of a MOVE target. */
const FORMATION_RADIUS = 8;
/**
 * A region a new structure may cut off: below this many tiles it is a pocket (refused, SIM_VERSION 43),
 * above it open ground.
 */
const POCKET_TILES = 400;
/** How far (tiles) a unit may have gone out of sight while an attack order on it was on its way. */
const LATE_ORDER_TILES = 2;
/** Ground this small may be cut off while nobody stands on it (SIM_VERSION 111). */
const NOOK_TILES = 2;
const BFS_DX = [1, 0, -1, 0, 1, -1, -1, 1];
const BFS_DY = [0, 1, 0, -1, 1, 1, -1, -1];

/** 8-way facing from an integer direction (0 = east, clockwise with y down). No trig. */
function facingOf(dx: number, dy: number): number {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  // tan(22.5deg) ~= 5/12 -> integer comparisons
  if (ay * 12 <= ax * 5) return dx >= 0 ? 0 : 4;
  if (ax * 12 <= ay * 5) return dy >= 0 ? 2 : 6;
  if (dx >= 0) return dy >= 0 ? 1 : 7;
  return dy >= 0 ? 3 : 5;
}

/** Placement reason for a footprint tile that is not plain grass (named, so the ghost explains itself). */
function terrainBlockReason(t: number): string {
  switch (t) {
    case Terrain.Rock:
      return 'Rocky ground: cannot build';
    case Terrain.Ore:
      return 'Ore field: cannot build';
    case Terrain.Beach:
      return 'Sand: cannot build';
    case Terrain.Water:
    case Terrain.River:
    case Terrain.Ford:
      return 'Water: cannot build';
    default:
      return 'Blocked terrain';
  }
}
