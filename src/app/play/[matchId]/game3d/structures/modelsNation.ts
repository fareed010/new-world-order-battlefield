/**
 * What tells one nation's base from another's: roof forms, made in a unit space (1 x 1 across, 1 high) and
 * stretched over any flat roof, and towers that stand in the yard. Surfaces named `own*` take the nation's finish.
 */

import type { Landmark, RoofForm } from '@/config/architecture';
import type { Kit, P3, Surface } from './kit';
import { PAINT as P } from './props';

const TAU = Math.PI * 2;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------
// Roofs
// ---------------------------------------------------------------------------

/** Two slopes meeting in a ridge along X, with gable walls set back under the verges. */
function gable(k: Kit): void {
  for (const s of [1, -1]) {
    k.poly([[-0.5 * s, 0, 0.5 * s], [0.5 * s, 0, 0.5 * s], [0.5 * s, 1, 0], [-0.5 * s, 1, 0]], P.ownRoof);
    k.poly([[0.47 * s, -0.02, 0.47 * s], [0.47 * s, -0.02, -0.47 * s], [0.47 * s, 0.93, 0]], P.ownWall);
    k.box(0, -0.06, 0.5 * s, 1, 0.09, 0.02, P.ownTrim, { bottom: true });
    for (const z of [1, -1]) k.bar([0.49 * s, 0, 0.5 * z], [0.49 * s, 1, 0], 0.012, P.ownTrim);
    k.box(0.472 * s, 0.24, 0, 0.012, 0.28, 0.14, P.glass, { bottom: true });
  }
  k.box(0, 0.96, 0, 1.01, 0.08, 0.05, P.team);
}

/** A low roof with a raised, glazed clerestory along the ridge. */
function monitor(k: Kit): void {
  for (const s of [1, -1]) {
    k.poly([[-0.5 * s, 0, 0.5 * s], [0.5 * s, 0, 0.5 * s], [0.5 * s, 0.5, 0], [-0.5 * s, 0.5, 0]], P.ownRoof);
    k.poly([[0.47 * s, -0.02, 0.47 * s], [0.47 * s, -0.02, -0.47 * s], [0.47 * s, 0.46, 0]], P.ownWall);
    k.box(0, 0.32, 0.15 * s, 0.82, 0.14, 0.01, P.ownTrim);
    k.box(0, 0.46, 0.15 * s, 0.82, 0.27, 0.01, P.glass);
    k.poly([[-0.43 * s, 0.7, 0.2 * s], [0.43 * s, 0.7, 0.2 * s], [0.43 * s, 0.96, 0], [-0.43 * s, 0.96, 0]], P.ownRoof);
    k.poly([[0.41 * s, 0.3, 0.15 * s], [0.41 * s, 0.3, -0.15 * s], [0.41 * s, 0.76, -0.15 * s], [0.41 * s, 0.93, 0], [0.41 * s, 0.76, 0.15 * s]], P.ownWall);
    k.box(0, -0.08, 0.5 * s, 1, 0.12, 0.02, P.ownTrim, { bottom: true });
  }
  for (let i = 0; i <= 8; i++) for (const s of [1, -1]) k.box((i / 8 - 0.5) * 0.82, 0.46, 0.157 * s, 0.012, 0.27, 0.01, P.ownTrim);
  k.box(0, 0.93, 0, 0.87, 0.07, 0.05, P.team);
}

/** One bay of a north-light roof: glass on the upright, the slope behind it. */
function sawtooth(k: Kit): void {
  k.poly([[-0.42, 1, -0.5], [-0.42, 1, 0.5], [0.5, 0, 0.5], [0.5, 0, -0.5]], P.ownRoof);
  k.poly([[-0.5, 0, -0.5], [-0.5, 0, 0.5], [-0.42, 1, 0.5], [-0.42, 1, -0.5]], P.ownTrim);
  k.poly([[-0.49, 0.2, -0.44], [-0.49, 0.2, 0.44], [-0.435, 0.9, 0.44], [-0.435, 0.9, -0.44]], P.glass);
  k.poly([[-0.5, -0.02, 0.49], [0.5, -0.02, 0.49], [-0.42, 0.97, 0.49]], P.ownWall);
  k.poly([[0.5, -0.02, -0.49], [-0.5, -0.02, -0.49], [-0.42, 0.97, -0.49]], P.ownWall);
  for (let i = 1; i < 5; i++) k.bar([-0.5, 0.16, i / 5 - 0.5], [-0.44, 0.92, i / 5 - 0.5], 0.012, P.ownTrim);
  k.box(-0.42, 0.97, 0, 0.05, 0.08, 1.01, P.team);
}

