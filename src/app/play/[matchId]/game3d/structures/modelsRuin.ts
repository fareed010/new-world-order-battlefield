/** Broken pieces of buildings: roof sections hanging into a hole, wreckage at the foot of a wall, flying chunks. */

import type { Kit, P3 } from './kit';
import { PAINT as P } from './props';

/** A roof that has fallen in, for a hole of radius 1 centred on the origin with the roof at y = 0. */
export function roofWreck(k: Kit): void {
  const slab = (yaw: number, from: number, to: number, drop: number, width: number, skew: number, m: typeof P.roof) =>
    k.at(0, 0, 0, yaw, () => {
      const t = 0.07;
      const a: P3 = [from, -0.05, width / 2];
      const b: P3 = [from, -0.05, -width / 2];
      const c: P3 = [to, -drop - skew, -width * 0.36];
      const d: P3 = [to + 0.12, -drop + skew, width * 0.42];
      const low = ([x, y, z]: P3): P3 => [x, y - t, z];
      k.poly([a, b, c, d], m);
      k.poly([low(a), low(d), low(c), low(b)], P.concreteDark);
      k.poly([d, c, low(c), low(d)], P.concrete);
      k.poly([a, d, low(d), low(a)], P.concrete);
      k.poly([c, b, low(b), low(c)], P.concrete);
      // Reinforcement torn out of the end.
      for (const z of [-0.2, 0.05, 0.27]) k.bar([to + 0.05, -drop - 0.03, z * width], [to - 0.16, -drop - 0.12 + z * 0.3, z * width + 0.04], 0.012, P.rust, 3);
    });
  slab(0.3, 1.02, 0.2, 0.75, 0.8, 0.08, P.roof);
  slab(1.75, 0.98, 0.34, 0.5, 0.62, -0.1, P.roof);
  slab(3.1, 1.02, 0.1, 0.95, 0.9, 0.12, P.steelRoof);
  slab(4.6, 0.96, 0.4, 0.42, 0.55, 0.06, P.roof);
  k.bar([-0.95, -0.1, 0.45], [0.7, -0.62, 0.2], 0.035, P.rust);
  k.bar([0.3, -0.08, -0.98], [0.05, -0.8, 0.5], 0.035, P.rust);
  k.bar([-0.7, -0.09, -0.65], [0.2, -0.4, -0.1], 0.028, P.dark);
}

/** Pieces of wall and frame, about one unit long, tumbling or lying. */
export function chunk(k: Kit): void {
  const outline = [[-0.5, -0.12], [0.42, -0.16], [0.5, 0.02], [0.2, 0.17], [-0.36, 0.14]] as const;
  k.extrude(outline, -0.3, 0.26, P.concrete, P.concreteDark);
  k.bar([0.4, 0, 0.1], [0.74, 0.1, 0.18], 0.025, P.rust, 3);
  k.bar([0.4, -0.04, -0.12], [0.68, -0.12, -0.2], 0.025, P.rust, 3);
}

/** Lumps smaller than this are left out of the coarser models: about two pixels. */
const SPECK = [0, 0.04, 0.065, 0.13] as const;

/**
 * Low wreckage over one tile. What is left of a building can be walked and driven over, so nothing here stands
 * higher than a soldier's shin once it is drawn at its settled height.
 */
export function wreckage(k: Kit): void {
  let s = 11;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const height = (x: number, z: number) => 0.1 * Math.max(0, 1 - (x * x + z * z) * 2.8) * (0.65 + 0.35 * Math.sin(x * 11 + z * 7)) + 0.012;
  const n = 7;
  const p = (a: number, b: number): P3 => {
    const [x, z] = [(a / n - 0.5) * 1.06, (b / n - 0.5) * 1.06];
    const w = Math.sin(a * 12.9 + b * 78.2) * 0.03;
    const edge = a === 0 || b === 0 || a === n || b === n;
    return [x + w, edge ? -0.05 : height(x, z) + w * 0.4, z - w];
  };
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const [a, b, c, d] = [p(i, j + 1), p(i + 1, j + 1), p(i + 1, j), p(i, j)];
      k.poly([a, b, c], P.gravel);
      k.poly([a, c, d], P.gravel);
    }
  }
  // A few big plates, many small lumps, thinning out past the edge of the tile.
  const mats = [P.concreteDark, P.concreteDark, P.panelDark, P.rust, P.concreteDark, P.brick, P.steelRoof, P.plate, P.concrete];
  for (let i = 0; i < 64; i++) {
    const big = i < 6;
    const reach = big ? 0.8 : 1.3;
    const [x, z] = [(r() + r() - 1) * 0.5 * reach, (r() + r() - 1) * 0.5 * reach];
    const lean = (r() - 0.5) * (big ? 0.35 : 1);
    const [w, t, d] = big ? [0.17 + r() * 0.2, 0.022 + r() * 0.02, 0.12 + r() * 0.12] : [0.025 + r() * 0.075, 0.014 + r() * 0.035, 0.02 + r() * 0.06];
    const [yaw, m] = [r() * 6.28, mats[Math.floor(r() * mats.length)]];
    if (Math.max(w, d) < SPECK[k.level]) continue;
    k.at(x, height(x, z) - 0.008, z, yaw, () =>
      k.extrude([[-w / 2, -lean * w * 0.5], [w / 2, lean * w * 0.5], [w / 2, lean * w * 0.5 + t], [-w / 2, -lean * w * 0.5 + t]], -d / 2, d / 2, m),
    );
  }
  for (let i = 0; i < 10; i++) {
    const [x, z, a] = [(r() - 0.5) * 0.8, (r() - 0.5) * 0.8, r() * 6.28];
    const y = height(x, z);
    k.bar([x, y - 0.02, z], [x + Math.cos(a) * 0.26, y + 0.01 + r() * 0.04, z + Math.sin(a) * 0.26], 0.006 + r() * 0.006, i % 3 ? P.rust : P.dark, 3);
  }
}
