/**
 * The AI's war at sea (MatchConfig.navies): where the sea matters (AI_NAVAL_MAPS) and an enemy can be reached by
 * it, a nation builds a Naval Yard, keeps a small fleet that guards its coast and then goes for enemy ships, yards
 * and shore bases in turn, and lands part of its army behind the enemy's front with a transport.
 * Read-only toward the Simulation like the rest of the AI, and no RNG.
 */

import {
  AI_BASE_RADIUS_TILES,
  AI_LANDING_BOARD_TICKS,
  AI_LANDING_CLEAR_TILES,
  AI_LANDING_HOME_SHARE,
  AI_LANDING_INTERVAL_TICKS,
  AI_LANDING_SAIL_TICKS,
  AI_LANDING_SEARCH_TILES,
  AI_NAVAL_MAPS,
  type DifficultyProfile,
} from '@/config/ai';
import { reachTo } from '@/config/reach';
import type { TilePos } from '@/shared/types';
import { MCV_UNIT_ID, TRANSPORT_REACH_TILES } from '../constants';
import type { LocalCommand } from '../LockstepLoop';
import { hashInt } from '../math';
import type { BuildableUnitInfo, Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, isTerrainPassable, type Entity, type PlayerState } from '../types';

/** A ship's goal is the water nearest its target, at most this far from it. */
const SHORE_SEARCH_TILES = 9;
/** An own tile of shore this near the Naval Yard is where the landing party boards. */
const PICKUP_SEARCH_TILES = 14;
/** Riders come from this close to the pickup, so the boat does not wait for stragglers. */
const RIDER_RADIUS_TILES = 20;

interface Landing {
  boatId: number;
  riders: number[];
  phase: 'board' | 'sail';
  since: number;
  pickup: TilePos;
  beach: TilePos;
}

const tileOf = (e: Entity): TilePos => ({ x: Math.floor(e.x / S) + (e.tileW >> 1), y: Math.floor(e.y / S) + (e.tileH >> 1) });
const gapSq = (a: TilePos, b: TilePos) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

export class Navy {
  /** Whether this nation fights at sea in this match at all. */
  readonly enabled: boolean;
  /** Ships sent out against the enemy; the rest guard the coast. */
  private readonly fleet = new Set<number>();
  private sorties = 0;
  private landing: Landing | null = null;
  private landings = 0;
  private lastLandingTick = -1;

  constructor(
    private readonly sim: Simulation,
    private readonly profile: DifficultyProfile,
  ) {
    this.enabled = sim.config.navies === true && profile.fleetSize > 0 && AI_NAVAL_MAPS.includes(sim.config.mapId);
  }

  /** Folded into the controller's digest once the navy has done anything. */
  digest(h: number): number {
    if (this.sorties === 0 && this.landings === 0) return h;
    h = hashInt(hashInt(hashInt(hashInt(h, 0x4e56), this.sorties), this.landings), this.lastLandingTick);
    h = hashInt(h, this.fleet.size);
    for (const id of [...this.fleet].sort((a, b) => a - b)) h = hashInt(h, id);
    const l = this.landing;
    if (!l) return hashInt(h, -1);
    h = hashInt(hashInt(hashInt(h, l.boatId), l.phase === 'board' ? 0 : 1), l.since);
    for (const at of [l.pickup, l.beach]) h = hashInt(hashInt(h, at.x), at.y);
    for (const id of l.riders) h = hashInt(h, id);
    return h;
  }

  /** Land units waiting for the boat: the army leaves them alone. */
  isRider(id: number): boolean {
    return this.landing?.riders.includes(id) === true;
  }

  /** Whether the water at `site` leads to a hostile nation's shore. */
  leadsToEnemy(me: PlayerState, site: TilePos): boolean {
    const region = this.sim.waterRegionAt(site.x, site.y);
    return region >= 0 && this.sim.state.players.some((p) => p.id !== me.id && !p.defeated && this.sim.isHostile(me.id, p.id) && this.waterNear(p.spawn, region) !== null);
  }