/** Four slopes; `skirt` > 0 breaks them into a steep middle and a shallow brim. */
function hip(k: Kit, skirt: number): void {
  const ridge = 0.24;
  const [bx, bz, by] = skirt ? [0.5 - skirt, 0.5 - skirt, 0.2] : [0.5, 0.5, 0];
  const slopes = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number) => {
    for (const s of [1, -1]) {
      const front: P3[] = [[-x0 * s, y0, z0 * s], [x0 * s, y0, z0 * s], [x1 * s, y1, z1 * s], [-x1 * s, y1, z1 * s]];
      k.poly(front, P.ownRoof);
      const side: P3[] = [[x0 * s, y0, z0 * s], [x0 * s, y0, -z0 * s], [x1 * s, y1, -z1 * s], [x1 * s, y1, z1 * s]];
      k.poly(z1 < 1e-3 ? side.slice(0, 3) : side, P.ownRoof);
      for (const t of [1, -1]) k.bar([x0 * s, y0 + 0.01, z0 * t], [x1 * s, y1 + 0.01, z1 * t], 0.013, P.ownRoof);
    }
  };
  if (skirt) slopes(0.5, 0.5, 0, bx, bz, by);
  slopes(bx, bz, by, ridge, 0, 1);
  for (const s of [1, -1]) {
    k.box(0, -0.07, 0.495 * s, 1, 0.09, 0.02, P.ownTrim, { bottom: true });
    k.box(0.495 * s, -0.07, 0, 0.02, 0.09, 1, P.ownTrim, { bottom: true });
  }
  k.box(0, 0.96, 0, ridge * 2 + 0.03, 0.08, 0.04, P.team);
  // Turbine ventilators, as on every tin roof in the heat.
  if (skirt) for (const x of [-0.3, 0.3]) k.lathe(x, 0.13, [[0.03, 0.5], [0.03, 0.72], [0.05, 0.78], [0.05, 0.86], [0, 0.94]], P.galvanised, 8);
}

/**
 * A hipped roof with sagging slopes and corners swept up, `w` x `d` at the eaves and `h` high, standing at y.
 * `top`: share of the way in and up at which it stops, for a gable on top.
 */
function swept(k: Kit, w: number, d: number, h: number, y: number, lift: number, ridge: number, top = 1): void {
  const [levels, steps] = ([[5, 6], [5, 6], [3, 4], [2, 2]] as const)[k.level];
  const at = (side: number, a: number, t: number): P3 => {
    const [hx, hz] = [mix(w / 2, ridge, t), mix(d / 2, side % 2 ? 0 : 0.0, t)];
    const c = Math.abs(a) ** 3 * (1 - t) ** 3;
    const out = 1 + 0.05 * c;
    const up = y + h * (0.45 * t + 0.55 * t * t) + lift * c;
    const [p, q] = side % 2 ? [hx, a * hz] : [a * hx, hz];
    const s = side < 2 ? 1 : -1;
    return side % 2 ? [p * s * out, up, -q * s * out] : [p * s * out, up, q * s * out];
  };
  for (let side = 0; side < 4; side++) {
    for (let j = 0; j < levels; j++) {
      const [t0, t1] = [(j / levels) * top, ((j + 1) / levels) * top];
      for (let i = 0; i < steps; i++) {
        const [a0, a1] = [(i / steps) * 2 - 1, ((i + 1) / steps) * 2 - 1];
        const [a, b, c, e] = [at(side, a0, t0), at(side, a1, t0), at(side, a1, t1), at(side, a0, t1)];
        k.poly([a, b, c], P.ownRoof);
        if (Math.hypot(c[0] - e[0], c[1] - e[1], c[2] - e[2]) > 1e-4) k.poly([a, c, e], P.ownRoof);
        if (j) continue;
        // Eaves board, following the sweep.
        const low = (p: P3): P3 => [p[0] * 0.99, p[1] - h * 0.09, p[2] * 0.99];
        k.poly([low(a), low(b), b, a], P.ownTrim);
        k.poly([low(b), low(a), [a[0] * 0.8, y - h * 0.02, a[2] * 0.8], [b[0] * 0.8, y - h * 0.02, b[2] * 0.8]], P.ownTrim);
      }
      const [p, q] = [at(side, 1, t0), at(side, 1, t1)];
      k.bar([p[0], p[1] + h * 0.02, p[2]], [q[0], q[1] + h * 0.02, q[2]], 0.014 * Math.min(1, w * 1.6), P.ownRoof);
    }
  }
}

