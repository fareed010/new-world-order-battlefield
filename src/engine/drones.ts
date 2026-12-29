/**
 * FPV drones (MatchConfig.drones; docs/loops/263-native-weapons-and-fpv.md, section 2): how one flies, is jammed, commits, is
 * shot at and hits. Integers only, and no chance anywhere: whoever knows the jammers knows before the launch how it ends
 * (`forecast`). Numbers: src/config/arsenal/drones.ts. A team's launch itself is an attack like any other (Simulation.launchDrones).
 *
 * What a drone was sent at is its Entity.targetId. It flies at where its nation last saw that, never at what the fog hides.
 */

import type { EntityId, PlayerId } from '@/shared/types';
import type { ResolvedStructure, ResolvedUnit } from '@/config/countries';
import { DRONE_RULES } from '@/config/arsenal';
import { SUBTILES_PER_TILE, type DroneGun, type Flight, type WeaponDefinition } from '@/config/units';
import { mayHit, plainReach } from '@/config/reach';
import { AIM_ASSIST, AIM_BODY_RADIUS } from './constants';
import { AIM_ONE, TRIG_ONE, activeAbility, aimMiss, facingOfHeading, headingCos, headingOf, headingSin, sideHit, stepDrive, turnHeading } from './drive';
import { clampInt, hashInt, isqrt } from './math';
import type { Entity, SimState } from './types';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;
const R = DRONE_RULES;

/** The word for trouble: inside a hostile circle, too far from its team, or the team is dead. */
export type Trouble = 'jammed' | 'far' | 'crew';
export type HitSide = 'front' | 'flank' | 'rear';

export interface FlightEnd {
  /** `slipped`: committed, and past its target. `battery`: too long in the air. A Trouble: the signal was gone too long. */
  readonly why: 'hit' | 'stopped' | 'shot' | 'slipped' | 'battery' | Trouble;
  readonly tick: number;
  /** What it hit, or who shot it down. */
  readonly otherId?: EntityId;
  readonly side?: HitSide;
}

export interface FlightState {
  readonly teamId: EntityId;
  readonly launchedTick: number;
  /** The seat that launched it by hand (index into SimState.seats) and gets its team back at the end; -1 = none. */
  backTo: number;
  /** Where its target was last seen. */
  lastX: number;
  lastY: number;
  /** It has its target: its nation sees that, and no smoke hides it. */
  sees: boolean;
  /** Ticks it can still do without a signal. */
  link: number;
  /** Without a signal now, and why. Follows from the rest: not hashed. */
  trouble: Trouble | null;
  /** Its target is in the box. Follows from the rest: not hashed. */
  locked: boolean;
  fracX: number;
  fracY: number;
  /** The course its pilot wants; null = at the target. */
  want: number | null;
  /** The pilot's last press to commit; -1 = none. */
  pressedTick: number;
  committed: boolean;
  /** Committed: the nearest it came to the middle of its target, in subtiles. */
  nearest: number;
  /** The nation of its target sees it. */
  lit: boolean;
  /** It is over; the drone is there for one more tick, for all to see. */
  end: FlightEnd | null;
}

/** What a team has done about its last order to attack. */
export interface LaunchOrder {
  readonly targetId: EntityId;
  sent: number;
  /** Since when it cannot launch, as nobody sees the target or the money is short; -1 = it can. */
  waitingSince: number;
}

export function hashFlight(h: number, f: FlightState): number {
  const { end } = f;
  for (const n of [0x464c, f.teamId, f.launchedTick, f.backTo, f.lastX, f.lastY, f.link, f.fracX, f.fracY, f.want ?? -1, f.pressedTick, f.nearest, (f.sees ? 1 : 0) | (f.committed ? 2 : 0) | (f.lit ? 4 : 0) | (end ? 8 : 0)]) h = hashInt(h, n);
  return h;
}
export const hashLaunches = (h: number, l: LaunchOrder): number => hashInt(hashInt(hashInt(hashInt(h, 0x4c41), l.targetId), l.sent), l.waitingSince);

