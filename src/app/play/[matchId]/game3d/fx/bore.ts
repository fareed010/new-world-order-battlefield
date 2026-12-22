/** Where a gun's bore ends, which way it points, and the paths rounds take out of it. */

import { Vector3 } from 'three';
import { pointOnUnit } from '../unitPoint';
import type { UnitAnchors, UnitPose } from '../contract';

const ahead = new Vector3();
const axis = new Vector3();

/** The mouth of barrel `n` of a unit standing as `p`, into `at`, and the way it points (unit length), into `bore`. */
export function boreOf(a: UnitAnchors, n: number, p: Readonly<UnitPose>, at: Vector3, bore: Vector3): void {
  const mouth = a.muzzles[n % a.muzzles.length];
  // A barrel ends before the axis its turret turns about; what does not hangs on the hull, as pods under wings do.
  const pivot = a.eyeOn === 'head' ? a.turretPivot : a.hasTurret && mouth.x > a.turretPivot.x ? axis.set(a.turretPivot.x, mouth.y, a.turretPivot.z) : null;
  pointOnUnit(mouth, pivot, p.turretYaw, p.barrelPitch, p, at);
  pointOnUnit(ahead.copy(mouth).setX(mouth.x + 1), pivot, p.turretYaw, p.barrelPitch, p, bore);
  bore.sub(at).normalize();
}

/** A gun still on its way round when its shot leaves: the flash goes with the shot. */
const ASTRAY = 0.8;

/** Point `bore` along the flight unless it lies near it seen from above; how high it is raised stays its own. */
export function trueUp(bore: Vector3, dx: number, dy: number, dz: number): void {
  const flat = Math.hypot(bore.x, bore.z);
  const flight = Math.hypot(dx, dz);
  if (flat > 1e-3 && flight > 1e-3 && (bore.x * dx + bore.z * dz) / (flat * flight) >= ASTRAY) return;
  bore.set(dx, dy, dz);
}

/** Height over the straight line a shell reaches half way, when it leaves along `bore` and falls on what is `flat` away and `rise` higher. */
export function lobOf(bore: Readonly<Vector3>, flat: number, rise: number): number {
  const slope = Math.max(0, bore.y) / Math.max(0.2, Math.hypot(bore.x, bore.z));
  return Math.max(flat * 0.06, Math.min(flat * 0.75, (flat * slope - rise) / 4));
}

/** Least climb of a missile out of a launcher behind a wall. */
const OVER_WALL = 0.3;

/** The bore of a building's launcher, which is laid on its target and raised above it. */
export function launcherBore(dx: number, dy: number, dz: number, bore: Vector3): void {
  bore.set(dx, Math.max(OVER_WALL * Math.hypot(dx, dz), dy + 0.2), dz).normalize();
}

/** How far a missile flies on along its bore before it bends towards its target. */
export function leadOf(reach: number): number {
  return Math.min(reach * 0.6, Math.max(0.9, reach * 0.4));
}

/** A path from `a` to `b` that starts towards `lead`. */
export function bendAt(a: Readonly<Vector3>, lead: Readonly<Vector3>, b: Readonly<Vector3>, t: number, out: Vector3): Vector3 {
  const [k, l, m] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  return out.set(a.x * k + lead.x * l + b.x * m, a.y * k + lead.y * l + b.y * m, a.z * k + lead.z * l + b.z * m);
}
