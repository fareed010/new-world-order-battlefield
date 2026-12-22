/** One small tiling noise texture that camouflage, dirt, wear and scorching are all read from. */

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { Mulberry32 } from '@/engine';

const SIZE = 256;

/** Sum of tiling value-noise octaves starting at `cells` cells across, stretched to fill 0..1. */
function octaves(seed: number, cells: number, count: number, gain: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 1;
  for (let o = 0; o < count; o++, cells *= 2, amp *= gain) {
    const rng = new Mulberry32(seed + o * 977);
    const grid = Float32Array.from({ length: cells * cells }, () => rng.nextU32() / 0xffffffff);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const [u, v] = [(x / SIZE) * cells, (y / SIZE) * cells];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const [a, b] = [u - i, v - j];
        const [s, t] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
        const [i2, j2] = [(i + 1) % cells, (j + 1) % cells];
        const top = grid[j * cells + i] * (1 - s) + grid[j * cells + i2] * s;
        const low = grid[j2 * cells + i] * (1 - s) + grid[j2 * cells + i2] * s;
        out[y * SIZE + x] += (top * (1 - t) + low * t) * amp;
      }
  }
  let [lo, hi] = [Infinity, -Infinity];
  for (const v of out) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
  return out.map((v) => (v - lo) / (hi - lo));
}

/** R: broad blotches. G: other blotches. B: fine grain. A: middle-scale grime. */
export function noiseTexture(): DataTexture {
  const channels = [octaves(11, 6, 4, 0.42), octaves(29, 7, 4, 0.42), octaves(47, 48, 3, 0.8), octaves(83, 12, 4, 0.7)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(channels[c][i] * 255);
  const t = new DataTexture(data, SIZE, SIZE, RGBAFormat, UnsignedByteType);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
