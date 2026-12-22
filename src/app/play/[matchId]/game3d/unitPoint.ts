/** From a point on a unit's model (forward, up, right, in tiles) to the world, for the eye of its rider and the muzzles of its guns. */

import type { Vector3 } from 'three';
import type { UnitPose } from './contract';

/** `pivot`: the point turns by `turn` and nods by `nod` (radians) about it before it leans with the hull; null for what is fixed to the hull. */
export function pointOnUnit(at: Readonly<Vector3>, pivot: Readonly<Vector3> | null, turn: number, nod: number, p: Readonly<UnitPose>, out: Vector3): Vector3 {
  let { x, y, z } = at;
  if (pivot) {
    const [cn, sn, ct, st] = [Math.cos(nod), Math.sin(nod), Math.cos(turn), Math.sin(turn)];
    const [dx, dy, dz] = [x - pivot.x, y - pivot.y, z - pivot.z];
    const ahead = dx * cn - dy * sn;
    x = pivot.x + ahead * ct - dz * st;
    y = pivot.y + dx * sn + dy * cn;
    z = pivot.z + ahead * st + dz * ct;
  }
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(p.yaw), Math.sin(p.yaw), Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.roll), Math.sin(p.roll)];
  const [ux, uz] = [-cy * sp, -sy * sp];
  return out.set(
    p.x + cy * cp * x + (ux * cr - sy * sr) * y + (-sy * cr - ux * sr) * z,
    p.y + sp * x + cp * cr * y - cp * sr * z,
    p.z + sy * cp * x + (uz * cr + cy * sr) * y + (cy * cr - uz * sr) * z,
  );
}

/** Most a gunner in a hatch straightens up, in tiles. */
const STRETCH = 0.09;

/**
 * Whoever looks out of a hatch down along the roof before them stands up to see over it: how far, in tiles, for a look
 * in direction `dir` (unit length) from a hull that leans as `p` does.
 */
export function standUp(dir: Readonly<Vector3>, p: Readonly<UnitPose>): number {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(p.yaw), Math.sin(p.yaw), Math.cos(p.pitch), Math.sin(p.pitch), Math.cos(p.roll), Math.sin(p.roll)];
  const up = dir.x * (-cy * sp * cr - sy * sr) + dir.y * cp * cr + dir.z * (-sy * sp * cr + cy * sr);
  const down = Math.asin(Math.max(-1, Math.min(1, -up)));
  // The instruments stand 0.085 before the eye and 0.042 below it.
  return Math.max(0, Math.min(STRETCH, 0.085 * Math.tan(Math.min(down, 0.9) + 0.36) - 0.042));
}
