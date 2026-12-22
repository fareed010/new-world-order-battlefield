/** What moves about on a base: crew, forklifts, their loads, and ore on its way in. */

import type { Kit, P3, Surface } from './kit';
import { PAINT as P } from './props';

/** Ground covered by one full swing of both legs, in tiles. */
export const STRIDE = 0.17;
const FORKLIFT_WHEEL = 0.03;
/** How far the forks rise when the look's door value is 1, and where a load sits on them. */
export const FORK = { lift: 0.13, reach: 0.215, low: 0.018 } as const;

/** What the lamps of a yard throw on whoever moves about in it at night. */
const YARD_LIGHT: P3 = [0.15, 0.55, 0.12];

/** A worker in a hard hat and high-visibility vest, walking towards +X. The clock is radians of stride. */
export function worker(k: Kit): void {
  k.lamp(YARD_LIGHT, 0.4);
  const hip = 0.112;
  const limb = (z: number, phase: number, y: number, build: () => void, swing: number) => k.moving('rock', [0, y, z], [swing, 1, phase], build);
  for (const s of [-1, 1]) {
    const z = s * 0.018;
    limb(z, s > 0 ? 0 : Math.PI, hip, () => {
      k.box(0, 0.014, z, 0.027, hip - 0.012, 0.027, P.navy, { bottom: false });
      k.box(0.008, 0, z, 0.045, 0.017, 0.026, P.black);
    }, 0.55);
    const zz = s * 0.044;
    limb(zz, s > 0 ? Math.PI : 0, 0.186, () => {
      k.box(0.004, 0.098, zz, 0.021, 0.09, 0.021, P.orange, { bottom: false });
      k.box(0.008, 0.083, zz, 0.018, 0.018, 0.018, P.skin, { bottom: true });
    }, 0.5);
  }
  k.box(0, hip - 0.006, 0, 0.036, 0.09, 0.066, P.orange, { bevel: 0.007 });
  k.box(0, hip + 0.028, 0, 0.039, 0.012, 0.069, P.white, { bottom: true });
  k.box(0, hip + 0.082, 0, 0.018, 0.016, 0.018, P.skin);
  k.box(0.003, hip + 0.094, 0, 0.03, 0.03, 0.028, P.skin, { bevel: 0.006 });
  k.cylinder(0, hip + 0.115, 0, 0.022, 0.018, P.team, 8, 0.013);
  k.box(0.012, hip + 0.114, 0, 0.04, 0.005, 0.034, P.team, { bottom: true });
}

/** A closed skin over oval rings, from the bottom up: [y, half length along X, half width along Z, X of its middle]. */
function skin(k: Kit, rings: readonly (readonly [number, number, number, number])[], m: Surface, z = 0, sides = 10): void {
  const at = ([y, a, b, x]: (typeof rings)[number], i: number): P3 => [x + Math.cos((i / sides) * Math.PI * 2) * a, y, z + Math.sin((i / sides) * Math.PI * 2) * b];
  for (let i = 0; i < sides; i++) {
    for (let j = 0; j + 1 < rings.length; j++) k.poly([at(rings[j], i), at(rings[j + 1], i), at(rings[j + 1], i + 1), at(rings[j], i + 1)], m);
  }
  const top = rings[rings.length - 1];
  k.poly(Array.from({ length: sides }, (_, i) => at(top, sides - i)), m);
}

