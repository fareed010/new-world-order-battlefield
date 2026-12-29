/**
 * How each unit stands and moves this frame, worked out from the simulation: the smoothed hull, turret, barrel,
 * running gear, suspension, rotors, waves and gait. One UnitRig lives as long as its unit is in sight.
 */

import { MathUtils, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame, GuidedPose, ModuleContext, Terrain, UnitPose } from '../contract';
import { flightUp } from '../drawnAt';
import { lookTurn } from '../unitPoint';
import { Flight, LAYERS, flyerOf } from './flight';
import type { Berth } from './landing';
import type { Clip, UnitModel } from './models/model';

const { clamp, degToRad, lerp } = MathUtils;
const TAU = Math.PI * 2;

/** A gun stays on its last target this long, then swings home. */
const HOLD_AIM_S = 2.5;
const FADE_S = 0.18;
/** Seconds in which the turret comes under the look of somebody who climbs into its hatch. */
const SIT_S = 0.25;
/** Radians per step of Entity.heading. */
export const HEADING_YAW = TAU / 256;

/** Turn rates in radians per second, and how eagerly a hull closes on its heading. */
const TURN: Readonly<Record<UnitModel['motion'], readonly [number, number]>> = {
  tracked: [4.2, 9],
  wheeled: [5.5, 10],
  foot: [9, 14],
  walker: [5, 10],
  helicopter: [3.4, 5],
  jet: [4.6, 7],
  ship: [2.4, 4],
  hover: [2.8, 4],
};

/**
 * The simulation turns and stops on the spot; a machine rolls the way it points. Seconds to gather speed, seconds to
 * close a gap to the simulated place, seconds to be nudged sideways onto it, and tiles it may fall behind.
 */
const FOLLOW: Readonly<Record<UnitModel['motion'], readonly [number, number, number, number]>> = {
  tracked: [0.16, 0.22, 0.9, 0.7],
  wheeled: [0.18, 0.22, 0.9, 0.85],
  foot: [0.07, 0.12, 0.4, 0.35],
  walker: [0.12, 0.16, 0.6, 0.5],
  helicopter: [0.3, 0.32, 0.6, 0.9],
  jet: [0.3, 0.32, 0.8, 0.9],
  ship: [0.4, 0.35, 1.2, 0.8],
  hover: [0.3, 0.32, 0.8, 0.8],
};
/** A unit that fell behind makes up the ground at this many times its speed. */
const CATCH_UP = 1.3;
/** Seconds in which it would reach the hull in its way: so it slows down before it stops. */
const BRAKE_S = 0.12;
/** Tracks and wheels do not go sideways: how fast a standing hull may shift, in tiles per second, and the share of its drive. */
const SCRUB = { still: 0.03, rolling: 0.35 } as const;
/** Tiles over the ground at which its crew lets an FPV drone go. */
const HAND_UP = 0.2;
/** A jump farther than this is a new place, not a drive. */
const TELEPORT = 2.5;

/**
 * Landing: seconds down from cruising height and up again, seconds for the rotor to run up and to stop, how near its
 * berth it starts down (tiles), and how high it must be, as shares of the climb, to begin moving off and to move freely.
 */
const LAND = { down: 3, up: 1.3, runUp: 0.7, stop: 6, near: 0.15, loose: [0.08, 0.4] } as const;
/** One that has just left the ground may be this far behind its simulated place, in tiles, and makes that up at this many tiles per second. */
const LATE = { most: 4.4, back: 1.6 } as const;

/**
 * Metres the running gear may turn in one frame: just under half the way to the next link or wheel nut. Any more and
 * the eye sees it stand still or run backwards.
 */
export const MAX_ROLL: Partial<Record<UnitModel['motion'], number>> = { tracked: 0.075, wheeled: 0.17 };

/** How eagerly a hull takes on the slope under it, per second. */
const SETTLE = 24;
/** Metres of air under the middle of a hull. */
const BELLY = 0.4;

/** A new unit's pose on its way out of the works. */
const exit: GuidedPose = { x: 0, y: null, z: 0, yaw: 0 };

