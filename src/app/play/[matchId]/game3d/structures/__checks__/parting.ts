/** A rider beside a building site: what is kept clear reaches from the eye to just short of the unit he rides, and nothing is once he gets off. */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import type { Frame, OwnedUnit } from '../../contract';
import { Parting } from '../sight';

const SIZE = { rifleman: { radius: 0.16, height: 0.42 }, tank: { radius: 0.55, height: 0.5 } } as const;
const parting = new Parting();
const camera = new PerspectiveCamera();
const unit = new Vector3();
let type: keyof typeof SIZE = 'rifleman';
const units = { pose: (_: number, out: object) => !!Object.assign(out, { x: unit.x, y: unit.y, z: unit.z }), sizeOf: ({ typeId }: OwnedUnit) => SIZE[typeId as keyof typeof SIZE] };
const view = { mode: 'third', followId: 1 as number | null };
const frame = { view, camera, sim: { getEntity: () => ({ typeId: type }) } } as unknown as Frame;

for (type of ['rifleman', 'tank'] as const) for (let a = 0; a < 12; a++) for (const away of [0.4, 1.1, 2.4]) {
  const size = SIZE[type];
  unit.set(40 + a, 1.5, 60 - a);
  camera.position.set(unit.x + Math.cos(a) * away, unit.y + 0.6, unit.z + Math.sin(a) * away);
  camera.lookAt(unit.x + 0.2, unit.y + 0.4, unit.z);
  camera.updateMatrixWorld();
  view.mode = 'third';
  parting.update(frame, units);
  const { end, room } = parting;
  const middle = unit.clone().setY(unit.y + size.height * 0.55);
  const world = new Vector3(end.x, end.y, end.z).applyMatrix4(camera.matrixWorld);
  assert(room.x > 0 && end.w > 0, `${type}: nothing is kept clear for its rider`);
  const span = camera.position.distanceTo(middle);
  assert(Math.abs(world.distanceTo(camera.position) + world.distanceTo(middle) - span) < 1e-4, `${type}: the clear line does not lead from the eye to the unit`);
  assert(world.distanceTo(middle) >= Math.min(span, size.radius) - 1e-4, `${type}: the scaffold beside and behind the unit goes too`);
  view.mode = 'first';
  parting.update(frame, units);
  assert(room.x > 0 && end.w === 0, `${type}: from its own eyes only what is right in front of them parts`);
}
view.mode = 'command';
parting.update(frame, units);
assert(parting.room.x === 0 && parting.end.w === 0, 'from above a building site is whole');
console.log('parting: ok');
