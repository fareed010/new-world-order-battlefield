/** The battle from above: units grow without a step and are life size on the ground, and trees duck for units and close again. Run by test:relay. */
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { SUBTILES_PER_TILE as S } from '@/engine';
import type { Frame } from '../contract';
import { drawnScale } from '../drawnScale';
import { Parting } from '../terrain/parting';

for (const foot of [true, false]) {
  for (let h = 0; h <= 2.5; h += 0.1) assert.equal(drawnScale(foot, h), 1, 'life size near the ground');
  let was = 1;
  for (let h = 2.5; h < 60; h += 0.05) {
    const now = drawnScale(foot, h);
    assert(now >= was && now - was < 0.02, `a step in size at ${h.toFixed(2)} tiles`);
    was = now;
  }
}
assert(drawnScale(true, 10) > drawnScale(false, 10) + 0.3, 'soldiers need it more than tanks');

const camera = new PerspectiveCamera();
camera.position.set(30, 10, 30);
const frame = { units: [{ x: 20.5 * S, y: 20.5 * S, layer: 'ground', transportId: null }], overlay: { cursor: null }, view: { mode: 'command', focusX: 20, focusZ: 20 }, camera, dt: 0.1, reducedMotion: false };
const woods = new Parting(64, 64);
const run = (seconds: number) => {
  for (let t = 0; t < seconds; t += frame.dt) woods.update(frame as unknown as Frame);
};
run(0.15);
const half = woods.at(20.5, 20.5);
assert(half > 0 && half < 1, 'trees must not drop at once');
run(1);
assert.equal(woods.at(20.5, 20.5), 1);
assert.equal(woods.at(26.5, 20.5), 0, 'only round the unit');
assert(woods.at(21.5, 21.5) === 1, 'also between the unit and the eye');
frame.view.mode = 'third';
run(2);
assert.equal(woods.at(20.5, 20.5), 0, 'whole woods from the ground');
frame.view.mode = 'command';
frame.units = [];
(frame.overlay as { cursor: unknown }).cursor = { x: 40.5, y: 40.5 };
run(1);
assert.equal(woods.at(40.5, 40.5), 1, 'and under the pointer');
woods.dispose();

console.log('fromAbove: units grow evenly with height and are life size on the ground; trees duck round units in sight and stand up again');
