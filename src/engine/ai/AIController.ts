/**
 * Skirmish AI. Pure TypeScript, deterministic (own Mulberry32 seeded from the match seed and the
 * bot's slot; never Math.random), and strictly read-only toward the Simulation: it only *returns*
 * ordinary commands (BUILD_STRUCTURE, BUILD_UNIT, MOVE, ATTACK, SET_RALLY, REPAIR, SELL, USE_POWER), which
 * the host submits through the same lockstep queue as a human player's. It never mutates state.
 *
 * Behaviour, re-evaluated every `thinkIntervalTicks`:
 *  - deploy the MCV, then follow a build order (with extra power plants on demand);
 *  - keep production structures busy (harvesters first, then weighted-random combat units);
 *  - repair damaged structures; rally new units to a staging point;
 *  - with `nativeArms`, once an enemy aircraft or drone was in sight, a few air defence vehicles among them;
 *  - from Regular on, Drone Teams behind the base (MatchConfig.drones, DroneForce.ts);
 *  - defend when enemies enter the base, otherwise attack in growing waves;
 *  - early on, raid each hostile nation in turn with a few quick units (MatchConfig.raids);
 *  - where the sea matters, build a fleet and land troops (MatchConfig.navies, Navy.ts);
 *  - fire support powers / the superweapon when ready (never onto a cluster with allied entities);
 *  - alliance awareness (backlog M4.4): only hostile nations are enemies, the army also defends
 *    allied construction yards near its own, and the President answers / makes alliance proposals
 *    with a fixed, RNG-free policy (aiDiplomacyStance);
 *  - subsystems run by the seat's current role mask, re-read every think: PREM builds / deploys /
 *    repairs, MINING keeps harvesters coming, MIL produces and commands the army, PRES fires powers
 *    and conducts diplomacy (an implicit or single AI seat holds every role, as before).
 * Country-agnostic: everything comes from the player's resolved tech tree and structure roles.
 */

import { TICK_RATE_HZ, type PlayerId, type TilePos } from '@/shared/types';
import { ALL_ROLES, ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, type RoleMask } from '@/shared/roles';
import { isMiningStructure, unitDuty } from '@/config/roles';
import {
  AI_AIRLIFT_RESERVE,
  AI_ALLY_ASSIST_RADIUS_TILES,
  AI_ALLY_SURPLUS_CREDITS,
  AI_BASE_RADIUS_TILES,
  AI_DEFENCE_OFFSET_TILES,
  AI_DRONE_FRONT_UNITS,
  AI_ESCORT_TILES,
  AI_FORM_UP_ABREAST,
  AI_FINISH_INTERVAL_TICKS,
  AI_FINISH_TIMES,
  AI_FORM_UP_LEAST,
  AI_FORM_UP_PATIENCE_TICKS,
  AI_FORM_UP_READY_PCT,
  AI_FORM_UP_TILES,
  AI_PRESS_DEFENCE_UNITS,
  AI_PRESS_EASE_PCT,
  AI_PRESS_FROM_TICK,
  AI_PRESS_LEAST_PCT,
  AI_PRESS_LEAST_UNITS,
  AI_STARVED_TICKS,
  aiProfiles,
  AI_PARTNER_HOME_GUARD,
  AI_PARTNER_JOIN_INTERVAL_TICKS,
  AI_PARTNER_JOIN_MIN_UNITS,
  AI_PLACEMENT_RADIUS_TILES,
  AI_PROPOSE_FROM_THINK,
  AI_CONTEST_INTERVAL_TICKS,
  AI_RAID_DUE_TICK,
  AI_RAID_INTERVAL_TICKS,
  AI_RAID_ROAD_PERCENT,
  AI_RAID_TICKS,
  AI_REPROPOSE_GAP_TICKS,
  AI_RETARGET_INTERVAL_THINKS,
  AI_ARMY_UNIT_PRICE,
  AI_BREAK_OFF_PCT,
  AI_BUILDING_STRENGTH,
  AI_CROWD,
  AI_FINISH_WEAK_TICK,
  AI_LEADER_PCT,
  AI_SIEGE_TILES,
  AI_SIEGE_UNITS,
  AI_SPARE_PCT,
  AI_TURN_TICKS,
  AI_AIR_GUARD_AGAIN_TICKS,
  AI_UNITS_PER_AIR_GUARD,
  type AIDifficulty,
  type DifficultyProfile,
} from '@/config/ai';
import { AIR_GUARD } from '@/config/arsenal';
import { LONG_GUNS } from '@/config/countries';
import { arcs } from '@/config/driving';
import { mayHit, plainReach, reachTo, reachToBuildings } from '@/config/reach';
import { AIRLIFT } from '@/config/supportPowers';
import type { UnitDefinition, WeaponDefinition } from '@/config/units';
import { airliftRefusal, airliftUnit, landingSpot, onOwnLand } from '../airlift';
import { MANY_NATIONS } from '@/config/maps/spawns';
import { MCV_UNIT_ID, MAX_UNITS_PER_COMMAND, NEUTRAL_OWNER_ID, PROPOSAL_TTL } from '../constants';
import type { LocalCommand } from '../LockstepLoop';
import { DroneForce, isDroneTeam } from './DroneForce';
import { Navy } from './Navy';
import { HASH_SEED, finalizeHash, hashInt, isqrt } from '../math';
import { Mulberry32 } from '../prng';
import type { MapEvent } from '../mapEvents';
import type { BuildableUnitInfo, Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, Terrain, entityCenter, isTerrainBuildable, isTerrainPassable, type Entity, type PlayerState } from '../types';

export { AI_DIFFICULTIES, type AIDifficulty } from '@/config/ai';

const BASE_RADIUS_TILES = AI_BASE_RADIUS_TILES;
const PLACEMENT_RADIUS_TILES = AI_PLACEMENT_RADIUS_TILES;
/** How far a spawn power's target may move off rock, water or a structure to open ground. */
const SPAWN_SEARCH_RADIUS_TILES = 6;
/** Idle units sharing a tile spread to free tiles within this radius (spreadIdle), this many per think. */
const SPREAD_RADIUS_TILES = 4;
const SPREAD_PER_THINK = 12;
const NAVAL_YARD_ID = 'naval_yard';
const RETARGET_INTERVAL_THINKS = AI_RETARGET_INTERVAL_THINKS;
/**
 * Seed mixer for a seat's join order within its nation (design (g)). Order 0 mixes in 0, so a
 * nation's single all-roles seat keeps the per-nation seed (and the golden hashes).
 */
const SEAT_ORDER_SEED_K2 = 0x85ebca6b;
/**
 * An attacker on an 'attack' order whose path is used up and that has not fired for this long is
 * stuck (its target cannot be reached from where it stands): it is retargeted like an idle one.
 */
const STUCK_ATTACK_TICKS = 200;
/**
 * An attacker firing for STUCK_ATTACK_TICKS at a target under repair that lost less than this share
 * of its max hp (permille) is stuck too (SIM_VERSION 59): the repair outheals it.
 */
const STUCK_PROGRESS_PERMILLE = 50;
/**
 * Economic collapse (SIM_VERSION 23): with no harvester, none queued and not enough credits for one,
 * the AI sells one spare structure at most this often until it can buy a harvester again.
 */
const COLLAPSE_SELL_INTERVAL_TICKS = 400;
/**
 * Build-order savings (SIM_VERSION 36): after saving this long for the same structure, only half of
 * its price is held back from combat units and repairs. A Hard AI under steady fire spent everything
 * on REPAIR below a 5000-credit reserve and queued no army for 10+ minutes (polish loop 27).
 */
const RESERVE_RELAX_TICKS = 2400;
/** A hostile unit that hit one of our structures this recently counts as a base intruder (SIM_VERSION 36). */
const SHELLING_MEMORY_TICKS = 100;
/** Most structures an AI repairs at once (SIM_VERSION 37). */
const AI_MAX_REPAIRS = 2;

/** Where the squad goes: an event on the map, or a building held against its nation. */
type SquadErrand = Pick<MapEvent, 'id' | 'x' | 'y' | 'endTick' | 'crates'> & { kind: MapEvent['kind'] | 'hold' };
/** Errands to held buildings are numbered from here, clear of every event's id. */
const FIRST_HOLD_ERRAND = 1_000_000;

export class AIController {
  /** The seat this controller commands as (commands carry it as playerId). */
  readonly playerId: string;
  /** The nation that seat commands (the PlayerState the AI reads and plays for). */
  readonly nationId: string;
  private readonly sim: Simulation;
  private readonly rng: Mulberry32;
  private readonly profile: DifficultyProfile;
  private readonly offset: number;
  private waveSize: number;
  /** Units committed to the current attack wave. */
  private readonly attackers = new Set<number>();
  private thinks = 0;
  /** Units sent to the event on the map (MatchConfig.mapEvents), and that event. */
  private readonly squad = new Set<number>();
  private squadEvent = -1;
  /** Units out on an early raid (MatchConfig.raids), how many have yet to leave, the nation they raid, when the last one left, and every nation raided so far. */
  private readonly raiders = new Set<number>();
  private raidersToGo = 0;
  private raidTarget: PlayerId | null = null;
  private raidSince = -1;
  private readonly raided = new Set<PlayerId>();
  private readonly navy: Navy;
  private readonly drones: DroneForce;
  /** The profile's build order, with a Naval Yard in it for a nation that goes to sea. */
  private readonly buildOrder: readonly string[];
  /** Whether there was a place for a Naval Yard, and the think that looked. */
  private navalSite = { think: -1, found: false };
  /** The wave that is forming up (MatchConfig.bigFights): the place of each unit by id, what it will attack, and until when it waits. */
  private forming: { places: Map<number, TilePos>; target: TilePos; until: number } | null = null;
  /** Sim tick the last attack wave was launched (-1 = none yet). */
  private lastWaveTick = -1;
  /** Rivals that earn nothing (DifficultyProfile.starves), and the tick that was first seen. */
  private readonly starved = new Map<PlayerId, number>();
  /** When the one big attack (DifficultyProfile.push) arrives; -1 = it has not gathered yet. */
  private pushTick = -1;
  /** Those of it still at home, by id: the slowest leave first, so that all arrive at pushTick together. */
  private readonly pushers = new Set<number>();
  private pushTarget: PlayerId = '';
  /** Sim tick fresh units last followed a wave (DifficultyProfile.reinforce); -1 = never. */
  private lastReinforceTick = -1;
  /** Attack waves launched so far (SIM_VERSION 24): waves take turns between the hostile nations. */
  private wavesSent = 0;
  /** Sim tick a partner AI last sent spare units to a human ally's fight (-1 = never; SIM_VERSION 43). */
  private lastJoinTick = -1;
  /** Sim tick this AI's last alliance offer ends (made tick + PROPOSAL_TTL; -1 = none; SIM_VERSION 63). */
  private offerEndsTick = -1;
  /**
   * Producer id -> what its last rally point was aimed by (stagingKey: base anchor and nearest hostile
   * spawn; SIM_VERSION 58). A new SET_RALLY goes out when that changes (the nation the rally faced
   * fell or became an ally, or the base moved), not just once per producer.
   */
  private rallied = new Map<number, number>();
  /**
   * Attacker id -> the target it is firing at, that target's hp when the window began and the tick
   * it began (SIM_VERSION 59). A wave firing at a target that heals as fast as it is hit (a repaired
   * refinery under rifle fire) made no progress for minutes and was never retargeted.
   */
  private readonly progress = new Map<number, { targetId: number; hp: number; sinceTick: number }>();
  /**
   * Enemy structures this AI has seen (a footprint tile in full vision at a think; polish loop 67). Its
   * powers aim only at these: a tile explored once while empty hid nothing built there later.
   */
  private readonly seenStructures = new Set<number>();
  /** Enemy units in sight at this think, for the Drone Teams (MatchConfig.drones). Nothing of it is kept, so it is not in the digest. */
  private seenUnits: Entity[] = [];
  /** An enemy aircraft or drone has been in sight (MatchConfig.nativeArms): from then on air defence vehicles come along. */
  private airSeen = false;
  /** When it last ordered an air defence vehicle (MatchConfig.drones). */
  private guardTick = -1;
  /** Structures whose crew the below-reserve vital rule started (SIM_VERSION 59): kept on up to 70% hp. */
  private readonly vitalCrews = new Set<number>();
  /** Structure the build-order reserve currently saves for, and the tick saving began (SIM_VERSION 36). */
  private savingFor: string | null = null;
  private savingSince = -1;
  /**
   * Nations led by a human (skirmish: every nation no AIController drives; online: nations with a
   * human seat). Unknown (undefined, as in the golden runs and checks) = none: the ally surplus rule
   * never applies.
   */
  private readonly humanNations: ReadonlySet<PlayerId> | undefined;

  /**
   * `seatId` is resolved to its nation through the sim's seats (an implicit seat's id is the nation
   * id, as in skirmish). Seed: the match seed mixed with the nation's slot (today's per-nation seed),
   * XOR imul(seat order, K2), so co-nation AI seats differ while a single seat keeps today's seed.
   */
  constructor(sim: Simulation, seatId: string, difficulty: AIDifficulty = 'normal', humanNations?: ReadonlySet<PlayerId>) {
    this.sim = sim;
    this.humanNations = humanNations;
    this.playerId = seatId;
    const nation = sim.nationOfSeat(seatId) ?? sim.findPlayer(seatId);
    this.nationId = nation?.id ?? seatId;
    const profiles = aiProfiles(sim.config);
    this.profile = Object.hasOwn(profiles, difficulty) ? profiles[difficulty] : profiles.normal;
    const slot = nation?.slot ?? 0;
    const order = sim.findSeat(seatId)?.order ?? 0;
    const seed = sim.config.matchSeed;
    this.rng = new Mulberry32((seed ^ Math.imul(slot + 1, 0x9e3779b1) ^ Math.imul(order, SEAT_ORDER_SEED_K2)) >>> 0);
    this.offset = (slot * 7) % this.profile.thinkIntervalTicks;
    this.waveSize = this.profile.firstWave;
    this.navy = new Navy(sim, this.profile);
    this.drones = new DroneForce(sim, this.nationId, Object.hasOwn(profiles, difficulty) ? difficulty : 'normal', (near) => this.nearestOpen(near, SPAWN_SEARCH_RADIUS_TILES, null));
    this.buildOrder = this.navy.enabled ? this.profile.buildOrder.flatMap((id) => (id === this.profile.navalYardAfter ? [id, NAVAL_YARD_ID] : [id])) : this.profile.buildOrder;
  }

