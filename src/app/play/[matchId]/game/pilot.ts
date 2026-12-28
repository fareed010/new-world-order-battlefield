/**
 * One unit in the player's own hands: look, steer, aim and fire in third and first person. Pure
 * TypeScript, no DOM and no three. Commands go out after a tick, at most one DRIVE and one FIRE_AT, and only
 * when the held input changed. The unit is shown where the simulation will have it once the input just
 * sent has run (predictDrive), so it answers at once; where the simulation disagrees, the picture slides
 * over instead of jumping.
 */

import { mayHit, plainReach, reachTo } from '@/config/reach';
import { SUBTILES_PER_TILE, Terrain, coverOf, drivePose, handWeapon, predictDrive, type DrivePose, type Entity, type LocalCommand, type Simulation, type Cover } from '@/engine';
import { ABILITIES, DRIVEN_BONUS, abilityOf, aimedPct, type AbilityDefinition } from '@/config/driving';
import type { EntityId, PlayerId } from '@/shared/types';
import type { UnitMotion } from '../game3d/contract';
import { HANDLING } from '../game3d/handling';
import { flightS } from '../game3d/shotPath';
import { drawnAt, middleOver, type DrawnPlace, type DrawsUnits, type OwnedUnit } from '../game3d/drawnAt';
import { Gunnery } from './gunnery';

const TAU = Math.PI * 2;
/** Radians per engine heading step. */
const HEADING_YAW = TAU / 256;

const PITCH_LIMIT = { third: { min: -1.05, max: 0.5 }, first: { min: -0.75, max: 0.7 } } as const;
/** Farther than this from the bow (radians) the wall of a cabin comes into the picture. */
const CABIN_LOOK = 1;
/** Where the look starts: a little down, over the unit's shoulder. */
const START_PITCH = { third: -0.16, first: -0.03 } as const;

/** Time constant of the slide onto a corrected position: 95% gone after three of them (180 ms). */
export const CORRECTION_TAU_S = 0.06;
/** A correction longer than this (tiles) is a new place, not an error: go there at once. */
const CORRECTION_MAX = 2;
/** While a heavy unit gathers speed it is shown behind the prediction, never farther than this (tiles), and catches up with this time constant. */
const LATE_MAX = 0.4;
const LATE_TAU_S = 0.4;
/** A soldier or walker standing still turns with the look: told to the others at most this often. */
const FACE_EVERY_TICKS = 4;
const FACE_STEPS = 5;
/** A held trigger on the ground re-aims once the point has moved this far (subtiles). */
const REAIM_SUBTILES = 24;
/** Ticks after asking for the controls (or giving them back) before the opposite means the request was lost. */
export const CONTROL_GRACE_TICKS = 6;
/** Hands on the controls say so again after this many ticks without a change, so a lost connection can be told from a held key. */
const REPEAT_TICKS = 20;
/** Seconds without a key, a shot or the sight after which the unit looks after itself again: at once shooting back, or resting while its crew mends it. */
const IDLE_RELEASE_S = 4;

/** Looking at the sky: the aim is this far out along the look. */
const SKY_AIM = 40;
/** Tiles a target may stand behind the ground in front of it and still be the one meant. */
const COVER_SLACK = 0.7;
/** How much wider than its body a target catches the crosshair, per tile of distance. */
const AIM_HELP = 0.014;

/** Tiles from the point where a stopped shot ends into the thing that stopped it. */
const COVER_STEP = 8 / SUBTILES_PER_TILE;

/** Subtiles per tick from which a target counts as moving, and how fast its course is learnt (per tick). */
const LEAD_FROM = 3;
const LEAD_LEARN = 0.35;
/** Radians off the crosshair and tiles beyond the weapon's range within which a moving target gets a lead mark. */
const LEAD_ANGLE = 0.3;
const LEAD_BEYOND = 2;
/** A driven unit turned aside by a wall shows the way it goes from this speed (subtiles per tick) and this angle (radians). */
const SLIDE_FROM = 4;
const SLIDE_ANGLE = 0.35;
/** Held against a wall for this many ticks it is told the way round: these headings (of 256) are tried, this far ahead. */
const STUCK_TICKS = 16;
/** A unit pushing on that stays within this many subtiles is held: easing round corners, a jammed one swings to and fro. */
const STUCK_REACH = 32;
const WAY_ANGLES = [40, 64, 90];
const WAY_TICKS = 40;
/** So many ticks ahead the ground is tried for water and rock that would stop the unit, anew every so many ticks. */
const AHEAD_TICKS = 36;
const AHEAD_EVERY = 4;
/** Standing still for the last so many of them, it was stopped. */
const AHEAD_STOOD = 8;
/** W let go for less than this still counts as driving on: many drive in short pushes. */
const PUSH_PAUSE_S = 2.5;
/** The known way counts as a side from this angle off the bow (radians). */
const WAY_ASIDE = 0.15;
/** The jolt (radians) of running somebody over. */
const CRUSH_KICK = 0.02;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** What the pilot asks of the 3D view (BattleView). */
export interface PilotEyes extends DrawsUnits {
  readonly eye: Readonly<Vec3>;
  readonly look: Readonly<Vec3>;
  groundAhead(): number | null;
  heightAt(x: number, z: number): number;
  unitSize(unit: OwnedUnit): { radius: number; height: number } | null;
  roofOf(typeId: string): number;
  /** A house of the country, not rock, stands on the closed ground at a point. */
  houseAt(x: number, z: number): boolean;
  /** The gun turns without the body. */
  hasTurret(unit: OwnedUnit): boolean;
  /** Its rider sits in a cabin that does not turn with him. */
  cabinOf(unit: OwnedUnit): boolean;
  motionOf(unit: OwnedUnit): UnitMotion;
}