function sweep(k: Kit): void {
  k.box(0, -0.16, 0, 0.88, 0.2, 0.84, P.ownTrim);
  swept(k, 1, 1, 0.94, 0.03, 0.26, 0.27);
  k.box(0, 0.95, 0, 0.56, 0.08, 0.045, P.team);
  for (const s of [-1, 1]) k.extrudeAt(s * 0.28, 0.95, 0, s > 0 ? [[-0.03, 0], [0.02, 0], [0.05, 0.16], [0.0, 0.1]] : [[-0.02, 0], [0.03, 0], [0.0, 0.1], [-0.05, 0.16]], 0.05, P.ownRoof);
}

function pagoda(k: Kit): void {
  k.box(0, -0.14, 0, 0.9, 0.17, 0.88, P.ownWall);
  swept(k, 1, 1, 0.8, 0.03, 0.1, 0.36, 0.45);
  // The gable that rides on the hipped skirt.
  const [hx, hz, y] = [0.4, 0.27, 0.23];
  for (const s of [1, -1]) {
    k.poly([[-hx * s, y, hz * s], [hx * s, y, hz * s], [hx * s, 0.55, hz * 0.42 * s], [-hx * s, 0.55, hz * 0.42 * s]], P.ownRoof);
    k.poly([[-hx * s, 0.55, hz * 0.42 * s], [hx * s, 0.55, hz * 0.42 * s], [hx * s, 0.94, 0], [-hx * s, 0.94, 0]], P.ownRoof);
    k.poly([[0.37 * s, y - 0.06, hz * 0.9 * s], [0.37 * s, y - 0.06, -hz * 0.9 * s], [0.37 * s, 0.52, -hz * 0.4 * s], [0.37 * s, 0.9, 0], [0.37 * s, 0.52, hz * 0.4 * s]], P.whiteWall);
    k.box(0.375 * s, 0.24, 0, 0.012, 0.5, 0.02, P.ownTrim);
    k.box(0.375 * s, 0.42, 0, 0.012, 0.05, 0.26, P.ownTrim, { bottom: true });
  }
  k.box(0, 0.92, 0, 0.84, 0.08, 0.05, P.team);
  for (const s of [-1, 1]) k.box(0.41 * s, 0.9, 0, 0.03, 0.17, 0.08, P.ownRoof);
}

/** A brick dome on a low drum, its foot and crown glazed. */
function dome(k: Kit): void {
  k.box(0, -0.02, 0, 0.94, 0.1, 0.94, P.ownRoof);
  for (const s of [1, -1]) {
    k.box(0, 0.04, 0.47 * s, 1, 0.14, 0.05, P.ownWall);
    k.box(0.47 * s, 0.04, 0, 0.05, 0.14, 0.9, P.ownWall);
  }
  k.lathe(0, 0, [[0.4, 0.06], [0.4, 0.2]], P.ownWall, 8);
  k.lathe(0, 0, [[0.405, 0.2], [0.405, 0.29]], P.ownTrim, 20);
  k.lathe(0, 0, [[0.4, 0.29], [0.39, 0.42], [0.35, 0.58], [0.27, 0.74], [0.16, 0.87]], P.ownRoof, 20);
  k.lathe(0, 0, [[0.165, 0.86], [0.08, 0.96], [0, 1.0]], P.ownTrim, 16);
  k.lathe(0, 0, [[0.395, 0.37], [0.382, 0.45]].map(([r, y]) => [r * 1.015, y] as const), P.team, 20);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * TAU;
    k.at(Math.cos(a) * 0.372, 0, Math.sin(a) * 0.372, a - Math.PI / 2, () => k.box(0, 0.09, 0, 0.09, 0.09, 0.012, P.black));
  }
}

