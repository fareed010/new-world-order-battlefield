/**
 * Fifty buildings that come into sight at once: their ground is levelled a step at a time, nearest to the camera first, and
 * comes out bit for bit as if it had all been done at once, with every piece of it built anew only once. On the way there
 * the ground that is asked for is always the ground that is drawn, and a building whose ground is ready stands on it for good.
 */

import assert from 'node:assert/strict';
import { DataArrayTexture, DataTexture, Texture, type Mesh } from 'three';
import { getMapDefinition } from '@/config/maps';
import { loadMapDefinition } from '@/engine/map';
import { climateOf } from '../climate';
import { reshade } from '../cover';
import { Ground, type Chunk } from '../ground';
import { Groundworks } from '../groundworks';
import { Heightfield, NODES_PER_TILE, PAD, type NodeArea } from '../heightfield';
import { syntheticRelief } from '../relief';
import { heightTexture, reheight, sharedUniforms } from '../shading';
import type { Site } from '../tileTexture';

const map = loadMapDefinition(getMapDefinition('world'));
const { width, height } = map;
const SITES: Site[] = map.spawns.slice(0, 5).flatMap((s) => Array.from({ length: 10 }, (_, k) => ({ x: Math.max(1, Math.min(width - 5, s.x - 7 + (k % 4) * 4)), z: Math.max(1, Math.min(height - 5, s.y - 6 + Math.floor(k / 4) * 4)), w: 3, d: 3 })));
const BLAST = { x: SITES[0].x + 5, z: SITES[0].z + 9 };

