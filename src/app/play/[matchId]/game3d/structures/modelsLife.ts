/** What moves about on a base: crew, forklifts, their loads, ore on its way in, and the earthworks round a yard. */

import type { Kit, P3 } from './kit';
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

/** Section of a bank: a shoulder level with the yard, then the slope. Levelled soil keeps its height for a node past the walls. */
const SECTION = [[0, 0], [0.38, -0.02], [1, -1]] as const;

/** Bank of the yard: a unit wide along X, falling one unit over one unit of +Z. Scaled to the ground it meets. */
export function bank(k: Kit): void {
  for (let i = 0; i + 1 < SECTION.length; i++) {
    const [[z0, y0], [z1, y1]] = [SECTION[i], SECTION[i + 1]];
    k.poly([[-0.5, y1, z1], [0.5, y1, z1], [0.5, y0, z0], [-0.5, y0, z0]], P.revetment);
    if (i > 0) for (const x of [-0.5, -0.25, 0, 0.25]) k.poly([[x, y1 + 0.03, z1], [x + 0.03, y1 + 0.03, z1], [x + 0.03, y0 + 0.03, z0], [x, y0 + 0.03, z0]], P.concrete);
    for (const s of [-1, 1]) {
      const face: P3[] = [[s * 0.5, y0, z0], [s * 0.5, -1, z0], [s * 0.5, y1, z1]];
      k.poly(s > 0 ? face.reverse() : face, P.revetment);
      if (y1 === -1) continue;
      const foot: P3[] = [[s * 0.5, -1, z0], [s * 0.5, -1, z1], [s * 0.5, y1, z1]];
      k.poly(s > 0 ? foot.reverse() : foot, P.revetment);
    }
  }
}

/** Where two banks meet: the same section swept round the +X +Z corner. */
export function bankCorner(k: Kit): void {
  const n = 5;
  const at = (i: number, [r, y]: readonly [number, number]): P3 => [Math.sin((i / n) * Math.PI * 0.5) * r, y, Math.cos((i / n) * Math.PI * 0.5) * r];
  for (let i = 0; i < n; i++) {
    k.poly([at(i, SECTION[1]), at(i + 1, SECTION[1]), [0, 0, 0]], P.revetment);
    k.poly([at(i, SECTION[2]), at(i + 1, SECTION[2]), at(i + 1, SECTION[1]), at(i, SECTION[1])], P.revetment);
  }
}

/** Ramp: a unit wide along X, falling one unit over one unit of +Z. */
export function ramp(k: Kit): void {
  k.poly([[-0.5, -1, 1], [0.5, -1, 1], [0.5, 0, 0], [-0.5, 0, 0]], P.asphalt);
  for (const s of [-1, 1]) k.poly([[s * 0.47 - 0.025, -0.985, 1], [s * 0.47 + 0.025, -0.985, 1], [s * 0.47 + 0.025, 0.015, 0], [s * 0.47 - 0.025, 0.015, 0]], P.lineYellow);
  k.poly([[0.5, -1, 1], [0.5, -1, 0], [0.5, 0, 0]], P.concreteDark);
  k.poly([[-0.5, -1, 0], [-0.5, -1, 1], [-0.5, 0, 0]], P.concreteDark);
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