/** One bay of a brick works: a gable to the street and a stack with pots between it and the next. */
function chimneys(k: Kit): void {
  k.at(0, 0, 0, Math.PI / 2, () => gable(k));
  k.box(0.4, 0.1, -0.12, 0.15, 1.05, 0.2, P.ownWall);
  k.box(0.4, 1.13, -0.12, 0.19, 0.07, 0.24, P.ownTrim);
  for (const z of [-0.17, -0.07]) k.lathe(0.4, z, [[0.035, 1.2], [0.028, 1.36], [0.028, 1.36], [0, 1.36]], P.rust, 7);
}

export interface Roof {
  readonly build: (k: Kit) => void;
  /** Height as a share of the span, and at most, in tiles. */
  readonly pitch: number;
  readonly most: number;
  /** How far it reaches past the walls. */
  readonly eaves: number;
  /** Repeated along a long roof in bays about as deep as they are wide times this; absent = one piece. */
  readonly bay?: number;
}

export const ROOFS: Readonly<Record<RoofForm, Roof>> = {
  monitor: { build: monitor, pitch: 0.5, most: 0.42, eaves: 0.03 },
  gable: { build: gable, pitch: 0.62, most: 0.46, eaves: 0.04 },
  sawtooth: { build: sawtooth, pitch: 0.34, most: 0.26, eaves: 0.01, bay: 0.42 },
  hip: { build: (k) => hip(k, 0), pitch: 0.44, most: 0.34, eaves: 0.06 },
  verandah: { build: (k) => hip(k, 0.14), pitch: 0.46, most: 0.38, eaves: 0.09 },
  sweep: { build: sweep, pitch: 0.62, most: 0.5, eaves: 0.09 },
  pagoda: { build: pagoda, pitch: 0.7, most: 0.56, eaves: 0.08 },
  dome: { build: dome, pitch: 0.7, most: 0.48, eaves: 0.01, bay: 1 },
  chimneys: { build: chimneys, pitch: 0.52, most: 0.4, eaves: 0.03, bay: 0.72 },
};

// ---------------------------------------------------------------------------
// Towers. In tiles, standing at y = 0, inside a circle of radius REACH.
// ---------------------------------------------------------------------------

export const REACH = 0.17;

/** Four legs, drawn in towards the top, with rings and diagonals. */
function legs(k: Kit, r0: number, r1: number, h: number, bays: number, m: Surface, thick: number): void {
  // From afar a lattice is one slender post.
  if (k.level === 3) return k.bar([0, 0, 0], [0, h, 0], Math.max(0.045, r0 * 0.4), m, 4, Math.max(0.045, r1 * 0.4));
  const at = (i: number, f: number): P3 => {
    const a = ((i + 0.5) / 4) * TAU;
    const r = mix(r0, r1, f);
    return [Math.cos(a) * r, h * f, Math.sin(a) * r];
  };
  for (let i = 0; i < 4; i++) {
    k.bar(at(i, 0), at(i, 1), thick, m);
    for (let b = 0; b < bays; b++) {
      k.bar(at(i, (b + 1) / bays), at(i + 1, (b + 1) / bays), thick * 0.6, m);
      k.bar(at(i, b / bays), at(i + 1, (b + 1) / bays), thick * 0.4, m);
      k.bar(at(i + 1, b / bays), at(i, (b + 1) / bays), thick * 0.4, m);
    }
  }
}

function waterTower(k: Kit): void {
  legs(k, 0.15, 0.11, 0.86, 3, P.galvanised, 0.013);
  k.bar([0, 0, 0], [0, 0.9, 0], 0.02, P.pale, 8);
  k.lathe(0, 0, [[0, 0.8], [0.09, 0.85], [0.15, 0.94], [0.155, 1.0], [0.155, 1.2], [0.155, 1.2], [0.165, 1.2], [0, 1.31]], P.white, 18);
  k.lathe(0, 0, [[0.158, 1.04], [0.158, 1.13]], P.team, 18);
  k.lathe(0, 0, [[0.155, 0.96], [0.17, 0.96], [0.17, 0.97], [0.17, 0.97], [0.155, 0.97]], P.bare, 18);
  k.box(0, 1.31, 0, 0.018, 0.03, 0.018, P.beacon);
}