// ---------------------------------------------------------------------------
// The flight: pure
// ---------------------------------------------------------------------------

/** A circle without a signal: its middle in subtiles, its radius in tiles. */
export interface Circle {
  readonly x: number;
  readonly y: number;
  readonly tiles: number;
}
type Point = { readonly x: number; readonly y: number };
type Body = Pick<Entity, 'kind' | 'x' | 'y' | 'tileW' | 'tileH'>;
type Pose = { x: number; y: number; heading: number; fracX: number; fracY: number };
type Drone = Pick<ResolvedUnit, 'speed'> & { readonly flight: Flight };

const middle = (t: Readonly<Body>): Point => (t.kind === 'structure' ? { x: t.x + ((t.tileW * S) >> 1), y: t.y + ((t.tileH * S) >> 1) } : t);
const near = (a: Point, b: Point, reach: number): boolean => (a.x - b.x) ** 2 + (a.y - b.y) ** 2 <= reach * reach;
const inCircle = (at: Point, c: Circle): boolean => near(at, c, c.tiles * S + HALF);

/** Subtiles from here to contact with t; 0 = contact. */
export function toContact(at: Point, t: Readonly<Body>): number {
  if (t.kind !== 'structure') return Math.max(0, isqrt((t.x - at.x) ** 2 + (t.y - at.y) ** 2) - R.contact);
  const x = clampInt(at.x, t.x, t.x + t.tileW * S - 1);
  const y = clampInt(at.y, t.y, t.y + t.tileH * S - 1);
  return Math.max(0, isqrt((x - at.x) ** 2 + (y - at.y) ** 2) - R.wallContact);
}

/** Steps of 256 between the nose and this point. */
function offNose(at: Point & { readonly heading: number }, to: Point): number {
  if (to.x === at.x && to.y === at.y) return 0;
  return Math.abs(((headingOf(to.x - at.x, to.y - at.y) - at.heading + 384) & 255) - 128);
}

/** So many ticks from contact at its plain speed, and before its nose. */
const within = (at: Point & { readonly heading: number }, t: Readonly<Body>, speed: number, ticks: number): boolean => toContact(at, t) <= ticks * speed && offNose(at, middle(t)) <= R.cone;

/** One tick on: turned towards `want` (null = straight on), then forward. It flies over everything and stays on the map. */
export function stepFlight(state: Pick<SimState, 'width' | 'height' | 'tiles' | 'structureGrid'>, from: Pose, want: number | null, speed: number, turn: number): Pose {
  return stepDrive(state, { layer: 'air', naval: false }, from, speed, want === null ? from.heading : turnHeading(from.heading, want, turn), 1);
}

const courseTo = (at: Point, to: Point): number | null => (at.x === to.x && at.y === to.y ? null : headingOf(to.x - at.x, to.y - at.y));

/** What is wrong with the signal here. `crew`: where its team is, or null. */
function troubleAt(at: Point, crew: Point | null, { linkTicks, reachTiles }: Flight, jammers: readonly Circle[]): Trouble | null {
  if (!crew) return 'crew';
  if (linkTicks === null) return null;
  if (!near(at, crew, (reachTiles + R.spareTiles) * S + HALF)) return 'far';
  return jammers.some((c) => inCircle(at, c)) ? 'jammed' : null;
}

/** The ticks left without a signal after one more tick; -1 = it falls. A cable leads nowhere without its crew. */
const linkAfter = (link: number, { linkTicks }: Flight, trouble: Trouble | null): number => (trouble ? (linkTicks === null ? -1 : link - 1) : Math.min(linkTicks ?? 0, link + 1));

export interface Forecast {
  readonly says: 'through' | 'jammed' | 'far';
  /** Whole tiles the team has to walk first; 0 = it is in reach. */
  readonly tiles: number;
  /** Jammed, from where it stands or from where it comes into reach. */
  readonly jammed: boolean;
}

