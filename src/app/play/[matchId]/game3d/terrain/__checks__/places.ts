/** Villages, roads and fields on every map: nothing tall on ground that can be driven on, no road through water or walls. */

import assert from 'node:assert/strict';
import { Texture, Vector3, type DataTexture } from 'three';
import { Terrain as Tile, type Entity } from '@/engine';
import { loadMapDefinition } from '@/engine/map';
import { EARTH_MAP_IDS } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import type { Frame } from '../../contract';
import { climateOf } from '../climate';
import { buildCover } from '../cover';
import { Furniture } from '../furniture';
import { Heightfield } from '../heightfield';
import { livingOf } from '../living';
import { along, insideField, opensTo, planCountry, settle } from '../places';
import { syntheticRelief } from '../relief';
import { sharedUniforms } from '../shading';
import type { TileTexture } from '../tileTexture';

for (const id of EARTH_MAP_IDS) {
  const { spawns } = getMapDefinition(id);
  const { tiles, width, height } = loadMapDefinition(getMapDefinition(id));
  const abroad = new Uint8Array(tiles.length);
  const homes = settle(tiles, { tiles, abroad }, width, height, spawns, 1);
  homes.built.forEach((b, i) => assert(!b || tiles[i] === Tile.Rock, `${id}: a house on tile ${i % width},${Math.floor(i / width)}, where units can go`));
  tiles.forEach((t, i) => assert(homes.tiles[i] === t || homes.built[i], `${id}: tile ${i % width},${Math.floor(i / width)} is drawn as something else, without a house on it`));
  assert(homes.villages.length >= 5, `${id}: ${homes.villages.length} villages`);

  const field = new Heightfield({ width, height, tiles: homes.tiles, spawns }, syntheticRelief(id, { width, height, tiles }), 1);
  const plan = planCountry(field, homes, livingOf(id), () => 0, abroad, 1);
  for (const r of plan.roads)
    for (const p of along(r.line, 0.25)) {
      const t = tiles[Math.floor(p.z) * width + Math.floor(p.x)];
      // Corners are cut by a little; the road's middle must still be on ground units can use, or on a bank or bed it is not drawn on.
      if (t === Tile.Rock) assert(plan.homes.built[Math.floor(p.z) * width + Math.floor(p.x)] || Math.min(p.x % 1, 1 - (p.x % 1), p.z % 1, 1 - (p.z % 1)) < 0.4, `${id}: a road runs through a crag at ${p.x},${p.z}`);
    }
  // A road leads from somewhere to somewhere: each of its ends lies on another road or at a place people go to.
  const places = [...spawns.map((s) => ({ x: s.x + 0.5, z: s.y + 0.5, reach: 1 })), ...field.crossings.map((c) => ({ ...c, reach: 1 }))];
  tiles.forEach((t, i) => (homes.built[i] || t === Tile.Ore) && places.push({ x: (i % width) + 0.5, z: Math.floor(i / width) + 0.5, reach: 1.6 }));
  const lines = plan.roads.map((r) => [...along(r.line, 0.25)]);
  plan.roads.forEach(({ line }, k) => {
    for (const end of [line[0], line[line.length - 1]]) {
      const near = (p: { x: number; z: number }, reach: number) => Math.hypot(p.x - end.x, p.z - end.z) < reach;
      assert(places.some((p) => near(p, p.reach)) || lines.some((l, o) => o !== k && l.some((p) => near(p, 0.8))), `${id}: a road ends in open country at ${end.x},${end.z}`);
    }
  });
  // What is worn at a ford is a road or the mud of its banks, and the land between the fords is joined up.
  assert.equal(plan.passages.length, field.crossings.length);
  let joined = 0;
  field.crossings.forEach((c, k) => {
    const onRoad = (p: { x: number; z: number }) => lines.some((l) => l.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.3));
    for (const p of plan.passages[k]) assert(onRoad(p) || Math.hypot(p.x - c.x, p.z - c.z) < 1.2, `${id}: ruts leave the ford at ${c.x},${c.z} for open country`);
    if (lines.some((l) => l.some((p) => Math.hypot(p.x - c.x, p.z - c.z) < 1.2))) joined++;
  });
  assert(joined >= field.crossings.length * 0.95, `${id}: roads lead to ${joined} of ${field.crossings.length} fords`);
  for (let j = 0; j < field.nz; j++)
    for (let i = 0; i < field.nx; i++) {
      const p = j * field.nx + i;
      if (plan.use[p * 4] > 160) assert(field.shore[p] > 0 || field.ford[p] > 0.1, `${id}: a road is drawn on water at ${field.nodeX(i)},${field.nodeX(j)}`);
    }
  for (const f of plan.fields)
    for (let z = f.z - 4; z < f.z + 4; z += 0.5)
      for (let x = f.x - 4; x < f.x + 4; x += 0.5)
        if (insideField(f, x, z) > 0.2) assert(tiles[Math.floor(z) * width + Math.floor(x)] === Tile.Grass, `${id}: a field covers something else than open ground at ${x},${z}`);
  assert(plan.fields.length >= 5, `${id}: ${plan.fields.length} fields`);
  for (const [k, s] of spawns.entries()) assert(!plan.fields.some((f) => insideField(f, s.x + 0.5, s.y + 0.5) > -3), `${id}: a field lies in base ${k}`);
  console.log(`${id}: ${homes.villages.length} villages, ${plan.roads.length} roads, ${plan.fields.length} fields`);

  if (id !== 'gbr') continue;
  // A vehicle flattens what it meets, a new building removes it, and a house takes no notice of either.
  const cover = buildCover(field, climateOf(id), syntheticRelief(id, { width, height, tiles }), null, 1);
  const blank = new Texture();
  const furniture = new Furniture(field, cover, livingOf(id), plan, sharedUniforms(width, height, blank, blank, blank, true, blank, blank, blank, blank, 0), 'medium', 1);
  const { things, state } = furniture as unknown as { things: { x: number; z: number; half: number }[]; state: Float32Array; texture: DataTexture };
  // Yards are open to roads and to the lanes between houses.
  let [open, walled] = [0, 0];
  for (const i of homes.villages.flat())
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, z] = [(i % width) + 0.5 + dx * 0.485, Math.floor(i / width) + 0.5 + dz * 0.485];
      const shut = things.some((t) => t.half === 0.2 && Math.abs(t.x - x) < (dx ? 0.01 : 0.3) && Math.abs(t.z - z) < (dz ? 0.01 : 0.3));
      if (shut) walled++;
      if (!opensTo(plan, field, i, dx, dz)) continue;
      open++;
      assert(!shut, `${id}: a wall shuts the yard at ${i % width},${Math.floor(i / width)} off from a road or a lane`);
    }
  assert(open >= 10 && walled >= 10, `${id}: ${open} open sides of yards, ${walled} walled ones`);
  const wall = things.findIndex((t) => t.half > 0.15);
  const home = things.findIndex((t) => t.half === 0);
  const camera = { position: new Vector3(0, 50, 0) };
  const cleared = new Uint8Array(tiles.length);
  const drive = (k: number, buildings: boolean) => {
    const at = { x: Math.round(things[k].x * 256), y: Math.round(things[k].z * 256) };
    const unit = { category: 'vehicle', layer: 'ground', ...at, prevX: at.x, prevY: at.y } as unknown as Entity;
    furniture.update({ camera, units: [unit], alpha: 1 } as unknown as Frame, { cleared } as unknown as TileTexture, buildings);
  };
  const gone = things.findIndex((t, k) => t.half > 0 && Math.hypot(t.x - things[wall].x, t.z - things[wall].z) > 3 && k !== wall);
  assert(state[wall * 4 + 1] < 0, 'a wall stands before anything drives over it');
  drive(wall, false);
  assert(state[wall * 4 + 1] >= 0, 'a vehicle drives through a wall without bringing it down');
  assert(state[gone * 4 + 1] < 0, 'a vehicle brings down a wall three tiles away');
  drive(home, false);
  assert(state[home * 4 + 1] < 0, 'a vehicle brings down a house by passing it');
  cleared[Math.floor(things[gone].z) * width + Math.floor(things[gone].x)] = 1;
  drive(home, true);
  assert(state[gone * 4 + 3] === 1, 'a wall stands inside a new building');
  furniture.blast(things[home].x, things[home].z, 2);
  assert(state[home * 4 + 1] >= 0, 'a house outlives a superweapon');
  furniture.dispose();
}
console.log('places: ok');
