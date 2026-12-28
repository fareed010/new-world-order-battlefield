/**
 * A building that fades out of sight: the worn ground round the bases follows its shade, and is not built anew for every frame of
 * it. And whatever changes in a base, only the worn ground round it is built anew, and is then as if all of it had been.
 */

import assert from 'node:assert/strict';
import type { DataArrayTexture, Mesh } from 'three';
import type { Frame, GroundArea, ModuleContext } from '../../contract';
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

const ctx = { width: WIDTH, height: HEIGHT, env: { snow: 0, wet: 0 }, terrain: { heightAt: () => 1, moved: [] } } as unknown as ModuleContext;
const frame = { state: { width: WIDTH, height: HEIGHT, structureGrid: new Int32Array(WIDTH * HEIGHT) } } as unknown as Frame;
const earth = new Earthworks(ctx, { value: null as unknown as DataArrayTexture });
const look = { dim: 0, seed: 0.5 };
const yard = { id: 1, type: 'power_plant', x: 16, y: 1, z: 16, w: 2, d: 2, look } as unknown as Yard;

const worn = () => (earth.object.children as Mesh[]).find((m) => m.visible && (m.material as { transparent?: boolean }).transparent)!.geometry;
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

// A dense base on a slope.
const moved: GroundArea[] = [];
let sunk = 0;
const heightAt = (x: number, z: number) => 1 + 0.03 * x + 0.1 * Math.sin(z) - (x > 20 && z > 20 ? sunk : 0);
const land = { ...ctx, width: 64, height: 64, terrain: { heightAt, moved } } as unknown as ModuleContext;
const base = Array.from({ length: 30 }, (_, k) => ({ id: k + 1, type: 'power_plant', x: 6 + (k % 6) * 3, y: 3, z: 6 + Math.floor(k / 6) * 3, w: 2, d: 2, look: { dim: 0, seed: 0.5 } }));
const field = { state: { width: 64, height: 64, structureGrid: new Int32Array(64 * 64) } } as unknown as Frame;
const pass = (works: Earthworks) => {
  works.begin();
  for (const b of base) works.keep(b as unknown as Yard, field);
  works.end();
};
const wornOf = (works: Earthworks) => (works.object.children as Mesh[]).filter((m) => m.visible && (m.material as { transparent?: boolean }).transparent);
/** Its triangles, each with all that its corners carry. */
const faces = (works: Earthworks) =>
  wornOf(works)
    .flatMap(({ geometry: { index, attributes } }) => Array.from({ length: index!.count / 3 }, (_, t) => [0, 1, 2].map((k) => (['position', 'normal', 'aKind'] as const).map((name) => [0, 1, 2, 3].slice(0, attributes[name].itemSize).map((c) => attributes[name].array[index!.getX(t * 3 + k) * attributes[name].itemSize + c])).join()).join(' ')))
    .sort();

const works = new Earthworks(land, { value: null as unknown as DataArrayTexture });
pass(works);
const CHANGES: Readonly<Record<string, () => void>> = {
  'one more building': () => base.push({ ...base[0], id: 99, x: 24, z: 9 }),
  'a building gone': () => base.splice(14, 1),
  'a building out of sight': () => (base[3].look.dim = 0.5),
  'a crater beside the base': () => {
    sunk = 0.3;
    moved.push({ x0: 20, z0: 20, x1: 26, z1: 26 });
  },
};
for (const [what, change] of Object.entries(CHANGES)) {
  const before = new Set(wornOf(works).map((m) => m.geometry));
  change();
  pass(works);
  moved.length = 0;
  const fresh = new Earthworks(land, { value: null as unknown as DataArrayTexture });
  pass(fresh);
  assert.deepEqual(faces(works), faces(fresh), `${what}: the worn ground is not what it would be if all of it were built`);
  const anew = wornOf(works).filter((m) => !before.has(m.geometry)).length;
  assert(anew > 0 && anew <= 4, `${what}: ${anew} of ${wornOf(works).length} squares of worn ground were built anew`);
  fresh.dispose();
}
works.dispose();
console.log(`worn ground: ok (built ${built} times in a fade of ${FRAMES} frames)`);
