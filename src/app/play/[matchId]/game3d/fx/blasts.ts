/** Explosions, weapon fire and wrecks. */

import { PILLAR, PUFF } from './particles';
import { WAVE } from './marks';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

const TAU = Math.PI * 2;

export interface BlastLook {
  /** Pieces thrown out. */
  debris?: number;
  /** Seconds the scorch stays; 0 = none. */
  scorch?: number;
  /** 0 = none; more = a thicker, longer smoke column. */
  smoke?: number;
  /** Fire only: no dust off the ground (in the air). */
  air?: boolean;
  /** Something burns: a rolling fireball. Without it a shell bursts in a flash, sparks and a puff of dust. */
  fireball?: boolean;
  /** Earth thrown up in a fan (shells into the ground). */
  earth?: boolean;
  /** Share of the dust that rolls out along the ground, and of the sparks. */
  skirt?: number;
  sparks?: number;
}

/** Fireball radius of a hit, by the damage it does: a tank round is a burst, a siege shell a blast. */
export function burstSize(damage: number): number {
  return Math.min(0.5, 0.13 + Math.sqrt(Math.max(0, damage)) * 0.021);
}

/**
 * A layered explosion. In the order one sees it: a white flash with fingers of fire shooting out of it, a fireball
 * that swells at once and then climbs while its skin turns to soot, a skirt of dust racing off along the ground, the
 * smoke that the fire leaves behind, and embers drifting down. `s` = fireball radius in tiles.
 */
/** A billow larger than that of a blast this size (tiles) shows the grain of its picture: a bigger fire is made of more of them, with dark smoke between. */
const LARGEST_BILLOW = 1.2;

export function explode(st: Stage, x: number, y: number, z: number, s: number, look: BlastLook = {}): void {
  const { debris = 6, scorch = 20, smoke = 1, air = false, earth = false, fireball = true, skirt: dust = 1, sparks = 1 } = look;
  const calm = st.calm ? 0.35 : 1;
  st.blasted(x, y, z, s, air);
  const water = !air && st.isWater(x, z);
  const floor = air ? -1e3 : y - 0.1;
  st.light(x, y + s * 0.9 + 0.5, z, 5 + s * 8, 26 * s, 0.32 + s * 0.2, 1, 0.55, 0.24);
  if (water) st.splash(x, z, s * 1.5);
  if (!air && dust > 0) skirt(st, x, z, s * calm, (water ? 0.35 : fireball ? 0.62 : 0.42) * dust);

  // Smoke: born inside the fire and lit by it, then dark, climbing in the fire's wake.
  const column = smoke > 0 ? st.many((9 + 10 * s) * smoke) : 0;
  for (let i = 0; i < column; i++) {
    const k = i / column;
    const a = rand() * TAU;
    const core = s * 0.45 * Math.sqrt(rand());
    const p = st.seed(PUFF, x + Math.cos(a) * core, y + s * (0.2 + rand() * 0.5), z + Math.sin(a) * core, between(2.2, 4.2) * (0.7 + smoke * 0.5), s * 0.45, s * between(1.05, 1.9));
    p.delay = 0.08 + k * 0.5 * smoke;
    p.vx = Math.cos(a) * s * between(0.1, 1) * calm;
    p.vz = Math.sin(a) * s * between(0.1, 1) * calm;
    p.vy = s * between(0.7, 2.5) * calm;
    p.drag = 1.3;
    p.lift = 0.5;
    const grey = between(0.05, 0.17) + (water ? 0.35 : 0);
    p.r = grey * 1.08;
    p.g = grey;
    p.b = grey * 0.92;
    p.alpha = 0.78;
    p.warm = fireball ? 1.5 * (1 - k * 0.7) : 0.4;
    p.shade = st.shadeOn(p.vx, p.vy - s * 1.2, p.vz);
    p.wind = 0.9;
    p.fadeIn = 0.1;
    p.wear = 0.75;
    p.spin = spread() * 0.35;
    p.ground = floor;
    st.emit();
  }

  // Size of a billow in the fire of a big blast, against that of one single billow scaled up.
  const part = Math.min(1, LARGEST_BILLOW / s);
  const fire = st.many(fireball ? (15 + 13 * s) / part : 5);
  for (let i = 0; i < fire; i++) {
    const a = rand() * TAU;
    const up = rand();
    // A few thick billows in the middle, smaller ones at the edge.
    const edge = part < 1 ? rand() : Math.sqrt(rand());
    const v = s * (1 + 4.2 * edge) * calm;
    const core = s * (st.calm ? 0.6 : 0.12 + 0.6 * (1 - part)) * rand();
    const soot = part < 1 && i % 4 === 0;
    const p = st.seed(PUFF, x + Math.cos(a) * core, y + s * (0.1 + rand() * 0.2), z + Math.sin(a) * core, fireball ? between(0.6, 1.35) * (0.75 + s * 0.45) : between(0.15, 0.28), s * 0.3 * part, s * part * (fireball ? between(0.95, 1.25) - edge * 0.4 : between(0.5, 0.8)));
    p.vx = Math.cos(a) * v * (1 - up * 0.45);
    p.vz = Math.sin(a) * v * (1 - up * 0.45);
    p.vy = v * up * 0.95 + s * 0.6;
    p.drag = 5.2;
    p.lift = 1.9 * Math.sqrt(s) + 0.4;
    p.r = 0.075;
    p.g = 0.062;
    p.b = 0.053;
    p.alpha = 0.96;
    p.heat = (between(0.86, 1.08) - edge * 0.08) * (soot ? 0.45 : 1);
    p.shade = st.shadeOn(p.vx, p.vy, p.vz);
    p.wear = 0.5;
    p.spin = spread() * 0.9;
    p.wind = 0.3;
    p.ground = floor;
    st.emit();
  }
  if (fireball && !st.calm) fingers(st, x, y + s * 0.25, z, s, floor);

  st.glow(x, y + s * 0.35, z, s * 3.4, 0.16, 1.7, 1, 0.45);
  st.glow(x, y + s * 0.35, z, s * 1.1, 0.09, 9, 6.6, 3.8);
  st.sparks(x, y + s * 0.2, z, (16 + 22 * s) * sparks, (3.6 + s * 2.2) * calm, 0.9);
  if (fireball) st.embers(x, y + s * 0.4, z, 10 + 26 * s, s, 2.4 * Math.sqrt(s) * calm);
  if (fireball && !air && !water && smoke >= 0.6) smoulder(st, x, y, z, s);
  if (earth && !water) fountain(st, x, y, z, s);
  if (scorch > 0 && !air) st.scorch(x, z, s * (earth ? 1.7 : 1.35), scorch, 0.6, earth ? 1 : 0);
  st.sheen(x, z, s * 5, 0.3 + s * 0.2, 0.62, 0.31, 0.11);
  if (st.calm) return;
  for (let i = 0; i < Math.round(debris * (0.5 + st.density * 0.5)); i++) {
    const a = rand() * TAU;
    const v = between(1.2, 3.6) * Math.sqrt(s);
    const b = st.bodies.toss('debris', st.now, between(2.5, 5), between(0.6, 1.5) * Math.sqrt(s), x, y + s * 0.3, z, Math.cos(a) * v, between(2, 5.4) * Math.sqrt(s), Math.sin(a) * v);
    if (i % 2 === 0) b.trail = 'debris';
  }
  st.shake(x, y, z, 0.42 * s);
}

