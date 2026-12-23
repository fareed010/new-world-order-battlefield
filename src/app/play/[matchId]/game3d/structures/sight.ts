/** Smoke of buildings stands aside where a unit is behind it: the player must be able to see what he fights with. */

import { Vector2, Vector3, Vector4 } from 'three';
import type { Frame, UnitPose } from '../contract';

/** Units looked after at once. */
const MOST_UNITS = 96;
/** What is left of a column straight in front of a unit. */
export const PARTED = 0.22;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Shortest distance between the line from (ax, ay, az) to (bx, by, bz) and the one from (cx, cy, cz) to (dx, dy, dz). */
export function gap(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): number {
  const [ux, uy, uz] = [bx - ax, by - ay, bz - az];
  const [vx, vy, vz] = [dx - cx, dy - cy, dz - cz];
  const [wx, wy, wz] = [ax - cx, ay - cy, az - cz];
  const a = Math.max(1e-6, ux * ux + uy * uy + uz * uz);
  const e = Math.max(1e-6, vx * vx + vy * vy + vz * vz);
  const b = ux * vx + uy * vy + uz * vz;
  const c = ux * wx + uy * wy + uz * wz;
  const f = vx * wx + vy * wy + vz * wz;
  const denom = a * e - b * b;
  let s = denom > 1e-6 ? clamp01((b * f - c * e) / denom) : 0;
  const t = clamp01((b * s + f) / e);
  s = clamp01((b * t - c) / a);
  return Math.hypot(wx + ux * s - vx * t, wy + uy * s - vy * t, wz + uz * s - vz * t);
}

/** Room kept clear round a rider's eye, and round his line of sight at the eye and at the end of it, in tiles. */
const CLEAR = { eye: 0.3, from: 0.14, to: 0.26 } as const;

interface UnitQueries {
  pose(id: number, out: UnitPose): boolean;
  sizeOf(typeId: string): { readonly radius: number; readonly height: number } | undefined;
}

/**
 * Scaffolds, cranes and crew stand aside near the eye of somebody riding a unit, and between it and the unit. In view
 * space, as the surface shader measures (material.ts): `end` is where the line of sight ends, w the room there;
 * `room` is what is kept clear round the eye and at the start of the line. All 0 when nobody rides.
 */
export class Parting {
  readonly end = new Vector4();
  readonly room = new Vector2();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly at = new Vector3();

  update({ view, camera, sim }: Frame, units: UnitQueries | undefined): void {
    this.end.set(0, 0, 0, 0);
    this.room.set(0, 0);
    if ((view.mode !== 'third' && view.mode !== 'first') || view.followId === null) return;
    this.room.set(CLEAR.eye, 0);
    const typeId = sim.getEntity(view.followId)?.typeId;
    const size = typeId === undefined ? undefined : units?.sizeOf(typeId);
    if (view.mode === 'first' || !size || !units!.pose(view.followId, this.pose)) return;
    const { x, y, z } = this.pose;
    this.at.set(x, y + size.height * 0.55, z).applyMatrix4(camera.matrixWorldInverse);
    // It ends short of the unit: what stands beside or behind it stays.
    const far = this.at.length();
    const reach = Math.max(0, far - size.radius);
    this.at.multiplyScalar(reach / Math.max(far, 1e-6));
    this.end.set(this.at.x, this.at.y, this.at.z, Math.max(CLEAR.to, size.radius * 0.8));
    this.room.y = CLEAR.from;
  }
}

export class Sight {
  private readonly at = new Float32Array(MOST_UNITS * 3);
  private n = 0;
  private x = 0;
  private y = 0;
  private z = 0;

  begin(eye: { readonly x: number; readonly y: number; readonly z: number }): void {
    this.n = 0;
    this.x = eye.x;
    this.y = eye.y;
    this.z = eye.z;
  }

  watch(x: number, y: number, z: number): void {
    if (this.n === MOST_UNITS) return;
    const i = this.n++ * 3;
    this.at[i] = x;
    this.at[i + 1] = y;
    this.at[i + 2] = z;
  }

  /** How much of a column from (x, y, z) to (tx, ty, tz), `r` wide to each side, may be drawn: 1 with nobody behind it. */
  through(x: number, y: number, z: number, tx: number, ty: number, tz: number, r: number): number {
    let near = Infinity;
    for (let i = 0; i < this.n * 3; i += 3) near = Math.min(near, gap(this.x, this.y, this.z, this.at[i], this.at[i + 1], this.at[i + 2], x, y, z, tx, ty, tz));
    // By distance and not by yes or no: it opens and closes as smoothly as things move.
    const t = clamp01((near - r) / (r + 0.3));
    return PARTED + (1 - PARTED) * t * t * (3 - 2 * t);
  }
}
