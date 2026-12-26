/** What a hit throws up: steel sparks, concrete breaks to pale dust, earth flies, water spouts. */

import { PUFF, SPARK } from './particles';
import { explode, type BlastLook } from './blasts';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

export type Surface = 'steel' | 'plate' | 'concrete' | 'earth' | 'air';

/** Of each surface: the dust a blast rolls out, the sparks, and what else a blast looks like on it. */
const LOOKS: Readonly<Record<Surface, BlastLook>> = {
  steel: { skirt: 0.25, sparks: 0.6, scorch: 0 },
  plate: { skirt: 0.45, sparks: 0.6, scorch: 0 },
  concrete: { skirt: 0, sparks: 0.3, scorch: 0 },
  earth: { skirt: 1, sparks: 0.35, earth: true },
  air: { sparks: 0.8, air: true, scorch: 0 },
};

/** Share of the hits on a hull that leave a mark on the ground beside it. */
const GLANCES = 0.55;

/** A shell or rocket bursting on `surface`; (dx, dy, dz) is the way it flew. */
export function burst(st: Stage, x: number, y: number, z: number, dx: number, dy: number, dz: number, s: number, surface: Surface, look: BlastLook): void {
  explode(st, x, y, z, s, { ...look, ...LOOKS[surface] });
  if (surface === 'steel' || surface === 'plate') {
    splashOfSteel(st, x, y, z, dx, dz, s);
    // What glances off or falls short ploughs up the ground beside the hull.
    if (rand() < GLANCES) st.scorch(x + spread() * 0.7, z + spread() * 0.7, s * between(0.9, 1.4), look.scorch ?? 14, 0.2, between(0.4, 0.9));
  }
  else if (surface === 'concrete') crumble(st, x, y, z, dx, dz, s);
}

/** Molten metal thrown back off the plate in a flat fan, and the spot itself glowing for a moment. */
function splashOfSteel(st: Stage, x: number, y: number, z: number, dx: number, dz: number, s: number): void {
  st.glow(x - dx * 0.05, y, z - dz * 0.05, s * 0.55, 0.5, 5, 1.7, 0.4);
  const n = st.many(14 + 46 * s);
  const floor = st.ground(x, z);
  for (let i = 0; i < n; i++) {
    const a = spread() * 2.6;
    const v = (between(2, 7) + s * 5) * (st.calm ? 0.35 : 1);
    const p = st.seed(SPARK, x - dx * 0.06, y, z - dz * 0.06, between(0.25, 0.8), between(0.007, 0.013), 0.003);
    p.vx = (-dx * Math.cos(a) + dz * Math.sin(a)) * v;
    p.vz = (-dz * Math.cos(a) - dx * Math.sin(a)) * v;
    p.vy = between(-0.5, 3.2);
    p.drag = 1.6;
    p.lift = -8;
    p.stretch = 0.035;
    p.r = 12;
    p.g = between(5, 8);
    p.b = 2.2;
    p.ground = floor;
    st.emit();
  }
}

/** Pale dust bursting out of a wall towards the gun, and pieces of the wall dropping out of it. */
function crumble(st: Stage, x: number, y: number, z: number, dx: number, dz: number, s: number): void {
  const floor = st.ground(x, z) - 0.05;
  const calm = st.calm ? 0.35 : 1;
  const wet = 1 - 0.4 * st.ctx.env.wet;
  const n = st.many(12 + 26 * s);
  for (let i = 0; i < n; i++) {
    const a = spread() * 2.4;
    const v = between(0.4, 3.2) * (0.5 + s * 2) * calm;
    const p = st.seed(PUFF, x - dx * 0.08, y + spread() * s * 0.3, z - dz * 0.08, between(1.2, 2.8), s * 0.22, s * between(0.8, 1.6));
    p.vx = (-dx * Math.cos(a) + dz * Math.sin(a)) * v;
    p.vz = (-dz * Math.cos(a) - dx * Math.sin(a)) * v;
    p.vy = between(-0.1, 1.5) * calm;
    p.drag = 3;
    p.lift = -0.25;
    const grey = between(0.4, 0.58) * wet;
    p.r = grey * 1.05;
    p.g = grey;
    p.b = grey * 0.92;
    p.alpha = 0.75;
    p.shade = st.shadeOn(p.vx, p.vy, p.vz);
    p.wind = 0.5;
    p.fadeIn = 0.04;
    p.spin = spread() * 0.6;
    p.ground = floor;
    st.emit();
  }
  chips(st, x, y, z, dx, dz, st.many(10 + 24 * s), 1 + 3 * s, floor);
}

function chips(st: Stage, x: number, y: number, z: number, dx: number, dz: number, n: number, speed: number, floor: number): void {
  if (st.calm) return;
  for (let i = 0; i < n; i++) {
    const a = spread() * 2.4;
    const v = speed * between(0.4, 1.3);
    const size = between(0.006, 0.015);
    const p = st.seed(PUFF, x - dx * 0.05, y, z - dz * 0.05, between(0.6, 1.3), size, size);
    p.vx = (-dx * Math.cos(a) + dz * Math.sin(a)) * v;
    p.vz = (-dz * Math.cos(a) - dx * Math.sin(a)) * v;
    p.vy = between(0.4, 2.6);
    p.drag = 0.4;
    p.lift = -8;
    const grey = between(0.12, 0.3);
    p.r = grey * 1.15;
    p.g = grey;
    p.b = grey * 0.75;
    p.wear = 0;
    p.ground = floor;
    st.emit();
  }
}

/** A bullet striking; `s` = 1 for a rifle's. */
export function bulletHit(st: Stage, x: number, y: number, z: number, dx: number, dz: number, s: number, surface: Surface): void {
  if (surface === 'steel' || surface === 'plate' || surface === 'air') {
    st.sparks(x, y, z, st.few(6 * s) / st.density, 2 * s, 0.3, 0.5);
    st.glow(x, y, z, 0.1 * s, 0.05, 6, 3.6, 1.5);
    if (surface !== 'steel') st.smoke(x, y, z, -dx * 0.4, 0.2, -dz * 0.4, 0.03, 0.12 * s, 0.4, 0.5, 0.25);
    return;
  }
  const stone = surface === 'concrete';
  if (!stone && st.isWater(x, z)) return st.splash(x, z, 0.16 * s);
  const c = st.dustAt(x, z);
  const [r, g, b] = stone ? [0.5, 0.48, 0.45] : [c.r, c.g, c.b];
  const floor = st.ground(x, z) - 0.05;
  const n = st.few(4);
  // Earth jumps straight up in a spurt; a wall puffs back at whoever shot.
  for (let i = 0; i < n; i++) {
    const p = st.seed(PUFF, x + spread() * 0.05, y, z + spread() * 0.05, between(0.35, 0.9), 0.03 * s, between(0.12, 0.24) * s);
    const back = stone ? between(0.3, 1.3) : 0.15;
    p.vx = -dx * back + spread() * 0.3;
    p.vz = -dz * back + spread() * 0.3;
    p.vy = stone ? between(0, 0.5) : between(0.7, 2.3) * s;
    p.drag = 3;
    p.lift = stone ? 0 : -2.5;
    p.r = r;
    p.g = g;
    p.b = b;
    p.alpha = 0.6;
    p.ground = floor;
    st.emit();
  }
  if (stone && rand() < 0.7) chips(st, x, y, z, dx, dz, 2, 1.4, floor);
}
