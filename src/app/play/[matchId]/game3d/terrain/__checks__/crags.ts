/** The rock carved for every map: clear of every drivable route, all of it joined to the ground, and nothing that lies on it floats. */

import assert from 'node:assert/strict';
import { Terrain as Tile } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { EARTH_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import { Heightfield, NODES_PER_TILE, PAD } from '../heightfield';
import { randomFrom } from '../noise';
import { syntheticRelief } from '../relief';
import { carveAll, crestAt, grainOf, surfaceAt, type Rock } from '../rock';

/** Half the width of the lane a unit drives in between two tile centres. */
const LANE = 0.15;
/** A stone may lie this much above the rock drawn under them. */
const FLOAT = 0.08;

/** Every piece of the skin runs down into the ground, or out of its block into the next. */
function adrift(id: string, field: Heightfield, { position: p, index }: Rock): void {
  const parent = Int32Array.from({ length: p.length / 3 }, (_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < index.length; i += 3) for (const k of [1, 2]) parent[root(index[i])] = root(index[i + k]);
  const held = new Set<number>();
  const { chunk } = grainOf(field);
  const seam = (v: number) => Math.abs(v - Math.round(v / chunk) * chunk) < 0.13;
  for (let i = 0; i < parent.length; i++) if (p[i * 3 + 1] < groundAt(field, p[i * 3], p[i * 3 + 2]) + 0.02 || seam(p[i * 3]) || seam(p[i * 3 + 2])) held.add(root(i));
  for (let i = 0; i < parent.length; i++) assert(held.has(root(i)), `${id}: rock hangs in the air at ${[...p.subarray(i * 3, i * 3 + 3)].map((v) => v.toFixed(2))}`);
}

/** The highest node of the ground mesh round a point. */
function groundAt(field: Heightfield, x: number, z: number): number {
  const node = Math.floor((z + PAD) * NODES_PER_TILE) * field.nx + Math.floor((x + PAD) * NODES_PER_TILE);
  return Math.max(...[0, 1, field.nx, field.nx + 1].map((d) => field.groundUnder(node + d)));
}

for (const id of EARTH_MAP_IDS) {
  const map = loadMapDefinition(getMapDefinition(id));
  const { width, height, tiles } = map;
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const barred = (x: number, z: number) => x < 0 || z < 0 || x >= width || z >= height || [Tile.Rock, Tile.Water, Tile.River].some((t) => t === tiles[z * width + x]);
  const t0 = performance.now();
  const rock = carveAll(field, 1);
  const ms = performance.now() - t0;
  let triangles = 0;
  let highest = 0;
  /** Triangles over every cell between four nodes, as nine coordinates each. */
  const skin = new Map<number, number[][]>();
  const cell = (x: number, z: number) => Math.floor(z * NODES_PER_TILE) * 4096 + Math.floor(x * NODES_PER_TILE);
  for (const b of rock) {
    if (!b) continue;
    const p = b.position;
    triangles += b.shown / 3;
    adrift(id, field, b);
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = [p[i], p[i + 1], p[i + 2]];
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      highest = Math.max(highest, y - field.heightAt(x, z));
      if (barred(tx, tz)) continue;
      const [u, v] = [x - tx - 0.5, z - tz - 0.5];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (barred(tx + dx, tz + dz)) continue;
        const along = Math.min(1, Math.max(0, u * dx + v * dz));
        const off = Math.hypot(u - dx * along, v - dz * along);
        assert(off > LANE, `${id}: rock at ${x.toFixed(2)},${z.toFixed(2)} stands ${off.toFixed(2)} from the way through ${tx},${tz}`);
      }
    }
    for (let i = 0; i < b.shown; i += 3) {
      const corners = [0, 1, 2].map((k) => b.index[i + k] * 3);
      const [xs, zs] = [0, 2].map((axis) => corners.map((c) => p[c + axis]));
      const flat = corners.flatMap((c) => [p[c], p[c + 1], p[c + 2]]);
      const across = (v: number) => Math.floor(v * NODES_PER_TILE);
      for (let cz = across(Math.min(...zs)); cz <= across(Math.max(...zs)); cz++)
        for (let cx = across(Math.min(...xs)); cx <= across(Math.max(...xs)); cx++) {
          const key = cz * 4096 + cx;
          if (!skin.has(key)) skin.set(key, []);
          skin.get(key)!.push(flat);
        }
    }
  }
  /** Highest rock drawn at a point. */
  const drawn = (x: number, z: number) => {
    let top = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of skin.get(cell(x, z)) ?? []) {
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-6) continue;
      const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
      const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
      if (v >= -0.001 && w >= -0.001 && v + w <= 1.001) top = Math.max(top, ay + (by - ay) * v + (cy - ay) * w);
    }
    return top;
  };
  const rnd = randomFrom(5);
  let onRock = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Rock) continue;
    for (let n = 0; n < 40; n++) {
      const [x, z] = [(i % width) + rnd(), Math.floor(i / width) + rnd()];
      const [top, on] = [drawn(x, z), surfaceAt(field, x, z)];
      assert(crestAt(field, x, z) >= top, `${id}: rock at ${x.toFixed(2)},${z.toFixed(2)} stands ${(top - crestAt(field, x, z)).toFixed(3)} above crestAt`);
      if (on < top - 0.01) continue;
      // The ground mesh between its nodes.
      const ground = groundAt(field, x, z);
      assert(on <= Math.max(top, ground) + FLOAT, `${id}: things at ${x.toFixed(2)},${z.toFixed(2)} lie at ${on.toFixed(2)}, the rock at ${top.toFixed(2)}, the ground at ${ground.toFixed(2)}`);
      if (top > -Infinity) onRock++;
    }
  }
  assert(!tiles.includes(Tile.Rock) || (triangles > 0 && onRock > 0), `${id}: no rock`);
  console.log(`${id}: ${Math.round(triangles / 1000)}k triangles of rock in ${ms.toFixed(0)} ms, up to ${highest.toFixed(2)} above the heightfield`);
}
console.log('crags: ok');