/**
 * How a drone sent from above at a target that stays where it is would fare, if these were all the jammers. It is flown by the
 * same steps as a real one. Says nothing about guns. Give it only what the asking nation knows: Simulation.droneForecast does.
 */
export function forecast(state: Pick<SimState, 'width' | 'height' | 'tiles' | 'structureGrid'>, team: Point, target: Readonly<Body>, weapon: Pick<WeaponDefinition, 'rangeTiles'>, drone: Drone, jammers: readonly Circle[]): Forecast {
  const aim = middle(target);
  const edge = target.kind === 'structure' ? { x: clampInt(team.x, target.x, target.x + target.tileW * S - 1), y: clampInt(team.y, target.y, target.y + target.tileH * S - 1) } : target;
  const dist = isqrt((edge.x - team.x) ** 2 + (edge.y - team.y) ** 2);
  const reach = plainReach(weapon) * S + HALF;
  const over = Math.max(0, dist - reach);
  const from = over > 0 ? { x: edge.x + Math.trunc(((team.x - edge.x) * reach) / dist), y: edge.y + Math.trunc(((team.y - edge.y) * reach) / dist) } : team;
  const { flight, speed } = drone;
  let at: Pose = { x: from.x, y: from.y, heading: courseTo(from, aim) ?? 0, fracX: 0, fracY: 0 };
  let link = flight.linkTicks ?? 0;
  let jammed = false;
  for (let k = 0; k < flight.ticks; k++) {
    at = stepFlight(state, at, courseTo(at, aim), speed, flight.turn);
    if (toContact(at, target) === 0 || within(at, target, speed, R.ownCommitTicks)) break;
    link = linkAfter(link, flight, troubleAt(at, from, flight, jammers));
    if (link < 0) {
      jammed = true;
      break;
    }
  }
  const tiles = Math.ceil(over / S);
  return { says: tiles > 0 ? 'far' : jammed ? 'jammed' : 'through', tiles, jammed };
}

// ---------------------------------------------------------------------------
// All drones of a match
// ---------------------------------------------------------------------------

/** What the simulation does for them. */
export interface Airspace {
  readonly state: SimState;
  entity(id: EntityId): Entity | undefined;
  unitDef(e: Entity): ResolvedUnit | undefined;
  structureDef(e: Entity): ResolvedStructure | undefined;
  isHostile(a: PlayerId, b: PlayerId): boolean;
  /** That nation sees it now: no launcher that hides on ground in sight. */
  sees(nation: PlayerId, e: Entity): boolean;
  /** Something a weapon may be aimed at: alive, not aboard, no building that only changes hands. */
  isTarget(e: Entity): boolean;
  inSmoke(e: Entity): boolean;
  /** A seat is at its controls; lets go of what nobody may fly any more. */
  isFlown(e: Entity): boolean;
  /** The nation's radar works. */
  hasPower(nation: PlayerId): boolean;
  defeated(nation: PlayerId): boolean;
  /** The drone goes off in t; true = active protection stopped it. */
  strike(drone: Entity, t: Entity, side: HitSide): boolean;
  /** The seat is back at the controls of its team, if it still may be. */
  giveBack(team: Entity, seatIndex: number): void;
}

/** A drone in the air whose target `t` is one no more: destroyed, aboard something, or on its own side now. */
export const isOrphan = (d: Pick<Entity, 'flight' | 'ownerId'>, t: Entity | undefined, isHostile: (a: PlayerId, b: PlayerId) => boolean): boolean =>
  !!d.flight && !d.flight.end && !(t && t.hp > 0 && t.transportId === null && isHostile(d.ownerId, t.ownerId));

const isJammer = (def: Pick<ResolvedUnit | ResolvedStructure, 'jamsTiles'> | undefined): def is { jamsTiles: number } => def?.jamsTiles !== undefined;

export class Drones {
  /** Those still in the air, in id order; `jammers` with their owners. Both as of `tick`. */
  private flying: Entity[] = [];
  private jammers: (Circle & { readonly owner: PlayerId })[] = [];
  constructor(private readonly air: Airspace) {}

