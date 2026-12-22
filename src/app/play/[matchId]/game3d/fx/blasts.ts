/** Explosions, weapon fire and wrecks. */

import { PUFF } from './particles';
import { WAVE } from './marks';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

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
}

/** Fireball radius of a hit, by the damage it does: a tank round is a burst, a siege shell a blast. */
export function burstSize(damage: number): number {
  return Math.min(0.5, 0.13 + Math.sqrt(Math.max(0, damage)) * 0.021);
}

/** A layered explosion: flash, fireball, sparks, debris, dust ring, smoke. `s` = fireball radius in tiles. */
export function explode(st: Stage, x: number, y: number, z: number, s: number, look: BlastLook = {}): void {
  const { debris = 6, scorch = 20, smoke = 1, air = false, earth = false, fireball = true } = look;
  const calm = st.calm ? 0.35 : 1;
  const water = !air && st.isWater(x, z);
  st.light(x, y + s * 0.7 + 0.2, z, 5 + s * 8, 26 * s, 0.45 + s * 0.15, 1, 0.55, 0.22);
  if (water) st.splash(x, z, s * 1.5);

  if (!air) st.dust(x, z, 10 + 8 * s, s * 0.85 * calm, s * 0.62, 1.5 + s * 0.4, water ? 0.4 : 0.42);
  const column = smoke > 0 ? st.many((8 + 9 * s) * smoke) : 0;
  for (let i = 0; i < column; i++) {
    const k = i / column;
    const a = rand() * Math.PI * 2;
    const core = s * 0.4 * Math.sqrt(rand());
    const p = st.seed(PUFF, x + Math.cos(a) * core, y + s * (0.15 + rand() * 0.4), z + Math.sin(a) * core, between(1.7, 3.4) * (0.7 + smoke * 0.5), s * 0.4, s * between(1, 1.75));
    p.delay = k * 0.35 * smoke;
    p.vx = spread() * s * 1.1 * calm;
    p.vz = spread() * s * 1.1 * calm;
    p.vy = s * between(0.6, 2.3) * calm;
    p.drag = 1.5;
    p.lift = 0.55;
    const grey = between(0.07, 0.2) + (water ? 0.35 : 0);
    p.r = grey * 1.06;
    p.g = grey;
    p.b = grey * 0.94;
    p.alpha = 0.72;
    p.heat = k < 0.5 ? 0.5 : 0;
    p.wind = 0.9;
    p.fadeIn = 0.12;
    p.spin = spread() * 0.4;
    p.ground = air ? -1e3 : y - 0.1;
    st.emit();
  }

  const fire = st.many(fireball ? 16 + 14 * s : 6);
  for (let i = 0; i < fire; i++) {
    const a = rand() * Math.PI * 2;
    const up = rand();
    const v = s * between(1.2, 4.6) * calm;
    const core = s * (st.calm ? 0.6 : 0.15) * rand();
    const p = st.seed(PUFF, x + Math.cos(a) * core, y + rand() * s * 0.2, z + Math.sin(a) * core, fireball ? between(0.55, 1.15) * (0.75 + s * 0.4) : between(0.16, 0.3), s * 0.22, s * between(0.55, 0.95));
    p.vx = Math.cos(a) * v * (1 - up * 0.5);
    p.vz = Math.sin(a) * v * (1 - up * 0.5);
    p.vy = v * up * 0.95 + s * 0.4;
    p.drag = 4.6;
    p.lift = 1.6;
    p.r = 0.1;
    p.g = 0.085;
    p.b = 0.075;
    p.alpha = 0.95;
    p.heat = between(0.85, 1.12);
    p.spin = spread() * 1.2;
    p.wind = 0.3;
    p.ground = air ? -1e3 : y - 0.1;
    st.emit();
  }

  st.glow(x, y + s * 0.3, z, s * 2.2, 0.12, 2.2, 1.5, 0.8);
  st.glow(x, y + s * 0.3, z, s * 0.9, 0.11, 8, 5.4, 2.9);
  st.sparks(x, y + s * 0.2, z, 14 + 18 * s, (3.2 + s * 1.6) * calm, 0.9);
  if (earth && !water) fountain(st, x, y, z, s);
  if (scorch > 0 && !air) st.scorch(x, z, s * 1.35, scorch);
  if (st.calm) return;
  for (let i = 0; i < Math.round(debris * (0.5 + st.density * 0.5)); i++) {
    const a = rand() * Math.PI * 2;
    const v = between(1.2, 3.6) * Math.sqrt(s);
    const b = st.bodies.toss('debris', st.now, between(2.5, 5), between(0.6, 1.5) * Math.sqrt(s), x, y + s * 0.3, z, Math.cos(a) * v, between(2, 5.4) * Math.sqrt(s), Math.sin(a) * v);
    if (i % 2 === 0) b.trail = 'debris';
  }
  st.shake(x, y, z, 0.42 * s);
}

/** Clods and dust thrown up in a fan. */
export function fountain(st: Stage, x: number, y: number, z: number, s: number): void {
  const n = st.many(16);
  const c = st.dustAt(x, z);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const out = rand() * s * 1.6;
    const p = st.seed(PUFF, x, y, z, between(0.8, 1.7), s * 0.16, s * between(0.4, 0.85));
    p.vx = Math.cos(a) * out;
    p.vz = Math.sin(a) * out;
    p.vy = between(2.5, 6.5) * Math.sqrt(s);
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
  if (!st.calm) {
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
  const n = st.many(big ? 9 : 2);
  for (let i = 0; i < n; i++) {
    const v = between(0.5, 3.4) * s * 2;
    st.smoke(x + dx * 0.05, y, z + dz * 0.05, dx * v + spread() * s * 0.7, dy * v + spread() * s * 0.5, dz * v + spread() * s * 0.7, s * 0.14, s * between(0.45, 0.8), between(0.5, 1.3), 0.62, big ? 0.42 : 0.22, big ? 0.3 : 0);
  }
  if (big && y - st.ground(x, z) < 0.6) st.dust(x + dx * 0.35, z + dz * 0.35, 7, s * 0.5, s * 0.42, 1.1, 0.35);
}

/** Bullets striking: sparks off metal, dust off the ground. */
export function bulletHit(st: Stage, x: number, y: number, z: number): void {
  st.sparks(x, y, z, 5, 1.8, 0.3, 0.7);
  st.glow(x, y, z, 0.1, 0.05, 6, 3.6, 1.5);
  if (st.isWater(x, z)) st.splash(x, z, 0.16);
  else {
    const c = st.dustAt(x, z);
    const [r, g, b] = [c.r, c.g, c.b];
    for (let i = 0; i < st.many(3); i++) {
      const s = st.seed(PUFF, x + spread() * 0.08, y, z + spread() * 0.08, between(0.35, 0.8), 0.04, between(0.14, 0.26));
      s.vy = between(0.4, 1.1);
      s.vx = spread() * 0.4;
      s.vz = spread() * 0.4;
      s.drag = 3;
      s.r = r;
      s.g = g;
      s.b = b;
      s.alpha = 0.5;
      s.ground = y - 0.2;
      st.emit();
    }
  }
}

/** A racing ring on the ground plus the air it pushes. */
export function shockwave(st: Stage, x: number, z: number, radius: number, life: number, power: number): void {
  if (st.calm) return;
  st.marks.add(WAVE, st.now, x, z, radius, life, 1.6 * power, 1.25 * power, 0.85 * power, 1);
}
