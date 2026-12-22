/**
 * What riding a unit does to the camera: it trails behind when the unit pulls away, shivers with the engine,
 * steps with a soldier, and is thrown about by bumps, shots, hits and blasts. Plain numbers, no three:
 * index.ts puts them into the picture.
 */

import type { Handling } from '../handling';

/** Farthest the camera falls behind, in tiles, and the share of it it may fall to the side. */
const TRAIL_MAX = 1;
const TRAIL_SIDE = 0.35;
/** A longer step than this in one frame (tiles) is a new place, not a movement. */
const LEAP = 1.5;
/** Springs that throw the camera about: stiffness and damping, turning and travelling. */
const TURN_SPRING = [420, 17] as const;
const TRAVEL_SPRING = [260, 20] as const;
/** The most any of it may come to: radians, tiles, degrees. */
const MOST = { turn: 0.07, travel: 0.07, zoom: 5 } as const;
/** The picture nods this far at most (radians): the crosshair stays in its middle, and so must what the gun aims at. */
const NOD_MAX = 0.03;
const LONGEST_STEP_S = 1 / 90;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface Ride {
  x: number;
  y: number;
  z: number;
  pitch: number;
  /** Direction the player looks in, radians. */
  lookYaw: number;
  /** Speed the unit is built for, tiles per second. */
  topSpeed: number;
}

export class Feel {
  // Results of this frame.
  /** Where the camera hangs back, in tiles, on the ground plane. */
  trailX = 0;
  trailZ = 0;
  /** Added to the look, radians: up, to the right, and leaning right. */
  pitch = 0;
  yaw = 0;
  roll = 0;
  /** Eye moved up, and forward along the look, in tiles. */
  lift = 0;
  shove = 0;
  /** Degrees added to the field of view. */
  fov = 0;
  /** Share of the unit's own top speed; above 1 while it sprints. */
  pace = 0;

  private seen = false;
  private x = 0;
  private y = 0;
  private z = 0;
  private climb = 0;
  private slowPitch = 0;
  private walked = 0;
  private time = 0;
  private pitchAt = 0;
  private pitchV = 0;
  private yawAt = 0;
  private yawV = 0;
  private rollAt = 0;
  private rollV = 0;
  private liftAt = 0;
  private liftV = 0;
  private shoveAt = 0;
  private shoveV = 0;
  private zoom = 0;

  /** Another unit, or none: everything comes to rest. */
  reset(): void {
    this.seen = false;
    this.trailX = this.trailZ = this.pitch = this.yaw = this.roll = this.lift = this.shove = this.fov = this.pace = 0;
    this.climb = this.pitchAt = this.pitchV = this.yawAt = this.yawV = this.rollAt = this.rollV = 0;
    this.liftAt = this.liftV = this.shoveAt = this.shoveV = this.zoom = 0;
  }

  /** The own gun went off. `force` 0..1: a rifle is near 0.1, a tank gun near 1. */
  shot(force: number, h: Handling): void {
    const f = force * h.jolt;
    this.pitchV += 0.75 * f;
    this.rollV += (Math.sin(this.time * 91) >= 0 ? 0.3 : -0.3) * f;
    this.shoveV -= 1.1 * f;
    this.zoom = Math.min(MOST.zoom, this.zoom + 3.2 * f);
  }

  /** Hit, or shaken by a blast, from a bearing relative to the look (radians, right positive). */
  struck(force: number, from: number, h: Handling): void {
    const f = force * h.jolt;
    this.yawV -= Math.sin(from) * 0.9 * f;
    this.rollV -= Math.sin(from) * 1.1 * f;
    this.pitchV += (Math.cos(from) * 0.7 + 0.25) * f;
    this.shoveV -= Math.cos(from) * 0.7 * f;
    this.liftV += 0.5 * f;
  }