  /** How many this nation has in the air. */
  aloft(nation: PlayerId): number {
    return this.air.state.entities.reduce((n, e) => n + (e.flight && !e.flight.end && e.ownerId === nation ? 1 : 0), 0);
  }

  /** The drone of this team that is still in the air. */
  ofTeam(teamId: EntityId): Entity | undefined {
    return this.air.state.entities.find((e) => e.flight?.teamId === teamId && !e.flight.end);
  }

  /** The seat flies a drone that it launched from this team: whatever it still says to the team was meant for before. */
  isAway(teamId: EntityId, seatIndex: number): boolean {
    const d = this.ofTeam(teamId);
    return d?.flight!.backTo === seatIndex && d.drive?.seatIndex === seatIndex;
  }

  /** Before the units move: who jams this tick, and from where. */
  begin(): void {
    const { entities } = this.air.state;
    this.flying = entities.filter((e) => e.flight && !e.flight.end);
    this.jammers = this.flying.length ? entities.filter((e) => this.jams(e)).map((e) => ({ ...this.circleOf(e)!, owner: e.ownerId })) : [];
  }

  /** The circle of a jammer, whether it works or not. */
  circleOf(e: Entity): Circle | null {
    const def = e.kind === 'unit' ? this.air.unitDef(e) : this.air.structureDef(e);
    return isJammer(def) ? { ...pointOf(middle(e)), tiles: def.jamsTiles } : null;
  }

  private jams(e: Entity): boolean {
    return e.hp > 0 && e.transportId === null && e.complete && this.circleOf(e) !== null && (e.kind === 'unit' || this.air.hasPower(e.ownerId));
  }

  /** A fresh drone over its team, on its way to t; `place` 0 is the first of its launch, the others start behind it. */
  launch(d: Entity, team: Entity, t: Entity, { linkTicks }: Flight, place: number): void {
    const at = middle(t);
    const { width, height } = this.air.state;
    const course = courseTo(d, at) ?? team.heading;
    const back = place * R.fileGap;
    d.x = d.prevX = clampInt(d.x - Math.trunc((back * headingCos(course)) / TRIG_ONE), 0, width * S - 1);
    d.y = d.prevY = clampInt(d.y - Math.trunc((back * headingSin(course)) / TRIG_ONE), 0, height * S - 1);
    d.order = 'attack';
    d.targetId = t.id;
    d.heading = courseTo(d, at) ?? team.heading;
    d.facing = facingOfHeading(d.heading);
    d.flight = {
      teamId: team.id, launchedTick: this.air.state.tick, backTo: -1, lastX: at.x, lastY: at.y, sees: true, link: linkTicks ?? 0, trouble: null, locked: false,
      fracX: 0, fracY: 0, want: null, pressedTick: -1, committed: false, nearest: 0, lit: false, end: null,
    };
  }

  /** The pilot presses to commit. */
  press({ flight }: Entity): void {
    const { tick } = this.air.state;
    if (flight && tick - flight.launchedTick >= R.deafTicks) flight.pressedTick = tick;
  }

