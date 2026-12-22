/**
 * How each unit stands and moves this frame, worked out from the simulation: the smoothed hull, turret, barrel,
 * running gear, suspension, rotors, waves and gait. One UnitRig lives as long as its unit is in sight.
 */

import { MathUtils, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { facingYaw, type Frame, type ModuleContext, type UnitPose } from '../contract';
import type { Clip, UnitModel } from './models/model';

const { clamp, degToRad, lerp } = MathUtils;
const TAU = Math.PI * 2;

/** Aircraft cruise this far above the ground, in tiles. */
const AIR_HEIGHT = 1.6;
/** A gun stays on its last target this long, then swings home. */
const HOLD_AIM_S = 2.5;
const FADE_S = 0.18;

/** Turn rates in radians per second, and how eagerly a hull closes on its heading. */
const TURN: Readonly<Record<UnitModel['motion'], readonly [number, number]>> = {
  tracked: [3.2, 7],
  wheeled: [3.6, 6],
  foot: [9, 12],
  walker: [4.5, 8],
  helicopter: [3, 4],
  jet: [2.8, 4],
  ship: [1.5, 2.6],
  hover: [2.2, 3],
};

/** Shortest way from angle a to b. */
function turnTo(a: number, b: number): number {
  const d = (b - a) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

const normal = new Vector3();

type Gait = 'idle' | 'walk' | 'run' | 'aim' | 'fire';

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
  /** Bone texture rows and the share of the second. */
  rowA = 0;
  rowB = 0;
  rowMix = 0;

  private fresh = true;
  private lastX = 0;
  private lastZ = 0;
  private speed = 0;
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

  constructor(
    readonly model: UnitModel,
    id: number,
  ) {
    this.seed = (Math.imul(id, 0x9e3779b1) >>> 0) / 0xffffffff;
    this.gaitTime = this.seed * 5;
  }

  /** The gun fired just now, whatever the simulation says (showcase scenes). */
  shoot(ago = 0): void {
    this.sinceFire = ago;
  }

  update(e: Entity, frame: Frame, ctx: ModuleContext): void {
    const { model, pose } = this;
    // In first person a soldier holds the weapon up, wherever the camera looks.
    this.shouldered = model.eyeOn === 'head' && frame.view.mode === 'first' && frame.view.followId === e.id;
    const { dt } = frame;
    const driven = frame.drive?.unitId === e.id ? frame.drive : null;
    pose.x = driven ? driven.x : (e.prevX + (e.x - e.prevX) * frame.alpha) / SUBTILES_PER_TILE;
    pose.z = driven ? driven.z : (e.prevY + (e.y - e.prevY) * frame.alpha) / SUBTILES_PER_TILE;
    if (this.fresh) {
      this.lastX = pose.x;
      this.lastZ = pose.z;
      this.fireTick = e.lastFireTick;
      if (e.lastFireTick >= 0) this.sinceFire = (frame.state.tick - e.lastFireTick) / TICK_RATE_HZ;
    }
    const [dx, dz] = [pose.x - this.lastX, pose.z - this.lastZ];
    this.lastX = pose.x;
    this.lastZ = pose.z;

    // Speed in tiles per second along the hull.
    const was = this.speed;
    const now = driven
      ? dt > 0 ? (dx * Math.cos(driven.yaw) + dz * Math.sin(driven.yaw)) / dt : was
      : (Math.hypot(e.x - e.prevX, e.y - e.prevY) / SUBTILES_PER_TILE) * TICK_RATE_HZ;
    this.speed = this.fresh ? now : lerp(was, now, 1 - Math.exp(-9 * dt));
    const moving = Math.abs(now) > 0.05;

    if (e.lastFireTick !== this.fireTick) {
      this.fireTick = e.lastFireTick;
      this.sinceFire = 0;
      this.quiet = 0;
      this.kick();
    } else this.sinceFire += dt;

    const aiming = this.aim(e, frame, ctx);
    this.turnHull(e, frame, driven ? driven.yaw : null, aiming, moving);
    this.turnGun(frame, ctx, aiming);
    this.roll(dx, dz, dt);
    if (model.motion === 'helicopter' || model.motion === 'jet') this.fly(frame, ctx);
    else if (model.motion === 'ship' || model.motion === 'hover') this.float(frame, ctx);
    else this.stand(frame, ctx, was);
    if (model.skeleton) this.step(dx, dz, dt, moving, aiming, frame.reducedMotion);
    this.fresh = false;
  }

  // -------------------------------------------------------------------------

  /** Where the gun points; true while there is something to aim at. Never at what the fog hides. */
  private aim(e: Entity, frame: Frame, ctx: ModuleContext): boolean {
    if (frame.drive?.unitId === e.id) {
      const { aim } = frame.drive;
      [this.aimX, this.aimY, this.aimZ] = [aim.x, aim.y, aim.z];
      this.aimLeft = HOLD_AIM_S;
      return true;
    }
    const recent = e.lastFireTick >= 0 && frame.state.tick - e.lastFireTick < 3 * TICK_RATE_HZ;
    const id = recent ? e.lastFireTargetId : e.order === 'attack' ? e.targetId : null;
    const t = id === null ? undefined : frame.sim.getEntity(id);
    if (t && t.hp > 0 && frame.sees(t)) {
      const building = t.kind === 'structure';
      this.aimX = building ? t.x / SUBTILES_PER_TILE + t.tileW / 2 : (t.prevX + (t.x - t.prevX) * frame.alpha) / SUBTILES_PER_TILE;
      this.aimZ = building ? t.y / SUBTILES_PER_TILE + t.tileH / 2 : (t.prevY + (t.y - t.prevY) * frame.alpha) / SUBTILES_PER_TILE;
      this.aimY = Math.max(ctx.terrain.heightAt(this.aimX, this.aimZ), t.naval ? ctx.terrain.waterLevel : -Infinity) + (t.layer === 'air' ? AIR_HEIGHT : building ? 0.4 : 0.15);
      this.aimLeft = HOLD_AIM_S;
    } else this.aimLeft -= frame.dt;
    this.quiet = this.aimLeft > 0 ? 0 : this.quiet + frame.dt;
    return this.aimLeft > 0;
  }

  private turnHull(e: Entity, frame: Frame, drivenYaw: number | null, aiming: boolean, moving: boolean): void {
    const { model, pose } = this;
    // Whoever has no turret faces the target once standing.
    const facesTarget = aiming && !moving && model.turret === null;
    const goal = drivenYaw ?? (facesTarget ? Math.atan2(this.aimZ - pose.z, this.aimX - pose.x) : facingYaw(e.facing));
    if (this.fresh) {
      pose.yaw = goal;
      return;
    }
    const [rate, eager] = TURN[model.motion];
    const d = turnTo(pose.yaw, goal);
    const step = drivenYaw !== null ? d : clamp(d * (1 - Math.exp(-eager * frame.dt)), -rate * frame.dt, rate * frame.dt);
    pose.yaw = (pose.yaw + step) % TAU;
    if (frame.dt > 0) this.turnRate = lerp(this.turnRate, step / frame.dt, 1 - Math.exp(-6 * frame.dt));
  }

  private turnGun(frame: Frame, ctx: ModuleContext, aiming: boolean): void {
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
    } else if (this.quiet > 5 && model.turret && !frame.reducedMotion) {
      // A bored gunner scans the horizon.
      yaw = Math.sin(frame.nowMs * 0.00022 + this.seed * 40) * 0.5 * clamp((this.quiet - 5) / 3, 0, 1);
    }
    if (this.fresh) {
      pose.turretYaw = yaw;
      pose.barrelPitch = pitch;
    } else {
      const rate = twists ? 9 : 3.4;
      const step = turnTo(pose.turretYaw, yaw);
      const k = 1 - Math.exp(-(frame.drive ? 22 : 8) * frame.dt);
      pose.turretYaw += frame.drive ? step * k : clamp(step * k, -rate * frame.dt, rate * frame.dt);
      pose.barrelPitch = lerp(pose.barrelPitch, pitch, k);
    }
    if (this.shouldered) {
      pose.turretYaw = turnTo(pose.yaw, frame.view.lookYaw);
      pose.barrelPitch = frame.view.lookPitch;
    }
    const t = this.sinceFire;
    this.recoil = t < 0.05 ? (t / 0.05) * model.recoil : t < 0.65 ? (1 - (t - 0.05) / 0.6) ** 2 * model.recoil : 0;
  }

  /** The shot rocks the hull away from where the gun points. */
  private kick(): void {
    const k = degToRad(this.model.kick) * 9;
    this.pitchV += Math.cos(this.pose.turretYaw) * k;
    this.rollV -= Math.sin(this.pose.turretYaw) * k;
  }

  private roll(dx: number, dz: number, dt: number): void {
    const { model, pose } = this;
    const ahead = (dx * Math.cos(pose.yaw) + dz * Math.sin(pose.yaw)) / model.scale;
    const turn = this.turnRate * dt * model.stance[1];
    this.left += ahead + turn;
    this.right += ahead - turn;
    const lock = model.motion === 'wheeled' ? clamp(this.turnRate * 0.32, -0.5, 0.5) : 0;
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

  private stand(frame: Frame, ctx: ModuleContext, was: number): void {
    const { model, pose } = this;
    const { terrain } = ctx;
    const { dt } = frame;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    if (model.motion === 'foot' || model.motion === 'walker') {
      pose.y = terrain.heightAt(pose.x, pose.z);
      const stride = this.shouldered && !frame.reducedMotion ? Math.sin(this.walked * TAU * 2) * 0.012 * clamp(Math.abs(this.speed) * 2, 0, 1) : 0;
      this.heave = this.shouldered ? (model.crouch ?? 0) + stride : 0;
      return;
    }
    const [l, w] = [model.stance[0] * model.scale, model.stance[1] * model.scale];
    const front = terrain.heightAt(pose.x + c * l, pose.z + s * l);
    const back = terrain.heightAt(pose.x - c * l, pose.z - s * l);
    const right = terrain.heightAt(pose.x - s * w, pose.z + c * w);
    const left = terrain.heightAt(pose.x + s * w, pose.z - c * w);
    const k = this.fresh ? 1 : 1 - Math.exp(-14 * dt);
    this.slopePitch = lerp(this.slopePitch, Math.atan2(front - back, 2 * l), k);
    this.slopeRoll = lerp(this.slopeRoll, Math.atan2(left - right, 2 * w), k);
    pose.pitch = this.slopePitch;
    pose.roll = this.slopeRoll;
    // Over a crest the hull bridges it; in a dip it hangs on its ends.
    pose.y = Math.max((front + back) / 2, (front + back + left + right + terrain.heightAt(pose.x, pose.z) * 2) / 6);
    const gain = dt > 0 ? clamp((this.speed - was) / dt, -6, 6) : 0;
    const rough = frame.reducedMotion ? 0 : clamp(Math.abs(this.speed), 0, 2) * 0.006;
    const at = this.left * 1.7 + this.seed * 50;
    this.spring(gain * 0.014 + Math.sin(at) * rough, clamp(this.turnRate * this.speed, -4, 4) * -0.016 + Math.sin(at * 0.73 + 2) * rough, dt);
    this.heave = Math.sin(at * 1.31) * rough * 0.9;
  }

  private fly(frame: Frame, ctx: ModuleContext): void {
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
    const goal = floor + AIR_HEIGHT + (Math.sin(t * 0.9) * 0.035 + Math.sin(t * 1.7) * 0.015) * calm;
    pose.y = this.fresh ? goal : lerp(pose.y, goal, 1 - Math.exp(-2.6 * dt));
    const k = this.fresh ? 1 : 1 - Math.exp(-3 * dt);
    const fast = clamp(this.speed / 3, 0, 1.2);
    pose.pitch = lerp(pose.pitch, degToRad(jet ? 1.5 : -11) * fast + Math.sin(t * 0.7) * 0.012 * calm, k);
    pose.roll = lerp(pose.roll, clamp(this.turnRate * (jet ? 0.42 : 0.24), -0.75, 0.75) + Math.sin(t * 0.6 + 1) * 0.02 * calm, k);
    this.spin = (this.spin + dt * 38) % (TAU * 60);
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

  private step(dx: number, dz: number, dt: number, moving: boolean, aiming: boolean, calm: boolean): void {
    const s = this.model.skeleton!;
    const metres = (dx * Math.cos(this.pose.yaw) + dz * Math.sin(this.pose.yaw)) / this.model.scale;
    const pace = Math.abs(this.speed);
    const next: Gait = this.shouldered ? (this.sinceFire < s.fireSeconds ? 'fire' : 'aim') : moving || pace > 0.15 ? (pace > 0.72 ? 'run' : 'walk') : this.sinceFire < s.fireSeconds ? 'fire' : aiming ? 'aim' : 'idle';
    if (next !== this.gait) {
      this.fadeFrom = this.rowMix > 0.5 ? this.rowB : this.rowA;
      // Stepping from walk to run keeps the foot that is down.
      const both = (next === 'run' || next === 'walk') && (this.gait === 'run' || this.gait === 'walk');
      if (!both) this.gaitTime = next === 'idle' ? this.seed * 5 : 0;
      this.gait = next;
      this.fade = this.fresh ? 1 : 0;
    }
    if (this.shouldered) this.walked += metres / s.walkStride;
    this.fade = Math.min(1, this.fade + dt / (next === 'fire' ? 0.06 : FADE_S));
    let at: number;
    if (next === 'run' || next === 'walk') {
      this.walked += metres / (next === 'run' ? s.runStride : s.walkStride);
      at = this.walked + this.seed;
    } else if (next === 'fire') at = Math.min(0.999, this.sinceFire / s.fireSeconds);
    else {
      this.gaitTime += calm ? 0 : dt;
      at = this.gaitTime / (next === 'idle' ? 5 : 3);
    }
    this.show(s[next], at - Math.floor(at));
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