  /** The next ship for an idle Naval Yard, or null. */
  nextShip(own: Entity[], buildable: BuildableUnitInfo[], spendable: number): BuildableUnitInfo['def'] | null {
    const sim = this.sim;
    let warships = 0;
    let boats = 0;
    for (const e of own) {
      if (!e.naval) continue;
      if (sim.getUnitDef(e)?.transportCapacity) boats++;
      else warships++;
    }
    // Out of money only means not now: the ship to save for stays the same.
    const ships = buildable.filter((b) => (b.available || b.reason === 'Insufficient funds') && b.def.movement === 'naval').map((b) => b.def);
    const affordable = (d: BuildableUnitInfo['def']) => d.cost <= spendable;
    if (this.profile.landingUnits > 0 && boats === 0 && warships >= this.profile.fleetWave) {
      const boat = ships.find((d) => d.transportCapacity);
      if (boat) return affordable(boat) ? boat : null;
    }
    if (warships >= this.profile.fleetSize) return null;
    // The biggest guns on offer outrange a Gun Turret but cannot shoot at aircraft: every second ship is an escort that can.
    const armed = ships.filter((d) => d.weapon).sort((a, b) => a.cost - b.cost || (a.id < b.id ? -1 : 1));
    const biggest = armed[armed.length - 1];
    const hitsAir = (d: BuildableUnitInfo['def']) => !!d.weapon?.targets.includes('air');
    // Where the biggest can (MatchConfig.nativeArms), the escort is whatever is cheapest.
    const want = warships % 2 === 1 ? armed.find((d) => hitsAir(d) || hitsAir(biggest)) : biggest;
    return want && affordable(want) ? want : null;
  }

  /**
   * Orders for ships and the landing. Returns the units that have just come ashore, for the attack.
   * `waveOut`: an attack over land is on its way, so a landing meets a base whose army is busy.
   * `mayAttack`: false keeps everything at home (a partner that sends no attacks of its own).
   */
  command(me: PlayerState, own: Entity[], enemies: Entity[], freeArmy: Entity[], mayAttack: boolean, waveOut: boolean, retarget: boolean, out: LocalCommand[]): Entity[] {
    if (!this.enabled) return [];
    const ships = own.filter((e) => e.naval && !e.drive && this.sim.getUnitDef(e)?.weapon);
    const alive = new Set(ships.map((e) => e.id));
    for (const id of [...this.fleet]) if (!alive.has(id)) this.fleet.delete(id);
    this.commandFleet(me, ships, enemies, mayAttack, retarget, out);
    const ashore = this.commandLanding(me, own, enemies, out);
    if (!this.landing && mayAttack && waveOut) this.startLanding(me, own, enemies, freeArmy, out);
    return ashore;
  }

  private commandFleet(me: PlayerState, ships: Entity[], enemies: Entity[], mayAttack: boolean, retarget: boolean, out: LocalCommand[]): void {
    const { sim, profile } = this;
    const free = (u: Entity) => u.order === 'idle' || u.order === 'move';
    const guard = ships.filter((u) => !this.fleet.has(u.id));
    const r = (AI_BASE_RADIUS_TILES + 4) * S;
    const near = enemies.filter((e) => e.kind === 'unit' && (e.x - me.spawn.x * S) ** 2 + (e.y - me.spawn.y * S) ** 2 <= r * r);
    // What the ships cannot reach from the water does not keep them at home.
    const defending = near.length > 0 && guard.length > 0 && this.engage(guard.filter(free), near, out);
    if (!defending && mayAttack && sim.tick >= profile.firstAttackTick && guard.length > 0 && (this.fleet.size > 0 || guard.length >= profile.fleetWave)) {
      // Ships launched later join the fleet that is out.
      if (this.fleet.size === 0) this.sorties++;
      for (const u of guard) this.fleet.add(u.id);
      this.engage(guard, this.victims(me, enemies, this.sorties - 1), out);
      return;
    }
    if (retarget) this.engage(ships.filter((u) => this.fleet.has(u.id) && u.order === 'idle'), this.victims(me, enemies, this.sorties - 1), out);
  }

  /** What belongs to the `turn`-th nearest hostile nation; everything hostile once that nation is out of reach. */
  private victims(me: PlayerState, enemies: Entity[], turn: number): Entity[] {
    const nations = this.sim.state.players
      .filter((p) => enemies.some((e) => e.ownerId === p.id))
      .sort((a, b) => gapSq(a.spawn, me.spawn) - gapSq(b.spawn, me.spawn) || a.index - b.index);
    const id = nations.length ? nations[Math.max(0, turn) % nations.length].id : null;
    // Its own first, then the others: a ship takes the first group it can engage.
    return [...enemies].sort((a, b) => Number(b.ownerId === id) - Number(a.ownerId === id) || a.id - b.id);
  }