  /** `steady` 0..1: how far a magnified sight calms all of it. */
  update(dt: number, r: Readonly<Ride>, h: Handling, first: boolean, steady: number): void {
    if (!this.seen) {
      this.seen = true;
      [this.x, this.y, this.z, this.slowPitch] = [r.x, r.y, r.z, r.pitch];
    }
    if (dt <= 0) return;
    let [dx, dz] = [r.x - this.x, r.z - this.z];
    let dy = r.y - this.y;
    if (Math.hypot(dx, dz) > LEAP) dx = dz = dy = 0;
    [this.x, this.y, this.z] = [r.x, r.y, r.z];
    this.time = (this.time + dt) % 3600;
    const gone = Math.hypot(dx, dz);
    this.pace += (clamp(gone / dt / Math.max(0.1, r.topSpeed), 0, 1.8) - this.pace) * (1 - Math.exp(-4 * dt));

    this.follow(dx, dz, dt, r.lookYaw, h);

    // Bumps: the ground stops falling (or starts to rise) under the unit and presses it into its seat.
    const climb = this.climb + (dy / dt - this.climb) * (1 - Math.exp(-30 * dt));
    const push = clamp(climb - this.climb, -1, 1) * h.jolt * (h.bob > 0 ? 0.25 : 0.55);
    this.climb = climb;
    this.liftV -= push;
    this.pitchV -= push * 0.35;
    this.swing(dt);

    // Nods quicker than the lie of the land.
    this.slowPitch += (r.pitch - this.slowPitch) * (1 - Math.exp(-4 * dt));
    const nod = first ? clamp((r.pitch - this.slowPitch) * h.nod, -NOD_MAX, NOD_MAX) : 0;

    const shiver = (h.idle + (h.drone - h.idle) * this.pace) * 0.001 * (first ? 1 : 0.4);
    const w = this.time * h.hum * Math.PI * 2;
    this.walked = (this.walked + gone / h.step) % 1000;
    const stride = this.walked * Math.PI;
    const bob = h.bob * Math.min(1, this.pace * 1.6) * (first ? 1 : 0.35);

    const calm = 1 - steady * 0.75;
    this.pitch = (nod + this.pitchAt + Math.sin(w) * shiver + Math.sin(w * 0.37 + 1) * shiver * 0.6) * calm;
    this.yaw = (this.yawAt + Math.sin(w * 0.61 + 2) * shiver * 0.6 + Math.sin(stride) * bob * 0.35) * calm;
    this.roll = (this.rollAt + Math.sin(w * 0.83 + 4) * shiver * 0.8 + Math.sin(stride) * bob * 0.6) * calm;
    this.lift = (this.liftAt + (Math.abs(Math.cos(stride)) - 0.64) * bob) * calm;
    this.shove = this.shoveAt * calm;
    this.zoom *= Math.exp(-11 * dt);
    const brisk = Math.min(1, this.pace);
    const rush = (brisk * brisk * (3 - 2 * brisk) + (this.pace - brisk) * 0.6) * h.rush;
    this.fov = rush * (1 - steady) + this.zoom * calm;
  }

  private follow(dx: number, dz: number, dt: number, lookYaw: number, h: Handling): void {
    const keep = Math.exp(-dt / h.trail);
    const [c, s] = [Math.cos(lookYaw), Math.sin(lookYaw)];
    // To the side only a little, or the unit slides in front of the crosshair.
    const [ahead, side] = [dx * c + dz * s, (dz * c - dx * s) * TRAIL_SIDE];
    this.trailX = (this.trailX - ahead * c + side * s) * keep;
    this.trailZ = (this.trailZ - ahead * s - side * c) * keep;
    const far = Math.hypot(this.trailX, this.trailZ);
    if (far > TRAIL_MAX) {
      this.trailX *= TRAIL_MAX / far;
      this.trailZ *= TRAIL_MAX / far;
    }
  }

  private swing(dt: number): void {
    const n = Math.ceil(dt / LONGEST_STEP_S);
    const t = dt / n;
    const [k, c] = TURN_SPRING;
    const [m, d] = TRAVEL_SPRING;
    for (let i = 0; i < n; i++) {
      this.pitchV -= (this.pitchAt * k + this.pitchV * c) * t;
      this.yawV -= (this.yawAt * k + this.yawV * c) * t;
      this.rollV -= (this.rollAt * k + this.rollV * c) * t;
      this.liftV -= (this.liftAt * m + this.liftV * d) * t;
      this.shoveV -= (this.shoveAt * m + this.shoveV * d) * t;
      this.pitchAt = clamp(this.pitchAt + this.pitchV * t, -MOST.turn, MOST.turn);
      this.yawAt = clamp(this.yawAt + this.yawV * t, -MOST.turn, MOST.turn);
      this.rollAt = clamp(this.rollAt + this.rollV * t, -MOST.turn, MOST.turn);
      this.liftAt = clamp(this.liftAt + this.liftV * t, -MOST.travel, MOST.travel);
      this.shoveAt = clamp(this.shoveAt + this.shoveV * t, -MOST.travel, MOST.travel);
    }
  }
}