  /**
   * Digest of the controller's private state for the 'ai' hash part (design (j)): rng state,
   * waveSize, thinks and the sorted attacker ids, plus the rallied producers' (id, staging key) pairs
   * sorted by id (they decide which SET_RALLY orders are issued), the vital repair crews and the
   * attackers' progress windows, sorted by id. Integer-only, independent of
   * insertion order.
   */
  stateDigest(): number {
    let h = HASH_SEED;
    h = hashInt(hashInt(hashInt(h, this.rng.state), this.waveSize), this.thinks);
    h = hashInt(h, this.lastWaveTick);
    h = hashInt(h, this.wavesSent);
    h = hashInt(h, this.savingSince);
    h = hashInt(h, this.lastJoinTick);
    h = hashInt(h, this.offerEndsTick);
    for (const [id, tick] of [...this.starved].sort((a, b) => (a[0] < b[0] ? -1 : 1))) h = hashInt(hashInt(h, 0x5354 + (this.sim.findPlayer(id)?.index ?? -1)), tick);
    const attackers = [...this.attackers].sort((a, b) => a - b);
    h = hashInt(h, attackers.length);
    for (const id of attackers) h = hashInt(h, id);
    const rallied = [...this.rallied].sort((a, b) => a[0] - b[0]);
    h = hashInt(h, rallied.length);
    for (const [id, key] of rallied) h = hashInt(hashInt(h, id), key);
    const crews = [...this.vitalCrews].sort((a, b) => a - b);
    h = hashInt(h, crews.length);
    for (const id of crews) h = hashInt(h, id);
    const progress = [...this.progress].sort((a, b) => a[0] - b[0]);
    h = hashInt(h, progress.length);
    for (const [id, p] of progress) h = hashInt(hashInt(hashInt(hashInt(h, id), p.targetId), p.hp), p.sinceTick);
    // SIM_VERSION 81; only in matches with events.
    if (this.squadEvent >= 0) {
      h = hashInt(hashInt(hashInt(h, 0x4d45), this.squadEvent), this.squad.size);
      for (const id of [...this.squad].sort((a, b) => a - b)) h = hashInt(h, id);
    }
    // SIM_VERSION 84; only in matches with early raids.
    if (this.raided.size > 0) {
      h = hashInt(hashInt(hashInt(hashInt(h, 0x5244), this.raidSince), this.raidersToGo), this.raiders.size);
      h = hashInt(h, this.sim.state.players.findIndex((p) => p.id === this.raidTarget));
      for (const p of this.sim.state.players) h = hashInt(h, this.raided.has(p.id) ? 1 : 0);
      for (const id of [...this.raiders].sort((a, b) => a - b)) h = hashInt(h, id);
    }
    // SIM_VERSION 88; only once the big attack has gathered.
    if (this.pushTick >= 0) {
      h = hashInt(hashInt(hashInt(h, 0x5055), this.pushTick), this.pushers.size);
      for (const id of [...this.pushers].sort((a, b) => a - b)) h = hashInt(h, id);
    }
    // SIM_VERSION 91; only once units have followed a wave.
    if (this.lastReinforceTick >= 0) h = hashInt(hashInt(h, 0x5246), this.lastReinforceTick);
    // SIM_VERSION 93; only while a wave forms up.
    if (this.forming) {
      const { places, target, until } = this.forming;
      h = hashInt(hashInt(hashInt(hashInt(hashInt(h, 0x464c), target.x), target.y), until), places.size);
      for (const [id, p] of [...places].sort((a, b) => a[0] - b[0])) h = hashInt(hashInt(hashInt(h, id), p.x), p.y);
    }
    // SIM_VERSION 86; only once a navy has sailed.
    h = this.navy.digest(h);
    // Polish loop 67, only once any is seen: runs before then hash as before.
    if (this.seenStructures.size) {
      const seen = [...this.seenStructures].sort((a, b) => a - b);
      h = hashInt(hashInt(h, 0x5353), seen.length);
      for (const id of seen) h = hashInt(h, id);
    }
    if (this.airSeen) h = hashInt(h, 0x4149);
    if (this.guardTick >= 0) h = hashInt(hashInt(h, 0x4147), this.guardTick);
    return finalizeHash(h);
  }

  /** Call once after every simulated tick; returns the commands to submit for this player. */
  update(): LocalCommand[] {
    const sim = this.sim;
    const me = sim.findPlayer(this.nationId);
    if (!me || me.defeated || sim.state.phase !== 'running') return [];
    if ((sim.tick + this.offset) % this.profile.thinkIntervalTicks !== 0) return [];
    this.thinks++;
    // Subsystems by the seat's current roles (re-read every think: ASSIGN_ROLE, CLAIM_VACANT_ROLE
    // and SEAT_LEFT move roles between seats). An unknown seat plays the whole nation, as before.
    const seat = sim.findSeat(this.playerId);
    if (seat && !seat.active) return [];
    const roles: RoleMask = seat ? seat.roles : ALL_ROLES;
    const out: LocalCommand[] = [];
    this.noteSeenStructures(me);
    if (roles === 0) return out;
    if (roles & ROLE_PRESIDENT) this.diplomacy(me, out);
    const own = sim.state.entities.filter((e) => e.ownerId === me.id && e.hp > 0 && e.transportId === null);
    const yard = own.find((e) => e.kind === 'structure' && me.techTree.structures[e.typeId]?.role === 'construction');
    if (roles & ROLE_PREMIER) {
      if (yard) {
        if (!this.sellForHarvester(me, own, yard, out)) this.buildStructures(me, own, yard, out);
      } else if (!this.sellForMcv(me, own, out)) this.deployMcv(me, own, out);
    }
    // Without a yard the base still has an anchor (its first live completed structure, else the
    // spawn tile), so factories keep producing (an MCV first, to rebuild the yard) and powers fire.
    const anchor = yard ? this.centerOf(yard) : this.baseAnchor(me, own);
    // A collapsed economy keeps its money for a harvester (SIM_VERSION 27): no REPAIR drain.
    if (roles & (ROLE_PREMIER | ROLE_MINING) && !this.collapsed(me, own)) this.repair(me, own, roles, out);
    let forDrones = 0;
    if (roles & ROLE_MILITARY && this.drones.enabled) {
      // The economy comes first: nothing while it has collapsed, nor out of the price of a missing harvester.
      const bank = this.collapsed(me, own) ? 0 : me.credits - this.reserve(me, own).harvester;
      forDrones = this.drones.command(me, own, { anchor, enemy: this.enemySpawn(me), front: this.frontOf(me, own) }, { units: this.seenUnits, structures: this.seenStructures }, bank, out);
    }
    if (roles & (ROLE_PREMIER | ROLE_MINING | ROLE_MILITARY)) this.produce(me, own, anchor, !yard, roles, forDrones, out);
    if (roles & ROLE_MILITARY) this.manageArmy(me, own, yard ?? null, out);
    if (this.profile.usePowers && roles & ROLE_PRESIDENT) this.usePowers(me, own, anchor, out);
    return out;
  }

  // -------------------------------------------------------------------------
  // Diplomacy (design (g), backlog M4.4). No RNG: a pure function of hashed sim state and `thinks`.
  // Only the nation that speaks for its alliance (itself when solo) answers or proposes; the AI
  // never leaves, vetoes or reassigns roles.
  // -------------------------------------------------------------------------

  private diplomacy(me: PlayerState, out: LocalCommand[]): void {
    const sim = this.sim;
    if (sim.state.diplomacy === 'locked' || sim.allianceLeadId(me.id) !== me.id) return;
    // Incoming proposals, in nation index order.
    const live: PlayerState[] = [];
    for (const q of sim.state.players) if (q !== me && sim.proposalTicksLeft(q.id, me.id) > 0) live.push(q);
    let accepted: PlayerState | null = null;
    if (live.length) {
      const allowed = (q: PlayerState) => sim.proposalBlock(me.id, q.id) === null;
      if (me.blocId !== null) {
        // Bloc-aligned: the first bloc mate whose offer the rules allow; outsiders are declined.
        // While our own offer is live, bloc mates wait for its answer or expiry (SIM_VERSION 56,
        // playtest 9): a direct proposal from one human no longer jumps the offer made to the other.
        const offerLive = sim.state.players.some((q) => q !== me && sim.proposalTicksLeft(me.id, q.id) > 0);
        accepted = offerLive ? null : (live.find((q) => q.blocId === me.blocId && allowed(q)) ?? null);
      } else {
        // Non-aligned: the strongest proposer the rules allow (ties: lowest index).
        let bestS = -1;
        for (const q of live) {
          if (!allowed(q)) continue;
          const s = nationStrength(sim, q.id);
          if (s > bestS) {
            bestS = s;
            accepted = q;
          }
        }
      }
      for (const q of live) {
        if (q === accepted) out.push({ type: 'RESPOND_ALLIANCE', from: q.id, accept: true });
        // Bloc mates the rules allow wait for the next think (one acceptance per think).
        else if (!(me.blocId !== null && q.blocId === me.blocId && allowed(q))) out.push({ type: 'RESPOND_ALLIANCE', from: q.id, accept: false });
      }
    }
    if (accepted || sim.state.diplomacy !== 'open' || me.blocId === null || this.thinks < AI_PROPOSE_FROM_THINK) return;
    // 'open' play: propose to a hostile, solo bloc mate the rules allow, one nation at a time
    // (SIM_VERSION 32): while any of our offers is live we wait for its answer or expiry, so two
    // humans never race to accept the same AI and the slower one is not shut out.
    // SIM_VERSION 43 (playtest 7): the weakest such nation (the AI sides with the underdog), ties in
    // an order rotated by the match seed. Before, the lowest index always won: the host got every
    // offer and a guest was left 1 vs 2 in every match.
    for (const q of sim.state.players) if (q !== me && sim.proposalTicksLeft(me.id, q.id) > 0) return;
    // An offer that just ended (expired, or answered) is not followed by another at once (playtest 11).
    if (this.offerEndsTick >= 0 && sim.state.tick < this.offerEndsTick + AI_REPROPOSE_GAP_TICKS) return;
    const players = sim.state.players;
    const n = players.length;
    const rot = sim.config.matchSeed >>> 0;
    let pick: PlayerState | null = null;
    let pickS = 0;
    let pickRank = 0;
    for (let k = 0; k < n; k++) {
      const q = players[k];
      if (q === me || q.defeated || q.blocId !== me.blocId || !sim.isHostile(me.id, q.id)) continue;
      // Solo by live members: a defeated ally keeps its frozen membership but fills no slot (polish loop 39).
      let liveMembers = 0;
      for (const id of sim.allianceMembers(q.id)) if (!sim.getPlayer(id).defeated) liveMembers++;
      if (liveMembers !== 1) continue;
      if (sim.proposalBlock(me.id, q.id) !== null) continue;
      const strength = nationStrength(sim, q.id);
      const rank = (k + (rot % n)) % n;
      if (!pick || strength < pickS || (strength === pickS && rank < pickRank)) {
        pick = q;
        pickS = strength;
        pickRank = rank;
      }
    }
    if (pick) {
      out.push({ type: 'PROPOSE_ALLIANCE', to: pick.id });
      this.offerEndsTick = sim.state.tick + PROPOSAL_TTL;
    }
  }

  // -------------------------------------------------------------------------
  // Base building
  // -------------------------------------------------------------------------

  private centerOf(e: Entity): TilePos {
    return { x: Math.floor(e.x / S) + Math.floor(e.tileW / 2), y: Math.floor(e.y / S) + Math.floor(e.tileH / 2) };
  }

  /** Base centre without a yard: the first live completed structure (id order), else the spawn tile. */
  private baseAnchor(me: PlayerState, own: Entity[]): TilePos {
    const s = own.find((e) => e.kind === 'structure' && e.complete && !this.sim.isTechStructure(e));
    return s ? this.centerOf(s) : { x: me.spawn.x, y: me.spawn.y };
  }

  private deployMcv(me: PlayerState, own: Entity[], out: LocalCommand[]): void {
    const yardId = me.techTree.structureIds.find((id) => me.techTree.structures[id].role === 'construction');
    if (!yardId) return;
    const def = me.techTree.structures[yardId];
    for (const u of own) {
      if (u.kind !== 'unit' || u.typeId !== MCV_UNIT_ID || u.order !== 'idle') continue;
      const ux = Math.floor(u.x / S);
      const uy = Math.floor(u.y / S);
      for (let dy = 0; dy < def.footprint.h; dy++) {
        for (let dx = 0; dx < def.footprint.w; dx++) {
          const pos = { x: ux - dx, y: uy - dy };
          if (this.sim.canPlaceStructure(me.id, yardId, pos)) {
            out.push({ type: 'BUILD_STRUCTURE', structureTypeId: yardId, position: pos });
            return;
          }
        }
      }
      // Blocked where it stands: drive a few tiles toward open ground and retry next think.
      if (u.path.length === 0) {
        out.push({ type: 'MOVE', unitIds: [u.id], target: { x: ux + this.rng.range(-3, 3), y: uy + this.rng.range(-3, 3) } });
      }
      return;
    }
  }

  private nextStructure(me: PlayerState, own: Entity[]): string | null {
    const tree = me.techTree;
    const count = (id: string) => own.filter((e) => e.kind === 'structure' && e.typeId === id).length;
    // Power first if the next consumer would push the base into low power.
    const margin = me.powerProduced - me.powerConsumed;
    const powerId = tree.structureIds.find((id) => tree.structures[id].role === 'power');
    const need = new Map<string, number>();
    for (const id of this.buildOrder) {
      if (!tree.structures[id] || (id === NAVAL_YARD_ID && !this.hasNavalSite(me, own))) continue;
      need.set(id, (need.get(id) ?? 0) + 1);
      if (count(id) < need.get(id)!) {
        const def = tree.structures[id];
        if (powerId && def.power < 0 && margin + def.power < 0) return powerId;
        return id;
      }
    }
    if (powerId && margin < 0) return powerId;
    return null;
  }

  /** A Naval Yard stands, or there is a place for one now: without one the build order goes on without it. */
  private hasNavalSite(me: PlayerState, own: Entity[]): boolean {
    if (own.some((e) => e.kind === 'structure' && e.typeId === NAVAL_YARD_ID)) return true;
    if (this.navalSite.think !== this.thinks) {
      const yard = own.find((e) => e.kind === 'structure' && me.techTree.structures[e.typeId]?.role === 'construction');
      const site = yard ? this.findSpot(me, NAVAL_YARD_ID, yard, true) : null;
      this.navalSite = { think: this.thinks, found: site !== null };
    }
    return this.navalSite.found;
  }

  /** The nation's harvester unit (its refinery's free unit) and its cost, or null. */
  private harvesterOf(me: PlayerState): { id: string; cost: number; producedBy: string | null } | null {
    const tree = me.techTree;
    const id = tree.structureIds.map((s) => tree.structures[s]).find((d) => d.role === 'refinery')?.freeUnit ?? null;
    const def = id ? tree.units[id] : undefined;
    return id && def ? { id, cost: def.cost, producedBy: def.producedBy ?? null } : null;
  }

  /**
   * True when the economy has collapsed: no harvester lives or is paid for in a queue, and the
   * credits cannot restore income. With a refinery and the harvester's producer standing that means
   * the credits cannot buy a harvester. With either lost (and neither being rebuilt; polish loop 21:
   * the AI froze forever with a refinery but no factory, or with neither) it means they cannot buy
   * the cheapest way back: a refinery (it comes with a free harvester), or the producer plus a
   * harvester when a refinery still stands.
   */
  private collapsed(me: PlayerState, own: Entity[]): boolean {
    const h = this.harvesterOf(me);
    if (!h || h.producedBy === null) return false;
    const tree = me.techTree;
    const isRefinery = (e: Entity) => e.kind === 'structure' && tree.structures[e.typeId]?.role === 'refinery';
    const isProducer = (e: Entity) => e.kind === 'structure' && tree.structures[e.typeId]?.productionQueue === h.producedBy;
    const refinery = own.some((e) => e.complete && isRefinery(e));
    const producer = own.some((e) => e.complete && isProducer(e));
    // Only a live or paid-for harvester counts (SIM_VERSION 27): an unpaid queued one can never be
    // paid without income, so it must not keep the AI from selling.
    const harvesting = own.some(
      (e) => (e.kind === 'unit' && e.typeId === h.id) || (e.kind === 'structure' && e.productionActive && e.productionQueue[0] === h.id),
    );
    if (refinery && producer) return me.credits < h.cost && !harvesting;
    if (refinery && harvesting) return false;
    // A refinery or producer under construction is the way back already.
    if (own.some((e) => !e.complete && (isRefinery(e) || isProducer(e)))) return false;
    let refineryCost = Infinity;
    let producerCost = Infinity;
    for (const id of tree.structureIds) {
      const def = tree.structures[id];
      if (def.role === 'refinery') refineryCost = Math.min(refineryCost, def.cost);
      if (def.productionQueue === h.producedBy) producerCost = Math.min(producerCost, def.cost);
    }
    const restore = refinery ? Math.min(refineryCost, producerCost + h.cost) : refineryCost;
    return restore !== Infinity && me.credits < restore;
  }

