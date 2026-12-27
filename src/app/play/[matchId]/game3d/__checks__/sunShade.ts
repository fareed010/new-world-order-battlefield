/** Shadows are sampled at the same places as three samples them, with one turn a pixel: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { PerspectiveCamera, ShaderChunk } from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { FittedSunShadow } from '../sky/shadow';
import { oneTurn } from '../sunShade';
import { LEG_SHADE } from '../units/shader';

const theirs = ShaderChunk.shadowmap_pars_fragment;
const ours = oneTurn(theirs);
const between = (s: string) => s.slice(s.indexOf('float getShadow( sampler2DShadow'), s.indexOf('#elif', s.indexOf('float getShadow( sampler2DShadow')));
const body = between(ours);
assert.ok(!body.includes('vogelDiskSample'), 'a sample still turns by itself');
assert.equal(ours.replace(body, ''), theirs.replace(between(theirs), ''), 'more than the soft edge was changed');

// The matrix and the places as the shader has them, against three's own formula, all the way round.
const places = [...body.matchAll(/turned \* vec2\( (-?[\d.]+), (-?[\d.]+) \)/g)].map((m) => [Number(m[1]), Number(m[2])]);
assert.equal(places.length, 5);
const [cols] = [...body.matchAll(/mat2\( (.+) \);/g)].map((m) => m[1].split(',').map((t) => t.trim()));
assert.deepEqual(cols, ['turn.x * radius.x', 'turn.y * radius.y', '- turn.y * radius.x', 'turn.x * radius.y']);
const radius = [0.3, 0.7];
for (let phi = 0; phi < 6.28; phi += 0.37) {
  const [c, s] = [Math.cos(phi), Math.sin(phi)];
  places.forEach(([x, y], i) => {
    const r = Math.sqrt((i + 0.5) / 5);
    const theta = i * 2.399963229728653 + phi;
    assert.ok(Math.abs(c * radius[0] * x - s * radius[0] * y - Math.cos(theta) * r * radius[0]) < 1e-6);
    assert.ok(Math.abs(s * radius[1] * x + c * radius[1] * y - Math.sin(theta) * r * radius[1]) < 1e-6);
  });
}

// A group of four pixels ends up with one value, their mean.
const shared = (four: number[][]) => {
  const across = four.map((row) => row.map((v, x) => v - (row[1] - row[0]) * (x - 0.5)));
  return across.map((row, y) => row.map((v, x) => v - (across[1][x] - across[0][x]) * (y - 0.5)));
};
for (const v of shared([[0, 1], [0.2, 0.4]]).flat()) assert.ok(Math.abs(v - 0.4) < 1e-9);
assert.match(body, /shadow -= dFdx\( shadow \) \* side\.x;\s*shadow = clamp\( shadow - dFdy\( shadow \) \* side\.y/);
assert.throws(() => oneTurn('float getShadow() {}'), /no longer/);

// Whoever rides behind a soldier sees the shadow of his legs: narrower than two texels of the sun's map it is lost, and he seems to hover.
const [SHIN_M, TILES_PER_M, MAP] = [0.13, 0.15, 1536];
const sunMap = new FittedSunShadow();
sunMap.mapSize.setScalar(MAP);
[sunMap.camera.near, sunMap.from, sunMap.to] = [0.1, 0.1, 45];
const sun = new SunLight();
sun.position.set(0.68, 0.69, 0.24);
sun.updateMatrixWorld();
const behind = new PerspectiveCamera(50, 16 / 9, 0.03, 900);
behind.updateMatrixWorld();
sunMap.updateMatrices(sun, behind);
const nearest = sunMap.getCamera(0);
const texel = (nearest.right - nearest.left) / MAP;
const across = (metres: number) => (metres * TILES_PER_M) / texel;
assert.ok(across(SHIN_M) < 2, 'a plain leg is wide enough by now: LEG_SHADE in units/shader.ts can go');
assert.ok(across(SHIN_M + 2 * LEG_SHADE) >= 2, `a soldier's leg is ${across(SHIN_M + 2 * LEG_SHADE).toFixed(1)} texels wide in the sun's map: he seems to hover over the shadow of his chest (LEG_SHADE in units/shader.ts)`);

console.log('sun shade check passed');