export interface PilotHost {
  readonly sim: Simulation;
  readonly seatId: PlayerId;
  readonly nationId: PlayerId;
  /** Queue a command; false = not now (paused, match over, not permitted). */
  send(cmd: LocalCommand): boolean;
  /** Ticks from now until a command sent now runs. */
  lag(): number;
  /** Hand a unit back to its own orders. Never refused: it also goes out of a paused match. */
  release(unitId: EntityId): void;
  sees(e: Readonly<Entity>): boolean;
}

export type PilotMode = 'third' | 'first';

/** What is under the crosshair. */
export interface Sighted {
  entity: Entity | null;
  /** From the unit to the aimed point, in tiles. */
  range: number;
  /** How far the weapon carries at what is aimed at, in tiles. */
  reach: number;
  inRange: boolean;
  /** What is left of a shot over that distance, percent: 100 unless it is a long one. */
  hitPct: number;
  /** The weapon can hurt it (true for plain ground). */
  canHit: boolean;
  /** What would stop the shot on its way there (rock, a building), or null. */
  cover: Cover | null;
  /** The cover is a house of the country, which the simulation counts as rock. */
  coverIsHouse: boolean;
}

/** Where to hold for a moving target: the place it will be at when a shot fired now lands. */
export interface Lead extends Vec3 {
  entity: Entity | null;
  inRange: boolean;
  /** The crosshair is on the mark, which counts as on the target. */
  held: boolean;
}

interface Input {
  tick: number;
  heading: number | null;
  throttle: -1 | 0 | 1;
}

export function headingOfYaw(yaw: number): number {
  return Math.round(yaw / HEADING_YAW) & 255;
}