  /**
   * Economic collapse (SIM_VERSION 23): sell the least essential structure that refunds the most,
   * at most once per COLLAPSE_SELL_INTERVAL_TICKS, so a harvester can be bought again. Support
   * structures first, then the superweapon site (SIM_VERSION 42: the biggest refund, and its power
   * draw freed can make a plant sellable), then defences, then a power plant the base can spare,
   * then a spare refinery (SIM_VERSION 42; the one nearest the yard is kept), then a factory that
   * cannot build the harvester; never the yard, the last refinery or the harvester's factory. Only
   * while nothing is under construction. Returns true when it sold.
   */
  private sellForHarvester(me: PlayerState, own: Entity[], yard: Entity, out: LocalCommand[]): boolean {
    if (!this.collapsed(me, own)) return false;
    if (own.some((e) => e.kind === 'structure' && !e.complete)) return false;
    const tree = me.techTree;
    const h = this.harvesterOf(me)!;
    const role = (e: Entity) => tree.structures[e.typeId]?.role;
    // The refinery to keep: nearest the yard (squared tile distance, then id).
    const refineries = own.filter((e) => e.kind === 'structure' && e.complete && role(e) === 'refinery');
    const yc = this.centerOf(yard);
    let keep: Entity | null = null;
    let keepD = 0;
    for (const r of refineries) {
      const c = this.centerOf(r);
      const d = (c.x - yc.x) * (c.x - yc.x) + (c.y - yc.y) * (c.y - yc.y);
      if (!keep || d < keepD) {
        keep = r;
        keepD = d;
      }
    }
    return this.sellOne(me, own, out, [
      (e) => role(e) === 'support',
      (e) => role(e) === 'superweapon',
      (e) => role(e) === 'defense',
      this.sparePower(me),
      (e) => role(e) === 'refinery' && refineries.length > 1 && e !== keep,
      // Last: a factory that cannot build the harvester (barracks, airfield, naval yard).
      (e) => {
        const def = tree.structures[e.typeId];
        return def?.role === 'production' && !!def.productionQueue && def.productionQueue !== h.producedBy;
      },
    ]);
  }

  /**
   * No construction yard (SIM_VERSION 42): with no MCV alive or queued, its producer standing and
   * every other prerequisite met, but too few credits for it, sell the most valuable structure that
   * is not the MCV's producer (superweapon, support, defence, spare power, other factories), at most
   * once per COLLAPSE_SELL_INTERVAL_TICKS, so the MCV that rebuilds the base can be bought. The
   * selling code was unreachable without a yard, so such a remnant sat idle until razed.
   */
  private sellForMcv(me: PlayerState, own: Entity[], out: LocalCommand[]): boolean {
    const tree = me.techTree;
    if (!Object.hasOwn(tree.units, MCV_UNIT_ID)) return false;
    const mcv = tree.units[MCV_UNIT_ID];
    if (me.credits >= mcv.cost) return false;
    if (own.some((e) => (e.kind === 'unit' && e.typeId === MCV_UNIT_ID) || (e.kind === 'structure' && e.productionQueue.includes(MCV_UNIT_ID)))) return false;
    // Only funds stand in the way (a missing prerequisite cannot be rebuilt without a yard).
    const info = this.sim.getBuildableUnits(me.id).find((b) => b.def.id === MCV_UNIT_ID);
    if (!info || info.available || info.reason !== 'Insufficient funds') return false;
    const prereqs = new Set(mcv.prerequisites);
    const role = (e: Entity) => tree.structures[e.typeId]?.role;
    // Keep the MCV's producer and its prerequisites (selling them would block the MCV again).
    const spare = (e: Entity) => !prereqs.has(e.typeId) && tree.structures[e.typeId]?.productionQueue !== mcv.producedBy;
    return this.sellOne(me, own, out, [
      (e) => spare(e) && role(e) === 'superweapon',
      (e) => spare(e) && role(e) === 'support',
      (e) => spare(e) && role(e) === 'defense',
      (e) => spare(e) && this.sparePower(me)(e),
      (e) => spare(e) && role(e) === 'production',
    ]);
  }

  /** A power plant the base can do without (its output is not needed by the current draw). */
  private sparePower(me: PlayerState): (e: Entity) => boolean {
    const margin = me.powerProduced - me.powerConsumed;
    return (e) => {
      const def = me.techTree.structures[e.typeId];
      return def?.role === 'power' && margin - Math.max(0, def.power) >= 0;
    };
  }

  /**
   * Sell the completed structure (no tech building) with the highest sell value in the first tier
   * that has one (ties: the earliest in entity order), unless a sale was made less than
   * COLLAPSE_SELL_INTERVAL_TICKS ago. Returns true when it sold.
   */
  private sellOne(me: PlayerState, own: Entity[], out: LocalCommand[], tiers: ((e: Entity) => boolean)[]): boolean {
    const sim = this.sim;
    if (me.lastSellTick >= 0 && sim.tick - me.lastSellTick < COLLAPSE_SELL_INTERVAL_TICKS) return false;
    for (const tier of tiers) {
      let best: Entity | null = null;
      let bestV = 0;
      for (const e of own) {
        if (e.kind !== 'structure' || !e.complete || sim.isTechStructure(e) || !tier(e)) continue;
        const v = sim.sellValue(e);
        if (v > bestV) {
          best = e;
          bestV = v;
        }
      }
      if (best) {
        out.push({ type: 'SELL', structureId: best.id });
        return true;
      }
    }
    return false;
  }

  private buildStructures(me: PlayerState, own: Entity[], yard: Entity, out: LocalCommand[]): void {
    // One construction at a time keeps money flowing into units too.
    if (own.some((e) => e.kind === 'structure' && !e.complete)) return;
    // Collapsed economy: the money goes to a harvester first (no rebuilding what was just sold).
    if (this.collapsed(me, own)) return;
    const id = this.nextStructure(me, own);
    if (!id) return;
    // A refinery but no live harvester: build only with a harvester's price to spare, unless no
    // harvester can be bought anyway (its producer is gone; polish loop 21) or this structure is
    // the way back (the producer, or a refinery with its free harvester).
    const h = this.harvesterOf(me);
    if (h && !own.some((e) => e.kind === 'unit' && e.typeId === h.id)) {
      const tree = me.techTree;
      const refinery = own.some((e) => e.kind === 'structure' && e.complete && tree.structures[e.typeId]?.role === 'refinery');
      const canBuy = own.some((e) => e.kind === 'structure' && e.complete && tree.structures[e.typeId]?.productionQueue === h.producedBy);
      const def = tree.structures[id];
      const restores = def?.role === 'refinery' || (h.producedBy !== null && def?.productionQueue === h.producedBy);
      if (canBuy && !restores && refinery && me.credits < h.cost + (def?.cost ?? 0)) return;
    }
    const info = this.sim.getBuildableStructures(me.id).find((b) => b.def.id === id);
    if (!info?.available) return;
    const pos = this.findSpot(me, id, yard);
    if (pos) out.push({ type: 'BUILD_STRUCTURE', structureTypeId: id, position: pos });
  }

