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
 * superweapon charge -> defeat/victory -> fog of war.
 *
 * MCV deploy: the protocol has no DEPLOY command. A BUILD_STRUCTURE whose
 * structureTypeId resolves to the 'construction' role structure (construction_yard)
 * is accepted ONLY as an MCV deploy: the player must own an idle MCV (order 'idle')
 * standing on a tile inside the requested footprint, and the footprint must be valid.
 * The MCV is removed and a completed construction yard is placed instantly, free of charge.
 */

import type {
  AttackCommand,
  LoadCommand,
  RepairCommand,
  SellCommand,
  UnloadCommand,
  UsePowerCommand,
  SetRallyCommand,
  BuildStructureCommand,
  BuildUnitCommand,
  EntityId,
  GameCommand,
  MatchConfig,
  MoveCommand,
  PlayerId,
  TilePos,
  UnitTypeId,
} from '@/shared/types';
import {
  COUNTRY_IDS,
  applyPct,
  getCountryTechTree,
  isCountryId,
  type ResolvedStructure,
  type ResolvedUnit,
} from '@/config/countries';
import { SUBTILES_PER_TILE } from '@/config/units';
import { BASE_STRUCTURES, MAP_TECH_BUILDINGS, type StructureDefinition } from '@/config/structures';
import { STATE_HASH_INTERVAL_TICKS } from '@/shared/types';
import { placeTechSites } from './techSites';
import { VETERANCY_RANKS, rankForKills } from '@/config/veterancy';
import type { PowerEffect } from '@/config/supportPowers';
import {
  AUTO_ACQUIRE_INTERVAL_TICKS,
  BUILD_RADIUS_TILES,
  CONSTRUCTION_YARD_BUILD_RADIUS_TILES,
  REPAIR_COST_PCT,
  REPAIR_HP_PERMILLE,
  REPAIR_INTERVAL_TICKS,
  SELL_REFUND_PCT,
  CHASE_REPATH_TICKS,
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
  MAX_WAYPOINTS,
  MCV_UNIT_ID,
  NEUTRAL_OWNER_ID,
  CHECKPOINT_INTERVAL_TICKS,
  TERRITORY_INTERVAL_TICKS,
  TRANSPORT_PICKUP_SEARCH_TILES,
  TRANSPORT_REACH_TILES,
  PATH_MAX_EXPANSIONS,
  UNLOAD_TICKS,
} from './constants';
import { generateMap, loadMapDefinition } from './map';
import { getMapDefinition, isMapId, RANDOM_MAP_ID } from '@/config/maps';
import { HASH_SEED, clampInt, finalizeHash, hashInt, hashString, isqrt } from './math';
import { Pathfinder } from './pathfinding';
import { Mulberry32 } from './prng';
import {
  Terrain,
  isTerrainBuildable,
  isTerrainNavigable,
  isTerrainPassable,
  type Entity,
  type HarvestState,
  type MatchPhase,
  type PlayerState,
  type PowerEvent,
  type PowerZone,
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

interface MutableSimState {
  width: number;
  height: number;
  tiles: Uint8Array;
  ore: Uint16Array;
  structureGrid: Int32Array;
  entities: Entity[];
  players: PlayerState[];
  tick: number;
  phase: MatchPhase;
  winnerId: PlayerId | null;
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

export interface StateHashRecord {
  tick: number;
  hash: number;
  /** Section hashes in STATE_HASH_PARTS order. */
  parts: number[];
}

export class Simulation {
  readonly config: MatchConfig;
  private readonly st: MutableSimState;
  private readonly prng: Mulberry32;
  private nextId = 1;
  private readonly byId = new Map<EntityId, Entity>();
  private readonly playersById = new Map<PlayerId, PlayerState>();
  private readonly visibility = new Map<PlayerId, Uint8Array>();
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
  private readonly pathfinder: Pathfinder;
  /** Unit types delivered as freeUnit by 'refinery' role structures (data driven). */
  private readonly harvesterTypes = new Set<string>();
  private readonly strHashCache = new Map<string, number>();
  // BFS scratch
  private readonly bfsSeen: Uint32Array;
  private bfsStamp = 0;
  private readonly bfsQueue: Int32Array;

  constructor(config: MatchConfig) {
    this.config = config;
    this.prng = new Mulberry32(config.matchSeed >>> 0);
    // Country maps are static data; anything else (incl. unknown ids) falls back to the seeded procedural map.
    const map =
      isMapId(config.mapId) && config.mapId !== RANDOM_MAP_ID
        ? loadMapDefinition(getMapDefinition(config.mapId))
        : generateMap(this.prng, MAP_WIDTH, MAP_HEIGHT);
    const n = map.width * map.height;
    this.pathfinder = new Pathfinder(map.width, map.height);
    this.bfsSeen = new Uint32Array(n);
    this.bfsQueue = new Int32Array(n);

    this.st = {
      width: map.width,
      height: map.height,
      tiles: map.tiles,
      ore: map.ore,
      structureGrid: new Int32Array(n),
      entities: [],
      players: [],
      tick: -1,
      phase: 'running',
      winnerId: null,
    };

    const sorted = [...config.players].sort((a, b) => a.slot - b.slot || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const usedSpawns = new Set<number>();
    sorted.forEach((p, index) => {
      if (this.playersById.has(p.id) || p.id === NEUTRAL_OWNER_ID) return; // duplicate / reserved id: ignore
      const countryId = isCountryId(p.countryId) ? p.countryId : COUNTRY_IDS[0];
      const techTree = getCountryTechTree(countryId);
      let spawnIdx = isInt(p.slot) && p.slot >= 0 ? p.slot % map.spawns.length : 0;
      for (let k = 0; k < map.spawns.length && usedSpawns.has(spawnIdx); k++) spawnIdx = (spawnIdx + 1) % map.spawns.length;
      usedSpawns.add(spawnIdx);
      const player: PlayerState = {
        id: p.id,
        name: p.name,
        slot: p.slot,
        index,
        countryId,
        techTree,
        spawn: { ...map.spawns[spawnIdx] },
        credits: techTree.economy.startingCredits,
        powerProduced: 0,
        powerConsumed: 0,
        lowPower: false,
        radarOnline: false,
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
    this.placeNeutralTechBuildings();
    this.territory = new Uint8Array(this.st.width * this.st.height);
    this.territoryScratch = new Int32Array(this.st.width * this.st.height);
    this.updateTerritory();
    this.updatePower();
    this.updateFog();
  }

  // -------------------------------------------------------------------------
  // Neutral tech buildings
  // -------------------------------------------------------------------------

  /** Tech building blueprint by type id (global data: tech buildings are not country specific). */
  private techDef(typeId: string): StructureDefinition | undefined {
    const d = hasOwn(BASE_STRUCTURES, typeId) ? (BASE_STRUCTURES as Record<string, StructureDefinition>)[typeId] : undefined;
    return d && d.role === 'tech' ? d : undefined;
  }

  /** True for neutral tech buildings (whoever owns them now). */
  isTechStructure(e: Readonly<Entity>): boolean {
    return e.kind === 'structure' && this.techDef(e.typeId) !== undefined;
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

  private cmdLoad(player: PlayerState, cmd: LoadCommand): void {
    if (!isInt(cmd.transportId)) return;
    const tr = this.byId.get(cmd.transportId);
    if (!tr || tr.kind !== 'unit' || tr.ownerId !== player.id || tr.hp <= 0 || tr.transportId !== null) return;
    if (!this.getUnitDef(tr)?.transportCapacity) return;
    const boarders = this.ownUnits(player, cmd.unitIds).filter((u) => u.id !== tr.id && this.canBoard(u, this.getUnitDef(u)));
    if (!boarders.length) return;
    // An idle transport sails to the water tile closest to the first boarder (the pickup point).
    if (tr.order === 'idle') {
      const W = this.st.width;
      const first = Math.floor(boarders[0].y / S) * W + Math.floor(boarders[0].x / S);
      const pickup = this.pathfinder.nearestPassable(first, this.passableWater, TRANSPORT_PICKUP_SEARCH_TILES);
      if (pickup >= 0) {
        tr.order = 'move';
        tr.waypoints = [];
        this.setPath(tr, { x: pickup % W, y: Math.floor(pickup / W) });
      }
    }
    for (const u of boarders) {
      u.order = 'board';
      u.targetId = tr.id;
      u.autoTarget = false;
      u.waypoints = [];
      u.resumeHarvest = false;
      this.clearPath(u);
    }
  }

  /** Walk to the transport; step in once within 2 tiles of it if there is room. */
  private tickBoard(e: Entity, def: ResolvedUnit): void {
    const tr = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    const cap = tr ? (this.getUnitDef(tr)?.transportCapacity ?? 0) : 0;
    const stop = () => {
      e.order = 'idle';
      e.targetId = null;
      this.clearPath(e);
    };
    if (!tr || tr.hp <= 0 || tr.ownerId !== e.ownerId || cap <= 0 || !this.canBoard(e, def)) return stop();
    const dx = tr.x - e.x;
    const dy = tr.y - e.y;
    const reach = TRANSPORT_REACH_TILES * S;
    if (dx * dx + dy * dy <= reach * reach) {
      if (this.passengersOf(tr.id).length >= cap) return stop();
      e.transportId = tr.id;
      e.x = e.prevX = tr.x;
      e.y = e.prevY = tr.y;
      return stop();
    }
    const W = this.st.width;
    const tTile = Math.floor(tr.y / S) * W + Math.floor(tr.x / S);
    // Head for the transport (findPath retargets its water tile to the closest reachable land) and
    // wait at the shore, re-pathing on the chase interval while it is on its way.
    const exhausted = e.pathIndex >= e.path.length;
    if ((exhausted || tTile !== e.pathGoal) && this.st.tick - e.lastRepathTick >= CHASE_REPATH_TICKS) {
      this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
    }
    this.moveAlongPath(e, def.speed);
  }

  /** Drop passengers onto free land tiles near the transport (within TRANSPORT_REACH_TILES). */
  private cmdUnload(player: PlayerState, cmd: UnloadCommand): void {
    for (const tr of this.ownUnits(player, cmd.transportIds)) {
      const riders = this.passengersOf(tr.id);
      if (!riders.length) continue;
      const tx = Math.floor(tr.x / S);
      const ty = Math.floor(tr.y / S);
      for (const u of riders) {
        const spot = this.findFreeTileAround(tx, ty, 1, 1, 'ground', TRANSPORT_REACH_TILES);
        if (!spot) break; // not at the shore (or shore crowded): the rest stay aboard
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
    if (!def.canCapture || !t || t.hp <= 0 || !this.isTechStructure(t) || t.ownerId === e.ownerId) {
      e.order = 'idle';
      e.targetId = null;
      this.clearPath(e);
      return;
    }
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
    if (e.pathIndex >= e.path.length || tTile !== e.pathGoal) this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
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
    }
    this.updateStructures();
    this.updateRepairs();
    this.updateVeterancyHeal();
    this.updateTechBuildings();
    this.updateUnits();
    this.updateZones();
    this.removeDead();
    this.updatePower();
    this.updateSuperweapons();
    this.updateSupportPowers();
    this.updateVictory();
    if (st.tick % CHECKPOINT_INTERVAL_TICKS === 0) this.updateCheckpoints();
    if (st.tick % TERRITORY_INTERVAL_TICKS === 0) this.updateTerritory();
    if (st.tick % FOG_UPDATE_INTERVAL_TICKS === 0) this.updateFog();
    // Periodic state hash for desync detection (read-only: never changes state).
    if (st.tick % STATE_HASH_INTERVAL_TICKS === 0) this.recordStateHash();
  }

  // -------------------------------------------------------------------------
  // Border checkpoints and territory
  // -------------------------------------------------------------------------

  /**
   * Presence capture: if exactly one player's ground units stand within captureRadiusTiles of a
   * checkpoint (and it is not theirs) their progress grows; with nobody around it decays; while
   * contested it freezes. Full progress transfers ownership.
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
      for (const u of st.entities) {
        if (u.kind !== 'unit' || u.hp <= 0 || u.layer === 'air' || u.naval || u.transportId !== null) continue;
        if (present.includes(u.ownerId)) continue;
        const owner = this.playersById.get(u.ownerId);
        if (!owner || owner.defeated) continue;
        const ux = Math.floor(u.x / S);
        const uy = Math.floor(u.y / S);
        const gx = Math.max(0, bx - ux, ux - (bx + b.tileW - 1));
        const gy = Math.max(0, by - uy, uy - (by + b.tileH - 1));
        if (Math.max(gx, gy) <= r) present.push(u.ownerId);
      }
      if (present.length > 1) continue; // contested: freeze
      if (present.length === 0 || present[0] === b.ownerId) {
        b.captureProgress = Math.max(0, b.captureProgress - CHECKPOINT_INTERVAL_TICKS);
        if (b.captureProgress === 0) b.captureBy = null;
        continue;
      }
      const who = present[0];
      if (b.captureBy !== who) {
        b.captureBy = who;
        b.captureProgress = 0;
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
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete) continue;
      const p = this.playersById.get(e.ownerId);
      if (!p || p.defeated) continue;
      const fx = this.techDef(e.typeId)?.tech;
      let r: number;
      if (fx) {
        if (fx.kind !== 'territory') continue; // other tech buildings claim nothing
        r = fx.radiusTiles;
      } else r = this.buildRadiusOf(p, e);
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
          } else if (d === best[i] && next[i] !== owner) {
            next[i] = 0; // tie between players: border / no man's land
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
   * Per-section uint32 hashes in STATE_HASH_PARTS order (core, players, zones, entities, ore),
   * so a desync report can say which part of the state diverged.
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
    }
    const players = finalizeHash(h);
    h = HASH_SEED;
    h = hashInt(h, this.zones.length);
    for (const z of this.zones) {
      h = hashInt(hashInt(hashInt(h, z.kind === 'reveal' ? 1 : 2), this.strHash(z.ownerId)), z.x);
      h = hashInt(hashInt(hashInt(hashInt(h, z.y), z.radiusTiles), z.damagePerTick), z.untilTick);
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
      for (const w of e.waypoints) h = hashInt(hashInt(h, w.x), w.y);
      if (e.moveTarget) h = hashInt(hashInt(hashInt(h, 1), e.moveTarget.x), e.moveTarget.y);
      else h = hashInt(h, -1);
      h = hashInt(h, e.lastRepathTick);
      h = hashInt(h, e.resumeHarvest ? 1 : 0);
      h = hashInt(h, e.cargoCapacity);
      h = hashInt(h, e.facing);
    }
    const entities = finalizeHash(h);
    h = HASH_SEED;
    const ore = st.ore;
    for (let i = 0; i < ore.length; i++) if (ore[i] !== 0) h = hashInt(hashInt(h, i), ore[i]);
    return [core, players, zones, entities, finalizeHash(h)];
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

  getEntity(id: EntityId): Entity | undefined {
    return this.byId.get(id);
  }

  /** Resolved unit stats for a unit entity (owner's tech tree). */
  getUnitDef(e: Entity): ResolvedUnit | undefined {
    const p = this.playersById.get(e.ownerId);
    if (!p || e.kind !== 'unit' || !hasOwn(p.techTree.units, e.typeId)) return undefined;
    return p.techTree.units[e.typeId];
  }

  /** Resolved structure stats for a structure entity (owner's tech tree). */
  getStructureDef(e: Entity): ResolvedStructure | undefined {
    if (e.kind !== 'structure') return undefined;
    const p = this.playersById.get(e.ownerId);
    if (!p) return this.techDef(e.typeId); // neutral tech building
    if (!hasOwn(p.techTree.structures, e.typeId)) return undefined;
    return p.techTree.structures[e.typeId];
  }

  /** Buildable structures (structureIds order) with availability for the build menu. */
  getBuildableStructures(playerId: PlayerId): BuildableStructureInfo[] {
    const p = this.playersById.get(playerId);
    if (!p) return [];
    const out: BuildableStructureInfo[] = [];
    const hasYard = this.hasCompletedRole(p, 'construction');
    for (const sid of p.techTree.structureIds) {
      const def = p.techTree.structures[sid];
      if (!def.buildable) continue;
      let reason: string | undefined;
      if (p.defeated) reason = 'Defeated';
      else if (!hasYard) reason = 'Requires Construction Yard';
      else {
        const missing = this.missingPrereqs(p, def.prerequisites);
        if (missing.length) reason = `Requires ${missing.map((m) => this.structureName(p, m)).join(', ')}`;
        else if (p.credits < def.cost) reason = 'Insufficient funds';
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
      const producer = this.pickProducer(p, def.producedBy);
      const producerId = producer ? producer.id : null;
      let reason: string | undefined;
      const missing = this.missingPrereqs(p, def.prerequisites);
      if (p.defeated) reason = 'Defeated';
      else if (missing.length) reason = `Requires ${missing.map((m) => this.structureName(p, m)).join(', ')}`;
      else if (!producer) reason = `Requires ${this.structureName(p, def.producedBy)}`;
      else if (producer.productionQueue.length >= MAX_PRODUCTION_QUEUE) reason = 'Queue full';
      else if (p.credits < def.cost) reason = 'Insufficient funds';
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
      if (e.kind !== 'unit' || e.hp <= 0 || e.layer === 'air' || e.ownerId === p.id || e.transportId !== null) continue;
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
      reason = this.findDeployableMcv(p, def, pos.x, pos.y, unitBlocks) ? null : 'Needs an idle MCV inside the footprint';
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
    for (const e of st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || e.hp <= 0 || !e.complete) continue;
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
        waitingForFunds: !!head && !e.productionActive && p.credits < head.cost,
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

  private applyCommand(cmd: GameCommand): void {
    if (!cmd || typeof cmd !== 'object') return;
    const pid = (cmd as { playerId?: unknown }).playerId;
    if (typeof pid !== 'string') return;
    const player = this.playersById.get(pid);
    if (!player || player.defeated) return;
    switch ((cmd as { type?: unknown }).type) {
      case 'MOVE':
        this.cmdMove(player, cmd as MoveCommand);
        return;
      case 'ATTACK':
        this.cmdAttack(player, cmd as AttackCommand);
        return;
      case 'BUILD_UNIT':
        this.cmdBuildUnit(player, cmd as BuildUnitCommand);
        return;
      case 'BUILD_STRUCTURE':
        this.cmdBuildStructure(player, cmd as BuildStructureCommand);
        return;
      case 'SET_RALLY':
        this.cmdSetRally(player, cmd as SetRallyCommand);
        return;
      case 'REPAIR':
        this.cmdRepair(player, cmd as RepairCommand);
        return;
      case 'SELL':
        this.cmdSell(player, cmd as SellCommand);
        return;
      case 'LOAD':
        this.cmdLoad(player, cmd as LoadCommand);
        return;
      case 'UNLOAD':
        this.cmdUnload(player, cmd as UnloadCommand);
        return;
      case 'USE_POWER':
        this.cmdUsePower(player, cmd as UsePowerCommand);
        return;
      default:
        return;
    }
  }

  private ownUnits(player: PlayerState, ids: unknown): Entity[] {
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
      if (e && e.kind === 'unit' && e.ownerId === player.id && e.hp > 0 && e.transportId === null) out.push(e);
    }
    return out;
  }

  private validTile(pos: unknown): pos is TilePos {
    if (!pos || typeof pos !== 'object') return false;
    const { x, y } = pos as { x?: unknown; y?: unknown };
    return isInt(x) && isInt(y) && x >= 0 && y >= 0 && x < this.st.width && y < this.st.height;
  }

  private cmdMove(player: PlayerState, cmd: MoveCommand): void {
    if (!this.validTile(cmd.target)) return;
    const units = this.ownUnits(player, cmd.unitIds);
    if (!units.length) return;
    const target = { x: cmd.target.x, y: cmd.target.y };
    const navalCount = units.filter((u) => u.naval).length;
    const airCount = units.filter((u) => u.layer === 'air').length;
    const groundSlots = this.formationTiles(target, units.length - navalCount - airCount, 'ground');
    const navalSlots = this.formationTiles(target, navalCount, 'water');
    const airSlots = this.formationTiles(target, airCount, 'any');
    let gi = 0;
    let ni = 0;
    let ai = 0;
    for (const u of units) {
      const dest = u.layer === 'air' ? airSlots[ai++] : u.naval ? navalSlots[ni++] : groundSlots[gi++];
      if (cmd.queue === true && u.order === 'move') {
        if (u.waypoints.length < MAX_WAYPOINTS) u.waypoints.push(dest);
        continue;
      }
      u.waypoints = [];
      u.targetId = null;
      u.autoTarget = false;
      u.order = 'move';
      u.resumeHarvest = this.harvesterTypes.has(u.typeId);
      this.setPath(u, dest);
    }
  }

  /** Rally point for own production structures (under construction too). null target clears it. */
  private cmdSetRally(player: PlayerState, cmd: SetRallyCommand): void {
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
      e.rallyPoint = target ? { x: target.x, y: target.y } : null;
    }
  }

  private cmdRepair(player: PlayerState, cmd: RepairCommand): void {
    if (!Array.isArray(cmd.structureIds) || typeof cmd.enabled !== 'boolean') return;
    const seen = new Set<number>();
    for (const id of cmd.structureIds) {
      if (!isInt(id) || seen.has(id)) continue;
      seen.add(id);
      if (seen.size > MAX_UNITS_PER_COMMAND) break;
      const e = this.byId.get(id);
      if (!e || e.kind !== 'structure' || e.ownerId !== player.id || e.hp <= 0 || !e.complete) continue;
      e.repairing = cmd.enabled && e.hp < e.maxHp;
    }
  }

  /** What selling this own structure would refund right now (0 if not sellable). Pure query. */
  sellValue(e: Readonly<Entity>): number {
    if (e.kind !== 'structure' || e.hp <= 0) return 0;
    const p = this.playersById.get(e.ownerId);
    const def = p?.techTree.structures[e.typeId];
    if (!def) return 0;
    if (!e.complete) return def.cost; // cancel a foundation: full refund
    return Math.floor((applyPct(def.cost, SELL_REFUND_PCT) * e.hp) / Math.max(1, e.maxHp));
  }

  private cmdSell(player: PlayerState, cmd: SellCommand): void {
    if (!isInt(cmd.structureId)) return;
    const e = this.byId.get(cmd.structureId);
    if (!e || e.kind !== 'structure' || e.ownerId !== player.id || e.hp <= 0) return;
    player.credits += this.sellValue(e);
    e.repairing = false;
    e.hp = 0; // removed (footprint freed, paid production refunded) in removeDead at the end of this tick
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
      const heal = Math.min(e.maxHp - e.hp, Math.max(1, Math.floor((e.maxHp * REPAIR_HP_PERMILLE) / 1000)));
      // Cost proportional to hp restored. Telescoping integer form: summed over a full repair it equals
      // exactly REPAIR_COST_PCT% of the structure cost, with no per-step rounding loss.
      const total = applyPct(def.cost, REPAIR_COST_PCT);
      const cost = Math.floor((total * (e.hp + heal)) / e.maxHp) - Math.floor((total * e.hp) / e.maxHp);
      if (p.credits < cost) continue; // wait for funds, keep the order
      p.credits -= cost;
      e.hp += heal;
      if (e.hp >= e.maxHp) {
        e.hp = e.maxHp;
        e.repairing = false;
      }
    }
  }

  private cmdAttack(player: PlayerState, cmd: AttackCommand): void {
    if (!isInt(cmd.targetId)) return;
    const target = this.byId.get(cmd.targetId);
    if (!target || target.hp <= 0 || target.ownerId === player.id || target.transportId !== null) return;
    if (this.isTechStructure(target)) {
      // Only capture-capable units (engineers) react; tech buildings cannot be attacked.
      for (const u of this.ownUnits(player, cmd.unitIds)) {
        if (!this.getUnitDef(u)?.canCapture) continue;
        u.order = 'capture';
        u.targetId = target.id;
        u.autoTarget = false;
        u.waypoints = [];
        u.resumeHarvest = false;
        this.clearPath(u);
      }
      return;
    }
    for (const u of this.ownUnits(player, cmd.unitIds)) {
      const def = this.getUnitDef(u);
      if (!def || !def.weapon || !def.weapon.targets.includes(target.layer)) continue;
      u.order = 'attack';
      u.targetId = target.id;
      u.autoTarget = false;
      u.waypoints = [];
      u.resumeHarvest = false;
      this.clearPath(u);
    }
  }

  private cmdBuildUnit(player: PlayerState, cmd: BuildUnitCommand): void {
    if (!isInt(cmd.producerId) || typeof cmd.unitTypeId !== 'string') return;
    const count = cmd.count === undefined ? 1 : cmd.count;
    if (!isInt(count) || count < 1 || count > MAX_BUILD_COUNT) return;
    const producer = this.byId.get(cmd.producerId);
    if (!producer || producer.kind !== 'structure' || producer.ownerId !== player.id || producer.hp <= 0 || !producer.complete) return;
    const sdef = player.techTree.structures[producer.typeId];
    if (!hasOwn(player.techTree.units, cmd.unitTypeId)) return;
    const udef = player.techTree.units[cmd.unitTypeId];
    if (!sdef || !sdef.productionQueue || sdef.productionQueue !== udef.producedBy) return;
    if (this.missingPrereqs(player, udef.prerequisites).length) return;
    const room = MAX_PRODUCTION_QUEUE - producer.productionQueue.length;
    for (let k = 0; k < count && k < room; k++) producer.productionQueue.push(udef.id);
  }

  private cmdBuildStructure(player: PlayerState, cmd: BuildStructureCommand): void {
    if (typeof cmd.structureTypeId !== 'string' || !this.validTile(cmd.position)) return;
    if (!hasOwn(player.techTree.structures, cmd.structureTypeId)) return;
    const def = player.techTree.structures[cmd.structureTypeId];
    const { x, y } = cmd.position;
    if (def.role === 'construction') {
      // MCV deploy (see file header).
      const mcv = this.findDeployableMcv(player, def, x, y);
      if (!mcv) return;
      mcv.hp = 0; // removed at end of tick; ignored by every system meanwhile
      this.placeStructure(player, def, x, y, true);
      player.structuresBuilt++;
      return;
    }
    if (this.placementError(player, def, x, y) !== null) return;
    player.credits -= def.cost;
    this.placeStructure(player, def, x, y, def.buildTimeTicks <= 0);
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

  /** Own completed structure with the matching productionQueue and the shortest queue (ties: lowest id). */
  private pickProducer(p: PlayerState, queue: string): Entity | null {
    let best: Entity | null = null;
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || !e.complete || e.hp <= 0) continue;
      if (p.techTree.structures[e.typeId]?.productionQueue !== queue) continue;
      if (!best || e.productionQueue.length < best.productionQueue.length) best = e;
    }
    return best;
  }

  private structureName(p: PlayerState, id: string): string {
    return hasOwn(p.techTree.structures, id) ? p.techTree.structures[id].name : id;
  }

  /** Terrain + overlap check. Own units on the footprint are allowed (they get pushed out). */
  private footprintError(
    p: PlayerState,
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
          return onWater ? 'Must be placed on open water' : 'Blocked terrain';
        }
        if (st.structureGrid[i] !== 0) return 'Overlaps a structure';
      }
    }
    for (const e of st.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.id === ignoreId || e.layer === 'air' || e.ownerId === p.id || e.transportId !== null) continue;
      if (unitBlocks && !unitBlocks(e)) continue;
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      if (tx >= x && tx < x + w && ty >= y && ty < y + h) return 'Blocked by units';
    }
    return null;
  }

  private placementError(
    p: PlayerState,
    def: ResolvedStructure,
    x: number,
    y: number,
    unitBlocks?: (unit: Readonly<Entity>) => boolean,
  ): string | null {
    if (!def.buildable) return 'Not buildable';
    if (!this.hasCompletedRole(p, 'construction')) return 'Requires Construction Yard';
    if (this.missingPrereqs(p, def.prerequisites).length) return 'Missing prerequisites';
    if (p.credits < def.cost) return 'Insufficient funds';
    const w = def.footprint.w;
    const h = def.footprint.h;
    const fe = this.footprintError(p, x, y, w, h, -1, unitBlocks, def.placement === 'water');
    if (fe) return fe;
    // Proximity: gap between footprints within the anchor's radius for some own COMPLETED structure
    // (Construction Yards reach further; foundations under construction are not anchors, so a base
    // cannot creep tick by tick).
    for (const e of this.st.entities) {
      if (e.kind !== 'structure' || e.ownerId !== p.id || e.hp <= 0 || !e.complete) continue;
      const ex = Math.floor(e.x / S);
      const ey = Math.floor(e.y / S);
      const gx = Math.max(0, ex - (x + w - 1), x - (ex + e.tileW - 1));
      const gy = Math.max(0, ey - (y + h - 1), y - (ey + e.tileH - 1));
      if (Math.max(gx, gy) <= this.buildRadiusOf(p, e)) return null;
    }
    // Captured border checkpoints extend where you may build: anywhere fully inside own territory.
    if (this.inOwnTerritory(p, x, y, w, h)) return null;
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
    return this.footprintError(p, x, y, w, h, mcv.id, unitBlocks) === null ? mcv : null;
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
      productionProgress: 0,
      productionActive: false,
      rallyPoint: null,
      repairing: false,
      naval: false,
      transportId: null,
      captureBy: null,
      captureProgress: 0,
      kills: 0,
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
      cooldown: 0,
      lastFireTick: -1,
      lastFireTargetId: null,
      facing: 2,
      cargo: 0,
      cargoCapacity: 0,
      harvestState: 'none',
      harvestTimer: 0,
      resumeHarvest: false,
    };
  }

  private addEntity(e: Entity): Entity {
    this.st.entities.push(e); // ids are monotonically increasing -> stays sorted
    this.byId.set(e.id, e);
    return e;
  }

  private placeStructure(p: PlayerState, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity {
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
    // Push own ground units off the footprint.
    for (const u of this.st.entities) {
      if (u.kind !== 'unit' || u.hp <= 0 || u.layer === 'air' || u.ownerId !== p.id) continue;
      const tx = Math.floor(u.x / S);
      const ty = Math.floor(u.y / S);
      if (tx < x || tx >= x + e.tileW || ty < y || ty >= y + e.tileH) continue;
      const free = this.findFreeTileAround(x, y, e.tileW, e.tileH, 'ground');
      if (!free) continue;
      if (u.order === 'harvest') {
        // keep automation; it will re-seek after this detour
        u.order = 'move';
        u.resumeHarvest = true;
      } else if (u.order !== 'move') {
        u.order = 'move';
        u.targetId = null;
        u.autoTarget = false;
      }
      this.setPath(u, free);
    }
    if (complete) this.onStructureComplete(p, e);
    return e;
  }

  private onStructureComplete(p: PlayerState, e: Entity): void {
    const def = p.techTree.structures[e.typeId];
    if (def && def.freeUnit && hasOwn(p.techTree.units, def.freeUnit)) {
      this.spawnUnitNear(p, p.techTree.units[def.freeUnit], e);
    }
  }

  private spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Entity): Entity {
    const air = def.category === 'aircraft';
    const naval = def.movement === 'naval';
    const ntx = Math.floor(near.x / S);
    const nty = Math.floor(near.y / S);
    const tile = this.findFreeTileAround(ntx, nty, near.tileW, near.tileH, air ? 'any' : naval ? 'water' : 'ground') ?? {
      x: clampInt(ntx + near.tileW, 0, this.st.width - 1),
      y: clampInt(nty + near.tileH, 0, this.st.height - 1),
    };
    const e = this.baseEntity(p, 'unit', def.id);
    e.x = e.prevX = tile.x * S + HALF;
    e.y = e.prevY = tile.y * S + HALF;
    e.hp = e.maxHp = def.hp;
    e.armor = def.armor;
    e.sightTiles = def.sightTiles;
    e.layer = def.armorClass === 'air' || air ? 'air' : 'ground';
    e.naval = naval;
    e.category = def.category;
    if (this.harvesterTypes.has(def.id)) {
      e.order = 'harvest';
      e.harvestState = 'seek';
      e.cargoCapacity = HARVESTER_CAPACITY;
    }
    return this.addEntity(e);
  }

  /**
   * Nearest tile around a rectangle (Chebyshev rings, scan order y then x) that is valid
   * (ground: passable & no structure; air: in bounds & no structure) and preferably not
   * occupied by another unit.
   */
  private findFreeTileAround(
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    domain: 'ground' | 'water' | 'any',
    maxRing = 12,
  ): TilePos | null {
    const st = this.st;
    const occupied = new Set<number>();
    for (const e of st.entities) {
      if (e.kind === 'unit' && e.hp > 0 && e.transportId === null) occupied.add(Math.floor(e.y / S) * st.width + Math.floor(e.x / S));
    }
    let fallback: TilePos | null = null;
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
          if (!occupied.has(i)) return { x, y };
          if (!fallback) fallback = { x, y };
        }
      }
    }
    return fallback;
  }

  private removeDead(): void {
    const st = this.st;
    const list = st.entities;
    // Passengers go down with their transport.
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
        // Refund the already-paid head of a production queue; queued (unpaid) items are dropped.
        if (e.productionActive && e.productionQueue.length) {
          const owner = this.playersById.get(e.ownerId);
          const paid = owner && hasOwn(owner.techTree.units, e.productionQueue[0]) ? owner.techTree.units[e.productionQueue[0]] : undefined;
          if (owner && paid) owner.credits += paid.cost;
        }
        e.productionQueue = [];
        e.productionActive = false;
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
      if (e.productionQueue.length === 0) continue;
      const udef = hasOwn(p.techTree.units, e.productionQueue[0]) ? p.techTree.units[e.productionQueue[0]] : undefined;
      if (!udef) {
        e.productionQueue.shift();
        continue;
      }
      if (this.missingPrereqs(p, udef.prerequisites).length) {
        // A prerequisite was lost after queueing: drop the item and refund it if already paid.
        if (e.productionActive) p.credits += udef.cost;
        e.productionQueue.shift();
        e.productionActive = false;
        e.productionProgress = 0;
        continue;
      }
      if (!e.productionActive) {
        if (p.credits < udef.cost) continue; // wait for funds
        p.credits -= udef.cost;
        e.productionActive = true;
        e.productionProgress = 0;
      }
      if (this.canProgress(p)) e.productionProgress++;
      if (e.productionProgress >= udef.buildTimeTicks) {
        const unit = this.spawnUnitNear(p, udef, e);
        // Harvesters keep their automation; everything else heads for the rally point.
        if (e.rallyPoint && unit.order !== 'harvest') {
          unit.order = 'move';
          this.setPath(unit, { x: e.rallyPoint.x, y: e.rallyPoint.y });
        }
        p.unitsProduced++;
        e.productionQueue.shift();
        e.productionActive = false;
        e.productionProgress = 0;
      }
    }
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
  }

  private setPath(e: Entity, dest: TilePos): void {
    const W = this.st.width;
    const goal = dest.y * W + dest.x;
    const start = Math.floor(e.y / S) * W + Math.floor(e.x / S);
    e.moveTarget = { x: dest.x, y: dest.y };
    e.pathGoal = goal;
    e.pathIndex = 0;
    e.lastRepathTick = this.st.tick;
    if (e.layer === 'air') {
      e.path = start === goal ? [] : [goal];
      // still walk to the exact tile centre if we're already on it
      if (start === goal && (e.x !== dest.x * S + HALF || e.y !== dest.y * S + HALF)) e.path = [goal];
      return;
    }
    e.path = this.pathfinder.findPath(start, goal, this.passFor(e), PATH_MAX_EXPANSIONS);
    if (e.path.length === 0 && (e.x !== dest.x * S + HALF || e.y !== dest.y * S + HALF) && start === goal) e.path = [goal];
  }

  /** Advance along the path. Returns true when the path is exhausted. */
  private moveAlongPath(e: Entity, speed: number): boolean {
    const W = this.st.width;
    if (e.pathIndex >= e.path.length) return true;
    let ti = e.path[e.pathIndex];
    if (e.layer !== 'air' && !this.passFor(e)(ti) && ti !== Math.floor(e.y / S) * W + Math.floor(e.x / S)) {
      // Path blocked by a new structure: repath to the destination.
      if (e.moveTarget) this.setPath(e, e.moveTarget);
      else this.clearPath(e);
      if (e.pathIndex >= e.path.length) return true;
      ti = e.path[e.pathIndex];
    }
    const gx = (ti % W) * S + HALF;
    const gy = Math.floor(ti / W) * S + HALF;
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
    if (dx !== 0 || dy !== 0) e.facing = facingOf(dx, dy);
    return e.pathIndex >= e.path.length;
  }

  private updateUnits(): void {
    const list = this.st.entities;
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
  }

  private tickMove(e: Entity, def: ResolvedUnit): void {
    if (!this.moveAlongPath(e, def.speed)) return;
    const next = e.waypoints.shift();
    if (next) {
      this.setPath(e, next);
      return;
    }
    this.clearPath(e);
    if (e.resumeHarvest) {
      e.resumeHarvest = false;
      e.order = 'harvest';
      e.harvestState = e.cargo >= e.cargoCapacity ? 'return' : 'seek';
    } else {
      e.order = 'idle';
    }
  }

  private tickIdle(e: Entity, def: ResolvedUnit): void {
    if (!def.weapon || (this.st.tick + e.id) % AUTO_ACQUIRE_INTERVAL_TICKS !== 0) return;
    const range = Math.max(def.sightTiles, def.weapon.rangeTiles) * S;
    let best: Entity | null = null;
    let bestD = 0;
    for (const t of this.st.entities) {
      if (t.hp <= 0 || t.ownerId === e.ownerId || !def.weapon.targets.includes(t.layer) || this.isTechStructure(t) || t.transportId !== null) continue;
      const d = this.distSq(e, t);
      if (d > range * range) continue;
      if (!best || d < bestD) {
        best = t;
        bestD = d;
      }
    }
    if (best) {
      e.order = 'attack';
      e.targetId = best.id;
      e.autoTarget = true;
      this.tickAttack(e, def);
    }
  }

  private tickAttack(e: Entity, def: ResolvedUnit): void {
    const w = def.weapon;
    const t = e.targetId !== null ? this.byId.get(e.targetId) : undefined;
    const drop = () => {
      e.order = 'idle';
      e.targetId = null;
      e.autoTarget = false;
      this.clearPath(e);
    };
    if (!w || !t || t.hp <= 0 || t.ownerId === e.ownerId || !w.targets.includes(t.layer) || this.isTechStructure(t) || t.transportId !== null) {
      drop();
      return;
    }
    const d = this.distSq(e, t);
    if (e.autoTarget) {
      const leash = (Math.max(def.sightTiles, w.rangeTiles) + 2) * S;
      if (d > leash * leash) {
        drop();
        return;
      }
    }
    const r = w.rangeTiles * S + HALF;
    if (d <= r * r) {
      if (e.path.length) this.clearPath(e);
      const c = this.centerOf(t);
      if (c.x !== e.x || c.y !== e.y) e.facing = facingOf(c.x - e.x, c.y - e.y);
      if (e.cooldown === 0) this.fire(e, t, w);
      return;
    }
    // Chase.
    const W = this.st.width;
    const c = this.centerOf(t);
    const tTile = Math.floor(c.y / S) * W + Math.floor(c.x / S);
    const exhausted = e.pathIndex >= e.path.length;
    if (exhausted || (tTile !== e.pathGoal && this.st.tick - e.lastRepathTick >= CHASE_REPATH_TICKS)) {
      this.setPath(e, { x: tTile % W, y: Math.floor(tTile / W) });
    }
    this.moveAlongPath(e, def.speed);
  }

  private fire(e: Entity, t: Entity, w: NonNullable<ResolvedUnit['weapon']>): void {
    const rank = VETERANCY_RANKS[e.rank] ?? VETERANCY_RANKS[0];
    const dmg = applyPct(w.damage, rank.damagePct);
    e.cooldown = Math.max(1, applyPct(w.cooldownTicks, rank.cooldownPct));
    e.lastFireTick = this.st.tick;
    e.lastFireTargetId = t.id;
    this.damage(t, dmg, e);
    if (w.splashTiles > 0) {
      const c = this.centerOf(t);
      const rr = w.splashTiles * S;
      for (const o of this.st.entities) {
        if (o === t || o.hp <= 0 || o.ownerId === e.ownerId || o.layer !== t.layer || o.transportId !== null) continue;
        const oc = this.closestPoint(o, c.x, c.y);
        const dx = oc.x - c.x;
        const dy = oc.y - c.y;
        if (dx * dx + dy * dy <= rr * rr) this.damage(o, dmg, e);
      }
    }
  }

  /** Apply armor-reduced damage; `source` (a firing unit) is credited with the kill if this one finishes t. */
  private damage(t: Entity, dmg: number, source: Entity | null = null, byPlayer: PlayerId | null = source?.ownerId ?? null): void {
    if (dmg <= 0 || this.isTechStructure(t)) return; // tech buildings can only change hands, never fall
    const wasAlive = t.hp > 0;
    t.hp -= Math.max(1, applyPct(dmg, 100 - t.armor));
    if (!wasAlive || t.hp > 0) return;
    // Destroyed this hit: match stats for both sides, veterancy for the firing unit.
    const owner = this.playersById.get(t.ownerId);
    if (owner) {
      if (t.kind === 'unit') owner.unitsLost++;
      else owner.structuresLost++;
    }
    const killer = byPlayer !== null && byPlayer !== t.ownerId ? this.playersById.get(byPlayer) : undefined;
    if (killer) {
      if (t.kind === 'unit') killer.unitsKilled++;
      else killer.structuresKilled++;
    }
    if (source && source.kind === 'unit' && source.hp > 0 && source.ownerId !== t.ownerId) this.creditKill(source);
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
    const p = this.closestPoint(t, e.x, e.y);
    const dx = p.x - e.x;
    const dy = p.y - e.y;
    return dx * dx + dy * dy;
  }

  // --- harvesting -----------------------------------------------------------

  private tickHarvest(e: Entity, def: ResolvedUnit): void {
    const st = this.st;
    const W = st.width;
    const here = Math.floor(e.y / S) * W + Math.floor(e.x / S);
    switch (e.harvestState) {
      case 'seek': {
        const oreTile = this.findNearestOre(here);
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
          e.harvestTimer = HARVEST_INTERVAL_TICKS;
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
        e.harvestTimer = HARVEST_INTERVAL_TICKS;
        const take = Math.min(HARVEST_AMOUNT, st.ore[here], e.cargoCapacity - e.cargo);
        st.ore[here] -= take;
        e.cargo += take;
        if (st.ore[here] === 0) st.tiles[here] = Terrain.Grass;
        if (e.cargo >= e.cargoCapacity) e.harvestState = 'return';
        return;
      }
      case 'return': {
        const ref = this.findNearestRefinery(e);
        if (!ref) {
          e.harvestState = 'waiting';
          e.harvestTimer = HARVEST_RETRY_TICKS;
          return;
        }
        e.targetId = ref.id;
        this.setPathToRefinery(e, ref);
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
        e.harvestState = 'seek';
        return;
      }
      case 'waiting': {
        if (--e.harvestTimer > 0) return;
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
   * wins. If none is reachable, the nearest candidate's partial path is used.
   */
  private setPathToRefinery(e: Entity, ref: Entity): void {
    const st = this.st;
    const W = st.width;
    const rx = Math.floor(ref.x / S);
    const ry = Math.floor(ref.y / S);
    const ex = Math.floor(e.x / S);
    const ey = Math.floor(e.y / S);
    const here = ey * W + ex;
    if (this.adjacentToRect(here, ref) && this.passable(here)) {
      this.setPath(e, { x: ex, y: ey });
      return;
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
      return;
    }
    cands.sort((a, b) => a.d - b.d || a.order - b.order);
    for (const c of cands) {
      this.setPath(e, c);
      const goal = c.y * W + c.x;
      if (e.path.length ? e.path[e.path.length - 1] === goal : here === goal) return;
    }
    this.setPath(e, cands[0]);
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

  private findNearestRefinery(e: Entity): Entity | null {
    const p = this.playersById.get(e.ownerId);
    if (!p) return null;
    let best: Entity | null = null;
    let bestD = 0;
    for (const s of this.st.entities) {
      if (s.kind !== 'structure' || s.ownerId !== p.id || !s.complete || s.hp <= 0) continue;
      if (p.techTree.structures[s.typeId]?.role !== 'refinery') continue;
      const c = this.centerOf(s);
      const d = (c.x - e.x) * (c.x - e.x) + (c.y - e.y) * (c.y - e.y);
      if (!best || d < bestD) {
        best = s;
        bestD = d;
      }
    }
    return best;
  }

  /** BFS over passable tiles (8-dir, no corner cutting) for the nearest tile with ore. */
  private findNearestOre(start: number): number {
    const st = this.st;
    const W = st.width;
    const H = st.height;
    const hasOre = (i: number) => st.tiles[i] === Terrain.Ore && st.ore[i] > 0;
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

  /** n distinct destination tiles spiralling out from target (deterministic order). */
  private formationTiles(target: TilePos, n: number, domain: 'ground' | 'water' | 'any'): TilePos[] {
    const st = this.st;
    const out: TilePos[] = [];
    if (n <= 0) return out;
    for (let d = 0; d <= 8 && out.length < n; d++) {
      for (let y = target.y - d; y <= target.y + d && out.length < n; y++) {
        if (y < 0 || y >= st.height) continue;
        for (let x = target.x - d; x <= target.x + d && out.length < n; x++) {
          if (x < 0 || x >= st.width) continue;
          if (Math.max(Math.abs(x - target.x), Math.abs(y - target.y)) !== d) continue;
          if (domain === 'ground' && !this.passable(y * st.width + x)) continue;
          if (domain === 'water' && !this.passableWater(y * st.width + x)) continue;
          out.push({ x, y });
        }
      }
    }
    while (out.length < n) out.push({ x: target.x, y: target.y });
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
    if (powerId === p.techTree.superweapon.id) return p.superweaponReady;
    const i = p.techTree.supportPowers.findIndex((sp) => sp.id === powerId);
    if (i < 0) return false;
    return p.powerCooldowns[i] === 0 && this.hasCompletedStructure(p, p.techTree.supportPowers[i].requiresStructure);
  }

  private cmdUsePower(player: PlayerState, cmd: UsePowerCommand): void {
    if (typeof cmd.powerId !== 'string' || !this.validTile(cmd.target)) return;
    if (!this.isPowerReady(player.id, cmd.powerId)) return;
    const tree = player.techTree;
    const isSuper = cmd.powerId === tree.superweapon.id;
    const def: PowerEffect & { id: string } = isSuper ? tree.superweapon : tree.supportPowers.find((sp) => sp.id === cmd.powerId)!;
    if (!this.applyPowerEffect(player, def, cmd.target)) return; // invalid target: nothing spent
    if (isSuper) {
      player.superweaponCharge = 0;
      player.superweaponReady = false;
    } else {
      const i = tree.supportPowers.findIndex((sp) => sp.id === cmd.powerId);
      player.powerCooldowns[i] = tree.supportPowers[i].cooldownTicks;
    }
  }

  /** Resolve a power effect at a tile. Returns false (nothing happens) for an invalid target. */
  private applyPowerEffect(p: PlayerState, fx: PowerEffect & { id: string }, t: TilePos): boolean {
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
          this.damage(e, fx.damage, null, p.id);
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
        });
        break;
      case 'spawn': {
        // Only onto open ground the player can currently see.
        const vis = this.visibility.get(p.id);
        const i = t.y * W + t.x;
        if (!vis || vis[i] !== 2 || !this.passable(i)) return false;
        for (const su of fx.units) {
          const ud = hasOwn(p.techTree.units, su.unitTypeId) ? p.techTree.units[su.unitTypeId] : undefined;
          if (!ud) continue;
          for (let k = 0; k < su.count; k++) {
            const spot = this.findFreeTileAround(t.x, t.y, 1, 1, 'ground', Math.max(1, fx.radiusTiles + 2)) ?? t;
            const u = this.spawnUnitNear(p, ud, { x: spot.x * S, y: spot.y * S, tileW: 1, tileH: 1 } as Entity);
            u.x = u.prevX = spot.x * S + HALF;
            u.y = u.prevY = spot.y * S + HALF;
          }
        }
        break;
      }
      case 'repair':
        for (const e of st.entities) {
          if (e.ownerId !== p.id || e.hp <= 0 || e.hp >= e.maxHp || e.transportId !== null || !inRadius(e, fx.radiusTiles)) continue;
          e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.floor((e.maxHp * fx.permille) / 1000)));
        }
        break;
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
        if (dx * dx + dy * dy <= rr * rr) this.damage(e, z.damagePerTick, null, z.ownerId);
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
    const counts = new Map<PlayerId, number>();
    for (const e of st.entities) {
      if (e.hp > 0 && !this.isTechStructure(e)) counts.set(e.ownerId, (counts.get(e.ownerId) ?? 0) + 1);
    }
    for (const p of st.players) {
      if (!p.defeated && !counts.get(p.id)) p.defeated = true;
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
    if (alive.length <= 1) {
      st.phase = 'finished';
      st.winnerId = alive.length === 1 ? alive[0].id : null;
    }
  }

  private updateFog(): void {
    const st = this.st;
    const W = st.width;
    const H = st.height;
    for (const p of st.players) {
      const vis = this.visibility.get(p.id);
      if (!vis) continue;
      for (let i = 0; i < vis.length; i++) if (vis[i] === 2) vis[i] = 1;
    }
    for (const z of this.zones) {
      if (z.kind !== 'reveal') continue;
      const vis = this.visibility.get(z.ownerId);
      if (!vis) continue;
      const r = z.radiusTiles;
      for (let dy = -r; dy <= r; dy++) {
        const y = z.y + dy;
        if (y < 0 || y >= H) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = z.x + dx;
          if (x < 0 || x >= W || dx * dx + dy * dy > r * r + r) continue;
          vis[y * W + x] = 2;
        }
      }
    }
    for (const e of st.entities) {
      if (e.hp <= 0 || e.transportId !== null) continue;
      const vis = this.visibility.get(e.ownerId);
      if (!vis) continue;
      const c = this.centerOf(e);
      const cx = Math.floor(c.x / S);
      const cy = Math.floor(c.y / S);
      const r = e.sightTiles + (e.kind === 'structure' ? Math.floor(Math.max(e.tileW, e.tileH) / 2) : 0);
      const r2 = r * r + r;
      for (let dy = -r; dy <= r; dy++) {
        const y = cy + dy;
        if (y < 0 || y >= H) continue;
        for (let dx = -r; dx <= r; dx++) {
          const x = cx + dx;
          if (x < 0 || x >= W || dx * dx + dy * dy > r2) continue;
          vis[y * W + x] = 2;
        }
      }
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
