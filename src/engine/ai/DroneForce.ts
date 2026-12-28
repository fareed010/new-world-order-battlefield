/**
 * The AI's Drone Teams (MatchConfig.drones; docs/loops/263-native-weapons-and-fpv.md, section 2, "The AI"): when to train one, where
 * it waits, what it sends its drones at and when it gets away. A team is no part of the army (AIController.armyOf).
 *
 * What it knows of the enemy is handed to it (Known): it never looks through all entities itself.
 * It keeps nothing in mind: every thought follows from the simulation and from what this nation sees now, so it needs no digest and
 * no RNG. Numbers: AI_DRONES and what follows it in src/config/ai.ts.
 */

import {
  AI_DRONE_ARMY,
  AI_DRONE_BANK,
  AI_DRONE_BEHIND_TILES,
  AI_DRONE_FOUND_TICKS,
  AI_DRONE_FOUND_TILES,
  AI_DRONE_LEAST_PCT,
  AI_DRONE_POST_TILES,
  AI_DRONE_SOON_TICKS,
  AI_DRONE_STRAY_TILES,
  AI_DRONE_WALK_TILES,
  AI_DRONES,
  type AIDifficulty,
} from '@/config/ai';
import { DRONE_TEAM } from '@/config/arsenal';
import { BIG_FIGHTS } from '@/config/bigFights';
import type { ResolvedUnit } from '@/config/countries';
import { arcs } from '@/config/driving';
import { mayHit, plainReach } from '@/config/reach';
import { vsPct, type DroneGun, type Launch, type UnitDefinition } from '@/config/units';
import type { TilePos } from '@/shared/types';
import type { LocalCommand } from '../LockstepLoop';
import { isqrt } from '../math';
import { chargesLeft } from '../protection';
import type { BuildableUnitInfo, Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, entityCenter, type Entity, type PlayerState } from '../types';

/** It launches drones instead of fighting. */
export const isDroneTeam = (def: Pick<UnitDefinition, 'weapon'> | undefined): boolean => !!def?.weapon?.sends;

/** Where a nation stands: the middle of its base, the nearest enemy's start, and the middle of its army that is out attacking. */
export interface Ground {
  readonly anchor: TilePos;
  readonly enemy: TilePos | null;
  readonly front: TilePos | null;
}

/** The drone a team sends, and what a launch of it costs. */
interface Arms {
  readonly drone: ResolvedUnit;
  readonly sends: Launch;
  readonly reachTiles: number;
}

/** All that its nation knows of the enemy: units in sight now, without drones, and the ids of buildings it has seen. */
export interface Known {
  readonly units: readonly Entity[];
  readonly structures: ReadonlySet<number>;
}

/** What this nation sees now that matters to a drone or to its team. */
interface Picture {
  readonly units: readonly Entity[];
  /** Hostile drone guns: units in sight, buildings it has seen. */
  readonly guns: readonly Entity[];
  /** What a drone or an ordered team of this nation is already after, by id, and how many drones are in the air to it or about to be. */
  readonly hunted: Map<number, number>;
}

const tileOf = (e: Entity): TilePos => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) });
const gapSq = (a: { x: number; y: number }, b: { x: number; y: number }) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
const within = (a: { x: number; y: number }, b: { x: number; y: number }, tiles: number) => gapSq(a, b) <= (tiles * S) ** 2;

const reachOf = (gun: DroneGun): number => gun.reachTiles * S + (S >> 1);

/**
 * How many of a hundred drones arrive if so many come at once past these guns: what the guns do to one on its way in, shared by all, but
 * for shells that burst: those hit each. droneArrival.ts holds it against real flights.
 */
export function shareArriving({ speed, hp }: Pick<UnitDefinition, 'speed' | 'hp'>, atOnce: number, guns: readonly DroneGun[]): number {
  const drones = Math.max(1, atOnce);
  const harm = guns.reduce((sum, g) => sum + Math.floor((g.damage * reachOf(g) * (g.splashTiles ? drones : 1)) / (speed * g.ticks)), 0);
  return Math.max(0, Math.min(100, 107 - Math.floor((70 * harm) / (hp * drones))));
}