  /** Nearest valid spot around the yard, keeping a 1-tile lane around footprints when possible. */
  private findSpot(me: PlayerState, structureId: string, yard: Entity, ignoreFunds = false): TilePos | null {
    const sim = this.sim;
    const st = sim.state;
    const def = me.techTree.structures[structureId];
    const { w, h } = def.footprint;
    const yx = Math.floor(yard.x / S) + Math.floor(yard.tileW / 2);
    const yy = Math.floor(yard.y / S) + Math.floor(yard.tileH / 2);
    // Refineries go toward the nearest ore; everything else hugs the yard.
    let ax = yx;
    let ay = yy;
    if (def.role === 'refinery') {
      const ore = this.nearestOre(yx, yy, PLACEMENT_RADIUS_TILES + 6);
      if (ore) {
        ax = Math.floor((yx + ore.x) / 2);
        ay = Math.floor((yy + ore.y) / 2);
      }
    } else if (def.role === 'defense') {
      // Defences cover the approach: offset from the yard toward the nearest hostile spawn.
      const foe = this.nearestHostileSpawn(me, yx, yy);
      if (foe) {
        const dx = foe.x - yx;
        const dy = foe.y - yy;
        const len = Math.max(1, isqrt(dx * dx + dy * dy));
        ax = yx + Math.trunc((dx * AI_DEFENCE_OFFSET_TILES) / len);
        ay = yy + Math.trunc((dy * AI_DEFENCE_OFFSET_TILES) / len);
      }
    }
    const candidates: { x: number; y: number; d: number }[] = [];
    // The ground and the build area rule out most places, before anything is sorted or asked of the simulation one by one.
    // A Construction Yard is unpacked from its vehicle, wherever that stands.
    const zone = def.role === 'construction' ? null : sim.getBuildZone(me.id);
    const mayHold = (x: number, y: number): boolean => {
      let near = zone === null;
      for (let ty = y; ty < y + h; ty++)
        for (let i = ty * st.width + x; i < ty * st.width + x + w; i++) {
          if (st.structureGrid[i] !== 0 || !(def.placement === 'water' ? st.tiles[i] === Terrain.Water : isTerrainBuildable(st.tiles[i]))) return false;
          near ||= zone?.[i] === 1;
        }
      return near;
    };
    for (let dy = -PLACEMENT_RADIUS_TILES; dy <= PLACEMENT_RADIUS_TILES; dy++) {
      for (let dx = -PLACEMENT_RADIUS_TILES; dx <= PLACEMENT_RADIUS_TILES; dx++) {
        const x = yx + dx;
        const y = yy + dy;
        if (x < 1 || y < 1 || x + w >= st.width || y + h >= st.height) continue;
        if (!mayHold(x, y)) continue;
        const cx = x + (w >> 1) - ax;
        const cy = y + (h >> 1) - ay;
        candidates.push({ x, y, d: cx * cx + cy * cy });
      }
    }
    candidates.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
    // Own ground units standing on a spot would have to be pushed out: prefer spots without them.
    const occupied = new Set<number>();
    for (const u of st.entities) {
      if (u.kind === 'unit' && u.ownerId === me.id && u.hp > 0 && u.layer !== 'air' && u.transportId === null) {
        occupied.add(Math.floor(u.y / S) * st.width + Math.floor(u.x / S));
      }
    }
    const hasUnits = (x: number, y: number) => {
      for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) if (occupied.has(ty * st.width + tx)) return true;
      return false;
    };
    let fallback: TilePos | null = null;
    for (const c of candidates) {
      if (!(ignoreFunds ? sim.canPlaceStructureIgnoringFunds(me.id, structureId, c) : sim.canPlaceStructure(me.id, structureId, c))) continue;
      if (def.placement === 'water' && !this.navy.leadsToEnemy(me, c)) continue;
      if (this.laneClear(c.x, c.y, w, h) && !hasUnits(c.x, c.y)) return { x: c.x, y: c.y };
      fallback ??= { x: c.x, y: c.y };
    }
    return fallback;
  }

  /**
   * Tie-break rank of nation `p` as seen from `me` (lower wins): a hash of the match seed and both
   * indexes (SIM_VERSION 60). Ties went to the lowest index, so on a square map every AI staged and
   * built its defences toward slots 0 / 2, and slots 1 / 3 won 8 of 8 AI-only games.
   */
  private tieRank(me: PlayerState, p: PlayerState): number {
    return finalizeHash(hashInt(hashInt(hashInt(HASH_SEED, this.sim.config.matchSeed >>> 0), me.index), p.index));
  }

  /** Spawn of the nearest hostile, undefeated nation (ties: tieRank), or null. */
  private nearestHostileSpawn(me: PlayerState, x: number, y: number): TilePos | null {
    let best: PlayerState | null = null;
    let bestD = 0;
    for (const p of this.sim.state.players) {
      if (p.id === me.id || p.defeated || !this.sim.isHostile(me.id, p.id)) continue;
      const dx = p.spawn.x - x;
      const dy = p.spawn.y - y;
      const d = dx * dx + dy * dy;
      if (!best || d < bestD || (d === bestD && this.tieRank(me, p) < this.tieRank(me, best))) {
        best = p;
        bestD = d;
      }
    }
    return best ? best.spawn : null;
  }

  private laneClear(x: number, y: number, w: number, h: number): boolean {
    const st = this.sim.state;
    for (let ty = y - 1; ty <= y + h; ty++) {
      for (let tx = x - 1; tx <= x + w; tx++) {
        if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height) return false;
        if (st.structureGrid[ty * st.width + tx] !== 0) return false;
      }
    }
    return true;
  }

  private nearestOre(x: number, y: number, radius: number): TilePos | null {
    const st = this.sim.state;
    let best: TilePos | null = null;
    let bestD = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 0 || ty < 0 || tx >= st.width || ty >= st.height) continue;
        if (st.ore[ty * st.width + tx] === 0) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) {
          bestD = d;
          best = { x: tx, y: ty };
        }
      }
    }
    return best;
  }

  /** PREM repairs any structure; a MINING-only seat its mining-duty structures (design (b) REPAIR). */
  private repair(me: PlayerState, own: Entity[], roles: RoleMask, out: LocalCommand[]): void {
    const tree = me.techTree;
    const mayRepair = (e: Entity) => (roles & ROLE_PREMIER) !== 0 || (!!tree.structures[e.typeId] && isMiningStructure(tree.structures[e.typeId]));
    const structures = own.filter((e) => e.kind === 'structure' && e.complete && mayRepair(e));
    // A vital crew whose structure finished, fell or was called off by its owner is forgotten.
    if (this.vitalCrews.size) {
      const repairing = new Set<number>();
      for (const e of structures) if (e.repairing) repairing.add(e.id);
      for (const id of [...this.vitalCrews]) if (!repairing.has(id)) this.vitalCrews.delete(id);
    }
    // Repairs spend only above the build-order reserve (SIM_VERSION 36). Below it, running repairs
    // are called off too (SIM_VERSION 37): an order stays on until full hp, so under steady fire
    // every repairing building took credits in small steps forever and no unit price was ever met.
    // Only a badly hit construction yard or refinery keeps its crew.
    if (me.credits - this.reserve(me, own).reserve < 300) {
      const vitalRole = (e: Entity) => {
        const role = tree.structures[e.typeId]?.role;
        return role === 'construction' || role === 'refinery';
      };
      const vital = (e: Entity) => vitalRole(e) && e.hp * 10 < e.maxHp * 4;
      // A crew this rule started stays on up to 70% (SIM_VERSION 59): called off at 40%, it was
      // restarted after the next hit, 237 REPAIR orders in 200 s with the refinery held at 40%.
      const kept = (e: Entity) => vital(e) || (this.vitalCrews.has(e.id) && e.hp * 10 < e.maxHp * 7);
      const stop = structures.filter((e) => e.repairing && !kept(e)).map((e) => e.id);
      if (stop.length) out.push({ type: 'REPAIR', structureIds: stop, enabled: false });
      for (const id of stop) this.vitalCrews.delete(id);
      // A badly hit yard or refinery with no crew gets one even below the reserve (SIM_VERSION 40):
      // losing the yard ends the build order the reserve is saved for.
      const vitalRoom = AI_MAX_REPAIRS - structures.filter((e) => e.repairing && kept(e)).length;
      const start = structures
        .filter((e) => !e.repairing && vital(e))
        .sort((a, b) => a.hp * b.maxHp - b.hp * a.maxHp || a.id - b.id)
        .slice(0, Math.max(0, vitalRoom))
        .map((e) => e.id);
      if (start.length) out.push({ type: 'REPAIR', structureIds: start, enabled: true });
      for (const id of start) this.vitalCrews.add(id);
      return;
    }
    // At most AI_MAX_REPAIRS crews at once (SIM_VERSION 37), worst hp share first, so the AI cannot
    // commit its whole income to repairs again.
    const room = AI_MAX_REPAIRS - structures.filter((e) => e.repairing).length;
    if (room <= 0) return;
    const ids = structures
      .filter((e) => !e.repairing && e.hp * 10 < e.maxHp * 7)
      .sort((a, b) => a.hp * b.maxHp - b.hp * a.maxHp || a.id - b.id)
      .slice(0, room)
      .map((e) => e.id);
    if (ids.length) out.push({ type: 'REPAIR', structureIds: ids, enabled: true });
  }

  // -------------------------------------------------------------------------
  // Production
  // -------------------------------------------------------------------------

  /**
   * `rebuildYard`: the nation has no construction yard. Unless an MCV already exists (on the field
   * or queued), one producer that can build it queues one first so deployMcv can rebuild the base.
   * `forDrones`: credits its Drone Teams need for the launches they are at.
   */
  private produce(me: PlayerState, own: Entity[], anchor: TilePos, rebuildYard: boolean, roles: RoleMask, forDrones: number, out: LocalCommand[]): void {
    const tree = me.techTree;
    const harvesterId = tree.structureIds.map((id) => tree.structures[id]).find((d) => d.role === 'refinery')?.freeUnit ?? null;
    const refineries = own.filter((e) => e.kind === 'structure' && tree.structures[e.typeId]?.role === 'refinery' && e.complete).length;
    // Queued harvesters count too (SIM_VERSION 27), so idle factories do not each queue one.
    let harvesters = 0;
    for (const e of own) {
      if (!harvesterId) break;
      if (e.kind === 'unit' && e.typeId === harvesterId) harvesters++;
      else if (e.kind === 'structure') for (const q of e.productionQueue) if (q === harvesterId) harvesters++;
    }
    // Credits not yet committed to a harvester queued in this think (two factories never share them).
    let budget = me.credits;
    const { extraHarvestersPerRefinery, extraHarvesters = 0, extraHarvestersAmongMany = extraHarvesters } = this.profile;
    const many = this.sim.state.players.filter((p) => p.id !== NEUTRAL_OWNER_ID).length >= MANY_NATIONS;
    const wantHarvesters = refineries * (1 + extraHarvestersPerRefinery) + (refineries ? (many ? extraHarvestersAmongMany : extraHarvesters) : 0);
    const { nextId, reserve } = this.reserve(me, own);
    // Credits above the reserve not yet committed in this think (SIM_VERSION 30): every unit queued
    // below spends from it, so several idle factories together cannot eat the reserve.
    let spendable = me.credits - reserve - forDrones;
    // Only units this seat's roles may queue (unit duty); every unit with all roles, as before.
    const buildable = this.sim.getBuildableUnits(me.id).filter((b) => (unitDuty(b.def) & roles) !== 0);
    const staging = this.stagingPoint(me, anchor);
    // What the staging point is aimed by: the base anchor and the nearest hostile spawn. A rally is
    // re-sent when either changes (not when a new building merely nudges the open tile it lands on).
    const W = this.sim.state.width;
    const enemy = this.enemySpawn(me);
    const stagingKey = (anchor.y * W + anchor.x) * (W * this.sim.state.height + 1) + (enemy ? enemy.y * W + enemy.x + 1 : 0);
    // Producers that are gone (destroyed, sold or captured) are forgotten.
    if (this.rallied.size) {
      const ownIds = new Set<number>();
      for (const e of own) if (e.kind === 'structure') ownIds.add(e.id);
      for (const id of [...this.rallied.keys()]) if (!ownIds.has(id)) this.rallied.delete(id);
    }
    // A human's ally with its build order done and money piling up spends it on an army (playtest 4
    // batch 2: an Easy partner hoarded $23,475 behind the Easy army caps).
    // Not for a capped (Easy / Medium) AI while a human-led nation is its enemy (SIM_VERSION 44;
    // playtest 7: a Recruit AI allied with one human in open diplomacy built 37 units in 8 minutes
    // and raided the other, idle human): its caps keep it gentle toward that newcomer.
    const surplus =
      !nextId &&
      me.credits >= AI_ALLY_SURPLUS_CREDITS &&
      this.alliedWithHuman(me) &&
      !(this.profile.maxArmy > 0 && this.hostileToHuman(me));
    // An army cap that grows over the game (SIM_VERSION 40, Medium): +maxArmyGrowth every 2 minutes
    // past the first attack tick, up to maxArmyCeiling.
    let maxArmy = this.profile.maxArmy;
    if (maxArmy > 0 && this.profile.maxArmyGrowth > 0 && this.sim.tick > this.profile.firstAttackTick) {
      const steps = Math.floor((this.sim.tick - this.profile.firstAttackTick) / (TICK_RATE_HZ * 120));
      maxArmy = Math.min(this.profile.maxArmyCeiling, maxArmy + steps * this.profile.maxArmyGrowth);
    }
    // The one big attack gathers beyond the usual caps.
    const push = this.gatheringPush(me);
    if (push) maxArmy = Math.max(maxArmy, push.units + 2);
    const buyBest = this.profile.surplusBuysBest && me.credits >= AI_ALLY_SURPLUS_CREDITS;
    const maxRange = this.profile.maxUnitRangeTiles && this.profile.maxUnitRangeTiles + (this.sim.config.longGuns === true ? LONG_GUNS.rangeTiles : 0);
    const { siege } = this.profile;
    // With weapons of their own a trooper or a helicopter may reach further: only a gun that shells a defence in an arc from beyond its reach is kept back.
    const withinLimit = (w: WeaponDefinition) => maxRange === 0 || reachToBuildings(w) <= maxRange || (this.sim.config.nativeArms === true && !arcs(w));
    const isSiege = (w: WeaponDefinition | null | undefined) => !!w && arcs(w) && reachToBuildings(w) > maxRange;
    // Those being built count, so that two War Factories do not order one each for the last place.
    let siegeLeft = siege && maxRange > 0 && this.sim.tick >= siege.fromTick ? siege.most : 0;
    if (siegeLeft > 0) for (const e of own) for (const id of e.kind === 'unit' ? [e.typeId] : e.productionQueue) if (isSiege(tree.units[id]?.weapon)) siegeLeft--;
    // Recruit's early probes are light (SIM_VERSION 55): no tanks before heavyArmorFromTick.
    const heavyOk = this.sim.tick >= this.profile.heavyArmorFromTick;
    // A collapsed economy spends only on the harvester (SIM_VERSION 59): sale money went to infantry.
    const broke = this.collapsed(me, own);
    // Its price is kept from everything else: a tank costs less, and would always be bought first.
    let guard = broke ? null : this.airGuardWanted(own, buildable);
    if (guard) spendable -= guard.cost;
    let crew = broke || harvesters < wantHarvesters ? null : this.drones.wanted(buildable, this.armyOf(own).length);
    let wantMcv =
      rebuildYard &&
      !own.some((e) => (e.kind === 'unit' && e.typeId === MCV_UNIT_ID) || (e.kind === 'structure' && e.productionQueue.includes(MCV_UNIT_ID)));

    for (const prod of own) {
      if (prod.kind !== 'structure' || !prod.complete) continue;
      const sdef = tree.structures[prod.typeId];
      if (!sdef?.productionQueue) continue;
      if (sdef.placement === 'water') {
        if (!this.navy.enabled || broke || prod.productionQueue.length > 0) continue;
        const ship = this.navy.nextShip(own, buildable, spendable);
        if (!ship) continue;
        out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: ship.id });
        spendable -= ship.cost;
        continue;
      }
      if ((roles & ROLE_MILITARY) !== 0 && this.rallied.get(prod.id) !== stagingKey) {
        this.rallied.set(prod.id, stagingKey);
        out.push({ type: 'SET_RALLY', structureIds: [prod.id], target: staging });
      }
      let queued = prod.productionQueue.length;
      // A collapsed economy drops the unpaid combat units it queued earlier (SIM_VERSION 64): the head
      // was paid as soon as a sale brought the credits in, so the money for the harvester went to a
      // tank and the AI ended with nothing left to sell. Unpaid items refund nothing and cost nothing.
      if (broke && queued > 0) {
        for (let k = queued - 1; k >= 0; k--) {
          const id = prod.productionQueue[k];
          if (id === harvesterId || id === MCV_UNIT_ID || (k === 0 && prod.productionActive)) continue;
          out.push({ type: 'CANCEL_QUEUE_ITEM', producerId: prod.id, index: k, unitTypeId: id });
          queued--;
        }
      }
      if (queued > 0) continue;
      if (wantMcv) {
        const mcv = buildable.find((b) => b.available && b.def.id === MCV_UNIT_ID && b.def.producedBy === sdef.productionQueue);
        if (mcv) {
          out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: MCV_UNIT_ID });
          budget -= mcv.def.cost;
          spendable -= mcv.def.cost;
          wantMcv = false;
          continue;
        }
      }
      const options = buildable.filter(
        (b) => b.available && b.def.producedBy === sdef.productionQueue && b.def.id !== MCV_UNIT_ID && !b.def.transportCapacity,
      );
      if (harvesterId && harvesters < wantHarvesters) {
        const h = options.find((b) => b.def.id === harvesterId);
        if (h && budget >= h.def.cost) {
          out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: harvesterId });
          budget -= h.def.cost;
          spendable -= h.def.cost;
          harvesters++;
          continue;
        }
      }
      if (broke) continue;
      if (guard && guard.producedBy === sdef.productionQueue) {
        if (spendable < 0) continue;
        out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: guard.id });
        if (this.sim.config.drones) this.guardTick = this.sim.tick;
        guard = null;
        continue;
      }
      if (crew && crew.producedBy === sdef.productionQueue && spendable >= crew.cost) {
        out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: crew.id });
        spendable -= crew.cost;
        crew = null;
        continue;
      }
      if (!surplus && !push && this.profile.capArmyAtWave && this.armySize(this.homeArmy(own)) >= this.waveSize) continue;
      // A surplus lifts the cap only to partnerMaxArmy (SIM_VERSION 49; playtest 8: a Recruit partner
      // fielded 72+ units and won matches on its own).
      const cap = surplus ? (maxArmy > 0 && this.profile.partnerMaxArmy > 0 ? Math.max(maxArmy, this.profile.partnerMaxArmy) : 0) : maxArmy;
      if (cap > 0 && this.armySize(this.armyOf(own)) >= cap) continue;
      // Easy keeps to units a newcomer's turret and starting army can answer (SIM_VERSION 42).
      const combat = options.filter(
        (b) =>
          b.def.weapon && !isDroneTeam(b.def) && b.def.id !== AIR_GUARD.id && spendable >= b.def.cost && (withinLimit(b.def.weapon) || (siegeLeft > 0 && isSiege(b.def.weapon))) && (heavyOk || b.def.armorClass !== 'heavy'),
      );
      if (!combat.length) continue;
      if (buyBest) {
        // A banked surplus buys the dearest unit on offer (SIM_VERSION 40, Medium); ties by id.
        let best = combat[0];
        for (const c of combat) if (c.def.cost > best.def.cost || (c.def.cost === best.def.cost && c.def.id < best.def.id)) best = c;
        out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: best.def.id });
        spendable -= best.def.cost;
        continue;
      }
      // Weighted toward pricier (stronger) units, deterministic via the AI's own PRNG.
      let total = 0;
      for (const c of combat) total += Math.max(1, Math.floor(c.def.cost / 100));
      let roll = this.rng.nextInt(total);
      let pick = combat[0];
      for (const c of combat) {
        roll -= Math.max(1, Math.floor(c.def.cost / 100));
        if (roll < 0) {
          pick = c;
          break;
        }
      }
      out.push({ type: 'BUILD_UNIT', producerId: prod.id, unitTypeId: pick.def.id });
      if (isSiege(pick.def.weapon)) siegeLeft--;
      spendable -= pick.def.cost;
    }
  }

  /**
   * Credits held back from combat units and repairs, the structure they are saved for, and how much of them is for a missing harvester.
   * Keep the next structure's full price while the build order is unfinished (SIM_VERSION 18): a
   * capped reserve let combat units eat every credit above it, so a structure dearer than the cap
   * (the 5000-credit superweapon site) was never affordable for a hard AI's many producers. After
   * RESERVE_RELAX_TICKS saving for the same structure only half is kept (SIM_VERSION 36), so a base
   * whose income cannot reach the full price still builds an army.
   * Short of harvesters (SIM_VERSION 23): keep one harvester's price too, so combat buys cannot
   * starve the rebuild of the economy.
   */
  private reserve(me: PlayerState, own: Entity[]): { nextId: string | null; reserve: number; harvester: number } {
    const tree = me.techTree;
    const nextId = this.nextStructure(me, own);
    if (nextId !== this.savingFor) {
      this.savingFor = nextId;
      this.savingSince = nextId ? this.sim.tick : -1;
    }
    let reserve = nextId ? (tree.structures[nextId]?.cost ?? 0) : 0;
    if (nextId && this.sim.tick - this.savingSince > RESERVE_RELAX_TICKS) reserve >>= 1;
    const building = reserve;
    const harvesterId = tree.structureIds.map((id) => tree.structures[id]).find((d) => d.role === 'refinery')?.freeUnit ?? null;
    if (harvesterId) {
      let refineries = 0;
      let harvesters = 0;
      // Only a live or paid-for harvester counts, as in collapsed() (SIM_VERSION 59): an unpaid
      // queued one released its price to combat buys, so a collapsed AI spent every sale on infantry.
      for (const e of own) {
        if (e.kind === 'unit' && e.typeId === harvesterId) harvesters++;
        else if (e.kind === 'structure') {
          if (tree.structures[e.typeId]?.role === 'refinery' && e.complete) refineries++;
          if (e.productionActive && e.productionQueue[0] === harvesterId) harvesters++;
        }
      }
      if (harvesters < refineries) reserve += tree.units[harvesterId]?.cost ?? 0;
    }
    return { nextId, reserve, harvester: reserve - building };
  }

  /** True when a live human-led nation (see humanNations) is allied with and not hostile to `me`. */
  private alliedWithHuman(me: PlayerState): boolean {
    const humans = this.humanNations;
    if (!humans?.size) return false;
    return this.sim.state.players.some((p) => !p.defeated && humans.has(p.id) && isFriendlyOther(this.sim, me.id, p.id));
  }

  /** A human-led nation (not defeated) is hostile to this AI's nation (SIM_VERSION 44). */
  private hostileToHuman(me: PlayerState): boolean {
    const humans = this.humanNations;
    if (!humans?.size) return false;
    return this.sim.state.players.some((p) => !p.defeated && p.id !== me.id && humans.has(p.id) && this.sim.isHostile(me.id, p.id));
  }

  /**
   * A gathering point a few tiles from the base anchor (the yard's centre) toward the nearest enemy. With three sides or more it is
   * the base itself: the armies of two neighbours gathered in sight of one another and were both gone by minute 4.
   */
  private stagingPoint(me: PlayerState, anchor: TilePos): TilePos {
    const st = this.sim.state;
    const yx = anchor.x;
    const yy = anchor.y;
    const enemy = this.enemySpawn(me);
    if (!enemy) return { x: yx, y: yy + 4 };
    const dx = enemy.x - yx;
    const dy = enemy.y - yy;
    const len = Math.max(1, Math.abs(dx) + Math.abs(dy));
    const ahead = this.manySided(me) ? 0 : 7;
    const want = {
      x: Math.min(st.width - 1, Math.max(0, yx + Math.trunc((dx * ahead) / len))),
      y: Math.min(st.height - 1, Math.max(0, yy + Math.trunc((dy * ahead) / len))),
    };
    // The point may fall on a structure (playtest 6: a partner's staging tile was inside its own war
    // factory, so every unit stopped on the one free tile beside it): use the nearest open tile.
    return this.nearestOpen(want, SPAWN_SEARCH_RADIUS_TILES, null) ?? want;
  }

  /**
   * Nearest tile to `t` (ring by ring, scan order, up to `radius`) with passable terrain, no structure
   * and (when `taken` is given) not in `taken` (tile indices).
   */
  private nearestOpen(t: TilePos, radius: number, taken: ReadonlySet<number> | null): TilePos | null {
    const st = this.sim.state;
    const W = st.width;
    for (let r = 0; r <= radius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = t.x + dx;
          const y = t.y + dy;
          if (x < 0 || y < 0 || x >= W || y >= st.height) continue;
          const i = y * W + x;
          if (isTerrainPassable(st.tiles[i]) && st.structureGrid[i] === 0 && !taken?.has(i)) return { x, y };
        }
      }
    }
    return null;
  }

  /**
   * Idle home units stacked on one tile spread to free tiles nearby (playtest 6: 41 partner units sat
   * on one tile and looked like a single sprite). Ground units only; at most SPREAD_PER_THINK moves.
   */
  private spreadIdle(own: Entity[], home: Entity[], out: LocalCommand[]): void {
    const W = this.sim.state.width;
    const tileIdx = (e: Entity) => Math.floor(e.y / S) * W + Math.floor(e.x / S);
    const taken = new Set<number>();
    for (const e of own) if (e.kind === 'unit' && e.layer !== 'air') taken.add(tileIdx(e));
    const seen = new Set<number>();
    let moves = 0;
    for (const u of home) {
      if (u.order !== 'idle' || u.layer === 'air') continue;
      const i = tileIdx(u);
      if (!seen.has(i)) {
        seen.add(i);
        continue;
      }
      const spot = this.nearestOpen({ x: i % W, y: Math.floor(i / W) }, SPREAD_RADIUS_TILES, taken);
      if (!spot) continue;
      taken.add(spot.y * W + spot.x);
      out.push({ type: 'MOVE', unitIds: [u.id], target: spot });
      if (++moves >= SPREAD_PER_THINK) return;
    }
  }

  /** Spawn of the nearest hostile, undefeated nation to our spawn (ties: tieRank), or null. */
  private enemySpawn(me: PlayerState): TilePos | null {
    let best: PlayerState | null = null;
    let bestD = Infinity;
    for (const p of this.sim.state.players) {
      if (p.defeated || !this.sim.isHostile(me.id, p.id)) continue;
      const d = (p.spawn.x - me.spawn.x) ** 2 + (p.spawn.y - me.spawn.y) ** 2;
      if (d < bestD || (d === bestD && best && this.tieRank(me, p) < this.tieRank(me, best))) {
        bestD = d;
        best = p;
      }
    }
    return best ? best.spawn : null;
  }

  // -------------------------------------------------------------------------
  // Army
  // -------------------------------------------------------------------------

  /**
   * A live target of a nation still in the match. A defeated (surrendered / abandoned) nation's inert
   * structures are left on the map but are not worth a wave (SIM_VERSION 19).
   */
  private isEnemy(me: PlayerState, e: Entity): boolean {
    return (
      this.sim.isHostile(me.id, e.ownerId) &&
      e.ownerId !== '' &&
      e.hp > 0 &&
      e.transportId === null &&
      !this.sim.isTechStructure(e) &&
      !this.sim.findPlayer(e.ownerId)?.defeated
    );
  }

  /** Combat ground units the AI commands (no MCV, naval or transports, and no Drone Team: that never goes along with an attack). */
  private armyOf(own: Entity[]): Entity[] {
    return own.filter((e) => {
      if (e.kind !== 'unit' || e.typeId === MCV_UNIT_ID || e.naval || this.navy.isRider(e.id)) return false;
      const d = this.sim.getUnitDef(e);
      return !!d?.weapon && !isDroneTeam(d) && !e.flight && !d.transportCapacity;
    });
  }

  /**
   * How much of an army cap these units fill. With MatchConfig.nativeArms by price: nations' own weapons cost from a third less to a third
   * more, and by heads a nation of dear units got the larger army for the same cap (a Recruit's price did not matter at all).
   */
  private armySize(army: Entity[]): number {
    if (this.sim.config.nativeArms !== true) return army.length;
    return Math.floor(army.reduce((sum, e) => sum + (this.sim.getUnitDef(e)?.cost ?? 0), 0) / AI_ARMY_UNIT_PRICE);
  }

  /** Where the army that is out attacking stands: the one of its land units with as many further from home as nearer. Null = hardly anybody is out. */
  private frontOf(me: PlayerState, own: Entity[]): TilePos | null {
    const away = (u: Entity) => (u.x - me.spawn.x * S) ** 2 + (u.y - me.spawn.y * S) ** 2;
    const out = own.filter((u) => this.attackers.has(u.id) && u.layer !== 'air').sort((a, b) => away(a) - away(b) || a.id - b.id);
    return out.length < AI_DRONE_FRONT_UNITS ? null : this.centerOf(out[out.length >> 1]);
  }

  /** Army units not committed to an attack wave. */
  private homeArmy(own: Entity[]): Entity[] {
    return this.armyOf(own).filter((u) => !this.attackers.has(u.id) && !this.squad.has(u.id) && !this.raiders.has(u.id));
  }

  /** A building a rival holds to win (MatchConfig.objective), as a place for the squad to go; a new squad every so often. */
  private contestedGoal(): SquadErrand | null {
    const { sim } = this;
    const goal = sim.objectiveStatus?.goal;
    if (goal?.kind !== 'hold' || !sim.isHostile(this.nationId, goal.nationId)) return null;
    const site = sim.state.entities.find((e) => e.typeId === goal.structureId && e.hp > 0 && sim.isAllied(e.ownerId, goal.nationId));
    if (!site) return null;
    const { tick } = sim.state;
    const turn = Math.floor(tick / AI_CONTEST_INTERVAL_TICKS);
    return { id: FIRST_HOLD_ERRAND + turn, x: Math.floor(site.x / S) + site.tileW, y: Math.floor(site.y / S), endTick: Number.MAX_SAFE_INTEGER, kind: 'hold', crates: [] };
  }

  /**
   * Prizes on the map (MatchConfig.mapEvents): a few home units go for the current event, and come home when it
   * is over. Returns the army without them. No RNG, so matches without events are untouched.
   */
  private sendSquad(army: Entity[], out: LocalCommand[]): Entity[] {
    const { mapEvents, tick } = this.sim.state;
    const event: SquadErrand | undefined = this.contestedGoal() ?? mapEvents.find((e) => e.overTick < 0);
    const size = this.profile.eventSquad;
    if (!event && this.squad.size === 0) return army;
    const alive = new Set(army.map((u) => u.id));
    for (const id of [...this.squad]) if (!alive.has(id)) this.squad.delete(id);
    const members = () => army.filter((u) => this.squad.has(u.id));
    if (!event || (event.id !== this.squadEvent && this.squad.size > 0)) {
      const home = members();
      const me = this.sim.findPlayer(this.nationId);
      if (home.length && me) out.push({ type: 'MOVE', unitIds: home.map((u) => u.id), target: this.nearestOpen(me.spawn, SPAWN_SEARCH_RADIUS_TILES, null) ?? me.spawn, attackMove: true });
      this.squad.clear();
      return army;
    }
    const site = { x: event.x, y: event.y };
    const far = (u: Entity, t: TilePos) => (u.x - t.x * S) ** 2 + (u.y - t.y * S) ** 2;
    if (event.id !== this.squadEvent) {
      const free = army.filter((u) => !this.attackers.has(u.id) && u.layer !== 'air' && !u.drive && !this.airOnly(u) && (u.order === 'idle' || u.order === 'move'));
      // The home keeps at least as many as leave.
      if (tick >= event.endTick - 600 || free.length < size * 2) return army;
      free.sort((a, b) => far(a, site) - far(b, site) || a.id - b.id);
      for (const u of free.slice(0, size)) this.squad.add(u.id);
      this.squadEvent = event.id;
    }
    const left = event.crates.filter((c) => c.takenBy === null);
    members().forEach((u, i) => {
      if (u.order === 'attack' || u.drive) return;
      const crate = left.length ? [...left].sort((a, b) => far(u, a) - far(u, b) || a.x - b.x || a.y - b.y)[Math.min(i, left.length - 1)] : null;
      const goal = crate ? { x: crate.x, y: crate.y } : site;
      const heads = u.order === 'move' && u.moveTarget && Math.max(Math.abs(u.moveTarget.x - goal.x), Math.abs(u.moveTarget.y - goal.y)) <= (event.kind === 'convoy' ? 4 : 0);
      if (heads || (u.order === 'idle' && far(u, goal) <= (crate ? S * S : 4 * S * S))) return;
      out.push({ type: 'MOVE', unitIds: [u.id], target: goal, attackMove: true });
    });
    return army.filter((u) => !this.squad.has(u.id));
  }

  /**
   * Early raids (MatchConfig.raids): a few of the quickest home units leave, each in time to reach an enemy base at
   * AI_RAID_DUE_TICK, so nobody waits for the first big wave to meet somebody. Every nation is raided first by the
   * hostile AI nearest to it, and by that one alone; after that an AI raids the others in turn (see raidPlan).
   * Returns the army without the raiders. No RNG, so matches without the setting are untouched.
   */
  private sendRaid(me: PlayerState, army: Entity[], out: LocalCommand[]): Entity[] {
    const sim = this.sim;
    if (sim.config.raids !== true) return army;
    const alive = new Set(army.map((u) => u.id));
    for (const id of [...this.raiders]) if (!alive.has(id)) this.raiders.delete(id);
    const victim = this.raidTarget !== null ? sim.findPlayer(this.raidTarget) : undefined;
    if (this.raiders.size > 0 && (!victim || victim.defeated || !sim.isHostile(me.id, victim.id) || sim.tick - this.raidSince >= AI_RAID_TICKS)) {
      for (const id of this.raiders) this.attackers.add(id);
      this.raiders.clear();
      this.raidersToGo = 0;
    }
    if (this.raiders.size > 0) {
      // Arrived, or held up: the nearest thing of the nation they came for.
      const idle = army.filter((u) => this.raiders.has(u.id) && !u.drive && sim.tick - this.raidSince > TICK_RATE_HZ && (u.order === 'idle' || this.isStuckAttacking(u)));
      if (idle.length) this.attackNearestEach(idle, sim.state.entities.filter((e) => e.ownerId === victim?.id && this.isEnemy(me, e)), out, true, true);
    }
    this.launchRaid(me, army, out);
    return army.filter((u) => !this.raiders.has(u.id));
  }

  /**
   * The hostile nations in the order this AI raids them: those it is the nearest hostile AI to (players first, who
   * have nobody else to meet), then the rest from its own slot on. `late`: it is nearest to nobody and waits a turn.
   */
  private raidPlan(me: PlayerState): { order: PlayerState[]; late: number } {
    const sim = this.sim;
    const { players } = sim.state;
    const human = (p: PlayerState) => this.humanNations?.has(p.id) === true;
    const live = (p: PlayerState, of: PlayerState) => !p.defeated && sim.isHostile(of.id, p.id);
    const at = players.indexOf(me);
    const hostile = [...players.slice(at + 1), ...players.slice(0, at)].filter((p) => live(p, me));
    const gap = (a: PlayerState, b: PlayerState) => (a.spawn.x - b.spawn.x) ** 2 + (a.spawn.y - b.spawn.y) ** 2;
    const mine = hostile.filter((p) => !players.some((q) => q !== me && !human(q) && live(q, p) && (gap(q, p) < gap(me, p) || (gap(q, p) === gap(me, p) && q.slot < me.slot))));
    const order = [...mine.filter(human), ...mine.filter((p) => !human(p)), ...hostile.filter((p) => !mine.includes(p))];
    return { order, late: mine.length ? 0 : 1 };
  }

  /** Ticks a unit needs, as an AI reckons it, from this nation's start to another's. */
  private travelTicks(me: PlayerState, to: PlayerState, u: Entity): number {
    const line = isqrt((to.spawn.x - me.spawn.x) ** 2 + (to.spawn.y - me.spawn.y) ** 2) * S;
    return Math.floor((line * AI_RAID_ROAD_PERCENT) / (100 * Math.max(1, this.sim.getUnitDef(u)?.speed ?? 0)));
  }

  private launchRaid(me: PlayerState, army: Entity[], out: LocalCommand[]): void {
    const sim = this.sim;
    const opening = this.raidersToGo === 0;
    const sent = this.raided.size - (opening ? 0 : 1);
    if (sent >= this.profile.maxRaids || (!this.profile.partnerWaves && this.alliedWithHuman(me))) return;
    const { order, late } = this.raidPlan(me);
    const target = order.find((p) => (opening ? !this.raided.has(p.id) : p.id === this.raidTarget));
    if (!target) return;
    const speed = (u: Entity) => Math.max(1, sim.getUnitDef(u)?.speed ?? 0);
    const due = AI_RAID_DUE_TICK + (sent + late) * AI_RAID_INTERVAL_TICKS;
    const party = army
      .filter((u) => !this.attackers.has(u.id) && !this.squad.has(u.id) && !this.raiders.has(u.id) && u.layer !== 'air' && !u.drive && !this.airOnly(u) && (u.order === 'idle' || u.order === 'move'))
      .sort((a, b) => speed(b) - speed(a) || a.id - b.id)
      .slice(0, opening ? this.profile.raidUnits : this.raidersToGo)
      .filter((u) => sim.tick + this.travelTicks(me, target, u) >= due);
    if (!party.length) return;
    if (opening) {
      // The last raid's survivors fight on with the waves.
      for (const id of this.raiders) this.attackers.add(id);
      this.raiders.clear();
      this.raidersToGo = this.profile.raidUnits;
      this.raidTarget = target.id;
      this.raided.add(target.id);
    }
    for (const u of party) this.raiders.add(u.id);
    this.raidersToGo -= party.length;
    this.raidSince = sim.tick;
    out.push({ type: 'MOVE', unitIds: party.map((u) => u.id), target: { x: target.spawn.x, y: target.spawn.y }, attackMove: true });
  }

  /**
   * The level's one big attack (DifficultyProfile.push) and the nation it is for, while it gathers; null before and
   * after. Every nation gets it from the hostile AI nearest to it alone (raidPlan), players first. Partners that send
   * no waves of their own make none.
   */
  private gatheringPush(me: PlayerState): { units: number; due: boolean; victim: PlayerState } | null {
    const { push, partnerWaves } = this.profile;
    const { tick } = this.sim;
    if (!push || this.pushTick >= 0 || tick < push.tick || (!partnerWaves && this.alliedWithHuman(me))) return null;
    const { order, late } = this.raidPlan(me);
    return late || !order.length ? null : { units: push.units, due: tick >= push.tick + push.gatherTicks, victim: order[0] };
  }

  private manageArmy(me: PlayerState, own: Entity[], yard: Entity | null, out: LocalCommand[]): void {
    const sim = this.sim;
    if (this.navy.enabled) {
      const mayAttack = this.profile.partnerWaves || !this.alliedWithHuman(me);
      const targets = sim.state.entities.filter((e) => this.isEnemy(me, e));
      const free = this.homeArmy(own);
      for (const u of this.navy.command(me, own, targets, free, mayAttack, this.attackers.size > 0, this.thinks % RETARGET_INTERVAL_THINKS === 0, out)) this.attackers.add(u.id);
    }
    const army = this.sendSquad(this.sendRaid(me, this.armyOf(own), out), out);
    const alive = new Set(army.map((e) => e.id));
    const hadAttackers = this.attackers.size;
    for (const id of [...this.attackers]) if (!alive.has(id)) this.attackers.delete(id);
    this.trackProgress(army);
    // A wave wiped out to the last unit (SIM_VERSION 36): the next one is smaller, so a crippled AI
    // keeps attacking instead of waiting for an army it can no longer afford. Only when the home army
    // cannot field the current size (SIM_VERSION 54): a healthy AI ping-ponged 7 -> 9 -> 7 for the
    // whole match while 70+ units idled at home.
    if (hadAttackers > 0 && this.attackers.size === 0 && this.homeArmy(own).length < this.waveSize) {
      this.waveSize = Math.max(this.profile.firstWave, this.waveSize - 2 * this.profile.waveGrowth);
    }
    const enemies = sim.state.entities.filter((e) => this.isEnemy(me, e));
    if (!enemies.length || !army.length) return;

    // Defence: enemy units inside the base pull every non-attacking unit. Only intruders some unit
    // of the army can engage count: an aircraft or an unarmed transport the army cannot hit must not
    // freeze the AI's waves for good.
    let defending = false;
    // Without a yard (SIM_VERSION 60) the base is centred on baseAnchor's structure: the home army sat
    // idle while raiders razed the war factory that builds the MCV to rebuild the yard.
    const anchor = yard ?? own.find((e) => e.kind === 'structure' && e.complete && !sim.isTechStructure(e)) ?? null;
    {
      // Ally assist (design (g)): the scan also covers allied construction yards near our own.
      const r = BASE_RADIUS_TILES * S;
      const centres = (anchor ? [anchor, ...this.alliedYardsNear(me, anchor)] : []).map((y) => ({
        x: y.x + ((y.tileW * S) >> 1),
        y: y.y + ((y.tileH * S) >> 1),
      }));
      // Units shelling one of our structures from beyond the radius count too (SIM_VERSION 36):
      // artillery at 17+ tiles hit the outer buildings indefinitely while the army sat idle.
      const ownStructureIds = new Set<number>();
      for (const e of own) if (e.kind === 'structure') ownStructureIds.add(e.id);
      const intruders = enemies.filter(
        (e) =>
          e.kind === 'unit' &&
          (centres.some((c) => (e.x - c.x) ** 2 + (e.y - c.y) ** 2 <= r * r) ||
            (e.lastFireTargetId !== null && ownStructureIds.has(e.lastFireTargetId) && sim.tick - e.lastFireTick <= SHELLING_MEMORY_TICKS)) &&
          army.some((u) => sim.canEngage(u, e)),
      );
      // SIM_VERSION 39: defenders attack-move to the intruder (an explicit ATTACK had no leash, so one
      // fast unit driving in and back out pulled the whole home army across the map), and home units
      // that chased a non-intruder out of the base are sent back to the yard.
      const inBase = (e: Entity) => centres.some((c) => (e.x - c.x) ** 2 + (e.y - c.y) ** 2 <= r * r);
      const intruderIds = new Set(intruders.map((e) => e.id));
      const recall: number[] = [];
      for (const u of army) {
        if (this.attackers.has(u.id) || u.order !== 'attack' || u.targetId === null || intruderIds.has(u.targetId) || inBase(u)) continue;
        const t = sim.getEntity(u.targetId);
        if (!t || inBase(t)) continue;
        // Not while it answers fire (SIM_VERSION 64): the recall is a plain MOVE, so a unit shot at
        // just outside the base walked home without firing back (a raider could kite the defenders).
        if (u.retaliateUntil > sim.tick) continue;
        const tw = t.kind === 'unit' ? sim.getUnitDef(t)?.weapon : undefined;
        if (tw && mayHit(tw, u)) {
          const reach = reachTo(tw, u) * S + (S >> 1);
          if ((u.x - t.x) ** 2 + (u.y - t.y) ** 2 <= reach * reach) continue;
        }
        recall.push(u.id);
      }
      if (recall.length && centres.length) {
        const c = centres[0];
        out.push({ type: 'MOVE', unitIds: recall.slice(0, MAX_UNITS_PER_COMMAND), target: { x: Math.floor(c.x / S), y: Math.floor(c.y / S) } });
      }
      if (intruders.length) {
        const defenders = army.filter((u) => !this.attackers.has(u.id) && (u.order === 'idle' || u.order === 'move'));
        this.attackNearestEach(defenders, intruders, out, false, true);
        defending = true;
      }
    }

    // Units sent out this think (SIM_VERSION 54): their MOVE has not run yet, so they still read
    // 'idle' and the retarget step below must not override the wave's target in the same think.
    const launched = new Set<number>();
    // Attack waves (not while defending the base).
    const home = army.filter((u) => !this.attackers.has(u.id));
    const push = this.gatheringPush(me);
    if (push && !defending && home.length && (push.due || home.length >= push.units)) {
      const party = home.slice(0, push.units);
      for (const u of party) this.pushers.add(u.id);
      this.pushTick = sim.tick + Math.max(...party.map((u) => this.travelTicks(me, push.victim, u)));
      this.pushTarget = push.victim.id;
    }
    if (this.pushers.size) {
      for (const id of [...this.pushers]) if (!alive.has(id)) this.pushers.delete(id);
      const victim = sim.findPlayer(this.pushTarget);
      const leaving = victim ? home.filter((u) => this.pushers.has(u.id) && sim.tick + this.travelTicks(me, victim, u) >= this.pushTick) : [];
      const target = leaving.length ? this.waveTarget(me, enemies.filter((e) => e.ownerId === this.pushTarget), leaving) : null;
      if (target) {
        const ids = leaving.map((u) => u.id);
        for (const id of ids) {
          this.pushers.delete(id);
          this.attackers.add(id);
          launched.add(id);
        }
        out.push({ type: 'MOVE', unitIds: ids, target: this.centerOf(target), attackMove: true });
        this.lastWaveTick = sim.tick;
      } else if (!victim || victim.defeated || !sim.isHostile(me.id, victim.id)) this.pushers.clear();
    }
    this.sendFormed(army, launched, out);
    const worth = this.worthAttacking(me, own, enemies);
    this.breakOff(me, army, worth, out);
    const waveReady =
      !defending &&
      !this.forming &&
      !push &&
      this.pushers.size === 0 &&
      sim.tick >= this.profile.firstAttackTick && (this.lastWaveTick < 0 || sim.tick - this.lastWaveTick >= this.profile.waveIntervalTicks);
    // A partner AI (SIM_VERSION 43) sends everything but a small home guard: its surplus army
    // otherwise piled up at home while waves of 3-6 trickled out.
    const partner = this.alliedWithHuman(me);
    this.watchStarved(enemies);
    const beaten = !defending && !partner && !push && !this.forming && home.length ? this.beatenRival(worth ? enemies.filter((e) => worth.finish.has(e.ownerId)) : enemies, army) : null;
    const last = beaten && this.waveTarget(me, enemies.filter((e) => e.ownerId === beaten), home);
    if (last) {
      const ids = home.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id);
      for (const id of ids) {
        this.attackers.add(id);
        launched.add(id);
      }
      if (!(worth && this.formUp(home.slice(0, MAX_UNITS_PER_COMMAND), this.centerOf(last), out))) out.push({ type: 'MOVE', unitIds: ids, target: this.centerOf(last), attackMove: true });
      this.lastWaveTick = sim.tick;
    }
    // A Recruit partner sends no waves of its own (SIM_VERSION 49): it defends and joins its ally's fights.
    if (!last && waveReady && home.length >= this.waveSize && !(partner && !this.profile.partnerWaves)) {
      // After the first wave (kept at firstWave so a new player meets a small one), a large home army
      // goes out too (SIM_VERSION 54), up to maxWave, keeping a small home guard.
      const take = this.profile.waveTakesAll
        ? MAX_UNITS_PER_COMMAND
        : partner
          ? Math.max(this.waveSize, home.length - AI_PARTNER_HOME_GUARD)
          : this.wavesSent === 0 || this.profile.measuredWaves
            ? this.waveSize
            : Math.max(this.waveSize, Math.min(this.profile.maxWave, home.length - AI_PARTNER_HOME_GUARD));
      const wave = home.slice(0, Math.min(take, MAX_UNITS_PER_COMMAND));
      const target = this.waveTarget(me, worth ? enemies.filter((e) => e.ownerId === worth.next) : enemies, wave);
      if (target) {
        const ids = wave.map((u) => u.id);
        for (const id of ids) {
          this.attackers.add(id);
          launched.add(id);
        }
        // Attack-move toward the target (SIM_VERSION 37): an explicit ATTACK on one building never
        // answered fire, so a wave walked into the defenders and died shooting the building.
        if (!this.formUp(wave, this.centerOf(target), out)) out.push({ type: 'MOVE', unitIds: ids, target: this.centerOf(target), attackMove: true });
        this.lastWaveTick = sim.tick;
        this.wavesSent++;
        this.waveSize = Math.min(this.profile.maxWave, this.waveSize + this.profile.waveGrowth);
      }
    }
    if (!defending && !push && !this.forming && this.pushers.size === 0) this.reinforceWave(me, army, launched, out);
    // A partner AI joins its human ally's fight away from the ally's base (SIM_VERSION 43; playtest 7:
    // the player's pushes died alone while 60 partner units idled at home).
    if (!defending && partner && (this.lastJoinTick < 0 || sim.tick - this.lastJoinTick >= AI_PARTNER_JOIN_INTERVAL_TICKS)) {
      const spare = army.filter((u) => !this.attackers.has(u.id));
      if (spare.length - AI_PARTNER_HOME_GUARD >= AI_PARTNER_JOIN_MIN_UNITS) {
        const front = this.humanAllyFront(me);
        if (front) {
          const join = spare.slice(0, Math.min(spare.length - AI_PARTNER_HOME_GUARD, MAX_UNITS_PER_COMMAND));
          const ids = join.map((u) => u.id);
          for (const id of ids) {
            this.attackers.add(id);
            launched.add(id);
          }
          out.push({ type: 'MOVE', unitIds: ids, target: front, attackMove: true });
          this.lastJoinTick = sim.tick;
        }
      }
    }
    if (!defending) this.spreadIdle(own, army.filter((u) => !this.attackers.has(u.id)), out);
    // Attackers that finished their target pick the nearest enemy; so do attackers stuck on a
    // target they cannot reach or engage (not their current target again).
    if (this.thinks % RETARGET_INTERVAL_THINKS === 0) {
      const idle = army.filter((u) => this.attackers.has(u.id) && !launched.has(u.id) && (u.order === 'idle' || this.isStuckAttacking(u)));
      this.attackNearestEach(idle, worth ? enemies.filter((e) => e.ownerId === worth.next) : enemies, out, true, true);
      if (worth && worth.next === null) this.goHome(me, idle, out);
      this.escort(army, idle.filter((u) => this.airOnly(u)), out);
    }
  }

  // -------------------------------------------------------------------------
  // Three sides or more: whom to attack (SIM_VERSION 114)
  // -------------------------------------------------------------------------

  /** Whether two of this nation's rivals are also rivals of one another. */
  private manySided(me: PlayerState): boolean {
    const { sim } = this;
    if (sim.config.finalRules !== true) return false;
    const rivals = sim.state.players.filter((p) => !p.defeated && sim.isHostile(me.id, p.id));
    return rivals.some((p, i) => rivals.slice(i + 1).some((q) => sim.isHostile(p.id, q.id)));
  }

  /**
   * With three sides or more: `next` gets the next wave (null: nobody), `finish` may be finished, `weak` are left alone to recover.
   * Null with two sides. Every wave used to go to the nearest rival and every last blow to the weakest, so the nations in the middle
   * fell one after the other and the outer two had the war between them.
   * - A rival who leads by far comes first. Otherwise they take turns by seat, so that each of them is the next of only one other.
   * - Nobody marches at a rival whom AI_CROWD others are at already.
   * The strength of a nation is one sum over everything it has, seen or not, as a report of the war would give it: which nation leads, never
   * where anything stands.
   * - A weak nation is left alone until AI_FINISH_WEAK_TICK, and by all but the strongest after it. A person is never too weak.
   */
  private worthAttacking(me: PlayerState, own: readonly Entity[], enemies: readonly Entity[]): { next: PlayerId | null; finish: ReadonlySet<PlayerId>; weak: readonly PlayerState[] } | null {
    if (!this.manySided(me)) return null;
    const { sim } = this;
    const { players, tick } = sim.state;
    const rivals = players.filter((p) => !p.defeated && sim.isHostile(me.id, p.id));
    // Without its allies: `enemies` does not hold their units.
    const live = [me, ...rivals];
    const strength = new Map(live.map((p) => [p.id, 0]));
    for (const e of [...own, ...enemies]) {
      const s = strength.get(e.ownerId);
      if (s === undefined || e.hp <= 0) continue;
      const def = e.kind === 'unit' ? sim.getUnitDef(e) : undefined;
      strength.set(e.ownerId, s + (e.kind === 'structure' ? AI_BUILDING_STRENGTH : def?.weapon ? def.cost : 0));
    }
    const of = (p: PlayerState) => strength.get(p.id) ?? 0;
    const sum = live.reduce((n, p) => n + of(p), 0);
    const share = (p: PlayerState) => Math.floor((of(p) * live.length * 100) / Math.max(1, sum));
    const finisher = tick >= AI_FINISH_WEAK_TICK && rivals.every((p) => of(p) <= of(me));
    const weakerThan = (pct: number) => rivals.filter((p) => !finisher && !this.humanNations?.has(p.id) && share(p) < pct);
    const spared = weakerThan(AI_SPARE_PCT);
    const open = rivals.filter((p) => !spared.includes(p) && this.besiegers(p, enemies) < AI_CROWD);
    const leader = open.reduce<PlayerState | null>((a, b) => (a && of(a) >= of(b) ? a : b), null);
    let next = leader && share(leader) >= AI_LEADER_PCT ? leader : null;
    const turn = players.indexOf(me) + 1 + (Math.floor(tick / AI_TURN_TICKS) % (players.length - 1));
    for (let i = 0; i < players.length && !next; i++) next = open.find((p) => p === players[(turn + i) % players.length]) ?? null;
    return { next: next?.id ?? null, finish: new Set(finisher ? rivals.map((p) => p.id) : []), weak: weakerThan(AI_BREAK_OFF_PCT) };
  }

  /** How many other nations have a party at this one's base. */
  private besiegers(victim: PlayerState, enemies: readonly Entity[]): number {
    const { sim } = this;
    const at = new Map<PlayerId, number>();
    for (const e of enemies) {
      if (e.kind !== 'unit' || !sim.isHostile(e.ownerId, victim.id) || !sim.getUnitDef(e)?.weapon) continue;
      if (this.nearStart(e, victim, AI_SIEGE_TILES)) at.set(e.ownerId, (at.get(e.ownerId) ?? 0) + 1);
    }
    return [...at.values()].filter((n) => n >= AI_SIEGE_UNITS).length;
  }

  private nearStart(e: Entity, p: PlayerState, tiles: number): boolean {
    return (e.x - p.spawn.x * S) ** 2 + (e.y - p.spawn.y * S) ** 2 <= (tiles * S) ** 2;
  }

  /** Whoever is at the base of a nation that has become weak goes home. */
  private breakOff(me: PlayerState, army: Entity[], worth: { weak: readonly PlayerState[] } | null, out: LocalCommand[]): void {
    if (!worth?.weak.length) return;
    this.goHome(me, army.filter((u) => this.attackers.has(u.id) && worth.weak.some((p) => this.nearStart(u, p, AI_SIEGE_TILES))), out);
  }

  private goHome(me: PlayerState, units: Entity[], out: LocalCommand[]): void {
    if (!units.length) return;
    for (const u of units) this.attackers.delete(u.id);
    out.push({ type: 'MOVE', unitIds: units.slice(0, MAX_UNITS_PER_COMMAND).map((u) => u.id), target: this.nearestOpen(me.spawn, SPAWN_SEARCH_RADIUS_TILES, null) ?? me.spawn });
  }

  /** What only fires at aircraft finds nothing to attack where a wave has arrived: it stays beside the nearest of those who do. */
  private escort(army: Entity[], guards: Entity[], out: LocalCommand[]): void {
    const far = (a: Entity, b: Entity) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
    const fighters = guards.length ? army.filter((u) => this.attackers.has(u.id) && u.layer !== 'air' && !this.airOnly(u)) : [];
    for (const g of guards) {
      const lead = fighters.reduce<Entity | null>((best, u) => (!best || far(g, u) < far(g, best) || (far(g, u) === far(g, best) && u.id < best.id) ? u : best), null);
      if (lead && far(g, lead) > (AI_ESCORT_TILES * S) ** 2) out.push({ type: 'MOVE', unitIds: [g.id], target: this.centerOf(lead), attackMove: true });
    }
  }

  /**
   * Where a human ally is fighting away from home (SIM_VERSION 43): the tile of its unit that fired
   * most recently (last 10 s, ties by lowest id) at a nation hostile to us, at least
   * BASE_RADIUS_TILES from that ally's spawn. Null when no human ally is fighting out there.
   */
  private humanAllyFront(me: PlayerState): TilePos | null {
    const sim = this.sim;
    const humans = this.humanNations;
    if (!humans?.size) return null;
    const recent = sim.tick - TICK_RATE_HZ * 10;
    const r = BASE_RADIUS_TILES * S;
    let best: Entity | null = null;
    for (const e of sim.state.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null || e.lastFireTick < recent || e.lastFireTargetId === null) continue;
      if (!humans.has(e.ownerId) || !isFriendlyOther(sim, me.id, e.ownerId)) continue;
      const owner = sim.findPlayer(e.ownerId);
      if (!owner || owner.defeated) continue;
      const dx = e.x - (owner.spawn.x * S + (S >> 1));
      const dy = e.y - (owner.spawn.y * S + (S >> 1));
      if (dx * dx + dy * dy <= r * r) continue;
      // A target already destroyed still marks a fight; a live one must be hostile to us too.
      const t = sim.getEntity(e.lastFireTargetId);
      if (t && (t.ownerId === NEUTRAL_OWNER_ID || !sim.isHostile(me.id, t.ownerId))) continue;
      if (!best || e.lastFireTick > best.lastFireTick || (e.lastFireTick === best.lastFireTick && e.id < best.id)) best = e;
    }
    return best ? { x: Math.floor(best.x / S), y: Math.floor(best.y / S) } : null;
  }

  /**
   * Live construction yards of allied (non-hostile) other nations whose centre is within
   * AI_ALLY_ASSIST_RADIUS_TILES of our yard's centre, in entity id order. None without alliances.
   */
  private alliedYardsNear(me: PlayerState, yard: Entity): Entity[] {
    const sim = this.sim;
    const r = AI_ALLY_ASSIST_RADIUS_TILES * S;
    const yx = yard.x + ((yard.tileW * S) >> 1);
    const yy = yard.y + ((yard.tileH * S) >> 1);
    const out: Entity[] = [];
    for (const e of sim.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !isFriendlyOther(sim, me.id, e.ownerId)) continue;
      if (sim.findPlayer(e.ownerId)?.techTree.structures[e.typeId]?.role !== 'construction') continue;
      const cx = e.x + ((e.tileW * S) >> 1);
      const cy = e.y + ((e.tileH * S) >> 1);
      if ((cx - yx) ** 2 + (cy - yy) ** 2 <= r * r) out.push(e);
    }
    return out;
  }

  /**
   * SIM_VERSION 93: the wave first gathers in a line across its way, short of the target: tanks in front, artillery behind.
   * False = no room for one, or it is as near already.
   */
  private formUp(wave: Entity[], target: TilePos, out: LocalCommand[]): boolean {
    const sim = this.sim;
    const ground = wave.filter((u) => u.layer !== 'air');
    if (sim.config.bigFights !== true || ground.length < AI_FORM_UP_LEAST) return false;
    const lead = { x: Math.floor(ground[0].x / S), y: Math.floor(ground[0].y / S) };
    const dx = lead.x - target.x;
    const dy = lead.y - target.y;
    const len = isqrt(dx * dx + dy * dy);
    if (len < AI_FORM_UP_TILES * 2) return false;
    const taken = new Set<number>();
    const W = sim.state.width;
    const at = (back: number, side: number): TilePos | null => {
      const x = target.x + Math.trunc((dx * back - dy * side) / len);
      const y = target.y + Math.trunc((dy * back + dx * side) / len);
      if (x < 0 || y < 0 || x >= W || y >= sim.state.height) return null;
      const spot = this.nearestOpen({ x, y }, SPREAD_RADIUS_TILES, taken);
      return spot && sim.sameGroundRegion(lead, spot) ? spot : null;
    };
    const rank = (u: Entity) => {
      const def = sim.getUnitDef(u);
      return (def?.weapon ? plainReach(def.weapon) : 0) > AI_FORM_UP_TILES / 2 ? 2 : def?.armorClass === 'heavy' ? 0 : 1;
    };
    const places = new Map<number, TilePos>();
    ground.sort((a, b) => rank(a) - rank(b) || a.id - b.id);
    for (let k = 0; k < ground.length; k++) {
      const col = k % AI_FORM_UP_ABREAST;
      const spot = at(AI_FORM_UP_TILES + 2 * Math.floor(k / AI_FORM_UP_ABREAST), (col & 1 ? 1 : -1) * ((col + 1) >> 1) * 2);
      if (!spot) continue;
      taken.add(spot.y * W + spot.x);
      places.set(ground[k].id, spot);
    }
    if (places.size * 2 < ground.length) return false;
    const slowest = Math.min(...ground.map((u) => Math.max(1, sim.getUnitDef(u)?.speed ?? 1)));
    const road = Math.floor((len * S * AI_RAID_ROAD_PERCENT) / (100 * slowest));
    this.forming = { places, target, until: sim.tick + road + AI_FORM_UP_PATIENCE_TICKS };
    // Among many it marches past the others: attack-moving, it stopped at every nation on its road and wrecked whoever lives in the middle.
    const past = this.manySided(sim.findPlayer(this.playerId)!);
    for (const [id, spot] of places) out.push({ type: 'MOVE', unitIds: [id], target: spot, ...(past ? {} : { attackMove: true }) });
    return true;
  }

  /**
   * The weakest rival worth sending everybody at (DifficultyProfile.finishes): one that earns nothing any more and that this
   * army outnumbers AI_FINISH_TIMES over or, SIM_VERSION 96, one that it outnumbers by pressShare with his defences counted in,
   * or by AI_PRESS_LEAST_PCT where he can train nothing any more. SIM_VERSION 97: also one without an income for
   * AI_STARVED_TICKS that has no more units than this army.
   */
  private beatenRival(enemies: Entity[], army: Entity[]): PlayerId | null {
    const { finishes, firstWave } = this.profile;
    const press = this.pressShare();
    if (!finishes || army.length < (press ? AI_PRESS_LEAST_UNITS : firstWave) || this.lastWaveTick < 0 || this.sim.tick - this.lastWaveTick < AI_FINISH_INTERVAL_TICKS) return null;
    const rivals = new Map<PlayerId, { armed: number; defences: number; refinery: boolean; harvester: boolean; producer: boolean }>();
    for (const e of enemies) {
      const r = rivals.get(e.ownerId) ?? { armed: 0, defences: 0, refinery: false, harvester: false, producer: false };
      rivals.set(e.ownerId, r);
      if (e.kind === 'structure') {
        const def = this.sim.getStructureDef(e);
        r.refinery ||= def?.role === 'refinery';
        if (def?.weapon) r.defences++;
        r.producer ||= e.complete && !!def?.productionQueue;
      } else if (e.cargoCapacity > 0) r.harvester = true;
      else if (this.sim.getUnitDef(e)?.weapon && !e.flight && !isDroneTeam(this.sim.getUnitDef(e))) r.armed++;
    }
    const broke = (r: { armed: number; refinery: boolean; harvester: boolean }) => army.length >= firstWave && !(r.refinery && r.harvester) && r.armed * AI_FINISH_TIMES <= army.length;
    const outnumbered = (r: { armed: number; defences: number }) => press > 0 && (r.armed + r.defences * AI_PRESS_DEFENCE_UNITS) * press <= army.length * 100;
    // Without a harvester and without anything that trains one, he does not get stronger by being left alone.
    const helpless = (r: { armed: number; defences: number; harvester: boolean; producer: boolean }) => press > 0 && !r.harvester && !r.producer && (r.armed + r.defences * AI_PRESS_DEFENCE_UNITS) * AI_PRESS_LEAST_PCT <= army.length * 100;
    // Without an income for so long he cannot replace what he loses: as many as he has are enough.
    const starving = (id: PlayerId, r: { armed: number }) => this.sim.tick - (this.starved.get(id) ?? Infinity) >= AI_STARVED_TICKS && r.armed <= army.length;
    let best: PlayerId | null = null;
    for (const [id, r] of rivals) if ((broke(r) || helpless(r) || outnumbered(r) || starving(id, r)) && (best === null || r.armed < rivals.get(best)!.armed)) best = id;
    return best;
  }

  /** Since when each rival has had no refinery or no harvester. */
  private watchStarved(enemies: Entity[]): void {
    if (!this.profile.starves) return;
    const earns = new Map<PlayerId, number>();
    for (const e of enemies) {
      const part = e.kind === 'unit' ? (e.cargoCapacity > 0 ? 1 : 0) : this.sim.getStructureDef(e)?.role === 'refinery' ? 2 : 0;
      earns.set(e.ownerId, (earns.get(e.ownerId) ?? 0) | part);
    }
    for (const id of [...this.starved.keys()]) if ((earns.get(id) ?? 3) === 3) this.starved.delete(id);
    for (const [id, parts] of earns) if (parts !== 3 && !this.starved.has(id)) this.starved.set(id, this.sim.tick);
  }

  /** How many percent of a rival's strength is enough to go all in by now; 0 = it does not (DifficultyProfile.pressPct). */
  private pressShare(): number {
    const { pressPct, pressLeastPct = AI_PRESS_LEAST_PCT } = this.profile;
    const since = this.sim.tick - AI_PRESS_FROM_TICK;
    if (!pressPct || since < 0) return 0;
    return Math.max(pressLeastPct, pressPct - AI_PRESS_EASE_PCT * Math.floor(since / (TICK_RATE_HZ * 60)));
  }

  /** The wave that formed up attacks: enough of it is in place, it waited long enough, or the enemy came to it. */
  private sendFormed(army: Entity[], launched: Set<number>, out: LocalCommand[]): void {
    if (!this.forming) return;
    const { places, target, until } = this.forming;
    const { tick } = this.sim;
    const wave = army.filter((u) => this.attackers.has(u.id) && (places.has(u.id) || u.layer === 'air'));
    const line = wave.filter((u) => places.has(u.id));
    const there = line.filter((u) => {
      const p = places.get(u.id)!;
      return Math.max(Math.abs(Math.floor(u.x / S) - p.x), Math.abs(Math.floor(u.y / S) - p.y)) <= 3;
    }).length;
    const met = line.filter((u) => u.order === 'attack').length;
    if (line.length && tick < until && there * 100 < line.length * AI_FORM_UP_READY_PCT && met * 3 < line.length) {
      for (const u of wave) launched.add(u.id);
      return;
    }
    this.forming = null;
    // Whoever is in a fight goes on with it, the others come up beside him.
    const ids = [...this.attackers].filter((id) => wave.some((u) => u.id === id && u.order !== 'attack')).sort((a, b) => a - b);
    for (const u of wave) launched.add(u.id);
    // Among many, aircraft fly past the others to the line first, and attack from there (they are idle then, and get a target).
    const [gather] = places.values();
    const flying = this.manySided(this.sim.findPlayer(this.playerId)!) ? new Set(wave.filter((u) => u.layer === 'air').map((u) => u.id)) : new Set<number>();
    const ground = ids.filter((id) => !flying.has(id)).slice(0, MAX_UNITS_PER_COMMAND);
    const air = ids.filter((id) => flying.has(id)).slice(0, MAX_UNITS_PER_COMMAND);
    if (ground.length) out.push({ type: 'MOVE', unitIds: ground, target, attackMove: true });
    if (air.length) out.push({ type: 'MOVE', unitIds: air, target: gather ?? target });
  }

  /** Home units beyond the size of the next wave follow the one that is out, to where its foremost unit fights. */
  private reinforceWave(me: PlayerState, army: Entity[], launched: Set<number>, out: LocalCommand[]): void {
    const { reinforce } = this.profile;
    const { tick } = this.sim;
    if (!reinforce || (this.lastReinforceTick >= 0 && tick - this.lastReinforceTick < reinforce.intervalTicks)) return;
    const fromHome = (u: Entity) => (u.x - me.spawn.x * S) ** 2 + (u.y - me.spawn.y * S) ** 2;
    let lead: Entity | null = null;
    for (const u of army) if (u.layer !== 'air' && this.attackers.has(u.id) && !launched.has(u.id) && (!lead || fromHome(u) > fromHome(lead))) lead = u;
    if (!lead || fromHome(lead) <= (BASE_RADIUS_TILES * S) ** 2) return;
    const home = army.filter((u) => !this.attackers.has(u.id));
    const spare = Math.min(reinforce.units, home.length - this.waveSize);
    if (spare <= 0) return;
    const ids = home.slice(0, spare).map((u) => u.id);
    for (const id of ids) {
      this.attackers.add(id);
      launched.add(id);
    }
    out.push({ type: 'MOVE', unitIds: ids, target: { x: Math.floor(lead.x / S), y: Math.floor(lead.y / S) }, attackMove: true });
    this.lastReinforceTick = tick;
  }

  /**
   * Refreshes each attacker's progress window: kept only while it is firing at its order's target;
   * a new window starts when the target changes or when, after STUCK_ATTACK_TICKS, the target made
   * progress (see madeProgress).
   */
  private trackProgress(army: Entity[]): void {
    const tick = this.sim.tick;
    const seen = new Set<number>();
    for (const u of army) {
      if (!this.attackers.has(u.id) || u.order !== 'attack' || u.targetId === null) continue;
      if (u.lastFireTargetId !== u.targetId || tick - u.lastFireTick >= STUCK_ATTACK_TICKS) continue;
      const t = this.sim.getEntity(u.targetId);
      if (!t || t.hp <= 0) continue;
      seen.add(u.id);
      const p = this.progress.get(u.id);
      if (!p || p.targetId !== t.id || (tick - p.sinceTick >= STUCK_ATTACK_TICKS && this.madeProgress(t, p.hp))) {
        this.progress.set(u.id, { targetId: t.id, hp: t.hp, sinceTick: tick });
      }
    }
    for (const id of [...this.progress.keys()]) if (!seen.has(id)) this.progress.delete(id);
  }

  /** A target not under repair always counts as progress; a repaired one must have lost STUCK_PROGRESS_PERMILLE of its max hp. */
  private madeProgress(t: Entity, hpAtStart: number): boolean {
    return !t.repairing || (hpAtStart - t.hp) * 1000 >= t.maxHp * STUCK_PROGRESS_PERMILLE;
  }

  /**
   * On an 'attack' order with nothing to do: the target is unengageable, the path is used up and it
   * has not fired for a while, or (SIM_VERSION 59) it has fired for STUCK_ATTACK_TICKS at a target
   * whose repair outheals it.
   */
  private isStuckAttacking(u: Entity): boolean {
    if (u.order !== 'attack') return false;
    const t = u.targetId !== null ? this.sim.getEntity(u.targetId) : undefined;
    if (t && t.hp > 0 && !this.sim.canEngage(u, t)) return true;
    const p = this.progress.get(u.id);
    if (p && t && p.targetId === t.id && this.sim.tick - p.sinceTick >= STUCK_ATTACK_TICKS && !this.madeProgress(t, p.hp)) return true;
    return u.pathIndex >= u.path.length && this.sim.tick - u.lastFireTick >= STUCK_ATTACK_TICKS;
  }

  /**
   * Enemy production / construction first, then anything: nearest to our spawn. Targets no unit of
   * the wave can engage (a ship or a parked transport for a ground army) are skipped.
   * With several hostile nations, waves take turns between them (SIM_VERSION 24), nearest nation
   * first: before, every wave went to the nearest one, so a player whose ally sat closer to the AI
   * never saw an attack (playtest 4).
   */
  private waveTarget(me: PlayerState, enemies: Entity[], wave: Entity[]): Entity | null {
    const sx = me.spawn.x * S;
    const sy = me.spawn.y * S;
    const score = (e: Entity) => {
      const d = (e.x - sx) ** 2 + (e.y - sy) ** 2;
      return e.kind === 'structure' ? d : d * 4; // prefer buildings
    };
    // Best target of each hostile nation.
    const byNation = new Map<string, { e: Entity; s: number }>();
    for (const e of enemies) {
      const s = score(e);
      const cur = byNation.get(e.ownerId);
      if (!cur || s < cur.s || (s === cur.s && e.id < cur.e.id)) {
        if (!wave.some((u) => this.sim.canEngage(u, e))) continue;
        byNation.set(e.ownerId, { e, s });
      }
    }
    if (!byNation.size) return null;
    const ranked = [...byNation.values()].sort((a, b) => a.s - b.s || a.e.id - b.e.id);
    return ranked[this.wavesSent % ranked.length].e;
  }

  /**
   * Group units by their nearest engageable target and issue one ATTACK per target. With
   * `skipCurrent`, a unit already on an 'attack' order never picks its current target again.
   * With `attackMove` (wave retargets, SIM_VERSION 37) the order is an attack-move to the target's
   * tile, so the units fight what they meet on the way instead of ignoring it.
   */
  private attackNearestEach(units: Entity[], targets: Entity[], out: LocalCommand[], skipCurrent = false, attackMove = false): void {
    if (!units.length || !targets.length) return;
    const groups = new Map<number, number[]>();
    for (const u of units) {
      const avoid = skipCurrent && u.order === 'attack' ? u.targetId : null;
      let best: Entity | null = null;
      let bestD = Infinity;
      for (const t of targets) {
        if (t.id === avoid) continue;
        const d = (t.x - u.x) ** 2 + (t.y - u.y) ** 2;
        if (d < bestD || (d === bestD && best && t.id < best.id)) {
          if (!this.sim.canEngage(u, t)) continue;
          bestD = d;
          best = t;
        }
      }
      if (!best) continue;
      const list = groups.get(best.id) ?? [];
      list.push(u.id);
      groups.set(best.id, list);
    }
    for (const [targetId, ids] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
      const unitIds = ids.slice(0, MAX_UNITS_PER_COMMAND);
      const t = attackMove ? this.sim.getEntity(targetId) : undefined;
      if (t) out.push({ type: 'MOVE', unitIds, target: this.centerOf(t), attackMove: true });
      else out.push({ type: 'ATTACK', unitIds, targetId });
    }
  }

  // -------------------------------------------------------------------------
  // Support powers / superweapon
  // -------------------------------------------------------------------------

  /**
   * Polish loop 67: remember enemy structures with a footprint tile in full vision (2) now; forget the
   * dead and those no longer enemies. Explored-once tiles (1) say nothing about what was built later.
   * With `nativeArms` also whether an enemy aircraft or drone was ever in sight.
   */
  private noteSeenStructures(me: PlayerState): void {
    const sim = this.sim;
    const vis = sim.getVisibility(me.id);
    const W = sim.state.width;
    for (const id of [...this.seenStructures]) {
      const e = sim.getEntity(id);
      if (!e || !this.isEnemy(me, e)) this.seenStructures.delete(id);
    }
    this.seenUnits = [];
    for (const e of sim.state.entities) {
      if (e.kind === 'unit' && sim.config.drones === true && !e.flight && this.isEnemy(me, e) && sim.canSee(me.id, e)) this.seenUnits.push(e);
      if (e.kind === 'unit' && e.layer === 'air' && !this.airSeen && sim.config.nativeArms === true) this.airSeen = this.isEnemy(me, e) && sim.canSee(me.id, e);
      if (e.kind !== 'structure' || this.seenStructures.has(e.id) || !this.isEnemy(me, e)) continue;
      const tx = Math.floor(e.x / S);
      const ty = Math.floor(e.y / S);
      let seen = false;
      for (let y = ty; y < ty + e.tileH && !seen; y++) for (let x = tx; x < tx + e.tileW && !seen; x++) seen = vis[y * W + x] === 2;
      if (seen) this.seenStructures.add(e.id);
    }
  }

  /** The air defence vehicle to order now: one for every ten other armed units or part of ten, those being built counted, once something has flown in sight. */
  private airGuardWanted(own: Entity[], buildable: readonly BuildableUnitInfo[]): UnitDefinition | null {
    const guard = this.airSeen ? buildable.find((b) => b.available && b.def.id === AIR_GUARD.id)?.def : undefined;
    if (!guard) return null;
    let guards = 0;
    for (const e of own) for (const id of e.kind === 'unit' ? [e.typeId] : e.productionQueue) if (id === guard.id) guards++;
    const others = this.armyOf(own).filter((e) => e.typeId !== guard.id).length;
    if (this.sim.config.drones && this.guardTick >= 0 && this.sim.tick - this.guardTick < AI_AIR_GUARD_AGAIN_TICKS) return null;
    return guards * AI_UNITS_PER_AIR_GUARD < others ? guard : null;
  }

  /** It can do nothing about anything on the ground: it goes with others, never alone. */
  private airOnly(u: Entity): boolean {
    return this.sim.getUnitDef(u)?.weapon?.targets.includes('ground') === false;
  }

  private usePowers(me: PlayerState, own: Entity[], anchor: TilePos, out: LocalCommand[]): void {
    const sim = this.sim;
    const tree = me.techTree;
    const powers: { id: string; kind: string; radiusTiles: number }[] = [
      ...tree.supportPowers.map((p) => ({ id: p.id, kind: p.kind, radiusTiles: p.radiusTiles })),
      { id: tree.superweapon.id, kind: tree.superweapon.kind, radiusTiles: tree.superweapon.radiusTiles },
    ];
    const tileOf = (e: Entity): TilePos => ({
      x: Math.floor(e.x / S) + (e.kind === 'structure' ? e.tileW >> 1 : 0),
      y: Math.floor(e.y / S) + (e.kind === 'structure' ? e.tileH >> 1 : 0),
    });
    // Polish loop 66: only structures this AI knows of (the honesty rule acquireTarget follows); a
    // superweapon landed on a base it had never scouted, always on the player's core. Polish loop 67:
    // known means seen (seenStructures), not standing on a tile explored once.
    const enemyStructures = sim.state.entities.filter((e) => e.kind === 'structure' && this.seenStructures.has(e.id) && this.isEnemy(me, e));
    const ownUnits = own.filter((e) => e.kind === 'unit');
    // Allied nations' live entities: a damaging power never lands on a cluster next to them.
    const alliedNear = sim.state.entities.filter((e) => e.hp > 0 && e.transportId === null && isFriendlyOther(sim, me.id, e.ownerId));
    /**
     * Densest enemy structure (the one with most other enemy structures within 6 tiles) with no own
     * unit within `radiusTiles + 1` of its centre: damage powers also hit the firer's own units, so
     * the AI never drops one on its own siege army.
     */
    const hotFor = (radiusTiles: number): Entity | null => {
      const keep = (radiusTiles + 1) * S;
      let hot: Entity | null = null;
      let hotN = -1;
      for (const a of enemyStructures) {
        let n = 0;
        for (const b of enemyStructures) if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= (6 * S) ** 2) n++;
        if (n > hotN || (n === hotN && hot && a.id < hot.id)) {
          const t = tileOf(a);
          const cx = t.x * S + (S >> 1);
          const cy = t.y * S + (S >> 1);
          if (radiusTiles >= 0 && ownUnits.some((u) => (u.x - cx) ** 2 + (u.y - cy) ** 2 <= keep * keep)) continue;
          if (radiusTiles >= 0 && alliedNear.some((u) => (u.x - cx) ** 2 + (u.y - cy) ** 2 <= keep * keep)) continue;
          hotN = n;
          hot = a;
        }
      }
      return hot;
    };
    // Seasoned holds its superweapon (playtest 12): no strike before superweaponFromTick.
    const swHeld = sim.tick < this.profile.superweaponFromTick;
    for (const p of powers) {
      if (swHeld && p.id === tree.superweapon.id) continue;
      if (!sim.isPowerReady(me.id, p.id)) continue;
      let target: TilePos | null = null;
      switch (p.kind) {
        case 'strike':
        case 'damage_over_time': {
          const hot = hotFor(p.radiusTiles);
          target = hot ? tileOf(hot) : null;
          break;
        }
        case 'reveal': {
          const hot = hotFor(-1); // harmless: own units nearby do not matter
          target = hot ? tileOf(hot) : null;
          break;
        }
        case 'repair': {
          // The hurt entity's tile that covers the most hurt own entities (ties: lowest id), only when
          // it covers 2+ (SIM_VERSION 60: it went to the lowest-id hurt entity, so a lone yard took the
          // cooldown while a hurt squad elsewhere got nothing).
          const hurt = own.filter((e) => e.hp * 10 < e.maxHp * 6);
          const reach = p.radiusTiles * S;
          let bestN = 1;
          for (const a of hurt) {
            const t = tileOf(a);
            const cx = t.x * S + (S >> 1);
            const cy = t.y * S + (S >> 1);
            let n = 0;
            for (const e of hurt) {
              const c = entityCenter(e);
              if ((c.x - cx) ** 2 + (c.y - cy) ** 2 <= reach * reach) n++;
            }
            if (n > bestN) {
              bestN = n;
              target = t;
            }
          }
          break;
        }
        case 'spawn': {
          // Reinforce the attack front, else the staging point: the nearest visible open tile to it
          // (the sim refuses rock, water and structures; SIM_VERSION 18), or skip this think.
          const lead = own.find((e) => this.attackers.has(e.id));
          target = this.nearestOpenVisible(lead ? tileOf(lead) : this.stagingPoint(me, anchor), sim.getVisibility(me.id));
          break;
        }
        case 'airlift': {
          // SIM_VERSION 83: a unit still at home joins the wave that is out there, with money to spare.
          const wave = own.find((e) => this.attackers.has(e.id) && e.layer !== 'air' && !e.naval && !onOwnLand(sim, me, e));
          if (!wave || me.credits < AIRLIFT.cost * AI_AIRLIFT_RESERVE) break;
          const spot = landingSpot(sim, me.id, tileOf(wave));
          const flies = spot && airliftRefusal(sim, me.id, this.playerId, spot) === null ? airliftUnit(sim, me.id, this.playerId, spot) : null;
          // It takes the dearest unit at home, whatever that is: a Drone Team stays there.
          if (!flies || isDroneTeam(this.sim.getUnitDef(flies))) break;
          this.attackers.add(flies.id);
          target = spot;
          break;
        }
      }
      if (target) out.push({ type: 'USE_POWER', powerId: p.id, target });
    }
  }

  /** Nearest tile to `t` (ring by ring, scan order) that is visible now, passable terrain and free of structures. */
  private nearestOpenVisible(t: TilePos, vis: Uint8Array): TilePos | null {
    const st = this.sim.state;
    const W = st.width;
    for (let r = 0; r <= SPAWN_SEARCH_RADIUS_TILES; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const x = t.x + dx;
          const y = t.y + dy;
          if (x < 0 || y < 0 || x >= W || y >= st.height) continue;
          const i = y * W + x;
          if (vis[i] === 2 && isTerrainPassable(st.tiles[i]) && st.structureGrid[i] === 0) return { x, y };
        }
      }
    }
    return null;
  }
}