function bunkerTower(k: Kit): void {
  k.lathe(0, 0, [[0.165, 0], [0.13, 0.2], [0.115, 0.45], [0.112, 0.8], [0.13, 0.9], [0.13, 1.0], [0.13, 1.0], [0.17, 0.99], [0.17, 0.99], [0.17, 1.02], [0.17, 1.02], [0.03, 1.13], [0.03, 1.13], [0.03, 1.17], [0.03, 1.17], [0, 1.17]], P.concrete, 18);
  k.lathe(0, 0, [[0.115, 0.68], [0.115, 0.77]], P.team, 18);
  for (let i = 0; i < 6; i++) k.at(0, 0, 0, (i / 6) * TAU, () => k.box(0, 0.94, 0.127, 0.05, 0.022, 0.01, P.black, { bottom: true }));
  for (const y of [0.3, 0.55]) k.at(0, 0, 0, y * 5, () => k.box(0, y, y < 0.4 ? 0.12 : 0.106, 0.03, 0.05, 0.02, P.black));
  k.box(0, 0, 0.15, 0.09, 0.15, 0.05, P.concreteDark);
  k.box(0, 0, 0.177, 0.055, 0.11, 0.004, P.team);
}

function gateTower(k: Kit): void {
  // Battered brick base with an arch, and two roofed storeys.
  const wall = (y0: number, r0: number, y1: number, r1: number, m: Surface) => {
    for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => k.poly([[-r0, y0, r0], [r0, y0, r0], [r1, y1, r1], [-r1, y1, r1]], m));
  };
  wall(0, 0.155, 0.46, 0.13, P.ownCladding);
  k.box(0, 0.46, 0, 0.29, 0.035, 0.29, P.concrete);
  for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
    k.box(0, 0, 0.142, 0.09, 0.17, 0.02, P.black);
    for (const x of [-0.08, 0, 0.08]) k.box(x, 0.495, 0.13, 0.04, 0.03, 0.025, P.concrete);
  });
  const storey = (y: number, r: number, h: number, w: number, rise: number) => {
    k.box(0, y, 0, r * 2, h, r * 2, P.ownWall);
    for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
      for (const x of [-1, 0, 1]) k.box(x * r * 0.9, y, r, 0.016, h, 0.016, P.ownTrim);
      k.box(0, y + h * 0.25, r + 0.002, r * 1.5, h * 0.45, 0.006, P.glass);
    });
    swept(k, w, w, rise, y + h, 0.045, 0.012);
  };
  storey(0.49, 0.092, 0.2, 0.32, 0.12);
  storey(0.76, 0.066, 0.17, 0.25, 0.17);
  k.lathe(0, 0, [[0.02, 1.08], [0.026, 1.11], [0.012, 1.14], [0.018, 1.17], [0, 1.24]], P.team, 8);
}

function windpump(k: Kit): void {
  k.at(-0.03, 0, -0.03, 0, () => legs(k, 0.11, 0.018, 1.12, 4, P.galvanised, 0.009));
  k.lathe(0.09, 0.085, [[0.075, 0], [0.075, 0.2], [0.075, 0.2], [0.068, 0.2], [0.068, 0.17], [0, 0.17]], P.steel, 16);
  k.lathe(0.09, 0.085, [[0.0765, 0.13], [0.0765, 0.17]], P.team, 16);
  const hub: P3 = [-0.03, 1.14, 0.03];
  k.bar([-0.03, 1.14, -0.2], [-0.03, 1.14, 0.03], 0.009, P.bare);
  k.poly([[-0.03, 1.08, -0.2], [-0.03, 1.08, -0.1], [-0.03, 1.2, -0.1], [-0.03, 1.23, -0.2]], P.team);
  k.moving('spin', hub, [2, 1.5], () => {
    if (k.level === 3) return k.poly(Array.from({ length: 8 }, (_, i): P3 => [hub[0] + Math.cos((i / 8) * TAU) * 0.15, hub[1] + Math.sin((i / 8) * TAU) * 0.15, hub[2]]), P.galvanised);
    k.at(hub[0], hub[1], hub[2], 0, () => {
      const n = 14;
      for (let i = 0; i < n; i++) {
        const spoke = (a: number, r: number, z: number): P3 => [Math.cos(a) * r, Math.sin(a) * r, z];
        const [a, b] = [(i / n) * TAU, ((i + 0.62) / n) * TAU];
        k.poly([spoke(a, 0.06, 0), spoke(a, 0.165, 0), spoke(b, 0.165, 0.02), spoke(b, 0.06, 0.012)], P.galvanised);
        k.bar(spoke(a, 0.125, 0), spoke((i + 1) * (TAU / n), 0.125, 0), 0.003, P.bare, 3);
      }
      k.bar([0, 0, -0.02], [0, 0, 0.025], 0.02, P.rust, 8);
    });
  });
}