/** The crater goes on smoking for a while, less and less. */
function smoulder(st: Stage, x: number, y: number, z: number, s: number): void {
  const n = st.many(5 + 7 * s);
  for (let i = 0; i < n; i++) {
    const p = st.seed(PUFF, x + spread() * s * 0.5, y + 0.05, z + spread() * s * 0.5, between(2.4, 4), s * 0.16, s * between(0.5, 0.95));
    p.delay = 0.7 + (i / n) * (3 + 3 * s);
    p.vy = between(0.5, 0.95);
    p.drag = 0.5;
    p.lift = 0.12;
    p.r = p.g = p.b = between(0.09, 0.2);
    p.alpha = 0.42 * (1 - (i / n) * 0.6);
    p.wind = 0.8;
    p.wear = 0.8;
    p.fadeIn = 0.15;
    p.spin = spread() * 0.4;
    p.ground = y - 0.05;
    st.emit();
  }
}

/** Jets of burning stuff that outrun the fireball and hang in the air as curved smoky claws. */
function fingers(st: Stage, x: number, y: number, z: number, s: number, floor: number): void {
  const n = Math.round(between(4, 7) * (0.5 + 0.5 * st.density));
  const start = rand() * TAU;
  for (let i = 0; i < n; i++) {
    const a = start + ((i + rand() * 0.7) / n) * TAU;
    const up = between(0.25, 1.25);
    const far = s * between(4.5, 8.5);
    const knots = Math.round(4 + 4 * st.density);
    for (let k = 1; k <= knots; k++) {
      const reach = k / knots;
      const p = st.seed(PUFF, x, y, z, between(0.5, 0.8) + (1 - reach) * 0.8, s * 0.1, s * (0.4 - 0.24 * reach) * between(0.8, 1.2));
      p.vx = Math.cos(a) * far * reach;
      p.vz = Math.sin(a) * far * reach;
      p.vy = up * far * reach;
      p.drag = 4.4;
      p.lift = -2.6 * reach;
      p.r = 0.1;
      p.g = 0.088;
      p.b = 0.078;
      p.alpha = 0.85;
      p.heat = 1.02 - 0.2 * reach;
      p.shade = st.shadeOn(p.vx, p.vy, p.vz);
      p.wind = 0.5;
      p.wear = 0.8;
      p.spin = spread();
      p.ground = floor;
      st.emit();
    }
  }
}

