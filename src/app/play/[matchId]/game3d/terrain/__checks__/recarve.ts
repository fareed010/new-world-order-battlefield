/**
 * Rock whose ground has moved is carved again away from the page, from a piece of the ground: the same rock as from the whole of it,
 * noted at the same height. And only a building the player knows of moves the ground: a hidden base is not given away by it.
 */

import assert from 'node:assert/strict';
import { DataArrayTexture, Texture } from 'three';
import { loadMapDefinition } from '@/engine/map';
import { getMapDefinition } from '@/config/maps';
import type { Frame, MapState } from '../../contract';
import { climateOf } from '../climate';
import { Crags } from '../crags';
import { Heightfield, type NodeArea } from '../heightfield';
import { syntheticRelief } from '../relief';
import { carve, carveBlocks, cut, grainOf, note, type CarveJob, type Rock } from '../rock';
import { sharedUniforms } from '../shading';
import { TileTexture } from '../tileTexture';

const SEED = 1;
/** Ranges of rock, and little of it: the coarsest grain and the finest. */
const MAPS = ['gulf', 'gbr'] as const;
/** Pieces of rock looked at on each map. */
const PIECES = 4;

const fieldOf = (id: (typeof MAPS)[number]) => {
  const map = loadMapDefinition(getMapDefinition(id));
  return new Heightfield(map, syntheticRelief(id, map), SEED);
};
const acrossOf = (field: Heightfield) => Math.ceil(field.grid.width / grainOf(field).chunk);

/** The first pieces of rock on the map, in the places carveAll() gives them. */
function rockOf(field: Heightfield): (Rock | null)[] {
  const across = acrossOf(field);
  const out: (Rock | null)[] = [];
  while (out.filter(Boolean).length < PIECES) out.push(carve(field, out.length % across, Math.floor(out.length / across), SEED, grainOf(field)));
  return out;
}

/** A building in every piece of rock, where levelling moves it. */
function build(field: Heightfield, rock: readonly (Rock | null)[]): NodeArea[] {
  const { width, height } = field.grid;
  return rock.flatMap((r) => {
    if (!r) return [];
    const area = field.level(Math.min(width - 4, Math.floor(r.position[0])), Math.min(height - 4, Math.floor(r.position[2])), 3, 3);
    return area ? [area] : [];
  });
}

/** assert.deepEqual takes minutes over arrays this long. */
const same = (a: ArrayBufferView, b: ArrayBufferView) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
const sameRock = (a: Rock | null, b: Rock | null) => (a && b ? a.shown === b.shown && (['position', 'normal', 'look', 'index'] as const).every((k) => same(a[k], b[k])) : a === b);

for (const id of MAPS) {
  const field = fieldOf(id);
  const [grain, across] = [grainOf(field), acrossOf(field)];
  const before = rockOf(field);
  assert(build(field, before).length > 0, `${id}: no building moves the ground: this proves nothing`);
  const keys = before.flatMap((r, key) => (r ? [key] : []));
  const job: CarveJob = { seed: SEED, grain, blocks: keys.map((key) => ({ cx: key % across, cz: Math.floor(key / across), land: cut(field, key % across, Math.floor(key / across), grain) })) };
  // As it crosses to the worker.
  const carved = carveBlocks(structuredClone(job));
  const twin = Object.setPrototypeOf({ ...field, rockLow: field.rockLow.slice(), rockHigh: field.rockHigh.slice() }, Heightfield.prototype) as Heightfield;
  job.blocks.forEach((b, i) => {
    note(twin, b, grain, carved[i]);
    const whole = carve(field, b.cx, b.cz, SEED, grain);
    assert(sameRock(carved[i].rock, whole), `${id}: block ${b.cx},${b.cz} comes out differently from a piece of the ground`);
    assert(!sameRock(whole, before[keys[i]]), `${id}: the building left the rock of block ${b.cx},${b.cz} as it was: this proves nothing`);
  });
  assert(same(twin.rockLow, field.rockLow) && same(twin.rockHigh, field.rockHigh), `${id}: the rock is noted at another height`);
  const bytes = Math.max(...job.blocks.map(({ land }) => land.heights.byteLength * 6));
  assert(bytes < 2_000_000, `${id}: ${bytes} bytes are copied for one block`);
  console.log(`${id}: ${keys.length} pieces of rock the same, ${Math.round(bytes / 1000)} KB each`);
}

/** Stands in for the browser's: answers when told to. */
class Idle {
  static readonly all: Idle[] = [];
  onmessage: ((e: { data: unknown }) => void) | null = null;
  job: CarveJob | null = null;
  constructor() {
    Idle.all.push(this);
  }
  postMessage(job: CarveJob): void {
    this.job = job;
  }
  terminate(): void {}
  answer(): void {
    this.onmessage?.({ data: { result: carveBlocks(this.job!) } });
  }
}

async function onThePage(): Promise<void> {
  Object.assign(globalThis, { Worker: Idle });
  const field = fieldOf('gulf');
  const rock = rockOf(field);
  const [blank, layers] = [new Texture(), new DataArrayTexture(new Uint8Array(4), 1, 1, 1)];
  const { width, height } = field.grid;
  const shared = sharedUniforms(width, height, blank, blank, blank, true, blank, blank, blank, blank, 0);
  const crags = new Crags(field, climateOf('gulf'), shared, { detail: { albedo: layers, relief: layers }, splat: blank }, rock, SEED);
  const shapes = () => crags.object.children.map((m) => (m as unknown as { geometry: object }).geometry);
  const before = shapes();
  crags.settle(build(field, rock));
  for (let frame = 0; frame < 5; frame++) {
    crags.update();
    await new Promise((r) => setTimeout(r, 16));
  }
  assert.deepEqual(shapes().map((g, i) => g === before[i]), before.map(() => true), 'a piece of rock was carved in a frame: that holds up the picture for a tenth of a second or more');
  assert.equal(Idle.all.length, 1, `${Idle.all.length} workers for one change of the ground`);
  const due = Idle.all[0].job!.blocks.length;
  assert(due > 1, 'the buildings touch only one piece of rock: this proves nothing');
  Idle.all[0].answer();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(shapes().filter((g, i) => g !== before[i]).length, due, 'the rock keeps the shape it had before the ground moved');
  crags.dispose();
  console.log(`crags: ${due} pieces carved again away from the page`);
}

function hiddenBase(): void {
  const { width, height, tiles } = loadMapDefinition(getMapDefinition('gulf'));
  const at = (x: number, y: number) => ({ id: x, kind: 'structure', x: x << 8, y: y << 8, tileW: 3, tileH: 3 });
  const [own, seen, hidden] = [at(10, 12), at(40, 20), at(70, 30)];
  const state = { width, height, tiles, ore: new Uint16Array(width * height), tick: 1, entities: [own, seen, hidden] } as unknown as MapState;
  const ground = new TileTexture(state, tiles);
  ground.update({ state, vis: new Uint8Array(width * height), theatre: null, structures: [own], remembered: [seen], dt: 0 } as unknown as Frame);
  assert.deepEqual(ground.takeSites().map((s) => [s.x, s.z]), [[10, 12], [40, 20]], 'the ground is levelled for a base the player has not seen');
}

hiddenBase();
void onThePage().then(() => {
  console.log('recarve: ok');
  // The pauses of offthread.ts keep a line open.
  process.exit(0);
});
