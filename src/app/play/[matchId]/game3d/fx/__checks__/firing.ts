/** Shots leave the gun that fired them, run by atmosphere.ts: the flash sits on the raised barrel, and a launcher's missile clears its own wall. */

import assert from 'node:assert/strict';
import { InstancedMesh, Matrix4, Vector3 } from 'three';
import { bendAt, boreOf, launcherBore, leadOf, lobOf, trueUp } from '../bore';
import { Bodies, HUNG } from '../bodies';
import { lookOf } from '../rounds';
import type { UnitAnchors, UnitPose } from '../../contract';
import { Kit } from '../../structures/kit';
import { missileEmplacement } from '../../structures/modelsField';
import { MODELS, modelFor, modelOf, shapesOf } from '../../units/models';
import { pointOnUnit } from '../../unitPoint';

/** Farthest a flash may sit from the mouth of its barrel, in tiles: a big gun's flash is 0.75 long. */
const OFF = 0.13;

const at = new Vector3();
const bore = new Vector3();
const truth = new Vector3();
const level = new Vector3();
let worst = 0;
let worstLevel = 0;
for (const id of Object.keys(MODELS).flatMap(shapesOf)) {
  const m = modelOf(id);
  if (!m.muzzles.length || m.eyeOn === 'head') continue;
  const v = (p: readonly [number, number, number]) => new Vector3(...p).multiplyScalar(m.scale);
  const a = { muzzles: m.muzzles.map(v), hasTurret: m.turret !== null, eyeOn: 'turret', turretPivot: v(m.turret ?? [0, m.trunnion[1], 0]) } as unknown as UnitAnchors;
  const hung = m.turret === null || m.muzzles[0][0] < m.turret[0];
  // As far as it is ever raised in a battle on the ground.
  const up = ((m.lob || Math.min(20, m.elevation[1])) * Math.PI) / 180;
  const pose: UnitPose = { x: 10, y: 1, z: 20, yaw: 0.7, pitch: 0.1, roll: -0.05, turretYaw: 0.9, barrelPitch: up };
  boreOf(a, 0, pose, at, bore);
  // As units/shader.ts turns the barrel: about the trunnion, then with the turret.
  const p = a.muzzles[0].clone();
  const pin = v(m.trunnion);
  if (!hung) p.set(pin.x + (p.x - pin.x) * Math.cos(up) - (p.y - pin.y) * Math.sin(up), pin.y + (p.x - pin.x) * Math.sin(up) + (p.y - pin.y) * Math.cos(up), p.z);
  pointOnUnit(p, hung ? null : a.turretPivot, pose.turretYaw, 0, pose, truth);
  const off = at.distanceTo(truth);
  assert(off < OFF, `${id}: the flash is ${off.toFixed(2)} tiles off the barrel`);
  assert(Math.abs(bore.length() - 1) < 1e-6);
  worst = Math.max(worst, off);
  if (!hung) worstLevel = Math.max(worstLevel, pointOnUnit(a.muzzles[0], a.turretPivot, pose.turretYaw, 0, pose, level).distanceTo(truth));
}
assert(worstLevel > 0.4, 'the check no longer notices a flash that ignores how high the barrel is raised');

{
  const k = new Kit();
  missileEmplacement(k);
  const gun = k.parts[k.gunPart].pivot;
  /** Of the wall over the pad (missileEmplacement), as the gun's axis is 0.44 over it. */
  const top = 0.315;
  const [lead, path] = [new Vector3(), new Vector3()];
  /** Least room between a missile's fins and the top of the wall. */
  const room = (straight: boolean): number => {
    let least = Infinity;
    for (const m of k.muzzles)
      for (const reach of [1.6, 2.5, 4, 8]) {
        for (const lift of [-0.18, 0, 0.3]) {
          const pitch = lift + 0.2;
          const [dx, dy] = [m.x - gun.x, m.y - gun.y];
          const from = new Vector3(gun.x + dx * Math.cos(pitch) - dy * Math.sin(pitch), gun.y + dx * Math.sin(pitch) + dy * Math.cos(pitch), m.z);
          const to = new Vector3(reach, gun.y + Math.tan(lift) * reach, 0);
          const far = from.distanceTo(to);
          const way = to.clone().sub(from).divideScalar(far);
          launcherBore(way.x, way.y, way.z, bore);
          lead.copy(from).addScaledVector(straight ? way : bore, leadOf(far));
          for (let t = 0; t <= 1; t += 0.01) {
            bendAt(from, lead, to, t, path);
            const r = Math.hypot(path.x, path.z);
            if (r > 0.66 && r < 0.9) least = Math.min(least, path.y - (gun.y - 0.44 + top) - 0.05);
          }
        }
      }
    return least;
  };
  assert(room(false) > 0, `a missile clips its own wall by ${(-room(false)).toFixed(3)} tiles`);
  assert(room(true) < 0, 'the check no longer notices a missile flying through its own wall');
}

{
  // A shell leaves along the barrel: the start of its path is as steep as the bore.
  const up = 0.7;
  const arc = lobOf(new Vector3(Math.cos(up), Math.sin(up), 0), 9, -0.3);
  assert(Math.abs((-0.3 + 4 * arc) / 9 - Math.tan(up)) < 1e-6);
  trueUp(bore.set(-1, 0.2, 0), 1, 0, 0);
  assert.deepEqual(bore.toArray(), [1, 0, 0], 'a gun that has not come round yet does not flash backwards');
}

assert.equal(new Set([lookOf('small_arms', 15, 1), lookOf('small_arms', 20, 1), lookOf('small_arms', 70, 1), lookOf('cannon', 30, 1), lookOf('cannon', 70, 1), lookOf('cannon', 95, 1)]).size, 6, 'each gun has a look of its own');
assert.equal(lookOf('he_shell', 85, 2).kind, 'salvo');
assert.equal(lookOf('he_shell', 90, 1).kind, 'shell');

console.log(`firing check passed (flash at most ${worst.toFixed(2)} tiles off the barrel, ${worstLevel.toFixed(2)} if it ignored how high that is raised)`);

// Near the ground a helicopter's missile in flight is the one that hung under its wing; from above it is as large as reads from there.
{
  const HANGING = 1.6 * modelFor('attack_helicopter', 'usa')!.scale;
  const look = lookOf('ap_rocket', 35, 1);
  assert.ok(look.kind === 'missile');
  const long = (above: number): number => {
    const bodies = new Bodies(() => 0);
    bodies.launch('missile', 0, 1, look.size, 0, 1, 0, 5, 1, 0).lifeSize = true;
    bodies.update(0.5, 0.02, () => {}, above);
    const mesh = bodies.object.children.find((m) => (m as InstancedMesh).count > 0) as InstancedMesh;
    mesh.geometry.computeBoundingBox();
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    const { max, min } = mesh.geometry.boundingBox!;
    const length = (max.x - min.x) * new Vector3().setFromMatrixScale(m).x;
    bodies.dispose();
    return length;
  };
  assert.ok(Math.abs(long(0) / HANGING - 1) < 0.15, `a missile in flight is ${(long(0) / HANGING).toFixed(2)} times as long as under the wing`);
  assert.ok(long(1) > long(0) / HUNG.long * 0.99, 'from above a missile must stay as large as it was');
}
