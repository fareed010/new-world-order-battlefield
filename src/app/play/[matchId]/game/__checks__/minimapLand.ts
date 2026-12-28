/**
 * The minimap shows the land and not the sea around it, on every map: `npx tsx` this file. Everything drawn on it and every
 * click goes through the same layout, there and back.
 */
import assert from 'node:assert/strict';
import { getMapDefinition } from '@/config/maps';
import { EARTH_MAP_IDS } from '@/config/maps/catalog';
import { loadMapDefinition } from '@/engine/map';
import { Terrain, type SimState } from '@/engine/types';
import { minimapGrid, minimapLayout, minimapPoint } from '../renderer';

const said: string[] = [];
for (const id of EARTH_MAP_IDS) {
  const map = loadMapDefinition(getMapDefinition(id)!);
  const { width, height, tiles, spawns } = map;
  const st = { width, height, tiles, players: spawns.map((spawn) => ({ spawn })) } as unknown as SimState;
  for (const w of [234, 360, 600]) {
    const L = minimapLayout(st, w);
    assert.ok(Math.abs(L.height - w / 2) <= 1, `${id}: the panel keeps its shape`);
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < tiles.length; i++) {
      if (tiles[i] === Terrain.Water) continue;
      const [x, y] = [i % width, Math.floor(i / width)];
      const at = minimapPoint(L, x + 0.5, y + 0.5);
      [x0, y0, x1, y1] = [Math.min(x0, at.x), Math.min(y0, at.y), Math.max(x1, at.x), Math.max(y1, at.y)];
      const back = minimapGrid(L, at.x, at.y);
      assert.ok(Math.floor(back.x) === x && Math.floor(back.y) === y, `${id}: a click on ${x},${y} goes to ${back.x},${back.y}`);
    }
    assert.ok(x0 >= 0 && y0 >= 0 && x1 <= L.width && y1 <= L.height, `${id}: land is cut off`);
    const share = Math.max((x1 - x0) / L.width, (y1 - y0) / L.height);
    assert.ok(share >= 0.85, `${id}: the land fills only ${Math.round(share * 100)}% of the panel`);
    for (const s of spawns) {
      const at = minimapPoint(L, s.x + 0.5, s.y + 0.5);
      assert.ok(at.x > 2 && at.y > 2 && at.x < L.width - 2 && at.y < L.height - 2, `${id}: a starting place is on the edge or beyond`);
    }
    // The corners of the map lie far out at sea: a ship there stands on the edge.
    for (const [x, y] of [[0, 0], [width, 0], [0, height], [width, height]]) {
      const at = minimapPoint(L, x, y, 4);
      assert.ok(at.x >= 4 && at.y >= 4 && at.x <= L.width - 4 && at.y <= L.height - 4, `${id}: a ship in the corner is lost`);
    }
    if (w === 234) said.push(`${id} x${(L.k / (w / ((width + height) * 32))).toFixed(2)}`);
  }
}
console.log(`minimap check passed (the land fills it on all ${EARTH_MAP_IDS.length} maps: ${said.join(', ')})`);
