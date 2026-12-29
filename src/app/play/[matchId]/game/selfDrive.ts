/**
 * The ridden unit drives on by itself while its player looks round, shoots and builds. It goes for the enemy with
 * the squad or stops short of it alone, fights from weapon range, pulls back behind the army or home when badly hit, and ends on the very
 * crate it was sent to. Only ordinary MOVE and STOP commands go out. Pure TypeScript, no DOM and no three.
 */

import { SUBTILES_PER_TILE, isTilePassable, type Entity, type LocalCommand, type Simulation, type SupplyCrate } from '@/engine';
import type { PlayerId } from '@/shared/types';
import { currentMapEvent } from './mapEventMarks';
import type { Pilot } from './pilot';
import { wayOf } from './seatWords';
import type { Squad } from './squad';
import { ownEntities } from './known';

/** What a place is, for whoever drives there: it decides whether to fight on the way, gather first, and where to stop. */
export type PlaceKind = 'home' | 'enemy' | 'fight' | 'crate' | 'place';

/** A place the ridden unit drives to by itself. */
export interface Course {
  x: number;
  y: number;
  label: string;
  kind: PlaceKind;
  /** The event on the map it goes for: over, there is nothing left to drive to. */
  eventId?: number;
  /** An enemy base Field orders do not send the army to yet. */
  early?: boolean;
}

export interface SelfDriveHost {
  readonly sim: Simulation;
  readonly nationId: PlayerId;
  readonly squad: Squad;
  lag(): number;
  order(cmd: LocalCommand, spoken: boolean): boolean;
  /** The own base, or null once it is gone. */
  home(): Course | null;
  /** How an event ended, in a sentence. */
  ended(eventId: number): string;
  notice(text: string): void;
  changed(): void;
  /** The player's side sees it now. */
  sees(e: Entity): boolean;
}

/** Arrived this near (tiles); a base is a building, so nobody stands in its middle; a crate is taken from this near. */
const NEAR: Readonly<Record<PlaceKind, number>> = { place: 3, home: 5, fight: 5, enemy: 4, crate: 1.2 };
/** A unit without a squad goes no nearer to the enemy than this (tiles): out of reach of turrets. */
export const ALONE_STANDOFF = 14;
/** Fewer than this many others are no squad to attack with. */
const COMPANY = 2;
/** Idle armed units this near (tiles) are called along to the enemy, at most this many. */
const CALL_REACH = 24;
const CALL_MOST = 8;
/** Own armed units this near (tiles) are an army to drive in with, whether or not they follow. */
const ARMY_REACH = 14;
/** The squad is together with this share of it this near (tiles), and torn apart with less than half within the wider ring. */
const TOGETHER_SHARE = 0.75;
const TOGETHER_TILES = 6;
const TORN_TILES = 10;
/** Seconds spent waiting for the squad to come up, before setting off and on the way, and between two waits. */
const GATHER_S = 20;
const WAIT_S = 10;
/** Pulls back below this share of the hull when it was hit in the last seconds, unless it is home already (tiles). */
const RETREAT_HULL = 0.4;
const HIT_S = 3;
const HOME_TILES = 10;
/** With this many own armed units within this reach (tiles) it falls back behind them, not to the base. */
const COVER_UNITS = 4;
const COVER_REACH = 20;
/** Cover is this far (tiles) from every armed enemy in sight, at least so far back and no farther than this. */
const COVER_CLEAR = 15;
const COVER_LEAST = 8;
const COVER_BACK = 28;
/** Mended up to this share of the hull it says so. */
const MENDED = 0.9;
/** It takes the wheel again this many ticks after its player's last shot. */
const RESUME_TICKS = 20;
/** An event that moved this far (tiles) from where it was driven to is driven after. */
const FOLLOW_EVENT_TILES = 4;
/** Sent on this often without getting any nearer: this is as near as the ground allows. */
const FUTILE_SENDS = 4;

type Phase = 'gather' | 'go' | 'wait' | 'retreat';

