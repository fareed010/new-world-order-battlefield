/**
 * Triangles and draw calls of the terrain on the largest, the greenest, the world and the widest theatre map, from
 * the camera heights a match is played at, shadows included. The terrain is most of every frame, so it gets most of the frame's budget
 * (350 draw calls, 1.5 million triangles).
 */

import assert from 'node:assert/strict';
import { DataArrayTexture, Frustum, Matrix4, Mesh, PerspectiveCamera, Texture, Vector3, type InstancedBufferGeometry, type Object3D } from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { SunLightShadow } from 'three/examples/jsm/lights/SunLightShadow.js';
import { loadMapDefinition } from '@/engine/map';
import { getMapDefinition } from '@/config/maps';
import type { Frame } from '../../contract';
import { climateOf } from '../climate';
import { buildCover } from '../cover';
import { Crags } from '../crags';
import { Flora } from '../flora';
import { Furniture } from '../furniture';
import { Ground } from '../ground';
import { Heightfield } from '../heightfield';
import { Litter } from '../litter';
import { livingOf } from '../living';
import { Ore } from '../ore';
import { planCountry, settle } from '../places';
import { syntheticRelief } from '../relief';
import { carveAll } from '../rock';
import { sharedUniforms } from '../shading';
import { Stones } from '../stones';
import type { TileTexture } from '../tileTexture';

const MOST_TRIANGLES = 980_000;
const MOST_CALLS = 260;
const FOV = 45;
const shadow = new SunLightShadow();
shadow.camera.near = 0.1;
/** Late afternoon: long shadows, most of the hills throw one. */
const SUN = new Vector3(-0.7, 0.45, -0.55).normalize();
const sun = new SunLight();
sun.position.copy(SUN);
sun.updateMatrixWorld();

for (const id of ['rus', 'bra', 'world', 'gulf'] as const) {
  const map = loadMapDefinition(getMapDefinition(id));
  const { width, height } = map;
  const { spawns } = getMapDefinition(id);
  const abroad = new Uint8Array(width * height);
  const homes = settle(map.tiles, { tiles: map.tiles, abroad }, width, height, spawns, 1);
  const grid = { width, height, tiles: homes.tiles, spawns };
  const relief = syntheticRelief(id, grid);
  const field = new Heightfield(grid, relief, 1);
  const rock = carveAll(field, 1);
  const climate = climateOf(id);
  const cover = buildCover(field, climate, relief, null, 1);
  const living = livingOf(id);
  const places = planCountry(field, homes, living, (node) => cover.splat[node * 4 + 2], abroad, 1);
  const blank = new Texture();
  const layers = new DataArrayTexture(new Uint8Array(4), 1, 1, 1);
  const shared = sharedUniforms(width, height, blank, blank, blank, true, blank, blank, blank, blank, 0);
  const ground = new Ground(field, climate, shared, { detail: { albedo: layers, relief: layers }, splat: blank, shape: blank });
  const flora = new Flora(field, climate, cover, shared, blank, blank, 'medium', 1, abroad, places, living.bounds === 'hedge');
  const crags = new Crags(field, climate, shared, { detail: { albedo: layers, relief: layers }, splat: blank }, rock, 1);
  const stones = new Stones(field, climate, cover, shared, layers, 'medium', 1);
  const ore = new Ore(field, shared, 'medium', 1);
  const furniture = new Furniture(field, cover, living, places, shared, 'medium', 1);
  const litter = new Litter(field, climate, shared, blank, 'medium');
  const camera = new PerspectiveCamera(FOV, 16 / 9, 0.1, 4000);

  for (const [name, up, back] of [['close command', 14, 14], ['far command', 60, 60], ['third person', 1.2, 4]] as const) {
    let most = { triangles: 0, calls: 0 };
    for (const [u, v] of [[0.5, 0.5], [0.3, 0.4], [0.7, 0.6], [0.6, 0.3]]) {
      const x = width * u;
      const z = height * v;
      const y = field.heightAt(x, z);
      camera.position.set(x - back * 0.7, y + up, z + back * 0.7);
      camera.lookAt(x, y + (up < 2 ? 0.6 : 0), z);
      camera.updateMatrixWorld();
      const frame = { camera, viewH: 900, nowMs: 0, dt: 0.016, events: { deaths: [], strikes: [] }, units: [], view: { mode: 'command' } } as unknown as Frame;
      const quiet = { cleared: new Uint8Array(width * height), texture: blank } as unknown as TileTexture;
      ground.update(frame, SUN);
      flora.update(frame, quiet, false);
      stones.update(frame, quiet, false);
      ore.update(frame, quiet, false);
      litter.update(frame);
      furniture.update(frame, quiet, false);
      const seen = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      // As sky/ fits the shadows to the view.
      const slice = camera.clone();
      slice.near = up < 6 ? 0.1 : up * 0.55;
      slice.far = shadow.camera.far = Math.min(420, Math.max(45, up * 4.5));
      slice.updateProjectionMatrix();
      slice.updateMatrixWorld();
      shadow.updateMatrices(sun, slice);
      let [triangles, calls] = [0, 0];
      const draw = (mesh: Mesh) => {
        const g = mesh.geometry as InstancedBufferGeometry;
        const count = Math.min(g.drawRange.count, (g.index ?? g.attributes.position).count - g.drawRange.start);
        if (!count) return;
        triangles += (count / 3) * (g.isInstancedBufferGeometry ? g.instanceCount : 1);
        calls++;
      };
      const walk = (o: Object3D) => {
        if (!o.visible) return;
        if (o instanceof Mesh) {
          if (!o.frustumCulled || seen.intersectsObject(o)) draw(o);
          for (let cascade = 0; o.castShadow && cascade < 2; cascade++) {
            if (o.frustumCulled && !shadow.getFrustum(cascade).intersectsObject(o)) continue;
            const none = [null, null, null, shadow.getCamera(cascade), null, null, null] as unknown as Parameters<Mesh['onBeforeShadow']>;
            o.onBeforeShadow(...none);
            draw(o);
            o.onAfterShadow(...none);
          }
        }
        for (const c of o.children) walk(c);
      };
      for (const part of [ground, flora, crags, stones, ore, litter, furniture]) if (part.object) walk(part.object);
      if (triangles > most.triangles) most = { triangles, calls };
    }
    console.log(`${id}, ${name}: ${Math.round(most.triangles / 1000)}k triangles, ${most.calls} calls`);
    assert(most.triangles <= MOST_TRIANGLES, `${id}, ${name}: ${Math.round(most.triangles)} triangles of terrain, the budget is ${MOST_TRIANGLES}: thin out shadow casters or far levels`);
    assert(most.calls <= MOST_CALLS, `${id}, ${name}: ${most.calls} draw calls of terrain, the budget is ${MOST_CALLS}`);
  }
}
console.log('terrain budget: ok');
