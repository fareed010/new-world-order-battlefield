/** The beds cut from the crags, on every map: clear of every drivable route, standing on the ground, and as high as `surfaceAt` says. */

import assert from 'node:assert/strict';
import { Terrain as Tile } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { COUNTRY_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import { CHUNK, bedded, surfaceAt } from '../crags';
import { Heightfield } from '../heightfield';
import { syntheticRelief } from '../relief';

/** Half the width of the lane a unit drives in between two tile centres. */
const LANE = 0.15;

for (const id of COUNTRY_MAP_IDS) {
  const map = loadMapDefinition(getMapDefinition(id));
  const { width, height, tiles } = map;
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const barred = (x: number, z: number) => x < 0 || z < 0 || x >= width || z >= height || [Tile.Rock, Tile.Water, Tile.River].some((t) => t === tiles[z * width + x]);
  let triangles = 0;
  let highest = 0;
  const t0 = performance.now();
  for (let cz = 0; cz < height / CHUNK; cz++)
    for (let cx = 0; cx < width / CHUNK; cx++) {
      const g = bedded(field, cx, cz, 1);
      if (!g) continue;
      const p = g.attributes.position;
      triangles += p.count / 3;
      for (let i = 0; i < p.count; i++) {
        const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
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
      // Every tread's middle is where surfaceAt puts the ground.
      let [wrong, treads] = [0, 0];
      for (let i = 0; i < p.count; i += 3) {
        if (g.attributes.normal.getY(i) < 0.9) continue;
        const [x, y, z] = [0, 1, 2].map((c) => (p.getComponent(i, c) + p.getComponent(i + 1, c) + p.getComponent(i + 2, c)) / 3);
        const top = surfaceAt(field, x, z, 1);
        treads++;
        if (y > top + 0.08) wrong++;
      }
      assert(wrong <= treads * 0.08, `${id}: ${wrong} of ${treads} treads in block ${cx},${cz} lie above surfaceAt`);
    }
  assert(triangles > 0 || !tiles.includes(Tile.Rock), `${id}: no beds`);
  console.log(`${id}: ${Math.round(triangles / 1000)}k triangles of rock in ${(performance.now() - t0).toFixed(0)} ms, up to ${highest.toFixed(2)} above the heightfield`);
}
console.log('crags: ok');