/** What a player reads when the unit is his to steer again. */
export const handBack = (sim: Simulation, u: Entity | undefined): string => wayOf(u && sim.getUnitDef(u)).back;
const units = (n: number) => `${n} ${n === 1 ? 'unit' : 'units'}`;
const away = (e: Entity, x: number, y: number) => Math.hypot(e.x / SUBTILES_PER_TILE - x, e.y / SUBTILES_PER_TILE - y);

export class SelfDrive {
  course: Course | null = null;
  private phase: Phase = 'go';
  private phaseTick = 0;
  private startTick = 0;
  private sentTick = 0;
  /** No waiting for the squad before this tick: it did not come up last time. */
  private waitFrom = 0;
  private company = false;
  /** Without a squad of its own, but in the middle of the army. */
  private withArmy = false;
  private toldFight = false;
  private nearest = Infinity;
  private futile = 0;
  /** Where it was going when it fell back behind the army: R takes it there again. */
  private rejoin: Course | null = null;
  private toldMended = false;

  constructor(private readonly host: SelfDriveHost) {}

  /** Set off; false when it stays where it is, with the reason said. */
  start(p: Pilot, at: Course): boolean {
    this.rejoin = null;
    const { sim, squad } = this.host;
    const u = p.unit;
    if (!u) return false;
    const armed = !!sim.getUnitDef(u)?.weapon;
    this.course = { ...at };
    this.startTick = sim.tick;
    this.toldFight = false;
    this.waitFrom = 0;
    this.company = this.withArmy = false;
    if (at.kind === 'enemy' && armed) {
      if (squad.order === null || squad.order === 'follow') squad.call(p.drive, CALL_REACH, CALL_MOST);
      const { all, near } = this.party(u);
      this.company = squad.order !== 'hold' && all >= COMPANY;
      if (this.company && !this.together(all, near)) {
        this.enter('gather');
        p.release();
        this.host.order({ type: 'STOP', unitIds: [u.id] }, false);
        this.host.notice(`Waiting for ${units(all)} to come along to ${at.label}: steer to take over`);
        return true;
      }
      this.withArmy = !this.company && this.armyNear(u) >= COMPANY;
      if (!this.company && !this.withArmy && away(u, at.x, at.y) <= ALONE_STANDOFF) {
        this.course = null;
        this.host.notice('Too near the enemy to go in alone: tell units to follow you first, or steer yourself');
        return false;
      }
    }
    if (!this.go(p)) {
      this.course = null;
      return false;
    }
    this.host.notice(
      this.company
        ? this.goingText(u)
        : this.withArmy
          ? `Moving on ${at.label} with the army around you: steer to take over`
        : at.kind === 'enemy' && armed
          ? `No squad near: ${wayOf(sim.getUnitDef(u)).going.toLowerCase()} up to ${at.label} and stopping short of it. Steer to take over`
          : `${wayOf(sim.getUnitDef(u)).going} to ${at.label} by itself: steer to take over`,
    );
    return true;
  }

  /** Another unit, or none, is in the player's hands. */
  forget(): void {
    this.course = this.rejoin = null;
  }

  /** The player takes the wheel back; a unit still on its way stops. */
  stop(p: Pilot): void {
    if (!this.course) return;
    this.course = null;
    if (!p.driving) this.host.order({ type: 'STOP', unitIds: [p.unitId] }, false);
    this.host.changed();
  }