/** The blast wave made visible: a low roll of dust that leaves fast, stops short and hangs. */
export function skirt(st: Stage, x: number, z: number, s: number, alpha: number): void {
  st.dust(x, z, 12 + 14 * s, s * 1.5, s * 0.42, 1.5 + s * 0.7, alpha);
  st.dust(x, z, 7 + 7 * s, s * 0.8, s * 0.6, 2.2 + s * 0.8, alpha * 0.8);
}

/** Clods and dust thrown up in a fan. */
export function fountain(st: Stage, x: number, y: number, z: number, s: number): void {
  // From a height the earth in the air is all one sees of a shell: there it is thrown higher, and does not thin out.
  const { aloft } = st;
  const n = st.many(16 + 8 * aloft);
  const c = st.dustAt(x, z);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const out = rand() * s * 1.6;
    const p = st.seed(aloft > 0.5 ? PILLAR : PUFF, x, y, z, between(0.8, 1.7), s * (0.16 + 0.06 * aloft), s * between(0.4, 0.85) * (1 + 0.3 * aloft));
    p.vx = Math.cos(a) * out;
    p.vz = Math.sin(a) * out;
    p.vy = between(2.5, 6.5) * Math.sqrt(s) * (1 + 0.2 * aloft);
    p.drag = 1.4;
    p.lift = -4.5;
    const k = between(0.35, 0.8);
    p.r = c.r * k;
    p.g = c.g * k;
    p.b = c.b * k;
    p.alpha = 0.85;
    p.ground = y - 0.1;
    p.spin = spread();
    st.emit();
  }
}

/** Flash, smoke and light at a gun. `s` = about the flash length in tiles. */
export function muzzle(st: Stage, x: number, y: number, z: number, dx: number, dy: number, dz: number, s: number, big: boolean): void {
  // Guns are drawn larger from a height, and so are their flashes.
  s *= 1 + 0.35 * st.aloft;
  if (!st.calm) {
    if (big) st.sheen(x + dx * s * 0.8, z + dz * s * 0.8, s * 2.6, 0.16, 0.85, 0.5, 0.2);
    else if (rand() < 0.6) st.sheen(x + dx * s, z + dz * s, s * 3, 0.09, 0.5, 0.29, 0.11);
    st.glow(x + dx * s * 0.3, y + dy * s * 0.3, z + dz * s * 0.3, s * (big ? 1 : 0.7), 0.06, 9, 5, 1.7);
    // A tongue of flame, and for big guns two more out of the brake.
    st.tracer(x, y, z, x + dx * s, y + dy * s, z + dz * s, s / 0.06, s * 0.9, s * 0.13, 11, 6.4, 2.4);
    // Two more out of the sides: a star for rifles, the brake's jets for cannon.
    if (!big) for (const side of [1, -1]) st.tracer(x, y, z, x + (dx * 0.5 - dz * side * 0.6) * s * 0.7, y + spread() * s * 0.4, z + (dz * 0.5 + dx * side * 0.6) * s * 0.7, s / 0.07, s * 0.5, s * 0.08, 9, 5, 1.8);
    if (big) {
      for (const side of [1, -1]) st.tracer(x, y, z, x + (dx * 0.25 - dz * side) * s * 0.5, y + 0.02, z + (dz * 0.25 + dx * side) * s * 0.5, s / 0.1, s * 0.45, s * 0.09, 9, 4.6, 1.6);
      st.light(x + dx * 0.3, y + 0.2, z + dz * 0.3, 5, 9 * s, 0.13, 1, 0.68, 0.34);
    }
  }
  const n = big ? st.many(9) : st.few(2);
  for (let i = 0; i < n; i++) {
    const v = between(0.5, 3.4) * s * 2;
    st.smoke(x + dx * 0.05, y, z + dz * 0.05, dx * v + spread() * s * 0.7, dy * v + spread() * s * 0.5, dz * v + spread() * s * 0.7, s * 0.14, s * between(0.45, 0.8), between(0.5, 1.3), 0.62, big ? 0.42 : 0.22, big ? 0.3 : 0);
  }
  if (big && y - st.ground(x, z) < 0.6) st.dust(x + dx * 0.35, z + dz * 0.35, 7, s * 0.5, s * 0.42, 1.1, 0.35);
}

/** A racing ring on the ground plus the air it pushes. */
export function shockwave(st: Stage, x: number, z: number, radius: number, life: number, power: number): void {
  if (st.calm) return;
  st.marks.add(WAVE, st.now, x, z, radius, life, 1.6 * power, 1.25 * power, 0.85 * power, 1);
}