/** The same worker as `worker` for somebody standing next to him: a body, a face, gloves and boots. */
export function workerClose(k: Kit): void {
  k.lamp(YARD_LIGHT, 0.4);
  const hip = 0.112;
  for (const s of [-1, 1]) {
    const z = s * 0.017;
    k.moving('rock', [0, hip, z], [0.55, 1, s > 0 ? 0 : Math.PI], () => {
      skin(k, [[0.02, 0.011, 0.011, -0.001], [0.05, 0.0135, 0.0125, -0.002], [0.066, 0.0125, 0.012, 0.001], [0.1, 0.0175, 0.0155, 0], [hip + 0.006, 0.018, 0.016, 0]], P.navy, z, 8);
      skin(k, [[0.003, 0.024, 0.0125, 0.008], [0.012, 0.023, 0.0125, 0.007], [0.02, 0.014, 0.012, 0], [0.032, 0.013, 0.0125, -0.001]], P.black, z, 8);
      k.box(0.008, 0, z, 0.05, 0.004, 0.026, P.dark);
    });
    const arm = s * 0.041;
    k.moving('rock', [0, 0.186, arm], [0.5, 1, s > 0 ? Math.PI : 0], () => {
      k.bar([0, 0.186, arm], [-0.004, 0.146, arm + s * 0.004], 0.0125, P.orange, 8, 0.0105);
      skin(k, [[0.183, 0.0128, 0.0128, 0], [0.191, 0.0105, 0.0105, 0], [0.196, 0.005, 0.005, 0]], P.orange, arm, 8);
      k.bar([-0.004, 0.148, arm + s * 0.004], [0.012, 0.108, arm + s * 0.002], 0.0105, P.orange, 8, 0.008);
      k.bar([0.0085, 0.118, arm + s * 0.0025], [0.0105, 0.1125, arm + s * 0.0022], 0.0102, P.white, 8);
      skin(k, [[0.09, 0.005, 0.0045, 0.018], [0.098, 0.0095, 0.006, 0.0155], [0.11, 0.0085, 0.007, 0.012]], P.yellow, arm + s * 0.002, 6);
    });
  }
  // Trousers' seat, vest with its bands, shoulders.
  skin(k, [[hip - 0.012, 0.017, 0.029, 0], [hip + 0.006, 0.02, 0.033, 0]], P.navy);
  skin(k, [[hip + 0.002, 0.021, 0.034, 0], [hip + 0.026, 0.0205, 0.0315, 0.001], [hip + 0.058, 0.0235, 0.036, 0.002], [hip + 0.076, 0.0205, 0.04, 0], [hip + 0.087, 0.012, 0.024, 0]], P.orange, 0, 12);
  skin(k, [[hip + 0.024, 0.0216, 0.0326, 0.001], [hip + 0.034, 0.0222, 0.034, 0.0013]], P.white, 0, 12);
  for (const s of [-1, 1]) {
    k.poly([[0.0232, hip + 0.034, s * 0.014 + 0.004], [0.0232, hip + 0.034, s * 0.014 - 0.004], [0.0245, hip + 0.066, s * 0.015 - 0.004], [0.0245, hip + 0.066, s * 0.015 + 0.004]], P.white);
    k.poly([[-0.0218, hip + 0.034, s * 0.014 - 0.004], [-0.0218, hip + 0.034, s * 0.014 + 0.004], [-0.0225, hip + 0.066, s * 0.015 + 0.004], [-0.0225, hip + 0.066, s * 0.015 - 0.004]], P.white);
  }
  // Neck, head, safety glasses, hard hat with its peak.
  skin(k, [[hip + 0.08, 0.0085, 0.0085, 0], [hip + 0.1, 0.008, 0.008, 0.001]], P.skin, 0, 8);
  skin(k, [[hip + 0.093, 0.008, 0.007, 0.006], [hip + 0.099, 0.0135, 0.0105, 0.003], [hip + 0.111, 0.0165, 0.0135, 0.002], [hip + 0.122, 0.0165, 0.014, 0.001]], P.skin);
  k.box(0.019, hip + 0.104, 0, 0.006, 0.008, 0.005, P.skin, { bottom: true });
  k.box(0.0145, hip + 0.111, 0, 0.007, 0.006, 0.022, P.black, { bottom: true });
  for (const s of [-1, 1]) k.box(0.001, hip + 0.105, s * 0.0145, 0.007, 0.01, 0.003, P.skin, { bottom: true });
  skin(k, [[hip + 0.118, 0.0205, 0.0175, 0], [hip + 0.126, 0.0195, 0.0165, 0], [hip + 0.135, 0.0145, 0.012, 0], [hip + 0.139, 0.006, 0.005, 0]], P.team, 0, 12);
  skin(k, [[hip + 0.117, 0.022, 0.0175, 0.006], [hip + 0.12, 0.021, 0.017, 0.006]], P.team, 0, 12);
}