  /** One tick of a drone. */
  fly(d: Entity, def: Drone & Pick<ResolvedUnit, 'sightTiles' | 'weapon'>): void {
    const { air } = this;
    const { state } = air;
    const f = d.flight!;
    if (f.end) {
      d.hp = 0;
      return;
    }
    if (state.tick === f.launchedTick) return;
    const flown = air.isFlown(d);
    if (flown && !f.committed) this.aimBox(d, def);
    if (!flown) this.nextOrder(d);
    const t = d.targetId === null ? undefined : air.entity(d.targetId);
    const live = t && air.isTarget(t) && air.isHostile(d.ownerId, t.ownerId) ? t : null;
    f.sees = !!live && air.sees(d.ownerId, live) && (f.committed || !air.inSmoke(live)) && (f.sees || near(d, middle(live), def.sightTiles * S + HALF));
    if (live && f.sees) ({ x: f.lastX, y: f.lastY } = middle(live));
    const target = f.sees ? live : null;

    const course = flown && !f.committed && f.want !== null ? f.want : courseTo(d, { x: f.lastX, y: f.lastY });
    const boosted = !f.committed && activeAbility(d, state.tick) ? def.flight.boostSpeed : null;
    const to = stepFlight(state, { x: d.x, y: d.y, heading: d.heading, fracX: f.fracX, fracY: f.fracY }, course, boosted ?? def.speed, f.committed ? def.flight.committedTurn : def.flight.turn);
    d.x = to.x;
    d.y = to.y;
    d.heading = to.heading;
    d.facing = facingOfHeading(to.heading);
    f.fracX = to.fracX;
    f.fracY = to.fracY;

    if (target && toContact(d, target) === 0) {
      const side = f.committed && target.kind === 'unit' ? sideHit(target.heading, headingCos(d.heading), headingSin(d.heading)) : 'front';
      this.end(d, { why: air.strike(d, target, side) ? 'stopped' : 'hit', tick: state.tick, otherId: target.id, side });
      return;
    }
    const gap = isqrt((f.lastX - d.x) ** 2 + (f.lastY - d.y) ** 2);
    f.locked = !!target && (f.committed || within(d, target, def.speed, R.lockTicks));
    if (target && f.locked && !f.committed) {
      const pressed = flown && f.pressedTick >= 0 && state.tick - f.pressedTick <= R.earlyTicks;
      if (within(d, target, def.speed, flown ? (pressed ? R.commitTicks : -1) : R.ownCommitTicks)) {
        f.committed = true;
        f.nearest = gap;
      }
    }
    // From what is really there, seen or not: this is what its victim gets to know, not its pilot.
    if (live && !f.lit) f.lit = toContact(d, live) <= R.lightTicks * def.speed;
    if (f.committed) {
      if (gap > f.nearest + R.slip) return this.end(d, { why: 'slipped', tick: state.tick });
      f.nearest = Math.min(f.nearest, gap);
      f.trouble = null;
    } else {
      const team = air.entity(f.teamId);
      f.trouble = troubleAt(d, team && team.hp > 0 ? team : null, def.flight, this.jammers.filter((j) => air.isHostile(d.ownerId, j.owner)));
      f.link = linkAfter(f.link, def.flight, f.trouble);
      if (f.link < 0) return this.end(d, { why: f.trouble!, tick: state.tick });
    }
    if (state.tick - f.launchedTick >= def.flight.ticks) this.end(d, { why: 'battery', tick: state.tick });
  }

  /** Its target is gone: it circles there, and goes at what its crew is ordered to attack next. It never chooses for itself. */
  private nextOrder(d: Entity): void {
    const { air } = this;
    if (!isOrphan(d, air.entity(d.targetId!), air.isHostile)) return;
    const f = d.flight!;
    f.committed = false;
    const team = air.entity(f.teamId);
    const t = team && team.hp > 0 && team.order === 'attack' && team.targetId !== null ? air.entity(team.targetId) : undefined;
    if (!t || t.id === d.targetId || !air.isTarget(t) || !air.sees(d.ownerId, t)) return;
    d.targetId = t.id;
    ({ x: f.lastX, y: f.lastY } = middle(t));
    f.sees = true;
    f.lit = false;
  }

  /** A pilot's box is on what he flies at: his target as long as it can be locked, else whatever else can, nearest to the nose. */
  private aimBox(d: Entity, def: Drone & Pick<ResolvedUnit, 'weapon'>): void {
    const { air } = this;
    const w = def.weapon!;
    const may = (t: Entity | undefined): t is Entity =>
      !!t && air.isTarget(t) && mayHit(w, t) && within(d, t, def.speed, R.lockTicks) && air.isHostile(d.ownerId, t.ownerId) && air.sees(d.ownerId, t) && !air.inSmoke(t);
    if (d.targetId !== null && may(air.entity(d.targetId))) {
      d.flight!.sees = true;
      return;
    }
    let best: Entity | null = null;
    let least = 0;
    for (const t of air.state.entities) {
      if (!may(t)) continue;
      const off = offNose(d, middle(t));
      if (!best || off < least) [best, least] = [t, off];
    }
    if (!best) return;
    d.targetId = best.id;
    d.flight!.sees = true;
  }

