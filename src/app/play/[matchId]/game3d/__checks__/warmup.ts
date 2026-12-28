/**
 * What the loading screen makes ready is what the battle draws: three builds a program for the kind of mesh and the number of
 * lights, not for the material alone, and one that is missing is built when it is first drawn, while the picture stands still.
 * The real count is in test:long.
 */

import assert from 'node:assert/strict';
import { BackSide, BoxGeometry, DirectionalLight, Fog, Group, InstancedMesh, Light, Mesh, MeshDepthMaterial, MeshStandardMaterial, PerspectiveCamera, PointLight, Scene, Texture, type Material, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { ModuleContext } from '../contract';
import { Stage } from '../fx/stage';
import { SharpOutputPass } from '../outputPass';
import { warmUp } from '../warmup';

// The clouds' picture is of no interest here, and never comes.
globalThis.fetch = () => new Promise(() => {});
const made: { material: Material; instanced: boolean; lights: number; fog: boolean; corners: string[] }[] = [];
const renderer = {
  setRenderTarget() {},
  async compileAsync(mesh: Mesh, _camera: unknown, scene: Scene) {
    let lights = 0;
    scene.traverseVisible((o) => void (o instanceof Light && lights++));
    made.push({ material: mesh.material as Material, instanced: mesh instanceof InstancedMesh, lights, fog: !!scene.fog, corners: Object.keys(mesh.geometry.attributes) });
  },
  properties: { get: () => ({}) },
  info: { programs: [] },
  getContext: () => ({ fenceSync: () => null }),
} as unknown as WebGLRenderer;

async function main(): Promise<void> {
  const scene = new Scene();
  scene.fog = new Fog(0xffffff);
  scene.add(new DirectionalLight(), new PointLight());
  const surface = new MeshStandardMaterial();
  const one = new Mesh(new BoxGeometry(), surface);
  one.castShadow = true;
  const many = new InstancedMesh(new BoxGeometry(), surface, 4);
  many.castShadow = true;
  // Nothing of it is there yet, as with a prize that comes later.
  const later = new Group();
  later.visible = false;
  later.add(many);
  scene.add(one, later);
  const pass = new SharpOutputPass();
  await warmUp({ renderer, scene, camera: new PerspectiveCamera(), target: null as unknown as WebGLRenderTarget, passes: [pass as Pass], veils: [], over: () => false });

  const seen = made.filter((m) => m.material === surface);
  assert.deepEqual(seen.map((m) => m.instanced).sort(), [false, true], 'one material on a mesh and on many at once takes two programs');
  const shadows = made.filter((m) => m.material instanceof MeshDepthMaterial);
  assert.deepEqual(shadows.map((m) => m.instanced).sort(), [false, true], 'and two for its shadow');
  for (const m of shadows) {
    assert.equal(m.lights, 2, 'a shadow is drawn with the lights of the scene');
    assert.equal(m.fog, false, 'and without its haze');
    assert.equal(m.material.side, BackSide, 'from the faces turned away');
  }
  const last = made.find((m) => m.material === pass.material);
  assert.ok(last?.corners.includes('position') && !last.corners.includes('normal'), 'a pass is drawn on a sheet with corners');
  assert.deepEqual(Object.keys(pass.material.defines).sort(), ['AGX_TONE_MAPPING', 'SRGB_TRANSFER'], 'the last pass would be built again at the first picture');

  // The globe hides the effects of the battlefield; with their lamps gone every shader would be built again for fewer lights.
  const lamps = (quality: ModuleContext['quality'], whileFlying: boolean) => {
    const field = new Scene();
    const stage = new Stage({ terrain: { heightAt: () => 0, waterLevel: -1, fog: {} }, quality, reducedMotion: true, sceneDepth: new Texture(), veils: [], camera: {}, env: {} } as unknown as ModuleContext);
    field.add(stage.object);
    stage.object.visible = !whileFlying;
    let n = 0;
    field.traverseVisible((o) => void (o instanceof PointLight && n++));
    return n;
  };
  assert.ok(lamps('high', false) > 0, 'setup: explosions light the ground');
  assert.equal(lamps('high', true), lamps('high', false), 'the number of lights changes with the climb to the globe');
  const said: unknown[][] = [];
  const { error } = console;
  console.error = (...words) => void said.push(words);
  assert.equal(lamps('low', false), 0, 'setup: Low has no lamps');
  console.error = error;
  assert.deepEqual(said, [], 'three.js complains about a stage without lamps');
  console.log('warmup: ok');
  process.exit(0);
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
