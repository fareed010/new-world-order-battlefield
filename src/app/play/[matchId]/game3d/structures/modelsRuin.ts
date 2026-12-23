/** Broken pieces of buildings: roof sections hanging into a hole, wreckage at the foot of a wall, flying chunks. */

import type { Kit, P3, Surface } from './kit';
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
const SPECK = [0, 0.048, 0.07, 0.13] as const;

const dice = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The mound under a heap: about one tile across, no two sides alike, running out into the ground. Returns its height. */
function mound(k: Kit, turn: number): (x: number, z: number) => number {
  const rim = (a: number) => 0.45 + 0.055 * Math.sin(a * 2 + turn) + 0.045 * Math.sin(a * 3 + turn * 2.3) + 0.03 * Math.sin(a * 7 + turn);
  const height = (x: number, z: number) => {
    const r = Math.hypot(x, z) / rim(Math.atan2(z, x));
    return 0.088 * Math.max(0, 1 - r) ** 0.8 * (0.72 + 0.28 * Math.sin(x * 13 + z * 9 + turn)) + 0.006;
  };
  const sides = k.level > 1 ? 9 : 16;
  const rings = k.level > 1 ? [0.5, 1] : [0.25, 0.5, 0.76, 1];
  const p = (j: number, i: number): P3 => {
    const a = ((i % sides) / sides) * Math.PI * 2;
    const r = rim(a) * rings[j];
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    return [x, j === rings.length - 1 ? -0.05 : height(x, z) + Math.sin(i * 12.9 + j * 78.2) * 0.009, z];
  };
  for (let i = 0; i < sides; i++) {
    k.poly([[0, height(0, 0), 0], p(0, i + 1), p(0, i)], P.gravel);
    for (let j = 1; j < rings.length; j++) {
      k.poly([p(j - 1, i), p(j - 1, i + 1), p(j, i + 1)], P.gravel);
      k.poly([p(j - 1, i), p(j, i + 1), p(j, i)], P.gravel);
    }
  }
  return height;
}

/** Broken plates and lumps strewn over a mound, thinning out past its edge. */
function strew(k: Kit, r: () => number, height: (x: number, z: number) => number, count: number, big: number, mats: readonly Surface[]): void {
  for (let i = 0; i < count; i++) {
    const large = i < big;
    const [a, far] = [r() * 6.28, large ? r() * 0.3 : r() ** 0.8 * 0.62];
    const [x, z] = [Math.cos(a) * far, Math.sin(a) * far];
    const lean = (r() - 0.5) * (large ? 0.42 : 1);
    const [w, t, d] = large ? [0.16 + r() * 0.2, 0.02 + r() * 0.016, 0.1 + r() * 0.14] : [0.022 + r() ** 2 * 0.1, 0.012 + r() * 0.034, 0.018 + r() ** 2 * 0.08];
    const [yaw, m, skew] = [r() * 6.28, mats[Math.floor(r() * mats.length)], (r() - 0.5) * 0.5 * w];
    if (Math.max(w, d) < SPECK[k.level]) continue;
    // Broken, not sawn: no two edges are parallel.
    k.at(x, height(x, z) - 0.006, z, yaw, () => {
      const rise = lean * w * 0.5;
      const top: P3[] = [[-w / 2, t - rise, d / 2], [w / 2, t + rise, d / 2 - Math.abs(skew)], [w / 2 - Math.abs(skew), t + rise, -d / 2], [-w / 2 + skew * 0.4, t - rise, -d / 2 + skew * 0.3]];
      k.poly(top, m);
      for (let e = 0; e < 4; e++) {
        const [p, q] = [top[e], top[(e + 1) % 4]];
        k.poly([[p[0], p[1] - t, p[2]], [q[0], q[1] - t, q[2]], q, p], m);
      }
      if (!large) return;
      for (const s of [-0.3, 0, 0.3]) k.bar([w / 2 - 0.02, rise + t / 2, s * d], [w / 2 + 0.05 + s * 0.05, rise + t / 2 + 0.015, s * d * 1.2], 0.004, P.rust, 3);
    });
  }
}

/** A length of steel that was straight once. */
function bent(k: Kit, r: () => number, height: (x: number, z: number) => number, long: number, radius: number, m: Surface): void {
  let [a, x, z] = [r() * 6.28, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5];
  const lift = 0.02 + r() * 0.05;
  let from: P3 = [x, height(x, z), z];
  for (let i = 1; i <= 3; i++) {
    x += (Math.cos(a) * long) / 3;
    z += (Math.sin(a) * long) / 3;
    a += (r() - 0.5) * 1.3;
    const to: P3 = [x, Math.min(0.145, height(x, z) + lift * Math.sin(i * 1.05)), z];
    k.bar(from, to, radius, m, 4);
    from = to;
  }
}

/**
 * A heap of broken masonry, about a tile across. What is left of a building can be walked and driven over, so once
 * somebody is on it nothing in it stands higher than a soldier's shin (ruins.ts draws it taller until then).
 */
export function wreckage(k: Kit): void {
  const r = dice(11);
  const height = mound(k, 0.7);
  strew(k, r, height, 76, 7, [P.concreteDark, P.panel, P.concreteDark, P.plaster, P.concrete, P.brick, P.roof, P.panelDark, P.concrete]);
  for (let i = 0; i < 7; i++) bent(k, r, height, 0.2 + r() * 0.2, 0.004 + r() * 0.003, P.rust);
}

/** The same of a building of steel: torn sheets, bent girders and pipes. */
export function scrap(k: Kit): void {
  const r = dice(29);
  const height = mound(k, 3.1);
  strew(k, r, height, 38, 0, [P.concreteDark, P.plate, P.rust, P.ownTrim]);
  for (let i = 0; i < 9; i++) {
    const [a, far, w, d] = [r() * 6.28, r() * 0.38, 0.13 + r() * 0.19, 0.09 + r() * 0.12];
    const [x, z, crease, curl] = [Math.cos(a) * far, Math.sin(a) * far, (r() - 0.3) * 0.05, r() * 0.04];
    const m = [P.steel, P.steelRoof, P.ownCladding, P.steelBlue, P.rust][Math.floor(r() * 5)];
    // A sheet folded along its middle, seen from both sides.
    k.at(x, height(x, z) + 0.012, z, r() * 6.28, () => {
      const [p, q, s, t, u, v]: P3[] = [[-w / 2, 0, d / 2], [0, crease, d / 2], [w / 2, curl, d * 0.4], [w / 2, curl * 0.4, -d / 2], [0.02, crease, -d / 2], [-w / 2, 0.01, -d * 0.42]];
      for (const face of [[p, q, u, v], [q, s, t, u]]) {
        k.poly(face, m);
        k.poly([...face].reverse(), P.rust);
      }
    });
  }
  for (let i = 0; i < 6; i++) bent(k, r, height, 0.4 + r() * 0.35, 0.009 + r() * 0.006, i % 3 ? P.rust : P.bare);
  for (let i = 0; i < 6; i++) bent(k, r, height, 0.25 + r() * 0.2, 0.004, P.rust);
}