/** Counterbalance forklift driving towards +X. The clock is minus the distance driven; the door value lifts the forks. */
export function forklift(k: Kit): void {
  k.lamp(YARD_LIGHT, 0.4);
  k.box(-0.035, 0.028, 0, 0.21, 0.062, 0.125, P.yellow, { bevel: 0.01 });
  k.box(-0.115, 0.04, 0, 0.06, 0.085, 0.12, P.dark, { bevel: 0.012 });
  k.box(-0.02, 0.088, 0, 0.055, 0.02, 0.07, P.black);
  k.box(-0.048, 0.1, 0, 0.014, 0.05, 0.07, P.black);
  for (const x of [-0.085, 0.05]) for (const z of [-0.052, 0.052]) k.bar([x, 0.085, z], [x * 0.85, 0.245, z], 0.005, P.dark);
  k.box(-0.014, 0.243, 0, 0.14, 0.012, 0.12, P.dark, { bottom: true });
  k.box(-0.07, 0.255, 0, 0.014, 0.018, 0.014, P.amber);
  // Driver.
  k.box(-0.022, 0.108, 0, 0.034, 0.066, 0.056, P.orange, { bevel: 0.006 });
  k.box(-0.018, 0.176, 0, 0.026, 0.03, 0.026, P.skin);
  k.cylinder(-0.018, 0.2, 0, 0.02, 0.016, P.team, 8, 0.012);
  for (const s of [-1, 1]) k.bar([-0.018, 0.158, s * 0.026], [0.04, 0.135, s * 0.012], 0.007, P.orange);
  // Mast.
  for (const z of [-0.036, 0.036]) k.box(0.083, 0.012, z, 0.014, 0.225, 0.01, P.dark);
  for (const y of [0.11, 0.228]) k.box(0.083, y, 0, 0.012, 0.01, 0.075, P.dark, { bottom: true });
  k.moving('slide', [0, 0, 0], [0, FORK.lift, 0], () => {
    k.box(0.097, 0.012, 0, 0.01, 0.075, 0.1, P.bare);
    for (const z of [-0.032, 0.032]) k.box(0.165, 0.008, z, 0.135, 0.008, 0.016, P.bare, { bottom: true });
  });
  for (const [x, z] of [[0.052, 0.063], [0.052, -0.063], [-0.1, 0.06], [-0.1, -0.06]]) {
    k.moving('spin', [x, FORKLIFT_WHEEL, z], [2, 1 / FORKLIFT_WHEEL], () => {
      k.bar([x, FORKLIFT_WHEEL, z - 0.013], [x, FORKLIFT_WHEEL, z + 0.013], FORKLIFT_WHEEL, P.black, 10);
      for (const s of [-1, 1]) k.box(x, FORKLIFT_WHEEL - 0.013, z + s * 0.0135, 0.026, 0.026, 0.002, P.pale);
    });
  }
}

/** A palletised load. */
export function load(k: Kit): void {
  k.lamp(YARD_LIGHT, 0.4);
  for (const z of [-0.04, 0, 0.04]) k.box(0, 0, z, 0.115, 0.014, 0.014, P.wood);
  k.box(0, 0.014, 0, 0.12, 0.007, 0.105, P.wood);
  k.box(0, 0.021, 0, 0.1, 0.075, 0.09, P.olive, { bevel: 0.006 });
  k.box(0, 0.05, 0, 0.103, 0.012, 0.093, P.team, { bottom: true });
}

/** One lump of ore. */
export function lump(k: Kit): void {
  const n = 5;
  const ring = (y: number, r: number, turn: number): P3[] => Array.from({ length: n }, (_, i) => [Math.cos((i / n) * 6.283 + turn) * r * (1 + 0.25 * Math.sin(i * 4.1)), y, -Math.sin((i / n) * 6.283 + turn) * r]);
  const [low, high] = [ring(0, 0.026, 0), ring(0.028, 0.02, 0.5)];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    k.poly([low[i], low[j], high[i]], P.ore);
    k.poly([low[j], high[j], high[i]], P.ore);
    k.poly([high[i], high[j], [0, 0.044, 0]], P.ore);
  }
}

/** Belt of the mobile loader: from the pit beside the harvester up over the yard's edge, along +X. */
export const LOADER = { from: [-0.17, 0.1], to: [0.36, 0.36], pit: [-0.22, 0.1] } as const;
export function loader(k: Kit): void {
  const [[x0, y0], [x1, y1]] = [LOADER.from, LOADER.to];
  k.bar([x0, y0 - 0.012, 0], [x1, y1 - 0.012, 0], 0.062, P.black, 4);
  for (const s of [-1, 1]) {
    k.bar([x0, y0 + 0.02, s * 0.062], [x1, y1 + 0.02, s * 0.062], 0.016, P.yellow);
    k.bar([0.02, 0.0, s * 0.075], [0.16, 0.245, s * 0.05], 0.011, P.dark);
    k.bar([0.02, 0.035, s * 0.075], [0.02, 0.035, s * 0.105], 0.035, P.black, 10);
  }
  const [px, h] = LOADER.pit;
  for (const s of [-1, 1]) k.poly(s > 0
    ? [[px - 0.07, h - 0.06, 0.07], [px + 0.07, h - 0.06, 0.07], [px + 0.1, h + 0.02, 0.12], [px - 0.1, h + 0.02, 0.12]]
    : [[px + 0.07, h - 0.06, -0.07], [px - 0.07, h - 0.06, -0.07], [px - 0.1, h + 0.02, -0.12], [px + 0.1, h + 0.02, -0.12]], P.yellow);
  k.poly([[px - 0.07, h - 0.06, -0.07], [px - 0.07, h - 0.06, 0.07], [px - 0.1, h + 0.02, 0.12], [px - 0.1, h + 0.02, -0.12]], P.yellow);
  k.box(px, 0, 0, 0.13, h - 0.055, 0.12, P.dark);
  k.box(px, h - 0.05, 0, 0.14, 0.03, 0.16, P.copper);
}