function clockTower(k: Kit): void {
  k.box(0, 0, 0, 0.23, 0.1, 0.23, P.concrete);
  k.box(0, 0.1, 0, 0.19, 0.8, 0.19, P.ownWall);
  for (const y of [0.42, 0.68, 0.9]) k.box(0, y, 0, 0.215, 0.03, 0.215, P.concrete, { bottom: true });
  k.box(0, 0.93, 0, 0.18, 0.12, 0.18, P.ownWall);
  k.box(0, 1.04, 0, 0.23, 0.025, 0.23, P.ownTrim, { bottom: true });
  for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
    k.at(0, 0.8, 0.096, 0, () => {
      k.poly(Array.from({ length: 20 }, (_, j): P3 => [Math.cos((j / 20) * TAU) * 0.07, Math.sin((j / 20) * TAU) * 0.07, 0]), P.dark);
      k.poly(Array.from({ length: 20 }, (_, j): P3 => [Math.cos((j / 20) * TAU) * 0.06, Math.sin((j / 20) * TAU) * 0.06, 0.003]), P.white);
      k.box(0, -0.005, 0.005, 0.008, 0.05, 0.003, P.black, { bottom: true });
      k.box(0.014, -0.004, 0.005, 0.034, 0.008, 0.003, P.black, { bottom: true });
    });
    for (const y of [0.2, 0.5]) k.box(0, y, 0.096, 0.035, 0.12, 0.006, P.glass);
    k.box(0, 0.95, 0.091, 0.1, 0.07, 0.004, P.black);
    k.poly([[-0.12, 1.065, 0.12], [0.12, 1.065, 0.12], [0, 1.34, 0]], P.ownRoof);
  });
  k.box(0, 0.32, 0, 0.196, 0.045, 0.196, P.team, { bottom: true });
  k.bar([0, 1.32, 0], [0, 1.46, 0], 0.007, P.dark);
  // Weather vane: an arrow, its tail to one side.
  k.box(0.012, 1.455, 0, 0.11, 0.008, 0.006, P.dark, { bottom: true });
  k.poly([[-0.075, 1.459, 0.003], [-0.035, 1.435, 0.003], [-0.035, 1.483, 0.003]], P.dark);
  k.box(0.062, 1.44, 0, 0.03, 0.038, 0.004, P.dark, { bottom: true });
}

function fireTower(k: Kit): void {
  legs(k, 0.165, 0.1, 0.84, 4, P.ownTrim, 0.014);
  k.box(0, 0.84, 0, 0.25, 0.022, 0.25, P.scaffoldBoard, { bottom: true });
  for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
    k.box(0, 0.86, 0.115, 0.23, 0.07, 0.01, P.whiteWall);
    k.box(0, 0.93, 0.115, 0.24, 0.014, 0.018, P.ownTrim);
    k.bar([0.1, 0.86, 0.1], [0.1, 1.08, 0.1], 0.009, P.ownTrim);
  });
  k.lathe(0, 0, [[0.03, 0.97], [0.026, 1.02], [0, 1.05]], P.copper, 10);
  swept(k, 0.33, 0.33, 0.17, 1.07, 0.03, 0.012);
  k.box(0, 1.23, 0, 0.03, 0.04, 0.03, P.team);
}