export function turnBetween(from: number, to: number): number {
  const d = (to - from) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

/** Steering relative to the look: `ahead` and `side` in -1..1 (side positive to the right). Null = stand still. */
export function steer(lookYaw: number, ahead: number, side: number): { heading: number; throttle: -1 | 1 } | null {
  if (Math.hypot(ahead, side) < 0.2) return null;
  // Pulling back reverses, with the nose still forward; sideways and ahead just go there.
  const back = ahead < -0.3 * Math.abs(side) - 0.01;
  const yaw = back ? lookYaw + Math.atan2(-side, -ahead) : lookYaw + Math.atan2(side, ahead);
  return { heading: headingOfYaw(yaw), throttle: back ? -1 : 1 };
}

export class Pilot<Aim extends Vec3 = Vec3> {
  mode: PilotMode;
  lookYaw: number;
  lookPitch: number;
  /** Magnified sight held. */
  sight = false;
  trigger = false;
  /** Keys and stick, each -1..1. */
  ahead = 0;
  side = 0;
  /** The unit is ours to steer (asked for; the simulation follows an input delay later). */
  driving = false;
  /** performance.now() of the last own shot, and its force 0..1. */
  firedMs = -1e9;
  firedForce = 0;
  readonly gunnery: Gunnery;
  readonly lead: Lead = { x: 0, y: 0, z: 0, entity: null, inRange: false, held: false };
  /** The course of the target being led, in subtiles per tick. */
  private courseX = 0;
  private courseY = 0;
  private courseOf: EntityId | null = null;
  /** Held against something it cannot pass: the side that leads on (-1 left, 1 right, 0 neither). Null = not stuck. */
  blocked: -1 | 0 | 1 | null = null;
  /** Water or rock a second or two ahead that will stop it, and the side that leads on. Null = the way is open. */
  barred: { by: 'water' | 'rock'; side: -1 | 0 | 1 } | null = null;
  /** The next point (tiles) of a way that can be driven to where the player is wanted; ViewControl knows it. */
  way: { x: number; y: number } | null = null;
  private pushedTick = -Infinity;
  private pushedThrottle: -1 | 1 = 1;
  private bare: Int32Array | null = null;
  private stuckTicks = 0;
  /** Where it was last seen to get on. */
  private stuckX = 0;
  private stuckY = 0;
  /** The way it is really going while a wall turns it aside, as world yaw. */
  private slideYaw: number | null = null;
  readonly sighted: Sighted = { entity: null, range: 0, reach: 0, inRange: false, hitPct: 100, canHit: true, cover: null, coverIsHouse: false };
  /** DriveState for the renderer, reused every frame. */
  readonly drive: { unitId: EntityId; x: number; z: number; yaw: number; aim: Aim };

  readonly name: string;
  private readonly inputs: Input[] = [];
  private sent: Input = { tick: 0, heading: null, throttle: 0 };
  private abilityAsked = false;
  private sentAim: { x: number; y: number } | EntityId | null = null;
  private askedTick = 0;
  /** When the last steering order was sent. */
  private saidTick = 0;
  private inputTick: number;
  private facedTick = 0;
  private shotTick: number;
  private prev: { x: number; y: number };
  private next: { x: number; y: number };
  private nextHeading: number;
  /** Shown minus predicted, in subtiles; decays. */
  private offX = 0;
  private offY = 0;
  private kick = 0;
  /** Still to be made up after pulling away, in tiles, and the speed gathered so far (tiles per second). */
  private lateX = 0;
  private lateZ = 0;
  private gathered = 0;
  /** Predicted place at the last frame, in tiles. */
  private wasX: number;
  private wasZ: number;
  private yawV = 0;

  constructor(
    private readonly host: PilotHost,
    private readonly eyes: PilotEyes,
    unit: Entity,
    mode: PilotMode,
    /** Written every frame: the renderer reads its own vector. */
    aim: Aim,
  ) {
    this.mode = mode;
    const yaw = unit.heading * HEADING_YAW;
    this.lookYaw = yaw;
    this.lookPitch = START_PITCH[mode];
    this.drive = { unitId: unit.id, x: unit.x / SUBTILES_PER_TILE, z: unit.y / SUBTILES_PER_TILE, yaw, aim };
    this.wasX = this.drive.x;
    this.wasZ = this.drive.z;
    this.prev = { x: unit.x, y: unit.y };
    this.next = { x: unit.x, y: unit.y };
    this.nextHeading = unit.heading;
    this.shotTick = unit.lastFireTick;
    this.gunnery = new Gunnery(host, unit, eyes);
    this.inputTick = host.sim.tick;
    this.name = host.sim.getUnitDef(unit)?.name ?? 'Your unit';
  }

  get unitId(): EntityId {
    return this.drive.unitId;
  }

  get unit(): Entity | undefined {
    const e = this.host.sim.getEntity(this.unitId);
    return e && e.hp > 0 && e.transportId === null ? e : undefined;
  }

  setMode(mode: PilotMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.lookPitch = clamp(this.lookPitch - START_PITCH[mode === 'first' ? 'third' : 'first'] + START_PITCH[mode], PITCH_LIMIT[mode].min, PITCH_LIMIT[mode].max);
    this.lookOut();
  }

  /** Out of a cabin the first look goes over the bow, not into the wall behind the seat. */
  lookOut(): void {
    const { unit, drive } = this;
    if (this.mode === 'first' && unit && this.eyes.cabinOf(unit) && Math.abs(turnBetween(drive.yaw, this.lookYaw)) > CABIN_LOOK) this.lookYaw = drive.yaw;
  }

  /** Turn the look by an angle (radians, right and up positive). */
  turn(yaw: number, pitch: number): void {
    this.lookYaw = turnBetween(0, this.lookYaw + yaw);
    const limit = PITCH_LIMIT[this.mode];
    this.lookPitch = clamp(this.lookPitch + pitch, limit.min, limit.max);
  }

  /** Bring the look back along a course and to its usual height, by this share of the way. */
  level(share: number, yaw: number): void {
    this.turn(turnBetween(this.lookYaw, yaw) * share, (START_PITCH[this.mode] - this.lookPitch) * share);
  }

  /** Turn look and hull to a direction at once. */
  face(yaw: number): void {
    this.level(1, yaw);
    this.turnTo = headingOfYaw(yaw);
  }
  private turnTo: number | null = null;

  /** The look with the last shot's kick in it. */
  get shownPitch(): number {
    return this.lookPitch + this.kick;
  }

  /** Give the unit back to its own orders. */
  release(): void {
    if (this.driving) this.host.release(this.unitId);
    this.driving = this.trigger = this.sight = this.abilityAsked = false;
    this.sentAim = null;
  }

  /** Its drone is in his hands (dronePilot.ts): until that is over nobody steers here, and the unit is not given back. */
  stepAside(): void {
    this.driving = this.trigger = this.sight = this.abilityAsked = false;
    this.sentAim = null;
  }

  /** Hands on the controls, also without a key: before a drone is launched, and when it is over. */
  takeOver(): boolean {
    this.inputTick = this.host.sim.tick;
    return (this.driving ||= this.takeControls());
  }

  private takeControls(): boolean {
    const s = steer(this.lookYaw, this.ahead, this.side);
    const heading = s?.heading ?? null;
    const throttle = s?.throttle ?? 0;
    if (!this.host.send({ type: 'DRIVE', unitId: this.unitId, heading, throttle })) return false;
    const { sim } = this.host;
    this.askedTick = this.facedTick = sim.tick;
    this.saidTick = sim.tick;
    this.sent = { tick: sim.tick + this.host.lag(), heading, throttle };
    this.sentAim = null;
    this.inputs.length = 0;
    this.inputs.push(this.sent);
    return true;
  }

  // -------------------------------------------------------------------------
  // Every tick
  // -------------------------------------------------------------------------

  /** Right after a tick ran and its submission left. False = the unit is gone or no longer ours to follow. */
  afterStep(nowMs: number): boolean {
    const u = this.unit;
    if (!u) return false;
    const { sim } = this.host;
    if (u.lastFireTick > this.shotTick) {
      this.shotTick = u.lastFireTick;
      this.fired(u, nowMs);
    }
    this.gunnery.afterStep(u, nowMs);
    if (u.lastCrushTick === sim.tick) this.kick = Math.max(this.kick, CRUSH_KICK);
    this.learnCourse();
    if (this.driving && sim.tick > this.askedTick + this.host.lag() + CONTROL_GRACE_TICKS && sim.drivenUnitOf(this.host.seatId)?.id !== u.id) {
      this.driving = false;
      this.sentAim = null;
    }
    // Until the player takes over, and again once the hands have been off for a while, the unit follows its
    // own orders and shoots back by itself.
    const wants = this.abilityAsked || this.turnTo !== null || this.trigger || this.sight || Math.hypot(this.ahead, this.side) >= 0.2;
    if (wants) this.inputTick = sim.tick;
    const idle = sim.tick - this.inputTick > IDLE_RELEASE_S * sim.config.tickRateHz;
    if (!this.driving) {
      if (wants || (idle && this.rests(u))) this.driving = this.takeControls();
    } else if (idle && !this.rests(u)) this.release();
    else this.steerUnit(u);
    if (this.driving) this.aimGun(u);
    if (this.abilityAsked && this.driving && this.host.send({ type: 'USE_ABILITY', unitId: u.id })) this.abilityAsked = false;
    this.predict(u);
    return true;
  }

  /** Hurt, out of the fight and without orders of its own: it stays in the player's hands, because only a unit with a driver is mended. */
  private rests(u: Entity): boolean {
    const { sim } = this.host;
    return !!sim.config.bigFights && u.hp < u.maxHp && (u.drive !== null || u.order === 'idle') && sim.tick - Math.max(u.lastHitTick, u.lastFireTick) > IDLE_RELEASE_S * sim.config.tickRateHz;
  }

  private steerUnit(u: Entity): void {
    const { sim } = this.host;
    const s = steer(this.lookYaw, this.ahead, this.side);
    let { heading } = this.sent;
    const throttle = s ? s.throttle : 0;
    if (s) heading = s.heading;
    else if (this.turnTo !== null) heading = this.turnTo;
    else if (sim.tick - this.facedTick >= FACE_EVERY_TICKS) {
      // Standing: the body follows the look (a tank only swings its turret, and that is drawn anyway).
      const to = headingOfYaw(this.lookYaw);
      const off = Math.abs((((to - this.nextHeading) % 256) + 384) % 256 - 128);
      if (off >= FACE_STEPS && !this.keepsHull(u)) heading = to;
    }
    if (heading === this.sent.heading && throttle === this.sent.throttle && sim.tick - this.saidTick < REPEAT_TICKS) return;
    if (!this.host.send({ type: 'DRIVE', unitId: u.id, heading, throttle })) return;
    this.facedTick = sim.tick;
    this.saidTick = sim.tick;
    this.sent = { tick: sim.tick + this.host.lag(), heading, throttle };
    this.inputs.push(this.sent);
    this.turnTo = null;
  }

  /** What has a turret, and every ship, stays as it is parked. */
  private keepsHull(u: Entity): boolean {
    return u.naval || this.eyes.hasTurret(u);
  }

  /** The unit's weapon as it fires in the player's hands. */
  weaponOf(u: Entity) {
    const w = this.host.sim.getUnitDef(u)?.weapon;
    return w ? handWeapon(u, w, this.host.sim.tick) : null;
  }

  /** Use the unit's ability after the next tick, taking the controls if need be. False = not ready yet. */
  useAbility(): boolean {
    const a = this.ability();
    if (!a || a.wait > 0) return false;
    this.abilityAsked = true;
    return true;
  }

  /** The unit's ability: seconds it still works and seconds until it can be used again (0 = now). */
  ability(): { def: AbilityDefinition; left: number; wait: number } | null {
    const u = this.unit;
    const type = u && this.host.sim.getUnitDef(u);
    if (!u || !type) return null;
    const { tick, config } = this.host.sim;
    const inS = (to: number) => Math.max(0, to - tick) / config.tickRateHz;
    return { def: ABILITIES[abilityOf(type)], left: u.drive && u.ability ? inS(u.ability.untilTick) : 0, wait: u.ability ? inS(u.ability.readyTick) : 0 };
  }

  /** 0..1: how steady the aim is after standing still. */
  steadiness(): number {
    return (this.unit?.drive?.stillTicks ?? 0) / DRIVEN_BONUS.steadyTicks;
  }

  private aimGun(u: Entity): void {
    if (!this.weaponOf(u)) return;
    let aim: { x: number; y: number } | EntityId | null = null;
    if (this.trigger) {
      const { entity, canHit } = this.sighted;
      if (entity && canHit) aim = entity.id;
      else aim = { x: Math.round(this.drive.aim.x * SUBTILES_PER_TILE), y: Math.round(this.drive.aim.z * SUBTILES_PER_TILE) };
    }
    const was = this.sentAim;
    const same =
      aim === was || (aim !== null && was !== null && typeof aim === 'object' && typeof was === 'object' && Math.hypot(aim.x - was.x, aim.y - was.y) < REAIM_SUBTILES);
    if (same) return;
    if (this.host.send({ type: 'FIRE_AT', unitId: u.id, aim })) this.sentAim = aim;
  }

  private fired(u: Entity, nowMs: number): void {
    this.firedMs = nowMs;
    const damage = this.weaponOf(u)?.damage ?? 0;
    this.firedForce = Math.min(1, damage / 90);
    if (this.driving) this.kick = Math.min(0.05, 0.004 + damage * 0.00028);
  }

  private learnCourse(): void {
    const e = this.lead.entity;
    if (!e) return void (this.courseOf = null);
    const k = this.courseOf === e.id ? LEAD_LEARN : 1;
    this.courseOf = e.id;
    this.courseX += (e.x - e.prevX - this.courseX) * k;
    this.courseY += (e.y - e.prevY - this.courseY) * k;
  }

  /** The held input at a tick: the last one that takes effect by then. */
  private inputAt(tick: number): Input | null {
    let at: Input | null = null;
    for (const i of this.inputs) if (i.tick <= tick) at = i;
    return at;
  }

  private predict(u: Entity): void {
    const { sim } = this.host;
    const { tick } = sim;
    const ahead = this.host.lag();
    while (this.inputs.length > 1 && this.inputs[1].tick <= tick) this.inputs.shift();
    let pose: DrivePose = drivePose(u);
    let before = pose;
    if (this.driving) {
      for (let t = tick + 1; t <= tick + ahead; t++) {
        before = pose;
        const i = this.inputAt(t);
        if (i) pose = predictDrive(sim.state, u, i.heading, i.throttle, pose, t);
      }
    } else before = { ...pose, x: u.prevX, y: u.prevY };
    // `before` is what the last tick's prediction should have ended on. What is on screen stays put.
    this.offX += this.next.x - before.x;
    this.offY += this.next.y - before.y;
    if (Math.hypot(this.offX, this.offY) > CORRECTION_MAX * SUBTILES_PER_TILE) this.offX = this.offY = 0;
    const [mx, my] = [pose.x - before.x, pose.y - before.y];
    const { throttle } = this.sent;
    this.slideYaw = null;
    if (this.driving && throttle !== 0 && Math.hypot(mx, my) > SLIDE_FROM) {
      const way = Math.atan2(my * throttle, mx * throttle);
      if (Math.abs(turnBetween(pose.heading * HEADING_YAW, way)) > SLIDE_ANGLE) this.slideYaw = way;
    }
    if (this.driving && throttle !== 0) [this.pushedTick, this.pushedThrottle] = [tick, throttle];
    this.lookForWay(u, pose, this.driving && throttle !== 0);
    if (tick % AHEAD_EVERY === 0) this.lookAhead(u, pose);
    this.prev = { x: before.x, y: before.y };
    this.next = { x: pose.x, y: pose.y };
    this.nextHeading = pose.heading;
  }

  /** Pressed against a wall for a while: which side leads past it, tried out with the simulation's own steps. */
  private lookForWay(u: Entity, pose: DrivePose, pushing: boolean): void {
    const onHold = !pushing && this.pushedLately;
    const stays = Math.hypot(pose.x - this.stuckX, pose.y - this.stuckY) <= STUCK_REACH;
    if (onHold && stays) return;
    if (pushing && stays) this.stuckTicks++;
    else [this.stuckTicks, this.stuckX, this.stuckY] = [0, pose.x, pose.y];
    if (this.stuckTicks < STUCK_TICKS) {
      this.blocked = null;
      return;
    }
    if (this.stuckTicks % STUCK_TICKS !== 0) return;
    this.blocked = this.sideOn(u, pose, this.host.sim.state);
  }

  /** Within the last moments the player drove, if only in short pushes. */
  private get pushedLately(): boolean {
    const { sim } = this.host;
    return this.driving && sim.tick - this.pushedTick <= PUSH_PAUSE_S * sim.config.tickRateHz;
  }

  /** Drives on in thought over the bare ground (what stands in the fog is not known): told before it stands in the water. */
  private lookAhead(u: Entity, pose: DrivePose): void {
    this.barred = null;
    if (!this.pushedLately || u.layer === 'air' || u.naval) return;
    const { state } = this.host.sim;
    this.bare ??= new Int32Array(state.structureGrid.length);
    const ground = { ...state, structureGrid: this.bare, entities: [] };
    let at = pose;
    let stood = pose;
    for (let t = 1; t <= AHEAD_TICKS; t++) {
      if (t === AHEAD_TICKS - AHEAD_STOOD) stood = at;
      at = predictDrive(ground, u, pose.heading, this.pushedThrottle, at, state.tick + t);
    }
    if (Math.hypot(at.x - stood.x, at.y - stood.y) > STUCK_REACH) return;
    const yaw = pose.heading * HEADING_YAW;
    // A brook is a tile wide and runs aslant: the tile straight ahead can be its other bank.
    const wet = [0.5, 1, 1.5].some((far) => [-0.6, 0, 0.6].some((aside) => {
      const [dx, dy] = [Math.cos(yaw) * this.pushedThrottle, Math.sin(yaw) * this.pushedThrottle];
      const [x, y] = [at.x / SUBTILES_PER_TILE + dx * far - dy * aside, at.y / SUBTILES_PER_TILE + dy * far + dx * aside].map(Math.floor);
      const tile = x >= 0 && y >= 0 && x < state.width && y < state.height ? state.tiles[y * state.width + x] : null;
      return tile === Terrain.Water || tile === Terrain.River;
    }));
    this.barred = { by: wet ? 'water' : 'rock', side: this.sideOn(u, pose, ground) };
  }

  /** The side that leads on: the known way's, else one tried out with the simulation's own steps. */
  private sideOn(u: Entity, pose: DrivePose, state: Simulation['state']): -1 | 0 | 1 {
    const throttle = this.pushedThrottle;
    if (this.way && throttle > 0) {
      const off = turnBetween(pose.heading * HEADING_YAW, Math.atan2(this.way.y - pose.y / SUBTILES_PER_TILE, this.way.x - pose.x / SUBTILES_PER_TILE));
      if (Math.abs(off) > WAY_ASIDE) return off < 0 ? -1 : 1;
    }
    for (const off of WAY_ANGLES) {
      for (const side of [1, -1] as const) {
        let at = pose;
        for (let t = 1; t <= WAY_TICKS; t++) at = predictDrive(state, u, (pose.heading + side * throttle * off) & 255, throttle, at, state.tick + t);
        if (Math.hypot(at.x - pose.x, at.y - pose.y) < SUBTILES_PER_TILE * 1.5) continue;
        return side;
      }
    }
    return 0;
  }

  // -------------------------------------------------------------------------
  // Every frame
  // -------------------------------------------------------------------------

  frame(dt: number, alpha: number): void {
    const u = this.unit;
    if (!u) return;
    const keep = Math.exp(-dt / CORRECTION_TAU_S);
    this.offX *= keep;
    this.offY *= keep;
    this.kick *= Math.exp(-dt * 9);
    const x = (this.prev.x + (this.next.x - this.prev.x) * alpha + this.offX) / SUBTILES_PER_TILE;
    const z = (this.prev.y + (this.next.y - this.prev.y) * alpha + this.offY) / SUBTILES_PER_TILE;
    this.pullAway(x, z, dt, u);
    const d = this.drive;
    d.x = x - this.lateX;
    d.z = z - this.lateZ;
    // Whoever has no turret looks where the player looks while standing, without waiting for the network.
    const goal = this.driving && !this.keepsHull(u) && this.sent.throttle === 0 ? this.lookYaw : (this.slideYaw ?? this.nextHeading * HEADING_YAW);
    d.yaw = turnBetween(0, d.yaw + this.swing(turnBetween(d.yaw, goal), dt, u));
    this.sightAhead(u);
  }

  /** The simulation moves at full speed at once; mass is shown by starting late and catching up, on the way already driven. */
  private pullAway(x: number, z: number, dt: number, u: Entity): void {
    const perTile = this.host.sim.config.tickRateHz / SUBTILES_PER_TILE;
    const v = Math.hypot(this.next.x - this.prev.x, this.next.y - this.prev.y) * perTile;
    const left = Math.exp(-dt / HANDLING[this.eyes.motionOf(u)].gather);
    const missing = Math.max(0, v - this.gathered) * left;
    this.gathered = v - missing;
    const keep = Math.exp(-dt / LATE_TAU_S);
    this.lateX *= keep;
    this.lateZ *= keep;
    if (v > 0) {
      this.lateX += (x - this.wasX) * (missing / v);
      this.lateZ += (z - this.wasZ) * (missing / v);
    }
    this.wasX = x;
    this.wasZ = z;
    const late = Math.hypot(this.lateX, this.lateZ);
    if (late > LATE_MAX) {
      this.lateX *= LATE_MAX / late;
      this.lateZ *= LATE_MAX / late;
    }
  }

  /** How far the hull turns this frame towards a course `off` radians away: a critically damped swing, so it starts and ends softly. */
  private swing(off: number, dt: number, u: Entity): number {
    if (dt <= 0) return 0;
    const { swing, swingMax } = HANDLING[this.eyes.motionOf(u)];
    const w = 2 / swing;
    const reach = clamp(off, -swingMax * swing, swingMax * swing);
    const keep = Math.exp(-w * dt);
    const pull = (this.yawV - w * reach) * dt;
    this.yawV = (this.yawV - w * pull) * keep;
    return reach + (pull - reach) * keep;
  }

  /** What the crosshair is on: the nearest hostile on the line of sight, else the ground. */
  private sightAhead(u: Entity): void {
    const { eye, look } = this.eyes;
    const { sim, nationId } = this.host;
    const weapon = this.weaponOf(u);
    const ground = this.eyes.groundAhead();
    const { aim } = this.drive;
    let best: Entity | null = null;
    let bestT = ground === null ? Infinity : ground + COVER_SLACK;
    for (const e of sim.state.entities) {
      if (e.hp <= 0 || e.id === u.id || e.transportId !== null || !sim.isHostile(nationId, e.ownerId) || sim.isTechStructure(e) || !this.host.sees(e)) continue;
      const t = this.meets(e, eye, look);
      if (t === null || t >= bestT) continue;
      best = e;
      bestT = t;
    }
    this.leadTarget(u, best);
    const { lead } = this;
    if (lead.entity && !best) {
      const along = (lead.x - eye.x) * look.x + (lead.y - eye.y) * look.y + (lead.z - eye.z) * look.z;
      const off = Math.hypot(eye.x + look.x * along - lead.x, eye.y + look.y * along - lead.y, eye.z + look.z * along - lead.z);
      lead.held = along > 0.2 && along < bestT && off <= 0.2 + along * AIM_HELP;
      if (lead.held) best = lead.entity;
    } else lead.held = false;
    const s = this.sighted;
    s.entity = best;
    if (lead.held) [aim.x, aim.y, aim.z] = [lead.x, lead.y, lead.z];
    else if (best) this.middle(best, aim);
    else {
      const t = ground ?? SKY_AIM;
      aim.x = eye.x + look.x * t;
      aim.y = eye.y + look.y * t;
      aim.z = eye.z + look.z * t;
    }
    const at = best ? nearestOn(best, this.drive.x, this.drive.z) : aim;
    s.range = Math.hypot(at.x - this.drive.x, at.z - this.drive.z);
    // The simulation measures to the target's edge and allows half a tile more.
    s.reach = !weapon ? 0 : best ? reachTo(weapon, best) : plainReach(weapon);
    s.inRange = !!weapon && s.range <= s.reach + 0.5;
    s.hitPct = weapon ? aimedPct(weapon, s.range * SUBTILES_PER_TILE, best) : 100;
    s.canHit = !!weapon && (!best || mayHit(weapon, best));
    s.cover = weapon && best && s.inRange && s.canHit ? coverOf(sim.state, u, weapon, best) : null;
    s.coverIsHouse = !!s.cover && s.cover.structureId === 0 && this.houseBehind(s.cover, u, at);
  }

  /** A stopped shot ends just before what stops it: a little further on stands the thing itself. */
  private houseBehind(cover: Cover, u: Entity, to: { x: number; z: number }): boolean {
    const [dx, dz] = [to.x - u.x / SUBTILES_PER_TILE, to.z - u.y / SUBTILES_PER_TILE];
    const on = COVER_STEP / (Math.max(Math.abs(dx), Math.abs(dz)) || 1);
    return this.eyes.houseAt(cover.x / SUBTILES_PER_TILE + dx * on, cover.y / SUBTILES_PER_TILE + dz * on);
  }

  /** The moving hostile being aimed at, or the one nearest to the crosshair, and where it will be. */
  private leadTarget(u: Entity, on: Entity | null): void {
    const { eye, look } = this.eyes;
    const { sim, nationId } = this.host;
    const { lead } = this;
    const weapon = this.weaponOf(u);
    const was = lead.entity;
    lead.entity = null;
    if (!weapon) return;
    const moves = (e: Entity) => e.kind === 'unit' && Math.hypot(e.x - e.prevX, e.y - e.prevY) >= LEAD_FROM && mayHit(weapon, e);
    const c = this.centre;
    if (on) lead.entity = moves(on) ? on : null;
    else {
      let least = LEAD_ANGLE;
      for (const e of sim.state.entities) {
        if (e.hp <= 0 || e.kind !== 'unit' || e.transportId !== null || !sim.isHostile(nationId, e.ownerId) || !moves(e) || !this.host.sees(e)) continue;
        if (Math.hypot(e.x / SUBTILES_PER_TILE - this.drive.x, e.y / SUBTILES_PER_TILE - this.drive.z) > reachTo(weapon, e) + LEAD_BEYOND) continue;
        this.middle(e, c);
        const [dx, dy, dz] = [c.x - eye.x, c.y - eye.y, c.z - eye.z];
        const cos = (dx * look.x + dy * look.y + dz * look.z) / (Math.hypot(dx, dy, dz) || 1);
        // Stay with the one already led unless another is clearly nearer to the crosshair.
        const off = Math.acos(Math.min(1, cos)) * (e === was ? 0.7 : 1);
        if (off < least) [lead.entity, least] = [e, off];
      }
    }
    const e = lead.entity;
    if (!e) return;
    if (this.courseOf !== e.id) [this.courseX, this.courseY, this.courseOf] = [e.x - e.prevX, e.y - e.prevY, e.id];
    this.middle(e, lead);
    const up = lead.y - this.eyes.heightAt(lead.x, lead.z);
    const ticks = this.host.lag() + flightS(weapon.warhead, Math.hypot(lead.x - this.drive.x, lead.z - this.drive.z)) * sim.config.tickRateHz;
    lead.x += (this.courseX * ticks) / SUBTILES_PER_TILE;
    lead.z += (this.courseY * ticks) / SUBTILES_PER_TILE;
    lead.y = this.eyes.heightAt(lead.x, lead.z) + up;
    lead.inRange = Math.hypot(lead.x - this.drive.x, lead.z - this.drive.z) <= reachTo(weapon, e) + 0.5;
  }

  middle(e: Entity, out: Vec3): void {
    middleOf(this.eyes, e, out);
  }

  private readonly centre: Vec3 = { x: 0, y: 0, z: 0 };

  /** Distance along the look at which it meets this entity (generously), or null. */
  private meets(e: Entity, eye: Readonly<Vec3>, look: Readonly<Vec3>): number | null {
    const c = this.centre;
    this.middle(e, c);
    const along = (c.x - eye.x) * look.x + (c.y - eye.y) * look.y + (c.z - eye.z) * look.z;
    if (along < 0.2 && e.kind === 'unit') return null;
    if (e.kind === 'structure') {
      const x0 = e.x / SUBTILES_PER_TILE;
      const z0 = e.y / SUBTILES_PER_TILE;
      const y0 = this.eyes.heightAt(c.x, c.z) - 0.2;
      return meetsBox(eye, look, x0, y0, z0, x0 + e.tileW, y0 + 0.2 + this.eyes.roofOf(e.typeId), z0 + e.tileH);
    }
    const miss = Math.hypot(eye.x + look.x * along - c.x, eye.y + look.y * along - c.y, eye.z + look.z * along - c.z);
    const size = this.eyes.unitSize(e);
    const body = Math.max(0.16, (size?.radius ?? 0.4) * 0.75);
    return miss <= body + along * AIM_HELP ? along : null;
  }
}

const drawn: DrawnPlace = { x: 0, y: 0, up: 0 };

/** The middle of an entity as it is drawn: what the player aims at. */
export function middleOf(eyes: Pick<PilotEyes, 'unitAt' | 'roofOf' | 'unitSize' | 'heightAt'>, e: Readonly<Entity>, out: Vec3): void {
  let up: number;
  if (e.kind === 'structure') {
    out.x = e.x / SUBTILES_PER_TILE + e.tileW * 0.5;
    out.z = e.y / SUBTILES_PER_TILE + e.tileH * 0.5;
    up = eyes.roofOf(e.typeId) * 0.5;
  } else {
    const at = drawnAt(eyes, e, 1, drawn);
    out.x = at.x;
    out.z = at.y;
    up = at.up + middleOver(e, eyes.unitSize(e)?.height);
  }
  out.y = eyes.heightAt(out.x, out.z) + up;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** The point of an entity's footprint nearest to (x, z), in tiles. */
function nearestOn(e: Entity, x: number, z: number): { x: number; z: number } {
  const ex = e.x / SUBTILES_PER_TILE;
  const ez = e.y / SUBTILES_PER_TILE;
  return e.kind === 'structure' ? { x: clamp(x, ex, ex + e.tileW), z: clamp(z, ez, ez + e.tileH) } : { x: ex, z: ez };
}

/** Distance at which a ray enters a box (0 from inside), or null. */
export function meetsBox(o: Readonly<Vec3>, d: Readonly<Vec3>, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
  let near = 0;
  let far = Infinity;
  for (const [p, v, lo, hi] of [[o.x, d.x, x0, x1], [o.y, d.y, y0, y1], [o.z, d.z, z0, z1]]) {
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    const a = (lo - p) / v;
    const b = (hi - p) / v;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}