export class DroneForce {
  private readonly plan: (typeof AI_DRONES)[AIDifficulty];

  constructor(
    private readonly sim: Simulation,
    private readonly nationId: string,
    level: AIDifficulty,
    /** The nearest open tile to this one, or null. */
    private readonly openTile: (near: TilePos) => TilePos | null,
  ) {
    this.plan = sim.config.drones === true ? AI_DRONES[level] : null;
  }

  /** This nation has teams at all. */
  get enabled(): boolean {
    return this.plan !== null;
  }

  /** The team to order next, while `army` other armed units stand. */
  wanted(buildable: readonly BuildableUnitInfo[], army: number): UnitDefinition | null {
    const limit = this.plan && this.sim.unitLimit(this.nationId, DRONE_TEAM.id);
    if (!this.plan || !limit || limit.have >= Math.min(limit.most, this.plan.teams) || army < (limit.have + 1) * AI_DRONE_ARMY) return null;
    return buildable.find((b) => b.available && b.def.id === DRONE_TEAM.id)?.def ?? null;
  }

  /**
   * Orders for every team that nobody rides. `bank`: the credits it may count on. Returns those to keep from everything else: launches
   * on their way, or worth waiting for the money.
   */
  command(me: PlayerState, own: readonly Entity[], { anchor, enemy, front }: Ground, known: Known, bank: number, out: LocalCommand[]): number {
    const { sim } = this;
    const teams = this.plan ? own.filter((e) => e.kind === 'unit' && !e.drive && isDroneTeam(sim.getUnitDef(e))) : [];
    const arms = teams.length ? this.armsOf(me, teams[0]) : null;
    if (!arms) return 0;
    const { cost } = arms.sends;
    const seen = this.look(own, known);
    const post = this.post(anchor, enemy, front, teams[0]);
    const ready: Entity[] = [];
    let kept = 0;
    /** So many more launches leave something in the bank. */
    const pays = (launches: number) => bank - kept - launches * cost >= AI_DRONE_BANK;
    for (const team of teams) {
      const away = this.escape(team, anchor, enemy, seen);
      if (away) out.push({ type: 'MOVE', unitIds: [team.id], target: away });
      else if (team.order === 'attack') {
        const soon = team.cooldown <= AI_DRONE_SOON_TICKS;
        if (!this.goesOn(team, teams, arms, seen) || (soon && !pays(1))) out.push({ type: 'STOP', unitIds: [team.id] });
        else if (soon) kept += cost;
      } else if (team.cooldown === 0) ready.push(team);
      else this.sendHome(team, post, out);
    }
    while (ready.length) {
      const strike = this.pick(ready, post, arms, seen);
      if (!strike) break;
      const { crews, target } = strike;
      if (pays(crews.length)) out.push({ type: 'ATTACK', unitIds: crews.map((c) => c.id), targetId: target.id });
      kept += crews.length * cost;
      for (const c of crews) ready.splice(ready.indexOf(c), 1);
      seen.hunted.set(target.id, (seen.hunted.get(target.id) ?? 0) + crews.length * arms.sends.count);
    }
    for (const team of ready) this.sendHome(team, post, out);
    return kept > 0 ? kept + AI_DRONE_BANK : 0;
  }

  private armsOf(me: PlayerState, team: Entity): Arms | null {
    const w = this.sim.getUnitDef(team)?.weapon;
    const drone = w?.sends && me.techTree.units[w.sends.unit];
    return w?.sends && drone ? { drone, sends: w.sends, reachTiles: plainReach(w) } : null;
  }