/** Everything that follows the height of the ground. */
function land() {
  const field = new Heightfield(map, syntheticRelief('world', map), 1);
  const [blank, layers] = [new Texture(), new DataArrayTexture(new Uint8Array(4), 1, 1, 1)];
  const slopes = new DataTexture(new Uint8Array(field.nx * field.nz * 4), field.nx, field.nz);
  reshade(field, { i0: 0, j0: 0, i1: field.nx - 1, j1: field.nz - 1 }, slopes);
  const heights = heightTexture(field);
  const shared = sharedUniforms(width, height, blank, heights, blank, true, blank, blank, blank, blank, 0);
  const make = () => new Ground(field, climateOf('world'), shared, { detail: { albedo: layers, relief: layers }, splat: blank, shape: slopes });
  const follow = (area: NodeArea) => {
    reshade(field, area, slopes);
    reheight(field, area, heights);
  };
  return { field, slopes, heights, make, follow };
}
const bytes = (a: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const same = (a: ArrayBufferView, b: ArrayBufferView) => bytes(a).equals(bytes(b));

const topsOf = (f: Heightfield) => (f as unknown as { tileTop: Float32Array }).tileTop;
const chunksOf = (g: Ground) => (g as unknown as { chunks: Chunk[] }).chunks;
const blocksOf = (g: Ground) => (g as unknown as { blocks: { mesh: Mesh }[] }).blocks;
const placesOf = (m: Mesh) => m.geometry.attributes.position.array as Float32Array;

// All at once, one building after the other.
const whole = land();
for (const s of SITES) {
  const area = whole.field.level(s.x, s.z, s.w, s.d);
  if (area) whole.follow(area);
}
/** With the buildings, before the bomb. */
const levelled = whole.field.heights.slice();
whole.follow(whole.field.crater(BLAST.x, BLAST.z, 2, 0.6));

// A step a frame, as on a machine that is far too slow.
const { field, slopes, heights, make, follow } = land();
const ground = make();
const chunks = chunksOf(ground);
/** Nodes along a chunk. */
const side = chunks[1].i0;
const order: Chunk[] = [];
const { reshape } = ground;
ground.reshape = (c) => {
  order.push(c);
  reshape.call(ground, c);
};
let told = 0;
const works = new Groundworks(field, ground, { piece: follow, done: (areas) => (told += areas.length) });
const eye = { x: map.spawns[2].x, z: map.spawns[2].y };

/** Buildings that may be drawn: each on ground that has its last height, and is drawn so. */
function standing(frame: number): number {
  const ready = SITES.filter((s) => !works.moving(s.x, s.z, s.w, s.d));
  for (const { x, z, w, d } of ready)
    for (let j = (z + PAD) * NODES_PER_TILE; j <= (z + d + PAD) * NODES_PER_TILE; j++)
      for (let i = (x + PAD) * NODES_PER_TILE; i <= (x + w + PAD) * NODES_PER_TILE; i++) {
        const node = j * field.nx + i;
        assert.equal(field.heights[node], levelled[node], `frame ${frame}: the building at ${x},${z} is drawn before its ground is level`);
        for (const c of chunks) {
          if (i < c.i0 || j < c.j0 || i > c.i0 + side || j > c.j0 + side) continue;
          const y = placesOf(c.mesh)[((j - c.j0) * (side + 1) + i - c.i0) * 3 + 1];
          assert.equal(y, Math.fround(field.groundUnder(node)), `frame ${frame}: the building at ${x},${z} floats or sinks`);
        }
      }
  return ready.length;
}

works.level(SITES);
let waited = 0;
for (let frame = 0; frame < 150; frame++) {
  works.begin();
  const before = order.length;
  works.work(eye, 0);
  assert(order.length - before <= 1, `frame ${frame}: ${order.length - before} pieces of the ground in one step`);
  if (standing(frame) < SITES.length) waited = frame + 1;
}
assert(told > 30 && order.length > 10, `${told} areas moved ${order.length} pieces of the ground: this proves nothing`);
assert.equal(new Set(order).size, order.length, `${order.length} times a piece of the ground was built, and there are ${new Set(order).size}`);
assert.equal(standing(-1), SITES.length, 'some buildings never get their ground');
const off = (c: Chunk) => Math.hypot(Math.max(0, Math.abs(eye.x - c.center.x) - 8), Math.max(0, Math.abs(eye.z - c.center.z) - 8));
assert.deepEqual(order.map(off), order.map(off).sort((a, b) => a - b), 'the ground near the camera is not the first');

// A bomb digs at once: its scorch marks are laid on the ground in the same frame. What waits is levelled before it, as it came first.
const late = land();
const lateWorks = new Groundworks(late.field, late.make(), { piece: late.follow, done() {} });
lateWorks.level(SITES);
for (const [w, l] of [[works, { field }], [lateWorks, late]] as const) {
  w.begin();
  w.dig((draft) => l.field.crater(BLAST.x, BLAST.z, 2, 0.6, draft));
  assert.equal(l.field.heightAt(BLAST.x, BLAST.z), whole.field.heightAt(BLAST.x, BLAST.z), 'the crater is not there in the frame of the blast');
  assert(w.moved.some((m) => m.x0 < BLAST.x && m.x1 > BLAST.x && m.z0 < BLAST.z && m.z1 > BLAST.z), 'nobody is told that the ground moved');
  w.work(eye, Infinity);
}

const goal = whole.make();
for (const [name, l, g] of [['a step a frame', { field, slopes, heights }, ground], ['with a bomb between', late, late.make()]] as const) {
  assert(same(l.field.heights, whole.field.heights), `${name}: other heights`);
  assert(same(topsOf(l.field), topsOf(whole.field)), `${name}: other tops for the eye's ray`);
  assert(same(l.slopes.image.data as Uint8Array, whole.slopes.image.data as Uint8Array), `${name}: other slopes`);
  assert(same(l.heights.image.data as Uint16Array, whole.heights.image.data as Uint16Array), `${name}: other heights for what grows`);
  chunksOf(g).forEach((c, k) => {
    const want = chunksOf(goal)[k];
    assert(same(placesOf(c.mesh), placesOf(want.mesh)), `${name}: chunk ${k} has another shape`);
    assert.deepEqual([c.error, c.steep, c.top], [want.error, want.steep, want.top], `${name}: chunk ${k} is judged otherwise`);
  });
  blocksOf(g).forEach((b, k) => assert(same(placesOf(b.mesh), placesOf(blocksOf(goal)[k].mesh)), `${name}: block ${k} throws another shadow`));
}
console.log(`groundworks: ok, ${SITES.length} buildings, ${told} areas, ${order.length} pieces of the ground each once; at one step a frame the last building waited ${waited} frames`);