/** Shortest way from angle a to b. */
function turnTo(a: number, b: number): number {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

const normal = new Vector3();

type Gait = 'idle' | 'walk' | 'run' | 'aim' | 'fire' | 'hold' | 'shot' | 'reload' | 'dash' | 'down' | 'kneel' | 'kneelShot' | 'prone' | 'proneShot';
/** Gaits whose clip runs once with the shot. */
const SHOTS: ReadonlySet<Gait> = new Set(['fire', 'shot', 'kneelShot', 'proneShot']);
const STRIDES: ReadonlySet<Gait> = new Set(['walk', 'run', 'dash']);

/**
 * Soldiers who are hit keep low this long, in seconds; whoever is told to hold his ground lies down after standing
 * still for `settles`. How fast they go down and get up, in stances (standing, kneeling, lying) per second.
 */
const LOW = { shy: 6, settles: 1.2, down: 2, up: 4.5 } as const;
/** Lying down, the ground under the chest leaves the weapon little play: radians up and down, and to the sides. */
const PRONE_PLAY = [0.07, 0.3] as const;
/** Half the way between the places where a soldier feels for the slope, in tiles. */
const FEEL = 0.05;

/** How far a carried weapon trails the look, as a share of the turn, how fast it catches up, and the most it lags in radians. */
const SWAY = { share: 0.32, back: 8, most: 0.075 } as const;

export class UnitRig {
  /** Pose drawn this frame. */
  readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  /** Stays the same for the unit's life, 0..1. */
  readonly seed: number;
  seenFrame = 0;

  /** Metres rolled by the left and right running gear. */
  left = 0;
  right = 0;
  steer = 0;
  recoil = 0;
  spin = 0;
  swayPitch = 0;
  swayRoll = 0;
  heave = 0;
  /** Radians per second the hull turns, right positive. */
  get turning(): number {
    return this.turnRate;
  }
  /** Where it is drawn, off its simulated place (tiles). */
  asideX = 0;
  asideZ = 0;
  /** Seconds for which it stands closer to its own kind, because a hull needs the room (room.ts). */
  hemmed = 0;
  /** How far it may roll before it meets another hull, in tiles. */
  clear = Infinity;
  /** Turning that way (right: growing yaw), its hull would swing into another. */
  jamRight = false;
  jamLeft = false;
  /** The enemy its gun follows before the first shot. */
  watches: number | null = null;
  /** What an aircraft does while the simulation holds it still, and which of LAYERS it flies at. Null for all others. */
  readonly flight: Flight | null;
  layer = 0;
  /** Where a helicopter is to land or stands; null = it flies. */
  berth: Berth | null = null;
  /** 0 = on the ground, 1 = at its height. */
  airborne = 1;
  /** Share of its full speed the rotor turns at. */
  rotor = 1;
  /** Height it would fly at. */
  private flown = 0;
  /** Tiles it may be behind for having taken off late, and how far off a driver's place it still is. */
  private late = 0;
  private driven = false;
  private offX = 0;
  private offZ = 0;
  /** Bone texture rows and the share of the second. */
  rowA = 0;
  rowB = 0;
  rowMix = 0;

  /** 0 = on his feet, 1 = on a knee, 2 = on his belly. */
  low = 0;
  /** How far that lowers the muzzle, in metres. */
  sunk = 0;
  /** How the ground under a soldier rises ahead and to the right, in metres per metre. */
  risesAhead = 0;
  risesRight = 0;
  private hp = Infinity;
  private sinceHurt = 100;
  private stood = 0;

  private readonly rolls: boolean;
  private fresh = true;
  private lastX = 0;
  private lastZ = 0;
  /** Tiles per second along the hull, as drawn; and as the follower wants it. */
  speed = 0;
  /** Where the gun really points. The turret is drawn there too, except for whoever looks out of its hatch: see sit(). */
  gunYaw = 0;
  gunPitch = 0;
  /** 0 = nobody looks out of the hatch, 1 = the turret is drawn under the look. */
  private seated = 0;
  private drive = 0;
  /** Way the unit is going, in radians; null when it stands. */
  private travel: number | null = null;
  private yawStep = 0;
  /** An aircraft's smoothed push, in tiles per second squared, and how far it is into an attack (0..1). */
  private effort = 0;
  private dive = 0;
  /** Its speed when last on the move. */
  private cruise = 1;
  private turnRate = 0;
  private slopePitch = 0;
  private slopeRoll = 0;
  private pitchV = 0;
  private rollV = 0;
  private aimX = 0;
  private aimY = 0;
  private aimZ = 0;
  private aimLeft = 0;
  private quiet = 0;
  private fireTick = -1;
  private sinceFire = 100;
  private walked = 0;
  private gait: Gait = 'idle';
  private gaitTime = 0;
  private fadeFrom = 0;
  private fade = 1;
  private shouldered = false;
  /** Bursts since the weapon was last loaded, and seconds into loading it again (negative: not loading). */
  private bursts = 0;
  private loading = -1;
  private lookYaw: number | null = null;
  private lookPitch = 0;
  private lagYaw = 0;
  private lagPitch = 0;

  constructor(
    readonly model: UnitModel,
    id: number,
  ) {
    this.seed = (Math.imul(id, 0x9e3779b1) >>> 0) / 0xffffffff;
    this.gaitTime = this.seed * 5;
    this.rolls = model.motion === 'tracked' || model.motion === 'wheeled';
    const flyer = flyerOf(model.motion);
    this.flight = flyer && new Flight(flyer, this.seed);
  }

  /** The gun fired just now, whatever the simulation says (showcase scenes). */
  shoot(ago = 0): void {
    this.sinceFire = ago;
  }

  /** `drawn` tells where another unit is drawn (null: not in sight). */
  update(e: Entity, frame: Frame, ctx: ModuleContext, drawn?: (id: number) => Readonly<UnitPose> | null): void {
    const { model, pose } = this;
    // In first person a soldier holds the weapon up, wherever the camera looks.
    this.shouldered = model.eyeOn === 'head' && frame.view.mode === 'first' && frame.view.followId === e.id;
    const { dt } = frame;
    const guided = ctx.modules.structures?.guide?.(e.id, exit) ? exit : null;
    const driven = frame.drive?.unitId === e.id ? frame.drive : guided;
    if (this.fresh) {
      this.fireTick = e.lastFireTick;
      if (e.lastFireTick >= 0) this.sinceFire = (frame.state.tick - e.lastFireTick) / TICK_RATE_HZ;
    }
    const [fromX, fromZ] = [pose.x, pose.z];
    const loose = this.flight ? this.loose : 1;
    this.late = loose < 1 && !this.berth ? LATE.most : Math.max(0, this.late - LATE.back * dt);
    if (driven) {
      // Whoever takes the controls of a parked helicopter lifts off from where it stands.
      if (!this.driven && !this.fresh && this.airborne < 1) [this.offX, this.offZ] = [pose.x - driven.x, pose.z - driven.z];
      const keep = Math.exp(-2.5 * loose * dt);
      this.offX *= keep;
      this.offZ *= keep;
      pose.x = driven.x + this.offX;
      pose.z = driven.z + this.offZ;
      this.drive = Math.max(0, this.speed);
      this.flight?.rest();
    } else {
      // The flight pattern rides on top of the followed place.
      const { flight } = this;
      if (flight && !this.fresh) {
        pose.x -= flight.x;
        pose.z -= flight.z;
      }
      this.follow(e, frame.alpha, dt);
      if (flight) {
        const holds = !this.berth && e.x === e.prevX && e.y === e.prevY && !frame.reducedMotion && !this.ridden(e, frame) && !e.drive;
        flight.update(dt, holds, this.bearing, e.lastFireTick !== this.fireTick);
        pose.x += flight.x;
        pose.z += flight.z;
        if (loose < 1 && !this.fresh) {
          pose.x = lerp(fromX, pose.x, loose);
          pose.z = lerp(fromZ, pose.z, loose);
        }
      }
      this.offX = this.offZ = 0;
    }
    this.driven = driven !== null;
    if (this.fresh) {
      this.lastX = pose.x;
      this.lastZ = pose.z;
    }
    const [dx, dz] = [pose.x - this.lastX, pose.z - this.lastZ];
    this.lastX = pose.x;
    this.lastZ = pose.z;

    const was = this.speed;
    const hull = driven ? driven.yaw : pose.yaw;
    const now = dt > 0 ? (dx * Math.cos(hull) + dz * Math.sin(hull)) / dt : was;
    this.speed = this.fresh ? 0 : lerp(was, now, 1 - Math.exp(-14 * dt));
    const moving = driven ? Math.abs(now) > 0.05 : e.x !== e.prevX || e.y !== e.prevY || this.drive > 0.12;

    if (e.lastFireTick !== this.fireTick) {
      this.fireTick = e.lastFireTick;
      this.sinceFire = 0;
      this.quiet = 0;
      this.bursts++;
      this.loading = -1;
      this.kick();
    } else this.sinceFire += dt;

    if (model.skeleton?.down) this.duck(e, moving, driven !== null || this.ridden(e, frame), dt);
    const aiming = this.aim(e, frame, ctx, drawn);
    // From the simulated place, or the runs would swing about with the aircraft that flies them.
    this.bearing = aiming ? Math.atan2(this.aimZ - e.y / SUBTILES_PER_TILE, this.aimX - e.x / SUBTILES_PER_TILE) : null;
    this.turnHull(e, frame, driven ? driven.yaw : null, aiming, moving);
    this.turnGun(frame, ctx, aiming, frame.view.mode === 'first' && frame.view.followId === e.id);
    this.roll(dx, dz, dt);
    if (this.flight) this.fly(e, frame, ctx, was, this.flight, this.ridden(e, frame));
    else if (model.motion === 'ship' || model.motion === 'hover') this.float(frame, ctx);
    else this.stand(frame, ctx, was);
    if (guided && guided.y !== null) pose.y = guided.y;
    this.sit(e, frame);
    if (model.skeleton) this.step(dx, dz, dt, aiming, frame.reducedMotion);
    this.fresh = false;
  }

  /** Somebody looks out of it: it holds still for them. */
  private ridden(e: Entity, frame: Frame): boolean {
    return frame.drive?.unitId === e.id || (frame.view.followId === e.id && frame.view.mode !== 'command' && frame.view.mode !== 'globe');
  }
  /** 0 = held by the ground, 1 = free to move off. */
  private get loose(): number {
    return MathUtils.smoothstep(this.airborne, LAND.loose[0], LAND.loose[1]);
  }

  private get overBerth(): boolean {
    return this.berth !== null && Math.hypot(this.pose.x - this.berth.x, this.pose.z - this.berth.z) < LAND.near;
  }

  /** Of its target; null when there is none. */
  private bearing: number | null = null;

  // -------------------------------------------------------------------------

  /**
   * Bring the drawn unit to where the simulation has it, moving only the way it points: it pulls away, rounds corners,
   * pivots before it drives back, and rolls to a stop. On a straight it stands exactly on its simulated place.
   */
  private follow(e: Entity, alpha: number, dt: number): void {
    const { pose } = this;
    const x = (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE + this.asideX;
    const z = (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE + this.asideZ;
    let gx = x - pose.x;
    let gz = z - pose.z;
    if (this.fresh || Math.hypot(gx, gz) > TELEPORT + this.late) {
      pose.x = x;
      pose.z = z;
      this.travel = null;
      return;
    }
    const vx = ((e.x - e.prevX) / SUBTILES_PER_TILE) * TICK_RATE_HZ;
    const vz = ((e.y - e.prevY) / SUBTILES_PER_TILE) * TICK_RATE_HZ;
    const [gather, close, nudge, tight] = FOLLOW[this.model.motion];
    const slack = tight + this.late;
    if (vx !== 0 || vz !== 0) this.cruise = Math.hypot(vx, vz);
    if (e.drive) {
      // Somebody steers it, backwards too: its heading and place come straight from the controls.
      const k = 1 - Math.exp(-dt / (0.06 + this.late * 0.25));
      pose.x += gx * k;
      pose.z += gz * k;
      this.drive = Math.hypot(vx, vz);
      this.travel = null;
      return;
    }
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const [wx, wz] = [gx / close + vx, gz / close + vz];
    const want = Math.hypot(wx, wz);
    this.travel = want > 0.25 ? Math.atan2(wz, wx) : null;
    const ahead = gx * c + gz * s;
    // Slow into the turn, or the hull would swing wide of the corner.
    const facing = want > 0 ? Math.max(0, (wx * c + wz * s) / want) : 1;
    const goal = Math.min(want, this.cruise * CATCH_UP, this.clear / BRAKE_S) * facing * facing;
    this.drive = lerp(this.drive, goal, 1 - Math.exp(-dt / (goal > this.drive ? gather : gather * 0.4)));
    const still = vx === 0 && vz === 0;
    const step = Math.min(this.drive * dt, this.clear, still ? Math.max(0, ahead) : Infinity);
    const k = 1 - Math.exp(-dt / (still ? nudge * 0.4 : nudge));
    let side = (gz * c - gx * s) * k;
    if (still && this.rolls) {
      const most = (SCRUB.still + SCRUB.rolling * this.drive) * dt;
      side = clamp(side, -most, most);
    }
    // Overshot a little while stopping: ease back.
    const back = still && ahead < 0 ? ahead * k : 0;
    pose.x += c * (step + back) - s * side;
    pose.z += s * (step + back) + c * side;
    gx = x - pose.x;
    gz = z - pose.z;
    const behind = Math.hypot(gx, gz);
    if (behind > slack) {
      pose.x += gx * (1 - slack / behind);
      pose.z += gz * (1 - slack / behind);
    }
  }

  /** Where the gun points; true while there is something to aim at. Never at what the fog hides. */
  private aim(e: Entity, frame: Frame, ctx: ModuleContext, drawn?: (id: number) => Readonly<UnitPose> | null): boolean {
    if (frame.drive?.unitId === e.id) {
      const { aim } = frame.drive;
      [this.aimX, this.aimY, this.aimZ] = [aim.x, aim.y, aim.z];
      this.aimLeft = HOLD_AIM_S;
      return true;
    }
    const recent = e.lastFireTick >= 0 && frame.state.tick - e.lastFireTick < 3 * TICK_RATE_HZ;
    // Soldiers look where they walk until they stand.
    const watches = this.model.turret || (e.x === e.prevX && e.y === e.prevY) ? this.watches : null;
    const alive = (id: number | null) => {
      const t = id === null ? undefined : frame.sim.getEntity(id);
      return t && t.hp > 0 && frame.sees(t) ? t : null;
    };
    const t = (e.order === 'attack' ? alive(e.targetId) : null) ?? (recent ? alive(e.lastFireTargetId) : null) ?? alive(watches);
    if (t) {
      const building = t.kind === 'structure';
      this.aimX = building ? t.x / SUBTILES_PER_TILE + t.tileW / 2 : (t.prevX + (t.x - t.prevX) * frame.alpha) / SUBTILES_PER_TILE;
      this.aimZ = building ? t.y / SUBTILES_PER_TILE + t.tileH / 2 : (t.prevY + (t.y - t.prevY) * frame.alpha) / SUBTILES_PER_TILE;
      this.aimY = Math.max(ctx.terrain.heightAt(this.aimX, this.aimZ), t.naval ? ctx.terrain.waterLevel : -Infinity) + (building ? 0.4 : flightUp(t) + 0.15);
      const flown = building ? null : drawn?.(t.id);
      if (flown) [this.aimX, this.aimY, this.aimZ] = [flown.x, flown.y + 0.15, flown.z];
      this.aimLeft = HOLD_AIM_S;
    } else this.aimLeft -= frame.dt;
    this.quiet = this.aimLeft > 0 ? 0 : this.quiet + frame.dt;
    return this.aimLeft > 0;
  }

  private turnHull(e: Entity, frame: Frame, drivenYaw: number | null, aiming: boolean, moving: boolean): void {
    const { model, pose } = this;
    // Whoever has no turret faces the target once standing.
    const facesTarget = aiming && !moving && model.turret === null;
    const nose = drivenYaw === null && this.flight ? this.flight.nose(aiming ? this.bearing : null) : null;
    // Over its berth it keeps the way it came in.
    const goal = drivenYaw ?? nose ?? (this.flight && this.overBerth ? pose.yaw : null) ?? (facesTarget ? Math.atan2(this.aimZ - pose.z, this.aimX - pose.x) : (this.travel ?? e.heading * HEADING_YAW));
    if (this.fresh) {
      pose.yaw = goal;
      this.yawStep = 0;
      return;
    }
    const nimble = model.nimble ?? 1;
    const [rate, eager] = [TURN[model.motion][0] * nimble, TURN[model.motion][1] * nimble];
    const d = turnTo(pose.yaw, goal);
    // On the belly it takes a while to shuffle round.
    const most = rate * frame.dt * (this.low > 1 ? 0.15 : 1);
    const held = this.flight ? this.loose : 1;
    const step = drivenYaw === null && (d > 0 ? this.jamRight : this.jamLeft) ? 0 : drivenYaw !== null ? d * (held < 1 ? 1 - Math.exp(-6 * held * frame.dt) : 1) : held * clamp(d * (1 - Math.exp(-eager * frame.dt)), -most, most);
    pose.yaw = (pose.yaw + step) % TAU;
    this.yawStep = step;
    if (frame.dt > 0) this.turnRate = lerp(this.turnRate, step / frame.dt, 1 - Math.exp(-6 * frame.dt));
  }

  private turnGun(frame: Frame, ctx: ModuleContext, aiming: boolean, watched: boolean): void {
    const { model, pose } = this;
    const twists = model.skeleton !== undefined;
    let yaw = 0;
    let pitch = 0;
    if (aiming) {
      const flat = Math.hypot(this.aimX - pose.x, this.aimZ - pose.z);
      yaw = turnTo(pose.yaw, Math.atan2(this.aimZ - pose.z, this.aimX - pose.x));
      if (twists && !model.turret) yaw = clamp(yaw, -1.15, 1.15);
      const height = pose.y + model.trunnion[1] * model.scale;
      const lob = model.lob > 0 && !frame.drive ? degToRad(model.lob) * clamp(flat / 9, 0.25, 1) : 0;
      pitch = clamp(Math.atan2(this.aimY - height, Math.max(flat, 0.3)) + lob, degToRad(model.elevation[0]), degToRad(model.elevation[1]));
      // The gun is mounted on the hull: take the slope out where it matters.
      pitch -= pose.pitch * Math.cos(yaw) - pose.roll * Math.sin(yaw);
      if (this.low > 1) {
        const lies = this.low - 1;
        pitch = lerp(pitch, clamp(pitch - Math.atan(this.risesAhead), -PRONE_PLAY[0], PRONE_PLAY[0]), lies);
        yaw = lerp(yaw, clamp(yaw, -PRONE_PLAY[1], PRONE_PLAY[1]), lies);
      }
    } else if (watched && model.turret && !model.eyeOn) {
      // Somebody looks out of its hatch without steering it: the turret comes round with the look, or its lid would be in the way.
      yaw = turnTo(pose.yaw, frame.view.lookYaw);
      pitch = clamp(frame.view.lookPitch, degToRad(model.elevation[0]), degToRad(model.elevation[1])) - pose.pitch * Math.cos(yaw) + pose.roll * Math.sin(yaw);
    } else if (this.quiet > 5 && model.turret && !frame.reducedMotion) {
      // A bored gunner scans the horizon.
      yaw = Math.sin(frame.nowMs * 0.00022 + this.seed * 40) * 0.5 * clamp((this.quiet - 5) / 3, 0, 1);
    }
    if (this.fresh) {
      this.gunYaw = yaw;
      this.gunPitch = pitch;
    } else {
      // Shots leave with the simulation's clock: a gun they find on its way whips round.
      const late = aiming && this.sinceFire < 0.4 && frame.drive === null;
      const rate = (twists ? 9 : 3.4) * (late ? 4 : 1);
      const step = turnTo(this.gunYaw, yaw);
      const own = frame.drive !== null || (watched && !aiming);
      const k = 1 - Math.exp(-(own || late ? 22 : 8) * frame.dt);
      this.gunYaw += own ? step * k : clamp(step * k, -rate * frame.dt, rate * frame.dt);
      this.gunPitch = lerp(this.gunPitch, pitch, k);
    }
    if (this.shouldered) {
      const { lookYaw, lookPitch } = frame.view;
      if (this.lookYaw !== null && !frame.reducedMotion) {
        const back = Math.exp(-SWAY.back * frame.dt);
        this.lagYaw = clamp(this.lagYaw + turnTo(this.lookYaw, lookYaw) * SWAY.share, -SWAY.most, SWAY.most) * back;
        this.lagPitch = clamp(this.lagPitch + (lookPitch - this.lookPitch) * SWAY.share, -SWAY.most, SWAY.most) * back;
      }
      this.lookYaw = lookYaw;
      this.lookPitch = lookPitch;
      const pace = frame.reducedMotion ? 0 : clamp(Math.abs(this.speed) * 2, 0, 1);
      this.gunYaw = turnTo(pose.yaw, lookYaw) - this.lagYaw + Math.sin(this.walked * TAU) * 0.016 * pace;
      this.gunPitch = lookPitch - this.lagPitch;
    } else this.lookYaw = null;
    pose.turretYaw = this.gunYaw;
    pose.barrelPitch = this.gunPitch;
    const t = this.sinceFire;
    this.recoil = t < 0.05 ? (t / 0.05) * model.recoil : t < 0.65 ? (1 - (t - 0.05) / 0.6) ** 2 * model.recoil : 0;
  }

  /** The shot rocks the hull away from where the gun points. */
  private kick(): void {
    // Pushes the spring below to a peak of about `kick` degrees.
    const k = degToRad(this.model.kick) * 17;
    this.pitchV += Math.cos(this.gunYaw) * k;
    this.rollV -= Math.sin(this.gunYaw) * k;
  }

  private roll(dx: number, dz: number, dt: number): void {
    const { model, pose } = this;
    const ahead = (dx * Math.cos(pose.yaw) + dz * Math.sin(pose.yaw)) / model.scale;
    const turn = this.yawStep * model.stance[1];
    const most = MAX_ROLL[model.motion] ?? Infinity;
    this.left += clamp(ahead + turn, -most, most);
    this.right += clamp(ahead - turn, -most, most);
    // The front wheels point where the nose is going: the tighter the bend, the further over.
    const lock = model.motion === 'wheeled' ? clamp(this.turnRate / Math.max(0.6, Math.abs(this.speed)), -1, 1) * 0.55 * (this.speed < -0.05 ? -1 : 1) : 0;
    this.steer = lerp(this.steer, lock, 1 - Math.exp(-8 * dt));
  }

  /** Damped spring towards a lean. */
  private spring(pitch: number, roll: number, dt: number): void {
    const [k, c] = [95, 9];
    const steps = dt > 0.034 ? 3 : 1;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.pitchV += ((pitch - this.swayPitch) * k - this.pitchV * c) * h;
      this.rollV += ((roll - this.swayRoll) * k - this.rollV * c) * h;
      this.swayPitch += this.pitchV * h;
      this.swayRoll += this.rollV * h;
    }
  }

  /**
   * Whoever looks out of the hatch turns with the turret, so it is drawn under the look, whatever the gun is busy with:
   * a gun that swings to an enemy behind would carry lid and roof into the picture.
   */
  private sit(e: Entity, frame: Frame): void {
    const { model, pose } = this;
    const { view } = frame;
    if (!model.turret || model.eyeOn) return;
    const inside = view.mode === 'first' && view.followId === e.id;
    this.seated = frame.reducedMotion || this.fresh ? (inside ? 1 : 0) : clamp(this.seated + (inside ? frame.dt : -frame.dt) / SIT_S, 0, 1);
    if (this.seated === 0) return;
    const flat = Math.cos(view.lookPitch);
    const yaw = lookTurn(this.look.set(Math.cos(view.lookYaw) * flat, Math.sin(view.lookPitch), Math.sin(view.lookYaw) * flat), pose);
    const pitch = frame.drive?.unitId === e.id ? this.gunPitch : clamp(view.lookPitch - pose.pitch * Math.cos(yaw) + pose.roll * Math.sin(yaw), degToRad(model.elevation[0]), degToRad(model.elevation[1]));
    pose.turretYaw = this.gunYaw + turnTo(this.gunYaw, yaw) * this.seated;
    pose.barrelPitch = lerp(this.gunPitch, pitch, this.seated);
  }
  private readonly look = new Vector3();

  private stand(frame: Frame, ctx: ModuleContext, was: number): void {
    const { model, pose } = this;
    const { terrain } = ctx;
    const { dt } = frame;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    if (model.motion === 'foot' || model.motion === 'walker') {
      pose.y = terrain.heightAt(pose.x, pose.z);
      if (model.motion === 'foot') {
        const k = this.fresh ? 1 : 1 - Math.exp(-SETTLE * 0.5 * dt);
        const rise = (x: number, z: number) => clamp((terrain.heightAt(pose.x + x * FEEL, pose.z + z * FEEL) - terrain.heightAt(pose.x - x * FEEL, pose.z - z * FEEL)) / (2 * FEEL), -0.7, 0.7);
        this.risesAhead = lerp(this.risesAhead, rise(c, s), k);
        this.risesRight = lerp(this.risesRight, rise(-s, c), k);
      }
      const stride = this.shouldered && !frame.reducedMotion ? Math.sin(this.walked * TAU * 2) * 0.012 * clamp(Math.abs(this.speed) * 2, 0, 1) : 0;
      this.heave = this.shouldered ? (model.skeleton?.hold ? 0 : (model.crouch ?? 0)) + stride : 0;
      return;
    }
    pose.y = this.footing(terrain, dt);
    pose.pitch = this.slopePitch;
    pose.roll = this.slopeRoll;
    const gain = dt > 0 ? clamp((this.speed - was) / dt, -6, 6) : 0;
    const rough = frame.reducedMotion ? 0 : clamp(Math.abs(this.speed), 0, 2) * 0.006;
    const at = this.left * 1.7 + this.seed * 50;
    this.spring(gain * 0.014 + Math.sin(at) * rough, clamp(this.turnRate * this.speed, -4, 4) * -0.016 + Math.sin(at * 0.73 + 2) * rough, dt);
    this.heave = Math.sin(at * 1.31) * rough * 0.9;
  }

  /** Feel for the slope under the four corners it stands on; the height it stands at. */
  private footing(terrain: Terrain, dt: number): number {
    const { model, pose } = this;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const [l, w] = [model.stance[0] * model.scale, model.stance[1] * model.scale];
    const fr = terrain.heightAt(pose.x + c * l - s * w, pose.z + s * l + c * w);
    const fl = terrain.heightAt(pose.x + c * l + s * w, pose.z + s * l - c * w);
    const br = terrain.heightAt(pose.x - c * l - s * w, pose.z - s * l + c * w);
    const bl = terrain.heightAt(pose.x - c * l + s * w, pose.z - s * l - c * w);
    const k = this.fresh ? 1 : 1 - Math.exp(-SETTLE * dt);
    this.slopePitch = lerp(this.slopePitch, Math.atan2(fr + fl - br - bl, 4 * l), k);
    this.slopeRoll = lerp(this.slopeRoll, Math.atan2(fl + bl - fr - br, 4 * w), k);
    // It stands on its four corners; only a crest higher than its belly lifts it off them.
    return Math.max((fr + fl + br + bl) / 4, terrain.heightAt(pose.x, pose.z) - BELLY * model.scale);
  }

  private fly(e: Entity, frame: Frame, ctx: ModuleContext, was: number, flight: Flight, ridden: boolean): void {
    const { model, pose } = this;
    const { terrain } = ctx;
    const { dt } = frame;
    const jet = model.motion === 'jet';
    let floor = Math.max(terrain.waterLevel, terrain.heightAt(pose.x, pose.z));
    // Look ahead, so rising ground lifts the aircraft in time.
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    for (let d = 1; d <= 3; d++) floor = Math.max(floor, terrain.heightAt(pose.x + c * d, pose.z + s * d) - d * 0.12);
    const calm = frame.reducedMotion ? 0 : 1;
    const t = frame.nowMs * 0.001 + this.seed * 60;
    const goal = floor + flightUp(e) + LAYERS[this.layer] + (Math.sin(t * 0.9) * 0.018 + Math.sin(t * 1.7) * 0.008) * calm;
    // It drops towards what it attacks, and rises while it slows.
    const pull = dt > 0 ? clamp((this.speed - was) / dt, -6, 6) * calm : 0;
    this.effort = lerp(this.effort, pull, 1 - Math.exp(-3 * dt));
    // A pattern dives in time with its runs; whoever still flies towards its target drops while it fires.
    this.dive = lerp(this.dive, ridden ? 0 : flight.weight > 0.5 ? flight.dive : this.sinceFire < 1.6 ? calm : 0, 1 - Math.exp(-4 * dt));
    this.flown = this.fresh ? (e.flight && frame.state.tick - e.flight.launchedTick < 4 ? floor + HAND_UP : goal) : lerp(this.flown, goal - this.dive * (jet ? 0.05 : 0.08) - this.effort * 0.03 * (1 - flight.weight), 1 - Math.exp(-2.6 * dt));
    if (this.berth && this.airborne === 0) this.rotor = Math.max(0, this.rotor - dt / LAND.stop);
    else this.rotor = Math.min(1, this.rotor + dt / LAND.runUp);
    if (this.overBerth && flight.weight < 0.05) this.airborne = Math.max(0, this.airborne - dt / LAND.down);
    else if (this.rotor > 0.5) this.airborne = Math.min(1, this.airborne + dt / LAND.up);
    const up = this.airborne * this.airborne * (3 - 2 * this.airborne);
    pose.y = this.flown;
    let [restPitch, restRoll] = [0, 0];
    if (up < 1) {
      const [noseUp, lower] = model.parked ?? [0, 0];
      pose.y = lerp(this.footing(terrain, dt) - lower * model.scale, this.flown, up);
      [restPitch, restRoll] = [this.slopePitch + noseUp, this.slopeRoll];
    }
    const k = this.fresh ? 1 : 1 - Math.exp(-3 * dt);
    const fast = clamp(this.speed / 3, 0, 1.2);
    // A helicopter slides the way it leans.
    const drift = jet ? 0 : (flight.vz * c - flight.vx * s) * 0.9;
    const leans = degToRad(jet ? 1.5 : -11) * fast - degToRad(jet ? 9 : 5) * this.dive - this.effort * (jet ? 0.01 : 0.035) + Math.sin(t * 0.7) * 0.012 * calm;
    pose.pitch = lerp(pose.pitch, lerp(restPitch, leans, up), k);
    const banks = clamp(this.turnRate * (jet ? 0.42 : 0.24) + drift, jet ? -1.05 : -0.75, jet ? 1.05 : 0.75) + Math.sin(t * 0.6 + 1) * 0.02 * calm;
    pose.roll = lerp(pose.roll, lerp(restRoll, banks, up), k);
    this.spin = (this.spin + dt * 38 * this.rotor) % (TAU * 60);
    this.spring(0, 0, dt);
  }

  private float(frame: Frame, ctx: ModuleContext): void {
    const { model, pose } = this;
    const { terrain } = ctx;
    const { dt } = frame;
    const hover = model.motion === 'hover';
    const calm = frame.reducedMotion ? 0.25 : 1;
    const t = frame.nowMs * 0.001 + this.seed * 60;
    // Small boats bob more than ships.
    const size = model.radius * model.scale;
    const lively = calm * clamp(0.9 / size, 0.4, 1.4) * (hover ? 0.5 : 1);
    const under = terrain.heightAt(pose.x, pose.z);
    const wet = terrain.waterLevel >= under;
    // Ships may sail where the map shows the land of a neighbour: they stay in sight there.
    const ground = hover || under > terrain.waterLevel + 0.1 ? under : -Infinity;
    const goal = Math.max(terrain.waterLevel, ground) + (wet ? Math.sin(t * 1.1) * 0.014 * lively : 0);
    pose.y = this.fresh ? goal : lerp(pose.y, goal, 1 - Math.exp(-9 * dt));
    if (hover && !wet) {
      terrain.normalAt(pose.x, pose.z, normal);
      const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
      this.slopePitch = -Math.asin(clamp(normal.x * c + normal.z * s, -0.6, 0.6));
      this.slopeRoll = Math.asin(clamp(-normal.x * s + normal.z * c, -0.6, 0.6));
    } else this.slopePitch = this.slopeRoll = 0;
    const k = this.fresh ? 1 : 1 - Math.exp(-3 * dt);
    const swell = wet ? 1 : 0.15;
    const plane = clamp(this.speed / 2.4, 0, 1) * (hover ? 0.2 : 1);
    pose.pitch = lerp(pose.pitch, this.slopePitch + Math.sin(t * 0.83) * 0.022 * lively * swell + plane * 0.05 * lively, k);
    pose.roll = lerp(pose.roll, this.slopeRoll + Math.sin(t * 0.67 + 1.7) * 0.035 * lively * swell + this.turnRate * this.speed * -0.05, k);
    this.spin = (this.spin + dt * (3 + clamp(this.speed, 0, 2) * 14)) % (TAU * 60);
    this.spring(0, 0, dt);
  }

  // -------------------------------------------------------------------------
  // Gait
  // -------------------------------------------------------------------------

  /** Go down on a knee under fire, or on the belly to hold the ground, and get up to move. `upright`: somebody steers or looks out of him. */
  private duck(e: Entity, moving: boolean, upright: boolean, dt: number): void {
    const s = this.model.skeleton!;
    this.sinceHurt = e.hp < this.hp && this.hp !== Infinity ? 0 : this.sinceHurt + dt;
    this.hp = e.hp;
    this.stood = moving ? 0 : this.stood + dt;
    const holds = e.holdPosition && (this.fresh || this.stood > LOW.settles);
    const goal = upright || moving ? 0 : holds ? (s.prone ? 2 : 1) : this.sinceHurt < LOW.shy ? 1 : 0;
    this.low = this.fresh ? goal : this.low < goal ? Math.min(goal, this.low + LOW.down * dt) : Math.max(goal, this.low - LOW.up * dt);
    const [knee, belly] = s.sinks ?? [0, 0];
    this.sunk = this.low <= 1 ? knee * this.low : lerp(knee, belly, this.low - 1);
  }

  /** What a soldier who is down, or on the way there, is at; null while he stands. */
  private lowered(): Gait | null {
    if (this.low === 0) return null;
    if (this.low !== 1 && this.low !== 2) return 'down';
    const shoots = this.sinceFire < this.model.skeleton!.fireSeconds;
    return this.low === 1 ? (shoots ? 'kneelShot' : 'kneel') : shoots ? 'proneShot' : 'prone';
  }

  private step(dx: number, dz: number, dt: number, aiming: boolean, calm: boolean): void {
    const s = this.model.skeleton!;
    const along = (dx * Math.cos(this.pose.yaw) + dz * Math.sin(this.pose.yaw)) / this.model.scale;
    const pace = Math.abs(this.speed);
    // Turning on the spot takes steps too.
    const pivots = pace < 0.15 && Math.abs(this.turnRate) > 0.8;
    const metres = pivots ? along + Math.abs(this.yawStep) * this.model.radius * 0.45 : along;
    const next: Gait = this.shouldered ? this.handle(dt) : (this.lowered() ?? (pivots || pace > 0.15 ? (pace > 0.72 ? (s.dash && this.sinceHurt < LOW.shy ? 'dash' : 'run') : 'walk') : this.sinceFire < s.fireSeconds ? 'fire' : aiming ? 'aim' : 'idle'));
    if (next !== this.gait) {
      this.fadeFrom = this.rowMix > 0.5 ? this.rowB : this.rowA;
      // Stepping from walk to run keeps the foot that is down.
      const both = STRIDES.has(next) && STRIDES.has(this.gait);
      if (!both) this.gaitTime = next === 'idle' ? this.seed * 5 : 0;
      this.gait = next;
      this.fade = this.fresh ? 1 : 0;
    }
    if (this.shouldered) this.walked += metres / s.walkStride;
    this.fade = Math.min(1, this.fade + dt / (SHOTS.has(next) ? 0.06 : FADE_S));
    let at: number;
    if (STRIDES.has(next)) {
      this.walked += metres / (next === 'walk' ? s.walkStride : s.runStride);
      at = this.walked + this.seed;
    } else if (next === 'reload') at = Math.min(0.999, this.loading / s.loading!.seconds);
    else if (next === 'down') at = Math.min(0.999, this.low / (s.prone ? 2 : 1));
    else if (SHOTS.has(next)) at = Math.min(0.999, this.sinceFire / s.fireSeconds);
    else {
      this.gaitTime += calm ? 0 : dt;
      at = this.gaitTime / (next === 'idle' ? 5 : 3);
    }
    this.show(s[next] ?? s.aim, at - Math.floor(at));
  }

  /** What the wearer's own hands are at. Loading waits for a pause in the shooting and never holds up a shot. */
  private handle(dt: number): Gait {
    const { hold, fireSeconds, loading } = this.model.skeleton!;
    if (!hold) return this.sinceFire < fireSeconds ? 'fire' : 'aim';
    if (loading && this.loading < 0 && this.bursts >= loading.every && this.sinceFire >= loading.after) this.loading = 0;
    else if (this.loading >= 0) this.loading += dt;
    if (loading && this.loading >= loading.seconds) {
      this.loading = -1;
      this.bursts = 0;
    }
    return this.loading >= 0 ? 'reload' : this.sinceFire < fireSeconds ? 'shot' : 'hold';
  }

  /** Hold a clip that runs once at 0..1 of its length. */
  play(clip: Clip, at: number): void {
    const f = clamp(at, 0, 1) * (clip.frames - 1);
    const i = Math.min(clip.frames - 2, Math.floor(f));
    this.rowA = clip.row + i;
    this.rowB = this.rowA + 1;
    this.rowMix = f - i;
  }

  private show(clip: Clip, at: number): void {
    const f = at * clip.frames;
    const i = Math.floor(f);
    if (this.fade < 1) {
      this.rowA = this.fadeFrom;
      this.rowB = clip.row + i;
      this.rowMix = this.fade * this.fade * (3 - 2 * this.fade);
      return;
    }
    this.rowA = clip.row + i;
    this.rowB = clip.row + ((i + 1) % clip.frames);
    this.rowMix = f - i;
  }
}
