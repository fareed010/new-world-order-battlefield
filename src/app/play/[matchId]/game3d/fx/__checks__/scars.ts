/** Burnt ground under the fog of war is shaded with the ground it lies on, run by atmosphere.ts: craters once glowed gold through it. */

import assert from 'node:assert/strict';
import { Texture, Vector2 } from 'three';
import type { ModuleContext, Terrain } from '../../contract';
import type { FogUniforms } from '../../outOfSight';
import { Stage } from '../stage';

// The clouds' picture is of no interest here, and never comes.
globalThis.fetch = () => new Promise(() => {});
const fog: FogUniforms = { uTiles: { value: new Texture() }, uSize: { value: new Vector2(80, 80) }, uDaylight: { value: 1 }, uAtEyeLevel: { value: 0 }, uMapped: { value: 0 } };
const terrain = { heightAt: () => 0, waterLevel: -1, fog } as unknown as Terrain;
const stage = new Stage({ terrain, quality: 'medium', reducedMotion: true, sceneDepth: new Texture(), veils: [], camera: {}, env: {} } as unknown as ModuleContext);
for (const { material } of [stage.scars.mesh, stage.scars.bare]) {
  for (const name of Object.keys(fog) as (keyof FogUniforms)[]) assert.equal(material.uniforms[name], fog[name], `scars do not follow the fog of the terrain (${name})`);
  assert.ok('FOGGED' in material.defines && /#ifdef FOGGED[^#]*outOfSight\( c\.rgb \)/.test(material.fragmentShader), 'scars are drawn as if in plain sight: they glow through the fog of war');
}
console.log('scars: ok');
