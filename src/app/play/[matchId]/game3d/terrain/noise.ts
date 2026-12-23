/** Seeded 2D noise for scenery. Visual only: nothing here reaches the simulation. */

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise, -1..1. */
export function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy, seed);
  const b = hash(ix + 1, iy, seed);
  const c = hash(ix, iy + 1, seed);
  const d = hash(ix + 1, iy + 1, seed);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483629) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 15), 1597334677);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in space, -1..1. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [x - ix, y - iy, z - iz];
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const row = (j: number, k: number) => {
    const a = hash3(ix, iy + j, iz + k, seed);
    return a + (hash3(ix + 1, iy + j, iz + k, seed) - a) * u;
  };
  const [a, b, c, d] = [row(0, 0), row(1, 0), row(0, 1), row(1, 1)];
  const low = a + (b - a) * v;
  return (low + (c + (d - c) * v - low) * w) * 2 - 1;
}

/** Broken faces, about -1..1: space falls into irregular lumps, and each is cut by a plane that leans its own way. */
export function facets(x: number, y: number, z: number, seed: number): number {
  const [ix, iy, iz] = [Math.floor(x - 0.5), Math.floor(y - 0.5), Math.floor(z - 0.5)];
  let near = Infinity;
  let out = 0;
  for (let n = 0; n < 8; n++) {
    const [cx, cy, cz] = [ix + (n & 1), iy + ((n >> 1) & 1), iz + (n >> 2)];
    const [a, b, c] = [hash3(cx, cy, cz, seed), hash3(cx, cy, cz, seed + 1), hash3(cx, cy, cz, seed + 2)];
    const [dx, dy, dz] = [x - cx - 0.2 - 0.6 * a, y - cy - 0.2 - 0.6 * b, z - cz - 0.2 - 0.6 * c];
    const d = dx * dx + dy * dy + dz * dz;
    if (d >= near) continue;
    near = d;
    out = (b - 0.5) * 0.9 + (dx * (c - 0.5) + dy * (a - 0.5) + dz * (b - 0.5)) * 1.8;
  }
  return out;
}

export function fbm(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let o = 0; o < octaves; o++) {
    sum += noise2(x, y, seed + o * 17) * amp;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 4.3;
    amp *= 0.5;
  }
  return sum;
}

/** Mulberry32 as floats in 0..1. */
export function randomFrom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function smoothstep(lo: number, hi: number, v: number): number {
  const t = clamp01((v - lo) / (hi - lo));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
