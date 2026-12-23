/** Shadows are sampled at the same places as three samples them, with one turn a pixel: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { ShaderChunk } from 'three';
import { oneTurn } from '../sunShade';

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
assert.throws(() => oneTurn('float getShadow() {}'), /no longer/);

console.log('sun shade check passed');
