/** Terrain shape against the gameplay tiles, and height queries against the drawn triangles, on every map. */

import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Mulberry32, Terrain as Tile, generateMap } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { EARTH_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import type { Frame, RayHit } from '../../contract';
import { drawBorders } from '../borders';
import { Craters } from '../craters';
import { haulRoads } from '../tracks';
import { Heightfield, NODES_PER_TILE, PAD } from '../heightfield';
import { syntheticRelief } from '../relief';
import { randomFrom } from '../noise';

const passable = (t: number) => t === Tile.Grass || t === Tile.Ore || t === Tile.Beach || t === Tile.Ford;
const maps = [
  ...EARTH_MAP_IDS.map((id) => ({ id: id as string, map: loadMapDefinition(getMapDefinition(id)) })),
  { id: 'random', map: generateMap(new Mulberry32(7), 64, 64) },
];

for (const { id, map } of maps) {
  const { width, height, tiles } = map;
  const t0 = performance.now();
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const ms = performance.now() - t0;

  // Every ford has its tracks, and they start in the shallows.
  assert(tiles.includes(Tile.Ford) === field.crossings.length > 0, `${id}: ${field.crossings.length} tracks through the fords`);
  for (const c of field.crossings) assert(tiles[Math.floor(c.z) * width + Math.floor(c.x)] === Tile.Ford, `${id}: a track crosses the river at ${c.x},${c.z}, where there is no ford`);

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
    // From the air, also where a range stands higher than that.
    from.y = Math.max(from.y, field.heightAt(from.x, from.z) + 0.5);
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
// Building sites: flat under each building, also when the next one goes up beside it; water stays water and land stays land.
{
  const { id, map } = maps[1];
  const { width, height, tiles } = map;
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  // With a tile to spare all round: a river that cuts a site's corner keeps its bank.
  const open = (x: number, y: number, w: number, d: number) => {
    for (let j = y - 1; j <= y + d; j++) for (let i = x - 1; i <= x + w; i++) if (i >= width || j >= height || tiles[j * width + i] !== Tile.Grass) return false;
    return true;
  };
  const spread = (x: number, y: number) => {
    const hs = Array.from({ length: 49 }, (_, k) => field.heightAt(x + 0.2 + (2.6 * (k % 7)) / 6, y + 0.2 + (2.6 * Math.floor(k / 7)) / 6));
    return Math.max(...hs) - Math.min(...hs);
  };
  let built = 0;
  for (let y = 4; y < height - 4 && built < 12; y += 5)
    for (let x = 4; x < width - 8 && built < 12; x += 3) {
      if (!open(x, y, 6, 3) || spread(x, y) < 0.2) continue;
      field.level(x, y, 3, 3);
      field.level(x + 3, y, 3, 3);
      assert(spread(x, y) < 0.01 && spread(x + 3, y) < 0.01, `sites at ${x},${y} slope by ${spread(x, y)} and ${spread(x + 3, y)}`);
      built++;
    }
  assert(built >= 6, `only ${built} sloping sites found to level`);
  for (let i = 0; i < tiles.length; i++) {
    const h = field.heightAt((i % width) + 0.5, Math.floor(i / width) + 0.5);
    assert(tiles[i] === Tile.Water || tiles[i] === Tile.River || tiles[i] === Tile.Ford ? h < 0 : h > 0.03, `levelling moved the shore at tile ${i}: ${h}`);
  }
}

// Blasts: a bowl where the bomb fell, once per event; buildings, shores and water stay as they were.
{
  const { id, map } = maps[1];
  const { width, tiles } = map;
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const craters = new Craters(field, 1);
  const inland = (x: number, y: number) => {
    for (let j = y - 4; j <= y + 4; j++) for (let i = x - 4; i <= x + 4; i++) if (tiles[j * width + i] !== Tile.Grass) return false;
    return true;
  };
  let at = -1;
  for (let i = 0; i < tiles.length && at < 0; i++) if (i % width > 8 && i % width < width - 8 && i > width * 8 && i < tiles.length - width * 8 && inland(i % width, Math.floor(i / width))) at = i;
  assert(at >= 0, 'no open country to bomb');
  const [x, y] = [at % width, Math.floor(at / width)];
  field.level(x + 2, y, 2, 2);
  const yard = field.heightAt(x + 3, y + 1);
  const before = field.heightAt(x + 0.5, y + 0.5);
  const strike = { x, y, radiusTiles: 3, bornMs: 0 };
  const blasts = () => [...craters.take({ fx: { strikes: [strike], powers: [], deaths: [] } } as unknown as Frame)];
  const landed = blasts();
  assert(landed.length === 1 && blasts().length === 0, 'a strike must dig one crater');
  assert(craters.strike(landed[0], field.heights), 'the strike moved no ground');
  assert(before - field.heightAt(x + 0.5, y + 0.5) > 0.25, `the crater is ${before - field.heightAt(x + 0.5, y + 0.5)} deep`);
  assert(Math.abs(field.heightAt(x + 3, y + 1) - yard) < 1e-6, 'the blast moved the ground under a building');
  for (let i = 0; i < tiles.length; i += 5) field.crater((i % width) + 0.5, Math.floor(i / width) + 0.5, 2, 0.6);
  for (let i = 0; i < tiles.length; i++) {
    const h = field.heightAt((i % width) + 0.5, Math.floor(i / width) + 0.5);
    assert(tiles[i] === Tile.Water || tiles[i] === Tile.River || tiles[i] === Tile.Ford ? h < 0 : h > 0.03, `craters moved the shore at tile ${i}: ${h}`);
  }
}

// Haul roads leave every large ore field and never cross water or crags.
for (const { id, map } of maps) {
  const { width, height, tiles } = map;
  const barred = (x: number, z: number) => x < 0 || z < 0 || x >= width || z >= height || [Tile.Water, Tile.River, Tile.Rock].some((t) => t === tiles[Math.floor(z) * width + Math.floor(x)]);
  const field = new Heightfield(map, syntheticRelief(id, map), 1);
  const roads = haulRoads(field, barred);
  assert(roads.length > 0 || !tiles.includes(Tile.Ore), `${id}: no haul roads`);
  for (const road of roads) for (const p of road) assert(!barred(p.x, p.z), `${id}: a haul road runs into water or rock at ${p.x},${p.z}`);
}

// Neighbours' land is drawn as land behind a border river; the sea, and everything that is played on, stays.
{
  const { width, height } = { width: 40, height: 20 };
  const tiles = new Uint8Array(width * height).fill(Tile.Water);
  for (let z = 0; z < height; z++) for (let x = 14; x < 26; x++) tiles[z * width + x] = x === 14 || x === 25 ? Tile.Beach : Tile.Grass;
  const grey = { width: 2, height: 2, data: new Uint8ClampedArray(16).fill(120) };
  const drawn = drawBorders(tiles, width, height, (x) => (x < 26 ? 200 : -50), grey);
  const row = (x: number) => drawn.tiles[10 * width + x];
  assert(row(2) === Tile.Grass && drawn.abroad[10 * width + 2] === 255, 'foreign land is not drawn as land');
  for (const x of [11, 12, 13]) assert(row(x) === Tile.River, `no border river at ${x}`);
  assert(row(14) === Tile.Grass && row(25) === Tile.Beach, 'beaches belong by the sea and nowhere else');
  const alone = drawBorders(tiles, width, height, (x) => (x > 11 && x < 26 ? 200 : -50), grey);
  assert(alone.tiles.every((t, i) => t !== Tile.River || tiles[i] === Tile.River), 'a bay of the sea is drawn as a border river');
  assert(row(30) === Tile.Water && drawn.abroad[10 * width + 30] === 0, 'the sea was drawn over');
  assert(drawBorders(tiles, width, height, undefined, null).tiles.every((t, i) => t === tiles[i]), 'a map without a place on Earth was changed');
}

// Land goes on past the edge of the map where the Earth has land, and nowhere else.
{
  const tiles = new Uint8Array(16 * 16).fill(Tile.Grass);
  const field = new Heightfield({ width: 16, height: 16, tiles, spawns: [], landBeyond: (x) => x < 8 }, { at: () => 0.5, amplitude: 4 }, 1);
  const node = (x: number, z: number) => field.heights[(z + PAD) * NODES_PER_TILE * field.nx + (x + PAD) * NODES_PER_TILE];
  assert(node(-6, 8) > 0.5 && node(22, 8) < -0.5, `off the map: land at ${node(-6, 8)}, sea at ${node(22, 8)}`);
}

console.log('heightfield: ok');
