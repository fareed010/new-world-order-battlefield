/** Random numbers for looks only; the simulation has its own generator. */

let state = 0x1f2e3d4c;

/** 0..1 */
export function rand(): number {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
}
export const between = (a: number, b: number): number => a + (b - a) * rand();
/** -1..1 */
export const spread = (): number => rand() * 2 - 1;

function hash(x: number, y: number): number {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
}

/** Fractal value noise, 0..1. */
export function fractal(x: number, y: number, octaves: number): number {
  let sum = 0;
  let total = 0;
  for (let o = 0, w = 1; o < octaves; o++, w *= 0.5) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const u = (x - ix) ** 2 * (3 - 2 * (x - ix));
    const v = (y - iy) ** 2 * (3 - 2 * (y - iy));
    sum += w * ((hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u) * (1 - v) + (hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u) * v);
    total += w;
    x = x * 2.03 + 11.7;
    y = y * 2.03 + 4.1;
  }
  return sum / total;
}
