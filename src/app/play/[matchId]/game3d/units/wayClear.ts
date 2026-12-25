/**
 * Over the shoulder of a unit the player must see that unit: a friend's machine or a wreck that stands between it and the
 * camera, or fills the camera's near space, fades out of the picture. Its shadow, ring and marks stay.
 */

import { Vector3 } from 'three';
import type { UnitPose } from '../contract';
import type { Body } from './room';

/** Room round a hull that counts as part of it, in tiles, and how much more once it is out of the picture, so that none flickers. */
const ROOM = 0.03;
const KEEPS = 0.06;
/** Nothing stands nearer to the camera than this. */
const NEAR = 0.24;
/** Seconds to fade out, and back in. */
const FADE_S = { out: 0.16, in: 0.4 } as const;
/** What of the ridden unit is looked for, as shares of its half length, half width and height: more than one hidden, and the way is not clear. */
const LOOKED_FOR = [[0, 0, 0.9], [0.7, 0, 0.6], [-0.7, 0, 0.6], [0, 0.8, 0.6], [0, -0.8, 0.6]] as const;
const HIDDEN = 2;

export class WayClear {
  private on = false;
  private readonly eye = new Vector3();
  /** How far the unit is from the eye. */
  private reach = 0;
  private from = 0;
  private to = 1;
  private readonly points = LOOKED_FOR.map(() => new Vector3());

  /** Nobody is looked after: everything fades back in. */
  rest(): void {
    this.on = false;
  }

  /** Look after the unit at `pose`, `height` tall. */
  watch(eye: Readonly<Vector3>, pose: Readonly<UnitPose>, body: Body, height: number): void {
    this.on = true;
    this.eye.copy(eye);
    this.reach = Math.hypot(eye.x - pose.x, eye.z - pose.z) + NEAR;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    LOOKED_FOR.forEach(([along, across, up], i) => {
      const [l, w] = [body.ahead + along * body.long, across * body.wide];
      this.points[i].set(pose.x + c * l - s * w, pose.y + up * height, pose.z + s * l + c * w);
    });
  }

  /** How much of a hull is in the picture `dt` later: 1 = all, 0 = none. */
  fade(shown: number, pose: Readonly<UnitPose>, body: Body, height: number, dt: number): number {
    const away = this.on && this.blocks(pose, body, height, ROOM + (shown < 1 ? KEEPS : 0));
    return away ? Math.max(0, shown - dt / FADE_S.out) : Math.min(1, shown + dt / FADE_S.in);
  }

  private blocks(pose: Readonly<UnitPose>, body: Body, height: number, room: number): boolean {
    const { eye } = this;
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const [dx, dz] = [eye.x - pose.x, eye.z - pose.z];
    const [ex, ey, ez] = [dx * c + dz * s - body.ahead, eye.y - pose.y, dz * c - dx * s];
    const [long, wide] = [body.long + room, body.wide + room];
    // Most of an army stands beyond the unit.
    if (Math.hypot(ex, ez) > this.reach + long + wide) return false;
    const near = Math.hypot(Math.max(0, Math.abs(ex) - long), Math.max(0, ey - height, -ey), Math.max(0, Math.abs(ez) - wide));
    if (near < NEAR + room) return true;
    let hidden = 0;
    for (const p of this.points) {
      const [px, pz] = [p.x - eye.x, p.z - eye.z];
      this.from = 0;
      this.to = 1;
      this.cut(ex, px * c + pz * s, -long, long);
      this.cut(ey, p.y - eye.y, -room, height + room);
      this.cut(ez, pz * c - px * s, -wide, wide);
      if (this.from <= this.to && ++hidden >= HIDDEN) return true;
    }
    return false;
  }

  /** Keeps of the line from the eye (its part `from` to `to`) what lies between two sides of the hull, along one axis. */
  private cut(at: number, v: number, lo: number, hi: number): void {
    if (Math.abs(v) < 1e-6) {
      if (at < lo || at > hi) this.to = -1;
      return;
    }
    const a = (lo - at) / v;
    const b = (hi - at) / v;
    this.from = Math.max(this.from, Math.min(a, b));
    this.to = Math.min(this.to, Math.max(a, b));
  }
}
