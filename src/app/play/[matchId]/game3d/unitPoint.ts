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