  /** Drone guns, each on its own beat: at the nearest drone in reach that its nation sees, or at the one its driver aims at. */
  shoot(): void {
    const { air } = this;
    const { tick, entities } = air.state;
    if (!this.flying.length) return;
    for (const e of entities) {
      if (e.hp <= 0 || e.transportId !== null || !e.complete || e.flight) continue;
      const gun: DroneGun | undefined = (e.kind === 'unit' ? air.unitDef(e) : air.structureDef(e))?.droneGun;
      if (!gun || (tick + e.id * 7) % gun.ticks !== 0 || air.defeated(e.ownerId)) continue;
      const at = middle(e);
      const reach = gun.reachTiles * S + HALF;
      let best: Entity | null = null;
      let bestD = reach * reach + 1;
      let byHand = false;
      for (const d of this.flying) {
        if (d.flight!.end) continue;
        const gap = (d.x - at.x) ** 2 + (d.y - at.y) ** 2;
        if (gap > reach * reach || !air.isHostile(e.ownerId, d.ownerId) || !air.sees(e.ownerId, d)) continue;
        const aimed = aimsAt(e, d);
        if (aimed === byHand ? gap < bestD : aimed) [best, bestD, byHand] = [d, gap, aimed];
      }
      if (!best) continue;
      e.droneShot = { tick, targetId: best.id };
      const damage = byHand ? Math.floor((gun.damage * R.handGunPct) / 100) : gun.damage;
      const splash = gun.splashTiles === undefined ? 0 : gun.splashTiles * S;
      const middleOfIt = pointOf(best);
      for (const d of this.flying) if (d === best || (splash > 0 && !d.flight!.end && near(d, middleOfIt, splash) && air.isHostile(e.ownerId, d.ownerId))) this.hurt(d, damage, e.id);
    }
  }

  /** Whatever damages a drone comes through here: it is no loss of a unit, and its last tick is seen. */
  hurt(d: Entity, damage: number, byId?: EntityId): void {
    if (d.flight!.end || damage <= 0) return;
    d.lastHitTick = this.air.state.tick;
    d.hp -= damage;
    if (d.hp <= 0) this.end(d, { why: 'shot', tick: d.lastHitTick, ...(byId !== undefined && { otherId: byId }) });
  }

  private end(d: Entity, how: FlightEnd): void {
    const f = d.flight!;
    const seat = d.drive && d.drive.seatIndex === f.backTo ? f.backTo : -1;
    f.end = how;
    d.hp = Math.max(1, d.hp);
    d.drive = null;
    const team = seat >= 0 ? this.air.entity(f.teamId) : undefined;
    if (team) this.air.giveBack(team, seat);
  }
}

const pointOf = ({ x, y }: Point): Point => ({ x, y });

/** The driver of e aims at this drone, by name or along his line. */
function aimsAt(e: Entity, d: Entity): boolean {
  const aim = e.drive?.aim ?? null;
  if (aim === null || typeof aim === 'number') return aim === d.id;
  const [dx, dy] = [aim.x - e.x, aim.y - e.y];
  const dist = isqrt(dx * dx + dy * dy);
  if (dist === 0) return false;
  const miss = aimMiss(Math.trunc((dx * AIM_ONE) / dist), Math.trunc((dy * AIM_ONE) / dist), d.x - e.x, d.y - e.y, d.x - e.x, d.y - e.y);
  return miss >= 0 && miss <= AIM_ASSIST + AIM_BODY_RADIUS;
}