  /** After every tick. */
  afterStep(p: Pilot): void {
    const u = p.unit;
    if (!this.course && u && this.rejoin) this.watchMending(p, u);
    if (!this.course || !u) return;
    if (Math.hypot(p.ahead, p.side) >= 0.2) {
      this.course = null;
      this.host.changed();
      return;
    }
    if (this.phase !== 'retreat' && this.mustPullBack(p, u)) return;
    if (this.course.kind === 'crate' && this.crateDone(p, u)) return;
    if (this.course.eventId !== undefined && this.course.kind !== 'crate' && this.eventDone(p, this.course.eventId)) return;
    const { sim } = this.host;
    const { course } = this;
    const left = away(u, course.x, course.y);
    if (this.phase === 'gather' || this.phase === 'wait') return this.awaitSquad(p, u, left);

    const fighting = u.order === 'attack';
    if (fighting && !this.toldFight && this.fights(u)) {
      this.toldFight = true;
      this.host.notice('Enemy in range: stopping to fire. Steer to take over');
    }
    this.withArmy &&= this.armyNear(u) >= COMPANY;
    const alone = course.kind === 'enemy' && !this.company && !this.withArmy && !!sim.getUnitDef(u)?.weapon;
    if (alone && left <= ALONE_STANDOFF) return this.finish(p, `Stopped short of ${course.label}: alone is no way in`);
    if (this.phase === 'retreat' && this.rejoin && left <= NEAR[course.kind]) {
      this.host.notice(`Behind your army: your crew mends the hull while nobody hits it. R: back to ${this.rejoin.label}`);
      return this.stop(p);
    }
    if (left <= NEAR[course.kind] && !fighting && course.kind !== 'crate') return this.finish(p, `${this.phase === 'retreat' ? 'Back at' : 'Arrived at'} ${course.label}`);
    if (this.company && !fighting && this.tornApart(u) && sim.tick >= this.waitFrom) {
      this.enter('wait');
      this.host.order({ type: 'STOP', unitIds: [u.id] }, false);
      return;
    }
    if (p.trigger || p.sight) this.sentTick = sim.tick;
    else if (sim.tick - this.sentTick > RESUME_TICKS + this.host.lag() && (p.driving || u.order === 'idle') && left > NEAR[course.kind]) {
      this.futile = left < this.nearest - 0.5 ? 0 : this.futile + 1;
      this.nearest = Math.min(this.nearest, left);
      if (this.futile >= FUTILE_SENDS) return this.finish(p, `This is as near to ${course.label} as the ground allows`);
      this.send(p);
    }
  }

  private ticks(s: number): number {
    return s * this.host.sim.config.tickRateHz;
  }

  private enter(phase: Phase): void {
    this.phase = phase;
    this.phaseTick = this.host.sim.tick;
  }

  private go(p: Pilot, phase: Phase = 'go'): boolean {
    this.enter(phase);
    this.nearest = Infinity;
    this.futile = 0;
    return this.send(p);
  }

  /** Armed units fight what they meet on the way to a fight, an enemy or a crate: the simulation stops them at weapon range. */
  private fights(u: Entity): boolean {
    const kind = this.course?.kind;
    return this.phase !== 'retreat' && (kind === 'enemy' || kind === 'fight' || kind === 'crate') && !!this.host.sim.getUnitDef(u)?.weapon;
  }

  private send(p: Pilot): boolean {
    const u = p.unit;
    const { course } = this;
    if (!u || !course) return false;
    const { width, height } = this.host.sim.state;
    const target = { x: Math.max(0, Math.min(width - 1, Math.floor(course.x))), y: Math.max(0, Math.min(height - 1, Math.floor(course.y))) };
    p.release();
    this.sentTick = this.host.sim.tick;
    return this.host.order({ type: 'MOVE', unitIds: [u.id], target, attackMove: this.fights(u) }, true);
  }

  private finish(p: Pilot, text: string): void {
    this.host.notice(`${text}. ${handBack(this.host.sim, p.unit)}`);
    this.stop(p);
  }

  /** The squad's living members, and how many of them are within `tiles`. */
  private party(u: Entity, tiles = TOGETHER_TILES): { all: number; near: number } {
    let all = 0;
    let near = 0;
    for (const id of this.host.squad.ids) {
      const e = this.host.sim.getEntity(id);
      if (!e || e.hp <= 0 || e.id === u.id || e.transportId !== null) continue;
      all++;
      if (away(e, u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE) <= tiles) near++;
    }
    return { all, near };
  }

  /** Other own armed units around it. */
  private armyNear(u: Entity): number {
    const { sim, nationId } = this.host;
    const [x, y] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
    return ownEntities(sim, nationId).filter((e) => e.kind === 'unit' && e.hp > 0 && e.id !== u.id && e.transportId === null && !!sim.getUnitDef(e)?.weapon && away(e, x, y) <= ARMY_REACH).length;
  }

  private together(all: number, near: number): boolean {
    return near >= Math.ceil(all * TOGETHER_SHARE);
  }

