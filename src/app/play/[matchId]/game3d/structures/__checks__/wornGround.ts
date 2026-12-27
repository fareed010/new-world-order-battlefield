/** A building that fades out of sight: the worn ground round the bases follows its shade, and is not built anew for every frame of it. */

import assert from 'node:assert/strict';
import type { DataArrayTexture, Mesh } from 'three';
import type { Frame, ModuleContext } from '../../contract';
import { Earthworks } from '../earthworks';
import type { Yard } from '../life';

const [WIDTH, HEIGHT] = [32, 32];
/** Frames of a fade of a second and a half at 60 a second. */
const FRAMES = 90;
/** Rebuilding the ground of a grown base takes milliseconds: this many times in a fade, and nobody sees it step. */
const MOST = 20;
const LEAST = 8;
/** How far the ground's shade may be from its building's. */
const OFF = 0.04;

const ctx = { width: WIDTH, height: HEIGHT, env: { snow: 0, wet: 0 }, terrain: { heightAt: () => 1 } } as unknown as ModuleContext;
const frame = { state: { width: WIDTH, height: HEIGHT, structureGrid: new Int32Array(WIDTH * HEIGHT) } } as unknown as Frame;
const earth = new Earthworks(ctx, { value: null as unknown as DataArrayTexture });
const look = { dim: 0, seed: 0.5 };
const yard = { id: 1, type: 'power_plant', x: 16, y: 1, z: 16, w: 2, d: 2, look } as unknown as Yard;

const worn = () => (earth.object.children as Mesh[]).find((m) => (m.material as { transparent?: boolean }).transparent)!.geometry;
const show = () => {
  earth.begin();
  earth.keep(yard, frame);
  earth.end();
};
show();
let last = worn();
let built = 0;
for (let i = 1; i <= FRAMES; i++) {
  look.dim = 1 - Math.exp(-i / 18);
  show();
  if (worn() !== last) built++;
  last = worn();
  const shade = last.getAttribute('aKind').getW(0);
  assert(Math.abs(shade - look.dim) <= OFF, `frame ${i}: the ground is ${shade.toFixed(3)} dark, its building ${look.dim.toFixed(3)}`);
}
assert(built <= MOST, `the worn ground was built ${built} times in the ${FRAMES} frames of one fade`);
assert(built >= LEAST, `the worn ground follows a fade in ${built} steps: that is seen`);
earth.dispose();
console.log(`worn ground: ok (built ${built} times in a fade of ${FRAMES} frames)`);