  private look(own: readonly Entity[], { units, structures }: Known): Picture {
    const { sim } = this;
    const guns = units.filter((e) => sim.getUnitDef(e)?.droneGun);
    for (const id of structures) {
      const e = sim.getEntity(id);
      if (e && sim.getStructureDef(e)?.droneGun) guns.push(e);
    }
    const hunted = new Map<number, number>();
    for (const e of own) {
      if (e.targetId === null || !(e.flight ? !e.flight.end : e.order === 'attack' && isDroneTeam(sim.getUnitDef(e)))) continue;
      hunted.set(e.targetId, (hunted.get(e.targetId) ?? 0) + (e.flight ? 1 : 0));
    }
    return { units, guns, hunted };
  }

  // -------------------------------------------------------------------------
  // The team
  // -------------------------------------------------------------------------

  /** An open tile on the far side of the base from there. */
  private behind(anchor: TilePos, from: TilePos | null): TilePos | null {
    const { width, height } = this.sim.state;
    const dx = from ? anchor.x - from.x : 0;
    const dy = from ? anchor.y - from.y : 1;
    const len = Math.max(1, isqrt(dx * dx + dy * dy));
    const at = (v: number, d: number, size: number) => Math.min(size - 1, Math.max(0, v + Math.trunc((d * AI_DRONE_POST_TILES) / len)));
    return this.openTile({ x: at(anchor.x, dx, width), y: at(anchor.y, dy, height) });
  }

  /** Where teams wait: well behind the army that is out, in their own half of the way to the enemy, and behind the base while nobody is. */
  private post(anchor: TilePos, enemy: TilePos | null, front: TilePos | null, team: Entity): TilePos | null {
    const home = this.behind(anchor, enemy);
    if (!front || !enemy) return home;
    const [dx, dy] = [enemy.x - anchor.x, enemy.y - anchor.y];
    const way = Math.max(1, isqrt(dx * dx + dy * dy));
    const out = Math.min(Math.trunc(((front.x - anchor.x) * dx + (front.y - anchor.y) * dy) / way) - AI_DRONE_BEHIND_TILES, way >> 1);
    if (out <= AI_DRONE_POST_TILES) return home;
    const to = this.openTile({ x: anchor.x + Math.trunc((dx * out) / way), y: anchor.y + Math.trunc((dy * out) / way) });
    return to && this.leadsTo(team, to) ? to : home;
  }

  /** Found: where it goes, unless it is as far from them already as its base lets it be. */
  private escape(team: Entity, anchor: TilePos, enemy: TilePos | null, { units }: Picture): TilePos | null {
    const { sim } = this;
    let near: Entity | null = null;
    for (const e of units) {
      const w = sim.getUnitDef(e)?.weapon;
      if (w && mayHit(w, team) && within(e, team, AI_DRONE_FOUND_TILES) && (!near || gapSq(e, team) < gapSq(near, team))) near = e;
    }
    if (!near && !(team.lastHitTick > 0 && sim.tick - team.lastHitTick <= AI_DRONE_FOUND_TICKS)) return null;
    const to = this.behind(anchor, near ? tileOf(near) : enemy);
    if (!to || !this.leadsTo(team, to)) return null;
    const at = tileOf(team);
    const gain = near ? isqrt(gapSq(to, tileOf(near))) - isqrt(gapSq(at, tileOf(near))) : isqrt(gapSq(at, to));
    return gain >= 2 ? to : null;
  }

  private leadsTo(team: Entity, to: TilePos): boolean {
    return this.sim.sameGroundRegion(tileOf(team), to);
  }

  private sendHome(team: Entity, post: TilePos | null, out: LocalCommand[]): void {
    const goes = team.order === 'move' ? team.moveTarget : tileOf(team);
    if (!post || !goes || gapSq(goes, post) <= AI_DRONE_STRAY_TILES ** 2 || !this.leadsTo(team, post)) return;
    out.push({ type: 'MOVE', unitIds: [team.id], target: post });
  }

  // -------------------------------------------------------------------------
  // Its drones
  // -------------------------------------------------------------------------