  private tornApart(u: Entity): boolean {
    const { all, near } = this.party(u, TORN_TILES);
    return near < all / 2;
  }

  private goingText(u: Entity): string {
    const { all, near } = this.party(u);
    const late = all - near;
    return `Moving on ${this.course?.label} with ${units(near)} beside you${late ? `, ${late} still catching up` : ''}${this.course?.early ? ': too few to win there yet' : ''}`;
  }

  private awaitSquad(p: Pilot, u: Entity, left: number): void {
    const { all, near } = this.party(u);
    const waited = this.host.sim.tick - this.phaseTick;
    const first = this.phase === 'gather';
    if (!this.together(all, near) && waited < this.ticks(first ? GATHER_S : WAIT_S)) return;
    if (!this.together(all, near)) this.waitFrom = this.host.sim.tick + this.ticks(WAIT_S);
    if (first && near < COMPANY) {
      this.company = false;
      if (left <= ALONE_STANDOFF) return this.finish(p, 'Nobody came: too near the enemy to go in alone');
    }
    if (!this.go(p)) return this.stop(p);
    if (first) this.host.notice(this.company ? this.goingText(u) : `Nobody came: ${wayOf(this.host.sim.getUnitDef(u)).going.toLowerCase()} up to ${this.course?.label} and stopping short of it`);
  }

  /** Badly hit, or the squad it went in with is gone: home, without stopping to shoot. */
  private mustPullBack(p: Pilot, u: Entity): boolean {
    const { sim } = this.host;
    if (this.course?.kind === 'home' || u.lastHitTick <= this.startTick || sim.tick - u.lastHitTick > this.ticks(HIT_S)) return false;
    const hurt = u.hp < u.maxHp * RETREAT_HULL;
    if (!hurt && !(this.company && this.party(u, TORN_TILES).all === 0)) return false;
    const cover = hurt ? this.cover(u) : null;
    if (cover) {
      this.rejoin = this.course;
      this.toldMended = false;
      this.course = cover;
      this.company = this.withArmy = false;
      // Those who follow him do not leave the fight with him: they come after it, when it is over where he was.
      const { squad } = this.host;
      if (squad.order === 'follow') squad.give('attack', p.drive, null, { x: p.drive.x, z: p.drive.z });
      if (this.go(p, 'retreat')) this.host.notice(`Hull at ${Math.max(1, Math.round((u.hp / u.maxHp) * 100))}%: pulling back behind your army. Steer to take over`);
      else this.stop(p);
      this.host.changed();
      return true;
    }
    const home = this.host.home();
    if (home && away(u, home.x, home.y) <= HOME_TILES) return false;
    const why = hurt ? `Hull at ${Math.max(1, Math.round((u.hp / u.maxHp) * 100))}%` : 'Your squad is lost';
    if (!home) {
      this.finish(p, `${why} and no base to go back to`);
      return true;
    }
    this.course = home;
    this.company = false;
    if (this.go(p, 'retreat')) this.host.notice(`${why}: pulling back to ${home.label}. Steer to take over`);
    else this.stop(p);
    this.host.changed();
    return true;
  }

  /** The event is over: it stops there and says how it ended. One that drives away is followed. */
  private eventDone(p: Pilot, eventId: number): boolean {
    const { course } = this;
    const event = currentMapEvent(this.host.sim);
    if (event?.id !== eventId) {
      this.finish(p, this.host.ended(eventId));
      return true;
    }
    if (event.kind !== 'convoy' || !course || Math.hypot(event.x + 0.5 - course.x, event.y + 0.5 - course.y) < FOLLOW_EVENT_TILES) return false;
    this.course = { ...course, x: event.x + 0.5, y: event.y + 0.5 };
    if (!this.go(p)) this.stop(p);
    return true;
  }

  /** Where R leads after it fell back behind the army; null once its player went elsewhere. */
  get wayBack(): Course | null {
    return this.course || this.isOver(this.rejoin) ? null : this.rejoin;
  }

  /** It leads to an event that has ended. */
  private isOver(to: Course | null): boolean {
    return to?.eventId !== undefined && currentMapEvent(this.host.sim)?.id !== to.eventId;
  }

