/** Terrain shape against the gameplay tiles, and height queries against the drawn triangles, on every map. */

import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Mulberry32, Terrain as Tile, generateMap } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { COUNTRY_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import type { RayHit } from '../../contract';
import { Heightfield, NODES_PER_TILE, PAD } from '../heightfield';
import { syntheticRelief } from '../relief';
import { randomFrom } from '../noise';

const passable = (t: number) => t === Tile.Grass || t === Tile.Ore || t === Tile.Beach || t === Tile.Ford;
const maps = [
  ...COUNTRY_MAP_IDS.map((id) => ({ id: id as string, map: loadMapDefinition(getMapDefinition(id)) })),
  { id: 'random', map: generateMap(new Mulberry32(7), 64, 64) },
];

for (const { id, map } of maps) {
  const { width, height, tiles } = map;
  const t0 = performance.now();
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const ms = performance.now() - t0;

  let steepest = 0;
  let where = '';
  let top = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const t = tiles[y * width + x];
      const h = field.heightAt(x + 0.5, y + 0.5);
      const at = `${id} ${x},${y} (${t})`;
      if (t === Tile.Ford) assert(h < 0 && h > -0.12, `${at}: ford bed at ${h}`);
      else if (t === Tile.Water || t === Tile.River) assert(h < -0.03, `${at}: water tile at ${h}`);
      else assert(h > 0.03, `${at}: land under water, ${h}`);
      if (t === Tile.Rock) {
        top = Math.max(top, h);
        continue;
      }
      if (!passable(t)) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        if (x + dx >= width || y + dy >= height || !passable(tiles[(y + dy) * width + x + dx])) continue;
        for (let k = 0; k < 4; k++) {
          const a = field.heightAt(x + 0.5 + (dx * k) / 4, y + 0.5 + (dy * k) / 4);
          const b = field.heightAt(x + 0.5 + (dx * (k + 1)) / 4, y + 0.5 + (dy * (k + 1)) / 4);
          if (Math.abs(a - b) * 4 <= steepest) continue;
          steepest = Math.abs(a - b) * 4;
          where = `${x},${y} (${t}) + ${dx},${dy} * ${k / 4}: ${a.toFixed(2)} to ${b.toFixed(2)}`;
        }
      }
    }
  }
  assert(steepest < 0.75, `${id}: a drivable route climbs ${steepest} at ${where}`);

  // heightAt equals the mesh triangle's plane at random points; a ray cast at a point lands on it.
  const rnd = randomFrom(99);
  const hit: RayHit = { x: 0, y: 0, z: 0, distance: 0 };
  const from = new Vector3();
  const dir = new Vector3();
  let worst = 0;
  for (let k = 0; k < 3000; k++) {
    const x = rnd() * width;
    const z = rnd() * height;
    const i = Math.floor((x + PAD) * NODES_PER_TILE);
    const j = Math.floor((z + PAD) * NODES_PER_TILE);
    const node = (a: number, b: number) => field.heights[(j + b) * field.nx + i + a];
    const u = (x + PAD) * NODES_PER_TILE - i;
    const v = (z + PAD) * NODES_PER_TILE - j;
    const plane = u + v <= 1 ? node(0, 0) * (1 - u - v) + node(1, 0) * u + node(0, 1) * v : node(1, 1) * (u + v - 1) + node(0, 1) * (1 - u) + node(1, 0) * (1 - v);
    worst = Math.max(worst, Math.abs(plane - field.heightAt(x, z)));

    from.set(rnd() * width, 4 + rnd() * 40, rnd() * height);
    dir.set(x, field.heightAt(x, z), z).sub(from).normalize();
    assert(field.raycast(from, dir, hit), `${id}: ray to ${x},${z} missed`);
    const surface = Math.max(0, field.heightAt(hit.x, hit.z));
    assert(Math.abs(hit.y - surface) < 0.01, `${id}: ray stopped at ${hit.y}, surface ${surface}`);
    // Nothing solid before the hit.
    for (let s = 1; s < 12; s++) {
      const d = (hit.distance * s) / 12;
      const y = from.y + dir.y * d;
      assert(y > field.heightAt(from.x + dir.x * d, from.z + dir.z * d) - 0.01, `${id}: ray passed through ground`);
    }
  }
  assert(worst < 0.001, `${id}: heightAt is ${worst} off the mesh`);
  console.log(`${id}: ${ms.toFixed(0)} ms, steepest drivable grade ${steepest.toFixed(2)}, highest crag ${top.toFixed(1)}`);
}
console.log('heightfield: ok');
