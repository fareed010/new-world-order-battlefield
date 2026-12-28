/** Riding past every house and wall of a map, looking every way: the camera never comes so near to one that it is cut open.
 *  Circling the last explosion of a match: it passes over the buildings that still stand there. */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Texture, Triangle, Vector3, type BufferAttribute, type Mesh } from 'three';
import { Terrain as Tile } from '@/engine';
import { getMapDefinition } from '@/config/maps';
import { loadMapDefinition } from '@/engine/map';
import type { Frame, ModuleContext, OwnedUnit } from '../../contract';
import { climateOf } from '../../terrain/climate';
import { buildCover } from '../../terrain/cover';
import { Furniture } from '../../terrain/furniture';
import { Heightfield } from '../../terrain/heightfield';
import { livingOf } from '../../terrain/living';
import { planCountry, settle } from '../../terrain/places';
import { syntheticRelief } from '../../terrain/relief';
import { sharedUniforms } from '../../terrain/shading';
import { create } from '..';

/** The near plane of a ridden unit's view. */
const NEAR = 0.03;
const CELL = 0.25;
/** Tiles beside houses tried on each map. */
const PLACES = 60;

for (const id of ['gbr', 'irn', 'jpn'] as const) {
  const { width, height, tiles: raw, spawns } = loadMapDefinition(getMapDefinition(id));
  const homes = settle(raw, { tiles: raw, abroad: new Uint8Array(raw.length) }, width, height, spawns, 1);
  const map = { width, height, tiles: homes.tiles, spawns };
  const relief = syntheticRelief(id, map);
  const field = new Heightfield(map, relief, 1);
  const plan = planCountry(field, homes, livingOf(id), () => 0, new Uint8Array(raw.length), 1);
  const blank = new Texture();
  const furniture = new Furniture(field, buildCover(field, climateOf(id), relief, null, 1), livingOf(id), plan, sharedUniforms(width, height, blank, blank, blank, true, blank, blank, blank, blank, 0), 'medium', 1);

  // What is drawn, straight from the meshes: every large triangle by the cells it touches.
  const { state } = furniture as unknown as { state: Float32Array };
  const drawn = new Map<number, Triangle[]>();
  const key = (x: number, z: number) => Math.floor(z / CELL) * 65536 + Math.floor(x / CELL);
  for (const { geometry } of furniture.object.children as Mesh[]) {
    const [position, base, look] = ['position', 'base', 'look'].map((n) => geometry.getAttribute(n) as BufferAttribute);
    const index = geometry.index!;
    const corner = (k: number) => {
      const v = index.getX(k);
      return new Vector3(position.getX(v) + base.getX(v), position.getY(v) + state[base.getZ(v) * 4], position.getZ(v) + base.getY(v));
    };
    for (let k = 0; k < index.count; k += 3) {
      // Not wires and poles, which topple (0).
      if (base.getW(index.getX(k)) < 0.5 || look.getX(index.getX(k)) === 8) continue;
      const t = new Triangle(corner(k), corner(k + 1), corner(k + 2));
      const [x0, x1] = [Math.min(t.a.x, t.b.x, t.c.x), Math.max(t.a.x, t.b.x, t.c.x)];
      const [z0, z1] = [Math.min(t.a.z, t.b.z, t.c.z), Math.max(t.a.z, t.b.z, t.c.z)];
      for (let z = z0 - NEAR; z < z1 + NEAR + CELL; z += CELL) for (let x = x0 - NEAR; x < x1 + NEAR + CELL; x += CELL) {
        const list = drawn.get(key(x, z));
        if (list) list.push(t);
        else drawn.set(key(x, z), [t]);
      }
    }
  }
  const near = new Vector3();
  const gap = (at: Vector3) => {
    let least = Infinity;
    for (const t of drawn.get(key(at.x, at.z)) ?? []) least = Math.min(least, t.closestPointToPoint(at, near).distanceTo(at));
    return least;
  };

  const pose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  const anchors = { muzzles: [], eye: new Vector3(0.12, 0.34, 0), boomLength: 1.7, boomHeight: 0.75, hasTurret: true, motion: 'tracked', eyeOn: 'turret', turretPivot: new Vector3() };
  const terrain = { waterLevel: -100, heightAt: (x: number, z: number) => field.heightAt(x, z), solidAt: (x: number, z: number) => Math.max(field.heightAt(x, z), furniture.topAt(x, z)) };
  const rig = (walls: boolean) =>
    create({ terrain: walls ? terrain : { ...terrain, solidAt: undefined }, modules: { units: { pose: (_: number, out: typeof pose) => !!Object.assign(out, pose), anchors: () => anchors, sizeOf: () => undefined } } } as unknown as ModuleContext);
  const camera = new PerspectiveCamera();
  const view = { mode: 'third', followId: 1, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
  const cam = { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 };
  const frame = { view, camera, cam, dt: 0.016, nowMs: 0, reducedMotion: true, units: [], structures: [], remembered: [], sim: { getEntity: () => ({ id: 1, typeId: 'tank', lastFireTick: 0 }), getUnitDef: () => undefined }, fx: { hits: new Map(), shots: [], deaths: [], strikes: [] } } as unknown as Frame;

  const beside: number[] = [];
  for (let i = width + 1; i < raw.length - width - 1; i++) if (homes.tiles[i] === Tile.Grass && !homes.built[i] && [1, -1, width, -width].some((d) => homes.built[i + d])) beside.push(i);
  assert(beside.length > 20, `${id}: hardly any ground beside houses`);
  const cuts = { with: 0, without: 0 };
  let looks = 0;
  const [bound, free] = [rig(true), rig(false)];
  for (let n = 0; n < Math.min(PLACES, beside.length); n++) {
    const i = beside[Math.floor((n * beside.length) / Math.min(PLACES, beside.length))];
    [pose.x, pose.z] = [(i % width) + 0.5, Math.floor(i / width) + 0.5];
    pose.y = field.heightAt(pose.x, pose.z);
    for (const mode of ['third', 'first']) for (let a = 0; a < 16; a++) for (const pitch of [-0.35, -0.12, 0.15]) {
      [view.mode, view.lookYaw, view.lookPitch, pose.turretYaw] = [mode, (a * Math.PI) / 8, pitch, (a * Math.PI) / 8];
      looks++;
      bound.update(frame);
      if (gap(camera.position) < NEAR) cuts.with++;
      free.update(frame);
      if (gap(camera.position) < NEAR) cuts.without++;
    }
  }
  console.log(`${id}: ${looks} looks beside houses, ${cuts.with} cut into something (${cuts.without} if the camera did not know of them)`);
  assert.equal(cuts.with, 0, `${id}: the camera cuts into a house or a wall`);
  assert(cuts.without > 0, `${id}: nothing here would catch a camera that ignores walls`);
  furniture.dispose();
}
{
  // A won operation leaves the rest of the rival base standing round the Construction Yard that fell.
  const tall = 5;
  const terrain = { waterLevel: -100, heightAt: () => 0 };
  const rig = create({ terrain, modules: { structures: { heightOf: () => tall } } } as unknown as ModuleContext);
  const camera = new PerspectiveCamera();
  const orbit = { x: 40, z: 40, yaw: 0, reach: 7.5, rise: 4 };
  const view = { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0, orbit };
  const at = [[46, 38], [38, 46], [31, 39]];
  const structures = at.map(([x, y], id) => ({ id, typeId: 'power_plant', x: x * 256, y: y * 256, tileW: 3, tileH: 3 }));
  const frame = { view, camera, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 }, dt: 0.016, reducedMotion: true, units: [], structures, remembered: [] } as unknown as Frame;
  let was: number | null = null;
  let over = 0;
  for (let a = 0; a < 720; a++) {
    orbit.yaw = (a * Math.PI) / 360;
    rig.update(frame);
    const { x, y, z } = camera.position;
    if (at.some(([x0, z0]) => x > x0 && x < x0 + 3 && z > z0 && z < z0 + 3)) {
      over++;
      assert(y > tall + 0.5, `end of a match: the camera is in a building at height ${y.toFixed(1)}`);
    }
    assert(was === null || Math.abs(y - was) < 0.15, 'end of a match: the camera jumps over a building');
    was = y;
  }
  assert(over > 100, 'end of a match: the circle meets no building');
}
{
  // However far up or down the rider looks, alone or in a crowd, on level ground or with a hill at his back, the roof of his unit stays in the picture.
  // (With a hull close behind on higher ground there is no place for the camera from which it could for a look at the sky.)
  const roof = 0.3;
  const size = { radius: 0.45, height: roof };
  const anchors = { muzzles: [], eye: new Vector3(0.12, 0.34, 0), boomLength: 1.8, boomHeight: 0.65, hasTurret: true, motion: 'tracked', eyeOn: 'turret', turretPivot: new Vector3() };
  const crowd = Array.from({ length: 24 }, (_, i) => ({ id: i + 2, typeId: i % 3 ? 'tank' : 'truck', x: 40 + (i % 5) * 0.85 - 1.7, z: 40 + Math.floor(i / 5) * 0.5 - 1 })).filter((o) => Math.hypot(o.x - 40, o.z - 40) > 0.4);
  const at = new Vector3();
  for (const [name, slope, others, up, side] of [['alone', 0, [], 0.5, 'own'], ['in a crowd', 0, crowd, 0.5, 'own'], ['among enemies', 0, crowd, 0.5, 'enemy'], ['before a hill', 0.3, [], 0.5, 'own'], ['in a crowd before a hill', 0.3, crowd, 0.5, 'own'], ['among enemies before a hill', 0.3, crowd, 0.2, 'enemy']] as const) {
    const heightAt = (x: number) => (40 - x) * slope;
    const poseOf = (id: number) => others.find((o) => o.id === id) ?? { x: 40, z: 40 };
    // Among the own ones are trucks, twice as tall.
    const units = {
      pose: (id: number, out: { x: number }) => !!Object.assign(out, { yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 }, { x: poseOf(id).x, z: poseOf(id).z, y: heightAt(poseOf(id).x) }),
      anchors: () => anchors,
      sizeOf: ({ typeId }: OwnedUnit) => (side === 'own' && typeId === 'truck' ? { radius: 0.8, height: 2 * roof } : size),
    };
    const rig = create({ terrain: { waterLevel: -100, heightAt }, modules: { units } } as unknown as ModuleContext);
    const camera = new PerspectiveCamera(50, 16 / 9);
    const view = { mode: 'third', followId: 1, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
    const frame = { view, camera, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 }, dt: 0.016, nowMs: 0, reducedMotion: true, relationOf: () => side, units: others.map((o) => ({ ...o, x: o.x * 256, y: o.z * 256 })), structures: [], remembered: [], sim: { getEntity: () => ({ id: 1, typeId: 'tank', lastFireTick: 0 }), getUnitDef: () => undefined }, fx: { hits: new Map(), shots: [], deaths: [], strikes: [] } } as unknown as Frame;
    let lowest = 1;
    let widest = 0;
    for (view.lookPitch = -1.05; view.lookPitch <= up; view.lookPitch += 0.05) {
      rig.update(frame);
      at.set(40, heightAt(40) + roof, 40).project(camera);
      lowest = Math.min(lowest, at.y);
      widest = Math.max(widest, camera.fov);
    }
    // As a ride begins, all of the unit is over the line of keys, whatever of its own army is parked round it.
    view.lookPitch = -0.16;
    rig.update(frame);
    const under = at.set(40, heightAt(40), 40).project(camera).y;
    if (side === 'own') assert(under > -0.6, `${name}: a ride begins with the ground under the unit at ${under.toFixed(2)} (-1 = bottom of the picture): half of it is out of the picture`);
    // On a phone held upright the unit stands over the buttons, which begin 0.41 of half the height below the middle.
    camera.aspect = 390 / 844;
    camera.updateProjectionMatrix();
    for (view.lookPitch = -0.3; view.lookPitch <= 0.05; view.lookPitch += 0.05) {
      rig.update(frame);
      const top = at.set(40, heightAt(40) + roof, 40).project(camera).y;
      const foot = at.set(40, heightAt(40), 40).project(camera).y;
      if (view.lookPitch > -0.12) assert(name !== 'alone' || (top < 0 && foot > -0.45), `upright ${name}: looking ${view.lookPitch.toFixed(2)} the unit reaches from ${top.toFixed(2)} to ${foot.toFixed(2)}`);
    }
    console.log(`${name}: the roof is never lower than ${lowest.toFixed(2)} (-1 = bottom of the picture), view at most ${widest.toFixed(0)} degrees`);
    assert(lowest > -0.85, `${name}: the driven unit leaves the picture`);
  }
}
console.log('walls: ok');