/** Helicopter on the pad before its blades and doors are fitted, nose towards +X. */
export function airframe(k: Kit): void {
  k.extrude([[-0.12, 0.07], [0.24, 0.07], [0.31, 0.1], [0.29, 0.135], [0.17, 0.2], [0.07, 0.235], [-0.12, 0.235], [-0.17, 0.17]], -0.062, 0.062, P.olive);
  k.poly([[0.292, 0.137, 0.063], [0.172, 0.202, 0.063], [0.172, 0.15, 0.063]], P.glass);
  k.poly([[0.172, 0.202, -0.063], [0.292, 0.137, -0.063], [0.172, 0.15, -0.063]], P.glass);
  k.poly([[0.292, 0.138, 0.055], [0.292, 0.138, -0.055], [0.173, 0.203, -0.055], [0.173, 0.203, 0.055]], P.glass);
  k.bar([-0.12, 0.19, 0], [-0.52, 0.205, 0], 0.042, P.olive, 8, 0.02);
  k.extrudeAt(-0.52, 0.19, 0, [[-0.03, 0], [0.05, 0], [-0.02, 0.14], [-0.07, 0.14]], 0.014, P.team);
  k.box(0, 0.235, 0, 0.2, 0.04, 0.09, P.bare, { bevel: 0.012 });
  k.bar([0.02, 0.27, 0], [0.02, 0.325, 0], 0.012, P.bare, 8);
  for (const s of [-1, 1]) {
    k.box(0.0, 0.13, s * 0.115, 0.07, 0.014, 0.11, P.olive, { bottom: true });
    k.bar([-0.05, 0.115, s * 0.15], [0.08, 0.115, s * 0.15], 0.022, P.dark, 8);
    k.bar([-0.14, 0.012, s * 0.09], [0.2, 0.012, s * 0.09], 0.009, P.dark);
    for (const x of [-0.07, 0.13]) k.bar([x, 0.012, s * 0.09], [x, 0.08, s * 0.045], 0.007, P.dark);
  }
  // Open engine panel with work going on, and a stand beside it.
  k.box(-0.05, 0.25, 0.048, 0.07, 0.02, 0.004, P.weld);
  for (const x of [-0.12, 0.02]) for (const z of [0.2, 0.3]) k.bar([x, 0, z], [x, 0.13, z], 0.006, P.yellow);
  k.box(-0.05, 0.13, 0.25, 0.17, 0.01, 0.12, P.tread, { bottom: true });
}

/** Tank hull on stands in a workshop, nose towards +Z. */
export function hullOnStands(k: Kit, x: number, y: number, z: number): void {
  for (const sx of [-1, 1]) {
    for (const sz of [-0.2, 0.2]) k.box(x + sx * 0.1, y, z + sz, 0.05, 0.08, 0.05, P.yellow);
    k.box(x + sx * 0.15, y + 0.08, z, 0.07, 0.07, 0.68, P.bayDark);
    for (let i = 0; i < 5; i++) k.bar([x + sx * 0.12, y + 0.085, z - 0.26 + i * 0.13], [x + sx * 0.2, y + 0.085, z - 0.26 + i * 0.13], 0.045, P.bayDark, 8);
  }
  k.box(x, y + 0.1, z, 0.25, 0.1, 0.72, P.primer, { bevel: 0.02, bottom: true });
  k.box(x, y + 0.2, z - 0.05, 0.2, 0.02, 0.3, P.bayDark);
  k.box(x + 0.1, y + 0.195, z + 0.3, 0.018, 0.018, 0.018, P.weld);
  // Turret on the hoist above.
  for (const s of [-0.09, 0.09]) k.bar([x + s, y + 0.42, z - 0.05], [x + s, y + 0.66, z - 0.05], 0.004, P.black);
  k.box(x, y + 0.34, z - 0.07, 0.22, 0.09, 0.28, P.primer, { bevel: 0.02, bottom: true });
  k.bar([x, y + 0.385, z + 0.05], [x, y + 0.385, z + 0.5], 0.016, P.bare, 8);
}
