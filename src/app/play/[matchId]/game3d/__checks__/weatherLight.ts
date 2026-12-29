/** Smoke, steam and water go with the weather: sandy in a dust storm, no glitter under a closed sky, no surf in a pond. */

import assert from 'node:assert/strict';
import { Color, Vector3 } from 'three';
import { getMapDefinition } from '@/config/maps';
import { EARTH_MAP_IDS } from '@/config/maps/catalog';
import { Terrain } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { airLight } from '../fx/stage';
import { airTint } from '../sky/sun';
import { smokeLight } from '../structures/smoke';
import { glitter, surfOf } from '../terrain/water';

const lights = (dust: number, daylight: number) => {
  const env = { sunDirection: new Vector3(0.3, 0.8, 0.5), daylight, airTint: airTint(dust, daylight, new Color()) };
  const [sun, sky] = [new Color(), new Color()];
  airLight(env, sun, sky);
  return { sun, sky, smoke: smokeLight(env, new Color()) };
};
for (const [name, c] of Object.entries(lights(1, 1))) assert(c.r > c.g * 1.1 && c.g > c.b * 1.2, `in a dust storm the light on smoke (${name}) is ${c.toArray().map((v) => v.toFixed(2)).join(', ')}, which is not sandy`);
const clear = lights(0, 1);
assert(clear.sky.b > clear.sky.r, 'on a clear day the sky lights smoke from its shady side in blue');
assert.deepEqual(lights(1, 0), lights(0, 0), 'by night no sun colours the sand');

assert.equal(glitter(0), 1, 'the sun glitters on the sea on a clear day');
assert.equal(glitter(1), 0, 'in rain the sea glitters as in sunshine');
assert(glitter(0.62) < 0.3 && glitter(0.62) > 0, 'through blown sand the sun is a dull patch on the water');

let ponds = 0;
for (const id of EARTH_MAP_IDS) {
  const { tiles, width, height } = loadMapDefinition(getMapDefinition(id));
  const surf = surfOf({ tiles, width, height });
  const seen = new Set<number>();
  tiles.forEach((t, first) => {
    if (t !== Terrain.Water || seen.has(first)) return;
    const body = new Set([first]);
    let edge = false;
    for (const i of body) {
      const [x, z] = [i % width, Math.floor(i / width)];
      if (x === 0 || z === 0 || x === width - 1 || z === height - 1) edge = true;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) if (x + dx >= 0 && z + dz >= 0 && x + dx < width && z + dz < height && tiles[i + dx + dz * width] === Terrain.Water) body.add(i + dx + dz * width);
    }
    for (const i of body) seen.add(i);
    const at = `${id}: water of ${body.size} tiles at ${first % width},${Math.floor(first / width)}`;
    if (edge || body.size >= 60) assert.equal(surf[first], 255, `${at} has no surf`);
    else if (body.size <= 12) {
      ponds++;
      for (const i of body) assert.equal(surf[i], 0, `${at} has surf like a sea`);
    }
  });
}
assert(ponds >= 5, `${ponds} ponds looked at`);
console.log(`weather light: ok (${ponds} ponds)`);
