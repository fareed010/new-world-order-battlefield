/** The beds cut from the crags, on every map: clear of every drivable route, standing on the ground, and nothing that lies on them floats. */

import assert from 'node:assert/strict';
import { Terrain as Tile } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { COUNTRY_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import { crestAt, cutBeds, surfaceAt } from '../beds';
import { Heightfield, NODES_PER_TILE, PAD } from '../heightfield';
import { randomFrom } from '../noise';
import { syntheticRelief } from '../relief';

/** Half the width of the lane a unit drives in between two tile centres. */
const LANE = 0.15;
/** A stone may lie this much above the rock drawn under them. */
const FLOAT = 0.08;

for (const id of COUNTRY_MAP_IDS) {
  const map = loadMapDefinition(getMapDefinition(id));
  const { width, height, tiles } = map;
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const barred = (x: number, z: number) => x < 0 || z < 0 || x >= width || z >= height || [Tile.Rock, Tile.Water, Tile.River].some((t) => t === tiles[z * width + x]);
  const t0 = performance.now();
  const beds = cutBeds(field, 1);
  const ms = performance.now() - t0;
  let triangles = 0;
  let highest = 0;
  /** Treads in every cell between four nodes, as nine coordinates each. */
  const treads = new Map<number, number[][]>();
  const cell = (x: number, z: number) => Math.floor(z * NODES_PER_TILE) * 4096 + Math.floor(x * NODES_PER_TILE);
  for (const b of beds) {
    if (!b) continue;
    const p = b.position;
    triangles += p.length / 9;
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
    for (let i = b.faces * 3; i < p.length; i += 9) {
      const key = cell((p[i] + p[i + 3] + p[i + 6]) / 3, (p[i + 2] + p[i + 5] + p[i + 8]) / 3);
      if (!treads.has(key)) treads.set(key, []);
      treads.get(key)!.push([...p.subarray(i, i + 9)]);
    }
  }
  /** Highest tread drawn at a point. */
  const drawn = (x: number, z: number) => {
    let top = -Infinity;
    for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of treads.get(cell(x, z)) ?? []) {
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
      const node = Math.floor((z + PAD) * NODES_PER_TILE) * field.nx + Math.floor((x + PAD) * NODES_PER_TILE);
      const ground = Math.max(...[0, 1, field.nx, field.nx + 1].map((d) => field.groundUnder(node + d)));
      assert(on <= Math.max(top, ground) + FLOAT, `${id}: things at ${x.toFixed(2)},${z.toFixed(2)} lie at ${on.toFixed(2)}, the rock at ${top.toFixed(2)}, the ground at ${ground.toFixed(2)}`);
      if (top > -Infinity) onRock++;
    }
  }
  assert(!tiles.includes(Tile.Rock) || (triangles > 0 && onRock > 0), `${id}: no beds`);
  console.log(`${id}: ${Math.round(triangles / 1000)}k triangles of rock in ${ms.toFixed(0)} ms, up to ${highest.toFixed(2)} above the heightfield`);
}
console.log('crags: ok');