/** Another nation allied with `me` and not hostile to it (a leaver serving its notice is not). */
function isFriendlyOther(sim: Simulation, me: PlayerId, owner: PlayerId): boolean {
  return owner !== me && owner !== NEUTRAL_OWNER_ID && sim.isAllied(me, owner) && !sim.isHostile(me, owner);
}

/**
 * A nation's strength for the AI's diplomacy (design (g) "the strongest live proposer"): the summed
 * max hp of its live entities, an integer read from hashed state. Unknown or defeated nations: 0.
 */
export function nationStrength(sim: Simulation, nationId: PlayerId): number {
  const p = sim.findPlayer(nationId);
  if (!p || p.defeated) return 0;
  let s = 0;
  for (const e of sim.state.entities) if (e.ownerId === nationId && e.hp > 0) s += e.maxHp;
  return s;
}

/** How an AI nation's President answers an alliance proposal (DiplomacyPanel hint and the policy). */
export type AIDiplomacyStance = 'accepts_bloc' | 'declines_outsiders' | 'accepts_strongest';

/**
 * The AI's fixed proposal policy toward `proposerId` (design (g)), as a stance the HUD can show:
 * a bloc-aligned AI accepts its bloc mates and declines everyone else; a non-aligned AI accepts the
 * strongest live proposer (so an offer may still lose to a stronger one). The sim's rules (cap,
 * cooldowns, no collusion) apply on top. Null for unknown nations.
 */
export function aiDiplomacyStance(sim: Simulation, aiNationId: PlayerId, proposerId: PlayerId): AIDiplomacyStance | null {
  const ai = sim.findPlayer(aiNationId);
  const from = sim.findPlayer(proposerId);
  if (!ai || !from) return null;
  if (ai.blocId === null) return 'accepts_strongest';
  return from.blocId === ai.blocId ? 'accepts_bloc' : 'declines_outsiders';
}
