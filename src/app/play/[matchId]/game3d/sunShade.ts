/**
 * The soft edge of a shadow, worked out once a pixel instead of five times. Reading the shadow map is the dearest part
 * of a frame seen from above; three turns each of its five samples with a sine and a cosine of its own. Here one turn
 * serves all five, over the same places. The turn differs from pixel to pixel, which close up shows as a fine grid over a
 * soft edge: four pixels that are worked out together share what they found.
 */

import { ShaderChunk } from 'three';

/** `lift`: how far over a surface its shadow is looked up, in tiles, so that nothing shades itself. `soft`: half the width of a shadow's edge, in texels of the map. */
export const SUN_EDGE = { lift: 0.012, soft: 1.6 } as const;

const SAMPLES = 5;
const GOLDEN_ANGLE = 2.399963229728653;
const THEIRS = (i: number) => `vogelDiskSample( ${i}, ${SAMPLES}, phi ) * radius`;
const PHI = 'float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;';

const END = 'return mix( 1.0, shadow, shadowIntensity );';
/** The mean of a pixel and its neighbours in the group of four, by what the graphics card knows of them already. */
const SHARED = `vec2 side = mod( floor( gl_FragCoord.xy ), 2.0 ) - 0.5;
			shadow -= dFdx( shadow ) * side.x;
			shadow = clamp( shadow - dFdy( shadow ) * side.y, 0.0, 1.0 );
			${END}`;

/** Where sample `i` lies on the disk before it is turned. */
function place(i: number): string {
  const r = Math.sqrt((i + 0.5) / SAMPLES);
  return `vec2( ${(Math.cos(i * GOLDEN_ANGLE) * r).toFixed(7)}, ${(Math.sin(i * GOLDEN_ANGLE) * r).toFixed(7)} )`;
}

/** The chunk with one turn for all samples. An error when three no longer writes it this way. */
export function oneTurn(chunk: string): string {
  // A sun, lamps and spots share getShadow; the shadows of point lights are read differently and stay as they are.
  const start = chunk.indexOf('float getShadow( sampler2DShadow');
  const end = chunk.indexOf('#elif', start);
  let body = chunk.slice(start, end);
  const has = start >= 0 && end > start && body.includes(PHI) && body.includes(END);
  if (!has || Array.from({ length: SAMPLES }, (_, i) => THEIRS(i)).some((s) => !body.includes(s))) throw new Error("three's shadow shader no longer samples its map where it did");
  body = body.replace(PHI, () => `${PHI}\n\t\t\t\tvec2 turn = vec2( cos( phi ), sin( phi ) );\n\t\t\t\tmat2 turned = mat2( turn.x * radius.x, turn.y * radius.y, - turn.y * radius.x, turn.x * radius.y );`);
  for (let i = 0; i < SAMPLES; i++) body = body.replace(THEIRS(i), () => `turned * ${place(i)}`);
  body = body.replace(END, () => SHARED);
  return chunk.slice(0, start) + body + chunk.slice(end);
}

let done = false;
/** Before the first material compiles. */
export function lightenShadows(): void {
  if (done) return;
  ShaderChunk.shadowmap_pars_fragment = oneTurn(ShaderChunk.shadowmap_pars_fragment);
  done = true;
}