function bowlTower(k: Kit): void {
  k.lathe(0, 0, [[0.12, 0], [0.12, 0.04], [0.12, 0.04], [0.06, 0.08], [0.042, 0.4], [0.045, 0.72], [0.09, 0.92], [0.168, 1.06]], P.white, 22);
  k.lathe(0, 0, [[0.168, 1.06], [0.168, 1.13]], P.team, 22);
  k.lathe(0, 0, [[0.168, 1.13], [0.175, 1.13], [0.175, 1.16], [0.175, 1.16], [0, 1.19]], P.white, 22);
  for (let i = 0; i < 8; i++) k.at(0, 0, 0, (i / 8) * TAU, () => k.extrudeAt(0.05, 0.04, 0, [[0, 0], [0.075, 0], [0.012, 0.36], [0, 0.42]], 0.01, P.white));
  k.bar([0, 1.18, 0], [0, 1.4, 0], 0.007, P.pale);
}

function spire(k: Kit): void {
  const tiers = [[0, 0.3, 0.42], [0.42, 0.22, 0.32], [0.74, 0.14, 0.22]] as const;
  for (const [y, w, h] of tiers) {
    k.box(0, y, 0, w, h, w, P.ownWall);
    k.box(0, y + h - 0.02, 0, w + 0.03, 0.03, w + 0.03, P.ownTrim, { bottom: true });
    for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
      const n = w > 0.2 ? 3 : 2;
      for (let j = 0; j < n; j++) k.box(((j + 0.5) / n - 0.5) * w * 0.8, y + 0.05, w / 2 + 0.002, w * 0.12, h - 0.11, 0.006, P.glass);
      for (let j = 0; j <= n; j++) k.box((j / n - 0.5) * w * 0.86, y, w / 2 + 0.006, w * 0.07, h, 0.014, P.ownWall);
    });
    if (y) for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.lathe(sx * (w / 2 + 0.03), sz * (w / 2 + 0.03), [[0.014, y + 0.01], [0.014, y + 0.05], [0, y + 0.11]], P.ownTrim, 6);
  }
  k.box(0, 0.36, 0, 0.306, 0.035, 0.306, P.team, { bottom: true });
  k.lathe(0, 0, [[0.055, 0.96], [0.05, 1.02], [0.024, 1.08], [0.005, 1.48], [0, 1.5]], P.yellow, 10);
}

function windcatcher(k: Kit): void {
  k.box(0, 0, 0, 0.27, 0.34, 0.27, P.ownWall);
  k.box(0, 0.34, 0, 0.2, 0.78, 0.2, P.ownCladding);
  for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => {
    // Deep vertical slots that catch the wind, under pointed heads.
    for (const x of [-0.06, 0, 0.06]) k.poly([[x - 0.02, 0.72, 0.102], [x + 0.02, 0.72, 0.102], [x + 0.02, 1.0, 0.102], [x, 1.04, 0.102], [x - 0.02, 1.0, 0.102]], P.black);
    for (const x of [-0.09, -0.03, 0.03, 0.09]) k.box(x, 0.7, 0.102, 0.014, 0.36, 0.018, P.ownWall);
    k.box(0, 0.63, 0.101, 0.2, 0.055, 0.006, P.ownTrim);
    k.box(0, 0, 0.137, 0.1, 0.19, 0.006, P.ownTrim);
    k.box(0, 0, 0.14, 0.07, 0.165, 0.006, P.black);
  });
  for (const y of [0.5, 0.67]) {
    for (const z of [-0.05, 0.05]) k.bar([-0.15, y, z], [0.15, y, z], 0.007, P.wood);
    for (const x of [-0.05, 0.05]) k.bar([x, y + 0.02, -0.15], [x, y + 0.02, 0.15], 0.007, P.wood);
  }
  k.box(0, 1.1, 0, 0.23, 0.035, 0.23, P.ownWall, { bottom: true });
  k.box(0, 1.135, 0, 0.21, 0.03, 0.21, P.team);
  k.box(0, 1.165, 0, 0.17, 0.02, 0.17, P.ownWall);
}

export const LANDMARKS: Readonly<Record<Landmark, (k: Kit) => void>> = { waterTower, bunkerTower, gateTower, windpump, clockTower, fireTower, bowlTower, spire, windcatcher };
