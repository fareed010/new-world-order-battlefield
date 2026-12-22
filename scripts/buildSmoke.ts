/**
 * Bakes public/fx/smoke.webp, the puffs of smoke and fire that fx/particles.ts draws:
 *
 *   npx tsx scripts/buildSmoke.ts
 *
 * Eight clouds, each a solid heap of billows sculpted from noise and lit inside its own volume from four sides,
 * so smoke shades itself. The picture is two panels, one above the other, of 4 x 2 clouds:
 *   upper: light from the right, from the left, from above
 *   lower: light from below, density (thin wisps go first as a puff wears away), heat (glowing cracks)
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/fx/smoke.webp');
const COLUMNS = 4;
const ROWS = 2;
/** Pixels of one cloud, and voxels along its side. */
const PIXELS = 256;
const N = 128;

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x ^ seed, 0x85ebca6b) ^ Math.imul(y + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(z + 0x1b873593, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Distance to the nearest scattered point, 0..1: round lobes with creases between them. */
function cells(x: number, y: number, z: number, seed: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let best = 9;
  for (let k = -1; k <= 1; k++)
    for (let j = -1; j <= 1; j++)
      for (let i = -1; i <= 1; i++) {
        const [cx, cy, cz] = [ix + i, iy + j, iz + k];
        const dx = cx + hash(cx, cy, cz, seed) - x;
        const dy = cy + hash(cx, cy, cz, seed + 1) - y;
        const dz = cz + hash(cx, cy, cz, seed + 2) - z;
        best = Math.min(best, dx * dx + dy * dy + dz * dz);
      }
  return Math.min(1, Math.sqrt(best));
}

function value(x: number, y: number, z: number, seed: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const s = (t: number) => t * t * (3 - 2 * t);
  const [u, v, w] = [s(x - ix), s(y - iy), s(z - iz)];
  const at = (i: number, j: number, k: number) => hash(ix + i, iy + j, iz + k, seed);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(mix(at(0, 0, 0), at(1, 0, 0), u), mix(at(0, 1, 0), at(1, 1, 0), u), v), mix(mix(at(0, 0, 1), at(1, 0, 1), u), mix(at(0, 1, 1), at(1, 1, 1), u), v), w);
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** One cloud: five channels of PIXELS x PIXELS (right, left, above, below, density, heat), 0..1. */
function cloud(seed: number): Float32Array[] {
  const density = new Float32Array(N ** 3);
  const crease = new Float32Array(N ** 3);
  for (let k = 0, i = 0; k < N; k++)
    for (let j = 0; j < N; j++)
      for (let l = 0; l < N; l++, i++) {
        const [x, y, z] = [((l + 0.5) / N) * 2 - 1, ((j + 0.5) / N) * 2 - 1, ((k + 0.5) / N) * 2 - 1];
        const r = Math.hypot(x, y, z);
        if (r > 0.97) continue;
        // The whole is bent out of round, then billows of three sizes swell its surface.
        const bent = (value(x * 1.7 + 7, y * 1.7, z * 1.7, seed + 40) - 0.5) * 0.5;
        const wx = x + (value(x * 3, y * 3, z * 3, seed + 50) - 0.5) * 0.22;
        const wy = y + (value(x * 3, y * 3 + 9, z * 3, seed + 51) - 0.5) * 0.22;
        const big = 1 - cells(wx * 2.1 + 5, wy * 2.1 + 5, z * 2.1 + 5, seed);
        const mid = 1 - cells(wx * 4.7 + 5, wy * 4.7 + 5, z * 4.7 + 5, seed + 10);
        const fine = 1 - cells(wx * 10 + 5, wy * 10 + 5, z * 10 + 5, seed + 20);
        const billow = big * 0.52 + mid * 0.31 + fine * 0.17;
        const depth = 0.54 - r + bent + (billow - 0.38) * 1.05;
        density[i] = clamp(depth * 5) * clamp((0.97 - r) * 9);
        crease[i] = clamp((0.62 - (big * 0.4 + mid * 0.42 + fine * 0.18)) * 3.2);
      }
  // Light left at every voxel after its way in from each side.
  const dim = 9 / N;
  const lights = [0, 1, 2, 3].map(() => new Float32Array(N ** 3));
  for (let k = 0; k < N; k++)
    for (let a = 0; a < N; a++) {
      const sums = [0, 0, 0, 0];
      for (let b = 0; b < N; b++) {
        const at = [k * N * N + a * N + (N - 1 - b), k * N * N + a * N + b, k * N * N + b * N + a, k * N * N + (N - 1 - b) * N + a];
        for (let s = 0; s < 4; s++) {
          sums[s] += density[at[s]] * dim;
          lights[s][at[s]] = Math.exp(-sums[s]) * 0.75 + Math.exp(-sums[s] * 0.25) * 0.25;
        }
      }
    }
  const out = Array.from({ length: 6 }, () => new Float32Array(PIXELS * PIXELS));
  const sample = (f: Float32Array, x: number, y: number, k: number): number => {
    const [ix, iy] = [Math.min(N - 2, Math.max(0, Math.floor(x))), Math.min(N - 2, Math.max(0, Math.floor(y)))];
    const [u, v] = [clamp(x - ix), clamp(y - iy)];
    const o = k * N * N + iy * N + ix;
    return (f[o] * (1 - u) + f[o + 1] * u) * (1 - v) + (f[o + N] * (1 - u) + f[o + N + 1] * u) * v;
  };
  for (let py = 0; py < PIXELS; py++)
    for (let px = 0; px < PIXELS; px++) {
      const x = ((px + 0.5) / PIXELS) * N - 0.5;
      const y = ((py + 0.5) / PIXELS) * N - 0.5;
      let through = 1;
      let thick = 0;
      const sum = [0, 0, 0, 0, 0];
      for (let k = 0; k < N; k++) {
        const d = sample(density, x, y, k);
        if (d <= 0) continue;
        thick += d / N;
        const a = 1 - Math.exp((-d * 34) / N);
        const w = through * a;
        for (let s = 0; s < 4; s++) sum[s] += w * sample(lights[s], x, y, k);
        sum[4] += w * sample(crease, x, y, k);
        through *= 1 - a;
      }
      const o = py * PIXELS + px;
      const seen = Math.max(1e-3, 1 - through);
      for (let s = 0; s < 4; s++) out[s][o] = seen > 0.004 ? sum[s] / seen : 0.85;
      out[4][o] = clamp(1 - Math.exp(-thick * 5.2)) ** 0.8;
      out[5][o] = seen > 0.004 ? sum[4] / seen : 0;
    }
  return out;
}

async function main(): Promise<void> {
  const width = COLUMNS * PIXELS;
  const panel = ROWS * PIXELS;
  const data = Buffer.alloc(width * panel * 2 * 3);
  for (let c = 0; c < COLUMNS * ROWS; c++) {
    const [right, left, above, below, density, heat] = cloud(1000 + c * 77);
    const [ox, oy] = [(c % COLUMNS) * PIXELS, Math.floor(c / COLUMNS) * PIXELS];
    for (let y = 0; y < PIXELS; y++)
      for (let x = 0; x < PIXELS; x++) {
        const from = y * PIXELS + x;
        const top = ((oy + y) * width + ox + x) * 3;
        const low = top + panel * width * 3;
        data[top] = right[from] * 255;
        data[top + 1] = left[from] * 255;
        data[top + 2] = above[from] * 255;
        data[low] = below[from] * 255;
        data[low + 1] = density[from] * 255;
        data[low + 2] = heat[from] * 255;
      }
  }
  mkdirSync(path.dirname(OUT), { recursive: true });
  const info = await sharp(data, { raw: { width, height: panel * 2, channels: 3 } }).webp({ quality: 88, smartSubsample: true }).toFile(OUT);
  console.log(`${path.relative(process.cwd(), OUT)}: ${info.width} x ${info.height}, ${(info.size / 1024).toFixed(0)} KB`);
}

void main();