  private watchMending(p: Pilot, u: Entity): void {
    // Driven off by hand, the offer is over.
    if (Math.hypot(p.ahead, p.side) >= 0.2 || this.isOver(this.rejoin)) this.rejoin = null;
    else if (!this.toldMended && u.hp >= u.maxHp * MENDED) {
      this.toldMended = true;
      this.host.notice(`Hull mended. R: back to ${this.rejoin!.label}`);
    }
  }

  /** Out of every seen gun's reach on the far side of the army from the enemy; null without an army near or a way there. */
  private cover(u: Entity): Course | null {
    const { sim, nationId } = this.host;
    const at = this.course;
    if (!at) return null;
    const tile = (e: Entity) => ({ x: e.x / SUBTILES_PER_TILE, y: e.y / SUBTILES_PER_TILE });
    const own = tile(u);
    const armed = (e: Entity) => e.hp > 0 && e.transportId === null && !!(e.kind === 'unit' ? sim.getUnitDef(e)?.weapon : sim.getStructureDef(e)?.weapon);
    const near = sim.state.entities.filter((e) => e.id !== u.id && armed(e) && away(e, own.x, own.y) <= COVER_REACH + COVER_BACK);
    const friends = near.filter((e) => e.kind === 'unit' && e.ownerId === nationId && away(e, own.x, own.y) <= COVER_REACH);
    if (friends.length < COVER_UNITS) return null;
    const foes = near.filter((e) => sim.isHostile(nationId, e.ownerId) && this.host.sees(e)).map(tile);
    // Away from those who shoot; with nobody in sight, away from where it was going.
    const front = foes.length ? { x: foes.reduce((n, f) => n + f.x, 0) / foes.length, y: foes.reduce((n, f) => n + f.y, 0) / foes.length } : at;
    const len = Math.hypot(own.x - front.x, own.y - front.y) || 1;
    const [ux, uy] = [(own.x - front.x) / len, (own.y - front.y) / len];
    const start = { x: Math.floor(own.x), y: Math.floor(own.y) };
    const { width, height } = sim.state;
    for (let back = COVER_LEAST; back <= COVER_BACK; back += 2) {
      for (const side of [0, 4, -4, 8, -8]) {
        const spot = { x: Math.floor(own.x + ux * back - uy * side), y: Math.floor(own.y + uy * back + ux * side) };
        if (spot.x < 0 || spot.y < 0 || spot.x >= width || spot.y >= height || !isTilePassable(sim.state, spot.x, spot.y)) continue;
        if (u.layer !== 'air' && !u.naval && !sim.sameGroundRegion(start, spot)) continue;
        if (foes.some((f) => Math.hypot(f.x - spot.x, f.y - spot.y) < COVER_CLEAR)) continue;
        return { x: spot.x + 0.5, y: spot.y + 0.5, label: 'cover behind your army', kind: 'place' };
      }
    }
    return null;
  }

  /** On a crate: finished once this unit has it; one somebody else took sends it on to the next. */
  private crateDone(p: Pilot, u: Entity): boolean {
    const { sim, nationId } = this.host;
    const { course } = this;
    if (!course) return true;
    const on = (c: SupplyCrate) => c.x === Math.floor(course.x) && c.y === Math.floor(course.y);
    const crate = sim.state.mapEvents.findLast((e) => e.crates.some(on))?.crates.find(on);
    const event = currentMapEvent(sim);
    if (crate && crate.takenBy === null && event?.crates.includes(crate)) return false;
    if (crate?.takenBy === nationId && away(u, course.x, course.y) <= 2) {
      this.finish(p, 'Crate collected');
      return true;
    }
    const next = (event?.crates ?? []).filter((c) => c.takenBy === null).sort((a, b) => away(u, a.x, a.y) - away(u, b.x, b.y))[0];
    if (!next) {
      this.finish(p, 'The crates are gone');
      return true;
    }
    this.course = { ...course, x: next.x + 0.5, y: next.y + 0.5 };
    if (!this.go(p)) this.stop(p);
    return true;
  }
}
