/**
 * The globe's geometry and hand-over: `npx tsx 'src/app/play/[matchId]/game3d/globe/__checks__/globe.ts'`.
 * Pure maths and data; the pictures themselves are judged by eye on /dev3d.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Matrix3, PerspectiveCamera, Vector3 } from 'three';
import type { Entity } from '@/engine';
import { COUNTRY_MAP_IDS, EARTH_MAP_IDS, WORLD_MAP_ID, getMapCatalogEntry } from '@/config/maps/catalog';
import { getMapDefinition } from '@/config/maps';
import { EARTH_RADIUS_M, metresPerTile, tileToLonLat, unmagnify } from '@/config/maps/georef';
import { DISSOLVED, blendAt, handoverRange, stagesAt, swellAt, wholeEarthDistance, type Stages } from '../handover';
import { NATIONS, NationField, chartNations, homeOf, type NationOutlines } from '../nations';
import { UNKNOWN_CODE, basesOf, chartClaims, muster, rankOf } from '../armies';
import { clampCamera, gridToWorld, worldToGrid, type Camera, type GroundProjection } from '../../../game/iso';
import { Projector, newSpot } from '../project';
import { besideMark, clear } from '../names';
import { geoDirection, localToGeo, lonLatOf, placeOf } from '../place';

const close = (a: number, b: number, tolerance: number, what: string) => assert.ok(Math.abs(a - b) <= tolerance, `${what}: ${a}, expected ${b}`);
const v = new Vector3();

for (const id of EARTH_MAP_IDS) {
  const { width, height } = getMapCatalogEntry(id);
  const place = placeOf(width, height, (x, y) => tileToLonLat(id, x, y));

  // True scale: a tile at the map centre is as large on the sphere as on the ground.
  close((place.radius * metresPerTile(id, height / 2)) / EARTH_RADIUS_M, 1, 1e-6, `${id}: radius`);

  // The frames: the map centre is straight up, a tile east of it lies to +X, a tile south to +Z.
  const toLocal = new Matrix3().copy(localToGeo(place.lon, place.lat)).transpose();
  const local = (x: number, y: number) => {
    const [lon, lat] = tileToLonLat(id, x, y);
    return geoDirection(lon, lat, v).applyMatrix3(toLocal).multiplyScalar(place.radius).clone();
  };
  const centre = local(width / 2, height / 2);
  close(centre.y, place.radius, 1e-6, `${id}: centre is up`);
  const east = local(width / 2 + 1, height / 2);
  close(east.x, 1, 0.015, `${id}: a tile east`);
  close(east.z, 0, 0.02, `${id}: a tile east stays level`);
  const south = local(width / 2, height / 2 + 1);
  close(south.z, 1, 0.02, `${id}: a tile south`);
  close(south.x, 0, 0.01, `${id}: a tile south stays level`);

  // The hand-over: nothing at battlefield height, monotone, done above.
  const range = handoverRange(place);
  // The whole Earth fills most of the picture where a match opens, on every map.
  const from = wholeEarthDistance(place.radius * range.swell, (a) => blendAt(range, a), 16 / 9) / (place.radius * range.swell);
  const share = Math.tan(Math.asin(1 / (1 + from))) / Math.tan(Math.PI / 8);
  assert.ok(share > 0.82 && share < 0.96, `${id}: the Earth fills ${share.toFixed(2)} of the picture's height`);
  assert.ok(range.to > range.from * 1.5, `${id}: hand-over is too abrupt`);
  assert.equal(blendAt(range, 0), 0);
  assert.equal(blendAt(range, range.from), 0);
  assert.equal(blendAt(range, range.to * 1.01), 1);
  let last = 0;
  for (let i = 1; i <= 50; i++) {
    const b = blendAt(range, range.from + ((range.to - range.from) * i) / 50);
    assert.ok(b > last && b - last < 0.1, `${id}: blend steps from ${last} to ${b}`);
    last = b;
  }
}

// The sheet bends only once it hides the battlefield: until then both show the same flat ground.
const stages: Stages = { cover: 0, bend: 0, space: 0, clouds: 0 };
const worldPlace = placeOf(224, 128, (x, y) => tileToLonLat(WORLD_MAP_ID, x, y));
const world = handoverRange(worldPlace);
const country = { bends: DISSOLVED };
for (const range of [country, world]) for (let b = 0; b <= 1; b += 0.01) {
  stagesAt(range, b, stages);
  if (stages.bend > 0 || stages.space > 0) assert.equal(stages.cover, 1, `blend ${b}: bends while the battlefield shows`);
}
assert.deepEqual({ ...stagesAt(country, 0, stages) }, { cover: 0, bend: 0, space: 0, clouds: 0 });
assert.deepEqual({ ...stagesAt(country, 1, stages) }, { cover: 1, bend: 1, space: 1, clouds: 1 });
assert.equal(stagesAt(country, DISSOLVED, stages).bend, 0);
// Before the world map bends, all of it is in the picture.
const flatFrom = world.from * (world.to / world.from) ** world.bends;
assert.ok(flatFrom * 2 * Math.tan(Math.PI / 8) * (16 / 9) > worldPlace.width * 0.98, 'the world map bends before all of it was seen');

for (const [lon, lat] of [[51.4, 35.7], [-179.5, 66], [0, 0], [139.7, -35.3]]) {
  const [x, y] = lonLatOf(geoDirection(lon, lat, v));
  close(x, lon, 1e-9, 'longitude round trip');
  close(y, lat, 1e-9, 'latitude round trip');
}

// Borders: every capital lies in its own nation, both sides of the antimeridian are Russia, the sea is nobody's.
const field = new NationField(chartNations(JSON.parse(readFileSync('public/geo/nations.json', 'utf8')) as NationOutlines));
for (const n of NATIONS) assert.equal(field.at(n.capital[0], n.capital[1])?.id, n.id, `${n.iso3}: its capital is outside its border`);
assert.equal(field.at(-175, 66)?.iso3, 'RUS');
assert.equal(field.at(177, 67)?.iso3, 'RUS');
assert.equal(field.at(-150, 65)?.iso3, 'USA');
assert.equal(field.at(-30, 0), null);
assert.equal(homeOf('gulf'), null, 'a map of many countries is nobody\'s home');
// Whatever map is played, the globe marks the country it is on.
for (const id of COUNTRY_MAP_IDS) {
  if (id === WORLD_MAP_ID) {
    assert.equal(homeOf(id), null);
    continue;
  }
  const [lon, lat] = tileToLonLat(id, getMapCatalogEntry(id).width / 2, getMapCatalogEntry(id).height / 2);
  assert.equal(NATIONS.find((n) => n.id === homeOf(id))?.iso3.toLowerCase(), id);
  const under = field.at(lon, lat);
  assert.ok(under === null || under.id === homeOf(id), `${id}: its middle is in ${under?.iso3}`);
}
// On the world map every nation's base stands in its own country.
for (const { x, y, home } of getMapDefinition(WORLD_MAP_ID).spawns) {
  if (home) assert.equal(field.at(...tileToLonLat(WORLD_MAP_ID, x + 0.5, y + 0.5))?.id, home, `the base of ${home} is abroad`);
}
field.dispose();

// Clicks: whatever tile is drawn at a point is the tile found there, flat, half curled and round, and on the
// round Earth a base in an enlarged country stands on the real one.
const camera = new PerspectiveCamera(45, 16 / 9, 1, 4000);
const spot = newSpot();
const found = { x: 0, y: 0 };
for (const id of ['irn', WORLD_MAP_ID] as const) {
  const { width, height } = getMapCatalogEntry(id);
  const place = placeOf(width, height, (x, y) => tileToLonLat(id, x, y));
  const at = new Projector(place, { plain: (x, y) => unmagnify(id, x, y) });
  const origin = new Vector3(width / 2, 0, height / 2);
  camera.up.set(0, 0, -1);
  camera.position.set(origin.x, place.radius * 2.8, origin.z);
  camera.lookAt(origin);
  camera.updateMatrixWorld();
  for (const bend of [0, 0.3, 0.7, 1]) {
    const swell = swellAt(handoverRange(place), bend);
    camera.position.y = place.radius * 2.8 * swell;
    camera.updateMatrixWorld();
    at.set(place.lon, place.lat, origin, bend, swell, camera, 1600, 900);
    for (const [x, y] of [[width * 0.5, height * 0.5], [width * 0.4, height * 0.45], [width * 0.6, height * 0.62], [width * 0.35, height * 0.6]]) {
      at.tile(x, y, 0, spot);
      assert.ok(spot.shown > 0, `${id}: tile ${x},${y} is hidden at bend ${bend}`);
      if (bend === 0) close(spot.world.x, x, 0.01, `${id}: a tile of the flat sheet`);
      assert.ok(at.tileAt(spot.x, spot.y, found), `${id}: nothing at tile ${x},${y}, bend ${bend}`);
      assert.ok(Math.hypot(found.x - x, found.y - y) < 1, `${id}: a click on ${x},${y} found ${found.x},${found.y} at bend ${bend}`);
    }
    assert.equal(at.tileAt(5, 5, found), id === WORLD_MAP_ID && bend === 0, `${id}: space is no place, bend ${bend}`);
  }
}

// The world map turns all the way round, from pole to pole; a country's view keeps inside its map.
const over = (x: number, y: number, tilesAround: number) => {
  const w = gridToWorld(x, y);
  const cam: Camera = { ...w, zoom: 0.11, viewW: 1600, viewH: 900, projection: { tilesAround } as GroundProjection };
  clampCamera(cam, 224, 128);
  return worldToGrid(cam.x, cam.y);
};
for (const [x, y, toX, toY] of [[230, 40, 6, 40], [-10, 40, 214, 40], [100, -5, 100, 0], [100, 140, 100, 128]]) {
  const at = over(x, y, 224);
  close(at.x, toX, 1e-6, `turned to ${x},${y}: east`);
  close(at.y, toY, 1e-6, `turned to ${x},${y}: south`);
}
assert.ok(over(230, 40, 0).x < 224, 'a view of a country left its map');

// Frontiers: ground never explored says nothing about its owner.
const codes = new Uint8Array(4);
assert.equal(chartClaims(Uint8Array.of(1, 2, 2, 0), Uint8Array.of(2, 1, 0, 0), codes), true);
assert.deepEqual([...codes], [1, 2, UNKNOWN_CODE, UNKNOWN_CODE]);
assert.equal(chartClaims(Uint8Array.of(1, 2, 1, 1), Uint8Array.of(2, 1, 0, 0), codes), false, 'a frontier moved under the fog and it showed');

// Armies: one mark per nation and place, unarmed units and passengers left out, and marks that stay put.
const unit = (id: number, ownerId: string, x: number, more: Partial<Entity> = {}) => ({ id, ownerId, x: x * 256, y: 0, tileW: 1, tileH: 1, transportId: null, typeId: 'tank', ...more }) as Entity;
const worth = (e: Entity) => (e.typeId === 'tank' ? { arm: 'armour' as const, strength: 1000 } : null);
const force = [unit(1, 'a', 10), unit(2, 'a', 12), unit(3, 'b', 11), unit(4, 'a', 60), unit(5, 'a', 11, { typeId: 'harvester' }), unit(6, 'a', 11, { transportId: 1 })];
const first = muster(force, 8, worth, []);
assert.deepEqual(first.map((a) => [a.ownerId, a.units, a.x]), [['a', 2, 11], ['b', 1, 11], ['a', 1, 60]]);
const again = muster([...force].reverse(), 8, worth, first);
assert.ok(again.every((a) => first.includes(a)) && again.length === 3, 'an army that did not move got a new mark');
assert.deepEqual([rankOf(500), rankOf(3000), rankOf(1e6)], [1, 2, 5]);
const yard = (e: Readonly<Entity>) => e.typeId === 'yard';
const bases = basesOf([unit(1, 'a', 10), unit(2, 'a', 11), unit(3, 'a', 12), unit(4, '', 12), unit(5, 'a', 90)], [unit(6, 'b', 40, { typeId: 'yard' })], 10, yard);
assert.deepEqual(bases.map((b) => [b.ownerId, b.buildings, b.remembered]), [['b', 1, true], ['a', 3, false]]);

// A base's name keeps off the flags: below its mark, aside of a staff there, then above, right and left, and nowhere when all are taken.
const mark = [88, 88, 112, 112];
const flagSouth = [70, 113, 130, 140];
const flagNorth = [70, 40, 130, 87];
const flagEast = [113, 60, 170, 130];
assert.deepEqual(besideMark(mark, 100, 100, 45, 20), { x: 100, y: 112 });
// The staff of an army just south-east runs past the end of the name, which moves over and stays under its mark.
const staff = [...mark, 121, 90, 129, 150];
const aside = besideMark(staff, 100, 100, 45, 20);
assert.ok(aside && aside.y === 112 && aside.x < 100 && aside.x + 45 > 100 && clear(staff, aside.x - 45, aside.y, aside.x + 45, aside.y + 20), 'a staff drives the name away from its mark');
let taken = mark;
for (const flag of [flagSouth, flagNorth, flagEast]) {
  taken = [...taken, ...flag];
  const at = besideMark(taken, 100, 100, 45, 20);
  assert.ok(at && clear(taken, at.x - 45, at.y, at.x + 45, at.y + 20), 'a base\'s name lies under a flag');
}
assert.equal(besideMark([...taken, 0, 60, 87, 130], 100, 100, 45, 20), null, 'a name with no room is left out');
// And it is written only once the flags are drawn, as they do not make way for it.
const drawing = readFileSync('src/app/play/[matchId]/game3d/globe/war.ts', 'utf8');
assert.ok(drawing.indexOf('this.baseName(') > drawing.indexOf('this.army('), 'the names of bases are written before the flags have their places');

console.log('globe checks passed');