  /** Each ship goes for the nearest target it can engage, ships and Naval Yards before the shore. False when none can. */
  private engage(ships: Entity[], targets: Entity[], out: LocalCommand[]): boolean {
    const { sim } = this;
    const groups = new Map<number, { goal: TilePos; ids: number[] }>();
    let engaged = false;
    for (const u of ships) {
      const from = tileOf(u);
      const region = sim.waterRegionAt(from.x, from.y);
      const afloat = (t: Entity) => t.naval || (t.kind === 'structure' && sim.waterRegionAt(tileOf(t).x, tileOf(t).y) >= 0);
      let best: Entity | null = null;
      let bestScore = 0;
      const first = targets[0]?.ownerId;
      for (const t of targets) {
        if (best && best.ownerId === first && t.ownerId !== first) break;
        const score = gapSq(from, tileOf(t)) * (afloat(t) ? 1 : t.kind === 'structure' ? 2 : 6);
        if ((best && score >= bestScore) || !sim.canEngage(u, t)) continue;
        best = t;
        bestScore = score;
      }
      if (!best) continue;
      engaged = true;
      const w = sim.getUnitDef(u)?.weapon;
      const range = w ? reachTo(w, best) : 0;
      if (gapSq(from, tileOf(best)) <= range * range && sim.canSee(u.ownerId, best)) {
        out.push({ type: 'ATTACK', unitIds: [u.id], targetId: best.id });
        continue;
      }
      const goal = this.waterNear(tileOf(best), region);
      if (!goal) continue;
      const group = groups.get(best.id) ?? { goal, ids: [] };
      group.ids.push(u.id);
      groups.set(best.id, group);
    }
    for (const { goal, ids } of groups.values()) out.push({ type: 'MOVE', unitIds: ids, target: goal, attackMove: true });
    return engaged;
  }

  /** The tile of `region` nearest to `at`, or null. */
  private waterNear(at: TilePos, region: number): TilePos | null {
    return this.bestTile(at, SHORE_SEARCH_TILES, (p) => (this.sim.waterRegionAt(p.x, p.y) === region ? gapSq(p, at) : null));
  }

  /** The tile around `at` with the lowest cost (ties: scan order); a null cost rules a tile out. */
  private bestTile(at: TilePos, radius: number, cost: (p: TilePos) => number | null): TilePos | null {
    let best: TilePos | null = null;
    let bestCost = 0;
    for (let y = at.y - radius; y <= at.y + radius; y++) {
      for (let x = at.x - radius; x <= at.x + radius; x++) {
        const c = cost({ x, y });
        if (c === null || (best && c >= bestCost)) continue;
        best = { x, y };
        bestCost = c;
      }
    }
    return best;
  }

  /** Whether a boat at `p` has room on land beside it for `units`. */
  private isBeach(p: TilePos, units: number): boolean {
    const st = this.sim.state;
    let room = 0;
    for (let y = p.y - TRANSPORT_REACH_TILES; y <= p.y + TRANSPORT_REACH_TILES; y++) {
      for (let x = p.x - TRANSPORT_REACH_TILES; x <= p.x + TRANSPORT_REACH_TILES; x++) {
        if (x < 0 || y < 0 || x >= st.width || y >= st.height || gapSq({ x, y }, p) > TRANSPORT_REACH_TILES ** 2) continue;
        const i = y * st.width + x;
        if (isTerrainPassable(st.tiles[i]) && st.structureGrid[i] === 0 && ++room >= units) return true;
      }
    }
    return false;
  }

  private startLanding(me: PlayerState, own: Entity[], enemies: Entity[], freeArmy: Entity[], out: LocalCommand[]): void {
    const { sim, profile } = this;
    const size = profile.landingUnits;
    if (size === 0 || sim.tick < profile.firstAttackTick || (this.lastLandingTick >= 0 && sim.tick - this.lastLandingTick < AI_LANDING_INTERVAL_TICKS)) return;
    const boat = own.find((e) => e.naval && !e.drive && e.order === 'idle' && sim.getUnitDef(e)?.transportCapacity && sim.passengersOf(e.id).length === 0);
    // Only what the home can spare: a landing by a quarter of the army costs no matches, half of it did.
    if (!boat || freeArmy.length < size * AI_LANDING_HOME_SHARE) return;
    const at = tileOf(boat);
    const region = sim.waterRegionAt(at.x, at.y);
    const pickup = this.bestTile(me.spawn, PICKUP_SEARCH_TILES, (p) => (sim.waterRegionAt(p.x, p.y) === region && this.isBeach(p, size) ? gapSq(p, me.spawn) : null));
    if (!pickup) return;
    // Soldiers first: they are the slowest on foot.
    const party = freeArmy
      .filter((u) => u.layer !== 'air' && !u.drive && u.typeId !== MCV_UNIT_ID && (u.order === 'idle' || u.order === 'move') && gapSq(tileOf(u), pickup) <= RIDER_RADIUS_TILES ** 2)
      .sort((a, b) => Number(b.category === 'infantry') - Number(a.category === 'infantry') || gapSq(tileOf(a), pickup) - gapSq(tileOf(b), pickup) || a.id - b.id)
      .slice(0, size);
    if (party.length < size) return;
    const beach = this.beachFor(me, enemies, region, size);
    if (!beach) return;
    this.landing = { boatId: boat.id, riders: party.map((u) => u.id), phase: 'board', since: sim.tick, pickup, beach };
    this.landings++;
    this.lastLandingTick = sim.tick;
    // The MOVE comes first: LOAD sends only an idle boat to a pickup of its own choosing.
    out.push({ type: 'MOVE', unitIds: [boat.id], target: pickup }, { type: 'LOAD', transportId: boat.id, unitIds: this.landing.riders });
  }