  /** What it was sent at is still worth the next launch. Out of sight is the simulation's to give up. */
  private goesOn(team: Entity, teams: readonly Entity[], arms: Arms, seen: Picture): boolean {
    const t = team.targetId === null ? undefined : this.sim.getEntity(team.targetId);
    if (!t || !this.sim.canSee(this.nationId, t)) return true;
    const together = teams.filter((c) => c.order === 'attack' && c.targetId === t.id).length;
    return this.isPrey(t, seen) && this.arrive(t, together, arms, seen) >= AI_DRONE_LEAST_PCT && this.getsThrough(team, t);
  }

  /** The dearest target for the launches it takes, and as many crews at once as its guns call for. */
  private pick(crews: readonly Entity[], post: TilePos | null, arms: Arms, seen: Picture): { target: Entity; crews: Entity[] } | null {
    const reach = arms.reachTiles + AI_DRONE_WALK_TILES;
    const ranked: { t: Entity; need: number; worth: number }[] = [];
    for (const t of seen.units) {
      if ((post && gapSq(tileOf(t), post) > reach * reach) || !this.isPrey(t, seen)) continue;
      const need = Math.ceil((this.hitsToKill(t, arms) - (seen.hunted.get(t.id) ?? 0)) / arms.sends.count);
      if (need <= 0) continue;
      const share = this.arrive(t, crews.length, arms, seen);
      if (share >= AI_DRONE_LEAST_PCT) ranked.push({ t, need, worth: Math.floor((this.sim.getUnitDef(t)!.cost * share) / need) });
    }
    ranked.sort((a, b) => b.worth - a.worth || a.t.id - b.t.id);
    for (const { t, need } of ranked) {
      const able = crews.filter((c) => this.getsThrough(c, t));
      for (let n = Math.min(need, able.length); n > 0 && n <= able.length; n++) if (this.arrive(t, n, arms, seen) >= AI_DRONE_LEAST_PCT) return { target: t, crews: able.slice(0, n) };
    }
    return null;
  }

  /** Tanks and artillery; from Seasoned on harvesters, as long as another of that nation is in sight that nobody of ours is after. */
  private isPrey(t: Entity, { units, hunted }: Picture): boolean {
    if (t.cargoCapacity > 0) return this.plan!.harvesters && units.some((e) => e !== t && e.ownerId === t.ownerId && e.cargoCapacity > 0 && !hunted.has(e.id));
    const def = this.sim.getUnitDef(t);
    return def?.category === 'vehicle' && !!def.weapon && (def.armorClass === 'heavy' || arcs(def.weapon));
  }

  /** By what its nation knows of jammers, and near enough. */
  private getsThrough(team: Entity, t: Entity): boolean {
    const f = this.sim.droneForecast(team.id, t.id);
    return !!f && !f.jammed && f.tiles <= AI_DRONE_WALK_TILES;
  }

  /** Drones that must meet its front, with those its active protection stops. */
  private hitsToKill(t: Entity, { drone }: Arms): number {
    const def = this.sim.getUnitDef(t)!;
    const w = drone.weapon!;
    const pct = [vsPct(w, def.armorClass), drone.hunts?.[t.typeId] ?? 100, 100 - t.armor, BIG_FIGHTS.frontDamagePct];
    const hit = pct.reduce((d, p) => Math.floor((d * p) / 100), w.damage);
    return Math.ceil(t.hp / Math.max(1, hit)) + (def.guards?.against.includes('drone') ? chargesLeft(t, def.guards, this.sim.tick) : 0);
  }

  /** What shareArriving says, for so many crews at once and the guns this nation knows of that reach the target. */
  private arrive(t: Entity, crews: number, { drone, sends }: Arms, { guns }: Picture): number {
    const near = guns.map((e) => ({ e, gun: (e.kind === 'unit' ? this.sim.getUnitDef(e) : this.sim.getStructureDef(e))!.droneGun! })).filter(({ e, gun }) => gapSq(entityCenter(e), t) <= reachOf(gun) ** 2);
    return shareArriving(drone, crews * sends.count, near.map(({ gun }) => gun));
  }
}