  /** Quiet water beside the base of a hostile nation, a new nation each time: near it, but clear of its defences. */
  private beachFor(me: PlayerState, enemies: Entity[], region: number, size: number): TilePos | null {
    const nations = this.sim.state.players.filter((p) => enemies.some((e) => e.kind === 'structure' && e.ownerId === p.id));
    nations.sort((a, b) => gapSq(a.spawn, me.spawn) - gapSq(b.spawn, me.spawn) || a.index - b.index);
    // Ships and the yard they come from guard a coast as well as any turret.
    const guards = (e: Entity) =>
      e.kind === 'unit'
        ? e.naval && !!this.sim.getUnitDef(e)?.weapon
        : this.sim.waterRegionAt(tileOf(e).x, tileOf(e).y) >= 0 || this.sim.findPlayer(e.ownerId)?.techTree.structures[e.typeId]?.role === 'defense';
    const guns = enemies.filter(guards).map(tileOf);
    for (let k = 0; k < nations.length; k++) {
      const { spawn } = nations[(this.landings + k) % nations.length];
      const beach = this.bestTile(spawn, AI_LANDING_SEARCH_TILES, (p) =>
        this.sim.waterRegionAt(p.x, p.y) === region && !guns.some((g) => gapSq(g, p) < AI_LANDING_CLEAR_TILES ** 2) && this.isBeach(p, size) ? gapSq(p, spawn) : null,
      );
      if (beach) return beach;
    }
    return null;
  }

  private commandLanding(me: PlayerState, own: Entity[], enemies: Entity[], out: LocalCommand[]): Entity[] {
    const { sim, landing } = this;
    if (!landing) return [];
    const boat = own.find((e) => e.id === landing.boatId);
    if (!boat || boat.drive) {
      this.landing = null;
      return [];
    }
    const aboard = sim.passengersOf(boat.id);
    const waited = sim.tick - landing.since;
    if (landing.phase === 'board') {
      const coming = own.filter((e) => landing.riders.includes(e.id) && e.order === 'board');
      // The LOAD of this very think has not run yet.
      if (waited < this.profile.thinkIntervalTicks * 2 || (coming.length > 0 && waited < AI_LANDING_BOARD_TICKS)) return [];
      if (coming.length) out.push({ type: 'STOP', unitIds: coming.map((e) => e.id) });
      if (aboard.length * 2 < landing.riders.length) {
        if (aboard.length) out.push({ type: 'UNLOAD', transportIds: [boat.id] });
        this.landing = null;
        return [];
      }
      landing.riders = aboard.map((e) => e.id);
      landing.phase = 'sail';
      landing.since = sim.tick;
      out.push({ type: 'MOVE', unitIds: [boat.id], target: landing.beach });
      return [];
    }
    const ashore = own.filter((e) => landing.riders.includes(e.id));
    if (aboard.length === 0) {
      out.push({ type: 'MOVE', unitIds: [boat.id], target: landing.pickup });
      this.landing = null;
      const targets = enemies.filter((e) => e.kind === 'structure');
      const goal = ashore.length ? targets.sort((a, b) => gapSq(tileOf(a), landing.beach) - gapSq(tileOf(b), landing.beach) || a.id - b.id)[0] : undefined;
      if (goal) out.push({ type: 'MOVE', unitIds: ashore.map((e) => e.id), target: tileOf(goal), attackMove: true });
      return ashore;
    }
    if (waited > AI_LANDING_SAIL_TICKS && landing.beach !== landing.pickup) {
      // No way through: back to where they came from.
      landing.beach = landing.pickup;
      landing.since = sim.tick;
      out.push({ type: 'MOVE', unitIds: [boat.id], target: landing.beach });
    } else if (boat.order === 'idle' && waited > this.profile.thinkIntervalTicks) {
      if (gapSq(tileOf(boat), landing.beach) <= 2) out.push({ type: 'UNLOAD', transportIds: [boat.id] });
      else out.push({ type: 'MOVE', unitIds: [boat.id], target: landing.beach });
    }
    return [];
  }
}
