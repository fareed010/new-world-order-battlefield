/**
 * Superweapons and support powers. One effect per power id; a power without its own falls back to the one for
 * its kind, so a new entry in src/config is never silent.
 */

import type { PowerEffectKind } from '@/config/supportPowers';
import type { SuperweaponDefinition } from '@/config/countries';
import { STRIKE_WARNING_S } from '../shotPath';
import { explode, fountain, shockwave, skirt } from './blasts';
import { BORDER, POOL, TARGET, WAVE } from './marks';
import { FLAT, PILLAR, PUFF, SPARK } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

type Effect = (st: Stage, x: number, z: number, radius: number) => void;

const TAU = Math.PI * 2;

/** Bodies never fly in reduced motion; their effect happens at once. */
function flight(st: Stage, seconds: number): number {
  return st.calm ? 0 : seconds;
}

// ---------------------------------------------------------------------------
// Strikes
// ---------------------------------------------------------------------------

/** What a big weapon leaves behind: fires that die down one by one, haze over the ground, embers and falling ash. */
export function ruin(st: Stage, x: number, z: number, radius: number, fires: number, seconds: number): void {
  for (let i = 0; i < fires; i++) {
    const a = i * 2.4 + rand();
    const r = radius * Math.sqrt((i + 0.3) / fires) * 0.95;
    const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    if (!st.isWater(px, pz)) st.ignite(px, st.ground(px, pz) + 0.04, pz, between(0.2, 0.38), seconds * between(0.45, 1));
  }
  const haze = st.many(12 + radius * 9);
  for (let i = 0; i < haze; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand()) * 1.25;
    const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
    const y = st.ground(px, pz);
    const p = st.seed(PUFF, px, y + 0.2, pz, between(4, 7), 0.5, between(1.1, 1.9));
    p.delay = 1 + rand() * seconds * 0.55;
    p.vy = between(0.05, 0.3);
    p.drag = 0.5;
    p.wind = 0.45;
    p.r = p.g = p.b = between(0.13, 0.24);
    p.alpha = 0.24;
    p.fadeIn = 0.3;
    p.wear = 0.7;
    p.spin = spread() * 0.2;
    p.ground = y;
    st.emit();
  }
  if (st.calm) return;
  const ash = st.many(30 * radius);
  for (let i = 0; i < ash; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand()) * 1.9;
    const p = st.seed(FLAT, x + Math.cos(a) * r, st.ground(x, z) + between(2.5, 6), z + Math.sin(a) * r, between(5, 8), 0.018, 0.018);
    p.delay = 1.5 + rand() * seconds * 0.6;
    p.vy = -0.4;
    p.vx = spread() * 0.4;
    p.vz = spread() * 0.4;
    p.drag = 0.02;
    p.wind = 0.8;
    p.r = p.g = p.b = between(0.1, 0.4);
    p.spin = spread() * 5;
    p.fadeIn = 0.1;
    st.emit();
  }
}

/** A beam from orbit: five thin rays find the place and close in on it, then a pillar of light melts the ground. */
const orbitalLance: Effect = (st, x, z, radius) => {
  const y = st.ground(x, z);
  const wait = flight(st, STRIKE_WARNING_S);
  if (wait > 0) {
    for (let step = 0; step < 4; step++)
      st.later((wait * step) / 4, () => {
        const near = radius * 1.7 * (1 - (step / 4) ** 0.7);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * TAU + step * 0.5;
          const [px, pz] = [x + Math.cos(a) * near, z + Math.sin(a) * near];
          const py = st.ground(px, pz);
          st.beams.add(st.now, px, py - 0.1, pz, x + Math.cos(a) * near * 0.4, y + 60, z + Math.sin(a) * near * 0.4, wait / 3, 0.05, 0, 0.6, 2, 4.6);
          st.glow(px, py + 0.1, pz, 0.7, 0.16, 1.5, 4, 8);
        }
      });
    st.marks.add(TARGET, st.now, x, z, radius * 1.9, wait + 0.1, 0.5, 1.8, 3.6, 1);
    // The air over the place is drawn in and up.
    for (let i = st.many(60); i > 0; i--) {
      const a = rand() * TAU;
      const r = radius * between(1, 2);
      const s = st.seed(SPARK, x + Math.cos(a) * r, y + rand() * 0.6, z + Math.sin(a) * r, wait, 0.014, 0.02);
      s.vx = (-Math.cos(a) * r) / wait;
      s.vz = (-Math.sin(a) * r) / wait;
      s.vy = between(0.5, 2.5);
      s.stretch = 0.05;
      s.r = 2;
      s.g = 4.5;
      s.b = 8;
      s.ground = y - 1;
      st.emit();
    }
  }
  st.later(wait, () => {
    const t = st.now;
    if (!st.calm) {
      st.beams.add(t, x, y - 0.2, z, x, y + 90, z, 1.9, radius * 0.6, 0, 0.5, 1.5, 3.2);
      st.beams.add(t, x, y - 0.2, z, x, y + 90, z, 1.4, radius * 0.18, 0, 3, 5, 8);
      st.flash(0.45, 0.3);
    }
    st.light(x, y + 2.5, z, 26, 190, 1.7, 0.5, 0.78, 1);
    st.glow(x, y + 0.6, z, radius * 2.6, 1.4, 1.2, 2.8, 5.6);
    st.marks.add(POOL, t, x, z, radius * 2.6, 1.9, 1.4, 3, 5.4, 1);
    st.scorch(x, z, radius * 1.45, 40, 3);
    shockwave(st, x, z, radius * 2.6, 0.8, 1);
    st.shake(x, y, z, 1.3);
    // Dust and embers dragged up around the beam.
    for (let i = st.many(170); i > 0; i--) {
      const a = rand() * TAU;
      const r = radius * between(0.2, 1);
      const s = st.seed(SPARK, x + Math.cos(a) * r, y, z + Math.sin(a) * r, between(0.6, 1.7), 0.02, 0.008);
      s.delay = rand() * 1.2;
      s.vx = -Math.sin(a) * 1.8 - Math.cos(a) * 0.5;
      s.vz = Math.cos(a) * 1.8 - Math.sin(a) * 0.5;
      s.vy = between(2, 7.5);
      s.drag = 0.8;
      s.stretch = 0.07;
      s.r = 3;
      s.g = 6;
      s.b = 10;
      s.ground = y;
      st.emit();
    }
    skirt(st, x, z, radius * 1.1, 0.6);
    // The melt goes on boiling: white steam out of a glowing pit.
    for (let i = st.many(46); i > 0; i--) {
      const s = st.seed(PILLAR, x + spread() * radius * 0.6, y + 0.1, z + spread() * radius * 0.6, between(2.5, 4.5), radius * 0.2, radius * between(0.5, 0.95));
      s.delay = 1 + rand() * 6;
      s.vy = between(0.8, 2);
      s.drag = 0.7;
      s.lift = 0.2;
      s.wind = 0.8;
      s.r = s.g = s.b = 0.62;
      s.alpha = 0.3;
      s.warm = 0.5;
      s.wear = 0.85;
      s.fadeIn = 0.15;
      s.spin = spread() * 0.4;
      s.ground = y;
      st.emit();
    }
    st.later(flight(st, 0.3), () => explode(st, x, y, z, radius * 0.75, { debris: 22, scorch: 0, smoke: 1.6 }));
    ruin(st, x, z, radius * 1.1, 4, 14);
  });
};

/** A ripple of cruise missiles walking across the target. */
const tempestSalvo: Effect = (st, x, z, radius) => {
  const n = 14;
  const from = rand() * TAU;
  if (!st.calm) st.marks.add(TARGET, st.now, x, z, radius * 1.2, STRIKE_WARNING_S + 0.3, 3.2, 0.6, 0.3, 1);
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const r = radius * Math.sqrt(i / n) * 0.95;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const py = st.ground(px, pz);
    const s = i === 0 ? 1.15 : between(0.75, 1.05);
    const hit = () => {
      explode(st, px, py, pz, s, { debris: 8, scorch: 30, smoke: 1, earth: true });
      shockwave(st, px, pz, s * 2.6, 0.5, 0.5);
      if (i === 0) st.flash(0.3, 0.2);
    };
    if (st.calm) {
      hit();
      continue;
    }
    st.later(i * 0.105, () => {
      const lead = between(-0.25, 0.25);
      const b = st.bodies.launch('missile', st.now, STRIKE_WARNING_S, 2.6, px - Math.cos(from + lead) * 9, py + 7.5, pz - Math.sin(from + lead) * 9, px, py, pz);
      b.sway = spread() * 1.2;
      b.trail = 'rocket';
      b.onEnd = hit;
    });
  }
  st.later(flight(st, 1.6), () => ruin(st, x, z, radius, 7, 17));
};

/**
 * One enormous bomb. It falls; a white flash; the air round it turns to mist for a moment; a fireball climbs, rolls
 * into a mushroom and burns down to soot; a wall of dust runs out over the land; ash comes down on the fires.
 */
const tsarBombardment: Effect = (st, x, z, radius) => {
  const y = st.ground(x, z);
  const k = radius / 4;
  const wait = flight(st, STRIKE_WARNING_S);
  if (wait > 0) {
    st.marks.add(TARGET, st.now, x, z, radius * 1.4, wait + 0.05, 4, 0.5, 0.2, 1);
    const bomb = st.bodies.launch('bomb', st.now, wait, 5.5 * k, x - 3 * k, y + 17 * k, z - 2 * k, x, y + 0.6 * k, z);
    bomb.trail = 'contrail';
  }
  st.later(wait, () => tsarHit(st, x, y, z, radius, k));
};

function tsarHit(st: Stage, x: number, y: number, z: number, radius: number, k: number): void {
  const rise = st.calm ? 0.35 : 1;
  st.flash(0.85, 0.5);
  st.light(x, y + 4 * k, z, 60, 700 * k, 3.4, 1, 0.55, 0.24);
  st.glow(x, y + 1.5 * k, z, 13 * k, 0.4, 5, 3.3, 1.7);
  st.shake(x, y, z, 2.6);
  st.scorch(x, z, radius * 1.5, 45, 2.4);
  shockwave(st, x, z, radius * 3.4, 1.5, 1.1);
  explode(st, x, y, z, radius * 0.6, { debris: 46, scorch: 0, smoke: 0 });
  // The pressure wave wrings mist out of the air: a pale dome that is gone in a second.
  if (!st.calm)
    for (let i = st.many(90); i > 0; i--) {
      const a = rand() * TAU;
      const up = rand() ** 1.6;
      const flat = Math.sqrt(1 - up * up);
      const v = radius * 7.5;
      const s = st.seed(PILLAR, x, y + 0.5 * k, z, between(0.55, 0.95), 1.2 * k, 2.6 * k);
      s.vx = Math.cos(a) * flat * v;
      s.vz = Math.sin(a) * flat * v;
      s.vy = up * v * 0.75;
      s.drag = 4;
      s.r = s.g = s.b = 1;
      s.alpha = 0.2;
      s.fadeIn = 0.3;
      s.wear = 0.8;
      s.ground = y;
      st.emit();
    }
  // The cap: hot billows climbing on slowing air. The outer ones lag and curl under, so it rolls like a ring.
  const cap = st.many(130);
  for (let i = 0; i < cap; i++) {
    const a = rand() * TAU;
    const ring = Math.sqrt(between(0.06, 1));
    const s = st.seed(PILLAR, x + Math.cos(a) * ring * k * 0.8, y + between(0.4, 1.6) * k, z + Math.sin(a) * ring * k * 0.8, between(8.5, 13), 1.1 * k, between(1.7, 2.9) * k);
    s.delay = rand() * 0.35;
    s.vx = Math.cos(a) * ring * between(2, 3.2) * k;
    s.vz = Math.sin(a) * ring * between(2, 3.2) * k;
    s.vy = (between(7.6, 8.8) - ring * ring * 1.6) * rise * k;
    s.drag = 0.95;
    s.lift = 0.26 - ring * 0.16;
    s.wind = 0.4;
    s.heat = between(0.9, 1.02) - ring * 0.12;
    s.shade = st.shadeOn(s.vx, (0.9 - ring) * 3 * k, s.vz);
    s.warm = 1.2 * (1 - ring * 0.6);
    s.r = 0.17;
    s.g = 0.14;
    s.b = 0.12;
    s.alpha = 0.95;
    s.wear = 0.7;
    s.spin = spread() * 0.4;
    s.ground = y;
    st.emit();
  }
  // The stem, fed from the ground for a while.
  const stem = st.many(130);
  for (let i = 0; i < stem; i++) {
    const a = rand() * TAU;
    const r = between(0.1, 0.8) * k;
    const s = st.seed(PILLAR, x + Math.cos(a) * r * 2.6, y + 0.3, z + Math.sin(a) * r * 2.6, between(5, 9.5), 0.65 * k, between(0.95, 1.7) * k);
    s.delay = 0.12 + (i / stem) * 3;
    s.vx = -Math.cos(a) * r * 1.7;
    s.vz = -Math.sin(a) * r * 1.7;
    s.vy = between(1.2, 7.6) * rise * k;
    s.drag = 0.9;
    s.lift = 0.22;
    s.wind = 0.33;
    s.heat = Math.max(0, 0.98 - (i / stem) * 1.3);
    s.warm = 1.6 * (1 - i / stem);
    s.shade = st.shadeOn(Math.cos(a), 0, Math.sin(a));
    s.r = 0.21;
    s.g = 0.165;
    s.b = 0.125;
    s.alpha = 0.88;
    s.wear = 0.75;
    s.spin = spread() * 0.35;
    s.ground = y;
    st.emit();
  }
  // The dust wall, each roll behind the last one.
  for (let w = 0; w < 3; w++) st.dust(x, z, 50, radius * (0.8 + w * 0.5), k * (1 + w * 0.35), 4 + w * 1.5, 0.66);
  st.embers(x, y + 2 * k, z, 150, 2 * k, 6 * k);
  ruin(st, x, z, radius * 1.3, 10, 24);
}

/** A jet crosses the target and its bombs walk along its path. */
const airstrike: Effect = (st, x, z, radius) => {
  const a = rand() * TAU;
  const cx = Math.cos(a);
  const cz = Math.sin(a);
  const y = st.ground(x, z);
  const up = 6.5;
  if (!st.calm) {
    const reach = 26;
    const jet = st.bodies.launch('jet', st.now, 1.7, 1.15, x - cx * 9, y + up, z - cz * 9, x + cx * reach, y + up + 5, z + cz * reach);
    jet.trail = 'contrail';
  }
  for (let i = 0; i < 5; i++) {
    const off = (i / 4 - 0.5) * 2 * radius * 0.85;
    const px = x + cx * off - cz * spread() * 0.4;
    const pz = z + cz * off + cx * spread() * 0.4;
    const py = st.ground(px, pz);
    const hit = () => explode(st, px, py, pz, between(0.85, 1.1), { debris: 9, scorch: 25, smoke: 1.2, earth: true });
    if (st.calm) hit();
    else
      st.later(i * 0.09, () => {
        const b = st.bodies.launch('bomb', st.now, 0.34, 1.1, px - cx * 4.2, py + up * 0.75, pz - cz * 4.2, px, py, pz);
        b.arc = 0.6;
        b.onEnd = hit;
      });
  }
  st.later(flight(st, 0.9), () => ruin(st, x, z, radius, 4, 11));
};

// ---------------------------------------------------------------------------
// Arrivals
// ---------------------------------------------------------------------------

export const airdrop =
  (count: number, plane: boolean): Effect =>
  (st, x, z, radius) => {
    st.dust(x, z, 14, radius * 0.4, 0.5, 1.6, 0.35);
    st.marks.add(TARGET, st.now, x, z, radius + 0.5, 1.2, 0.5, 2, 1, 0.8);
    // Coloured smoke marks the drop zone for the pilots, and hangs about after the landing.
    const flare = st.many(70);
    for (let i = 0; i < flare; i++) {
      const y = st.ground(x, z);
      const s = st.seed(PILLAR, x + spread() * 0.1, y + 0.05, z + spread() * 0.1, between(2.4, 4.2), 0.08, between(0.5, 0.95));
      s.delay = (i / flare) * 6.5;
      s.vy = between(0.9, 1.7);
      s.vx = spread() * 0.25;
      s.vz = spread() * 0.25;
      s.drag = 0.7;
      s.lift = 0.12;
      s.wind = 1;
      s.r = 0.75;
      s.g = 0.24;
      s.b = 0.05;
      s.alpha = 0.6;
      s.wear = 0.8;
      s.fadeIn = 0.05;
      s.spin = spread() * 0.6;
      s.ground = y;
      st.emit();
    }
    if (st.calm) return;
    const a = rand() * TAU;
    const y = st.ground(x, z);
    if (plane) {
      const p = st.bodies.launch('transport', st.now, 5, 1.5, x - Math.cos(a) * 6, y + 8.5, z - Math.sin(a) * 6, x + Math.cos(a) * 34, y + 11, z + Math.sin(a) * 34);
      p.level = false;
    }
    for (let i = 0; i < count; i++) {
      const b = i * 2.4 + rand();
      const r = radius * Math.sqrt((i + 0.5) / count) * 1.15;
      const px = x + Math.cos(b) * r;
      const pz = z + Math.sin(b) * r;
      const py = st.ground(px, pz);
      const c = st.bodies.launch('parachute', st.now, between(2.2, 4.2), 1, px - st.ctx.env.windX * 1.6, py + between(3.4, 6.2), pz - st.ctx.env.windZ * 1.6, px, py + 0.2, pz);
      c.level = true;
      c.turn.y = rand() * TAU;
      c.sway = spread() * 0.5;
      c.onEnd = (ex, _ey, ez) => st.dust(ex, ez, 6, 0.25, 0.22, 0.9, 0.35);
    }
  };

/** Troops break out of cover: green smoke, leaves and dust. */
const ambush: Effect = (st, x, z, radius) => {
  const n = st.many(56);
  for (let i = 0; i < n; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand()) * 1.1;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const y = st.ground(px, pz);
    const s = st.seed(PILLAR, px, y + 0.1, pz, between(2.6, 5), 0.25, between(0.7, 1.3));
    s.delay = rand() * 0.7;
    s.vy = between(0.4, 1.3);
    s.vx = Math.cos(a) * 0.5;
    s.vz = Math.sin(a) * 0.5;
    s.drag = 1.4;
    s.lift = 0.2;
    s.r = 0.17;
    s.g = 0.25;
    s.b = 0.12;
    s.alpha = 0.55;
    s.wind = 0.7;
    s.fadeIn = 0.1;
    s.spin = spread() * 0.4;
    s.ground = y;
    st.emit();
  }
  const leaves = st.many(90);
  for (let i = 0; i < leaves; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand());
    const y = st.ground(x + Math.cos(a) * r, z + Math.sin(a) * r);
    const s = st.seed(FLAT, x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r, between(1.2, 2.6), 0.035, 0.035);
    s.vx = Math.cos(a) * between(0.5, 2.4);
    s.vz = Math.sin(a) * between(0.5, 2.4);
    s.vy = between(1.5, 4);
    s.drag = 1.8;
    s.lift = -2.2;
    s.wind = 1;
    s.r = between(0.12, 0.3);
    s.g = between(0.3, 0.45);
    s.b = 0.08;
    s.spin = spread() * 9;
    st.emit();
  }
  st.dust(x, z, 18, radius * 0.6, 0.55, 1.6, 0.4);
  st.marks.add(WAVE, st.now, x, z, radius * 1.5, 0.9, 0.4, 1.3, 0.5, 0.8);
};

// ---------------------------------------------------------------------------
// Help
// ---------------------------------------------------------------------------

/** Welding sparks and rising motes over everything being mended. */
const repair: Effect = (st, x, z, radius) => {
  const y = st.ground(x, z);
  st.marks.add(WAVE, st.now, x, z, radius * 1.05, 1.1, 0.4, 2.4, 1.5, 1);
  st.marks.add(POOL, st.now, x, z, radius * 1.1, 1.4, 0.12, 0.7, 0.45, 1);
  st.light(x, y + 2, z, radius * 4, 16, 1.2, 0.35, 1, 0.7);
  const motes = st.many(110);
  for (let i = 0; i < motes; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand());
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    const s = st.seed(SPARK, px, st.ground(px, pz) + rand() * 0.4, pz, between(0.8, 1.9), 0.018, 0.006);
    s.delay = rand() * 0.8;
    s.vy = between(0.6, 1.8);
    s.drag = 0.5;
    s.stretch = 0.05;
    s.r = 1.2;
    s.g = 6;
    s.b = 3.6;
    st.emit();
  }
  for (let i = 0; i < 7; i++) {
    const a = rand() * TAU;
    const r = radius * Math.sqrt(rand()) * 0.85;
    const px = x + Math.cos(a) * r;
    const pz = z + Math.sin(a) * r;
    st.later(rand() * 1.4, () => {
      st.sparks(px, st.ground(px, pz) + 0.45, pz, 16, 1.7, 0.6, 0.6);
      st.glow(px, st.ground(px, pz) + 0.45, pz, 0.5, 0.12, 5, 8, 11);
    });
  }
};

/** A drone sweeps over and a scan ring runs out across the area. */
const recon: Effect = (st, x, z, radius) => {
  const y = st.ground(x, z);
  st.marks.add(WAVE, st.now, x, z, radius, 1.8, 0.35, 1.5, 2.6, 1);
  if (st.calm) return;
  st.later(0.7, () => st.marks.add(WAVE, st.now, x, z, radius, 1.8, 0.25, 1, 1.8, 1));
  const a = rand() * TAU;
  const d = st.bodies.launch('drone', st.now, 7, 1.1, x - Math.cos(a) * 6, y + 5, z - Math.sin(a) * 6, x + Math.cos(a) * 16, y + 6.5, z + Math.sin(a) * 16);
  d.sway = 7;
};

const FALLBACK: Readonly<Record<PowerEffectKind, Effect | null>> = {
  strike: tempestSalvo,
  spawn: airdrop(6, true),
  airlift: airdrop(1, true),
  repair,
  reveal: recon,
  // Drawn for as long as it lasts, by `Field`.
  damage_over_time: null,
};

const OWN: Readonly<Record<string, Effect>> = {
  orbital_lance: orbitalLance,
  tempest_salvo: tempestSalvo,
  tsar_bombardment: tsarBombardment,
  airstrike,
  rally_call: airdrop(12, true),
  paratrooper_drop: airdrop(5, true),
  jungle_ambush: ambush,
  emergency_repair: repair,
  recon_drone: recon,
};

export function playPower(st: Stage, id: string | undefined, kind: string, x: number, z: number, radius: number): void {
  const effect = (id !== undefined && Object.hasOwn(OWN, id) ? OWN[id] : null) ?? FALLBACK[kind as PowerEffectKind];
  effect?.(st, x, z, radius);
}

// ---------------------------------------------------------------------------
// Fields: weather that stays for a while
// ---------------------------------------------------------------------------

type DamageField = Extract<SuperweaponDefinition, { kind: 'damage_over_time' }>;
export type FieldStyle = NonNullable<DamageField['fieldStyle']> | 'generic';

export class Field {
  private owed = 0;
  private extra = 0;
  private border = -1;
  private started = false;
  private over = false;
  private age = 0;

  constructor(
    private readonly x: number,
    private readonly z: number,
    private readonly radius: number,
    private readonly style: FieldStyle,
  ) {}

  /** `strength` 1 while it rages, falling to 0 over its last second. */
  update(st: Stage, dt: number, strength: number): void {
    const { x, z, radius } = this;
    if (st.now >= this.border) {
      this.border = st.now + 0.55;
      st.marks.add(BORDER, st.now, x, z, radius, 1.1, 1.5, 0.35, 0.16, 0.7);
    }
    const area = (radius * radius) / 9;
    this.age += dt;
    // It gathers over its first second, and its last one leaves what stays behind.
    this[this.style](st, dt * strength * Math.min(1, 0.35 + this.age * 0.65), area);
    this.started = true;
    if (strength < 0.5 && !this.over) {
      this.over = true;
      this.leave(st);
    }
  }

  private leave(st: Stage): void {
    const { x, z, radius } = this;
    switch (this.style) {
      case 'barrage':
        return ruin(st, x, z, radius, 8, 18);
      case 'fire':
        return ruin(st, x, z, radius, 9, 14);
      case 'storm':
        return this.mist(st, 0.8, 0.26, 6);
      case 'dust':
        return this.mist(st, 0.42, 0.34, 8);
      case 'generic':
    }
  }

  /** Steam off the soaked ground, or the last of the dust, hanging low. */
  private mist(st: Stage, grey: number, alpha: number, life: number): void {
    for (let i = st.many(16 * this.radius); i > 0; i--) {
      this.pick(1.1);
      const y = st.ground(this.px, this.pz);
      const s = st.seed(PUFF, this.px, y + 0.1, this.pz, life * between(0.6, 1.1), 0.5, between(1.1, 1.9));
      s.delay = rand() * 2.5;
      s.vy = between(0.02, 0.2);
      s.wind = 0.35;
      s.r = grey;
      s.g = grey * (this.style === 'dust' ? 0.72 : 1.02);
      s.b = grey * (this.style === 'dust' ? 0.45 : 1.05);
      s.alpha = alpha;
      s.fadeIn = 0.35;
      s.wear = 0.7;
      s.spin = spread() * 0.15;
      s.ground = y;
      st.emit();
    }
  }

  /** How many are due after `dt` at `rate` a second. */
  private due(dt: number, rate: number): number {
    this.owed += dt * rate;
    const n = Math.floor(this.owed);
    this.owed -= n;
    return Math.min(n, 60);
  }
  private dueExtra(dt: number, rate: number): number {
    this.extra += dt * rate;
    const n = Math.floor(this.extra);
    this.extra -= n;
    return Math.min(n, 60);
  }

  private px = 0;
  private pz = 0;
  private pick(edge = 1): void {
    const a = rand() * TAU;
    const r = this.radius * Math.sqrt(rand()) * edge;
    this.px = this.x + Math.cos(a) * r;
    this.pz = this.z + Math.sin(a) * r;
  }

  /** Plateau dust: a rolling tan wall with grit streaking through it. */
  private dust(st: Stage, dt: number, area: number): void {
    const wx = st.ctx.env.windX;
    const wz = st.ctx.env.windZ;
    const w = Math.hypot(wx, wz) || 1;
    for (let i = this.due(dt, 30 * area * st.density); i > 0; i--) {
      this.pick();
      const y = st.ground(this.px, this.pz);
      const s = st.seed(PILLAR, this.px - (wx / w) * 0.8, y + between(0, 1.5), this.pz - (wz / w) * 0.8, between(2.4, 4.2), 0.8, between(1.7, 2.8));
      s.shade = between(0.7, 1.05);
      s.vx = (wx / w) * between(1, 2.4);
      s.vz = (wz / w) * between(1, 2.4);
      s.vy = between(0, 0.7);
      s.drag = 0.5;
      const k = between(0.4, 1.25);
      s.r = 0.5 * k;
      s.g = 0.335 * k;
      s.b = 0.18 * k;
      s.alpha = 0.72;
      s.fadeIn = 0.2;
      s.spin = between(0.3, 1.1);
      s.ground = y;
      st.emit();
    }
    if (st.calm) return;
    for (let i = this.dueExtra(dt, 90 * area * st.density); i > 0; i--) {
      this.pick();
      const y = st.ground(this.px, this.pz);
      const s = st.seed(SPARK, this.px, y + rand() * 1.4, this.pz, between(0.25, 0.6), 0.008, 0.008);
      s.vx = (wx / w) * between(6, 11);
      s.vz = (wz / w) * between(6, 11);
      s.vy = spread() * 0.8;
      s.stretch = 0.05;
      s.r = 0.85;
      s.g = 0.66;
      s.b = 0.42;
      s.alpha = 0.7;
      s.ground = y;
      st.emit();
    }
  }

  /** Bushfire: tongues of flame over charred ground, embers and a black column. */
  private fire(st: Stage, dt: number, area: number): void {
    if (!this.started) {
      st.scorch(this.x, this.z, this.radius * 1.2, 40, 1.4);
      for (let i = 0; i < 9; i++) {
        this.pick(0.9);
        st.scorch(this.px, this.pz, between(0.8, 1.5), 40, 1.5);
      }
    }
    // Flames gather in clumps that creep about, so the fire has fronts and gaps.
    for (let i = this.due(dt, 210 * area * st.density); i > 0; i--) {
      const clump = Math.floor(rand() * 15);
      const a = clump * 2.4 + Math.sin(st.now * 0.23 + clump) * 0.5;
      const r = this.radius * Math.sqrt((clump + 0.4) / 15) * 0.98;
      const wide = 0.2 + 0.32 * ((clump * 0.618) % 1);
      const px = this.x + Math.cos(a) * r + (rand() + rand() - 1) * wide * 1.7;
      const pz = this.z + Math.sin(a) * r + (rand() + rand() - 1) * wide;
      const y = st.ground(px, pz);
      const s = st.seed(PILLAR, px, y + 0.06, pz, between(0.35, 0.95), wide * between(0.4, 0.75), wide * between(0.3, 0.9));
      s.vy = between(0.7, 2.6) * (0.6 + wide);
      s.vx = spread() * 0.25;
      s.vz = spread() * 0.25;
      s.drag = 0.7;
      s.lift = 1.1;
      s.wind = 1.3;
      s.r = s.g = s.b = 0.05;
      s.alpha = 0.7;
      s.heat = between(0.62, 1);
      s.fadeIn = 0.18;
      s.spin = spread() * 1.6;
      s.ground = y - 0.12;
      st.emit();
    }
    for (let i = this.dueExtra(dt, 15 * area * st.density); i > 0; i--) {
      this.pick(0.8);
      const y = st.ground(this.px, this.pz);
      st.smoke(this.px, y + 0.7, this.pz, 0, between(0.8, 1.6), 0, 0.4, between(1.2, 2.1), between(3, 5.5), between(0.05, 0.13), 0.6, 0.3);
      for (let k = 0; k < 3; k++) {
        const s = st.seed(SPARK, this.px + spread(), y + 0.3, this.pz + spread(), between(0.9, 2.2), 0.013, 0.006);
        s.vy = between(1, 2.8);
        s.vx = spread() * 0.8;
        s.vz = spread() * 0.8;
        s.wind = 1.8;
        s.stretch = 0.03;
        s.r = 9;
        s.g = 3.4;
        s.b = 0.7;
        st.emit();
      }
    }
    if (rand() < dt * 9) st.light(this.x + spread() * this.radius * 0.6, st.ground(this.x, this.z) + 1, this.z + spread() * this.radius * 0.6, this.radius * 3.4, 15, 0.35, 1, 0.42, 0.12);
  }

  /** Raijin storm: a black cloud deck, sheets of rain and bolt after bolt. */
  private storm(st: Stage, dt: number, area: number): void {
    const high = 4.3;
    for (let i = this.due(dt, 17 * area * st.density) + (this.started ? 0 : st.many(26 * area)); i > 0; i--) {
      this.pick(1.15);
      const y = st.ground(this.px, this.pz);
      const s = st.seed(PILLAR, this.px, y + high + spread() * 0.6, this.pz, between(2.2, 3.8), 1, between(1.5, 2.3));
      s.vx = -(this.pz - this.z) * 0.22;
      s.vz = (this.px - this.x) * 0.22;
      s.drag = 0.1;
      s.r = 0.07;
      s.g = 0.076;
      s.b = 0.092;
      s.alpha = 0.58;
      s.fadeIn = 0.2;
      s.spin = 0.25;
      st.emit();
    }
    if (!st.calm) {
      for (let i = this.dueExtra(dt, 210 * area * st.density); i > 0; i--) {
        this.pick();
        const y = st.ground(this.px, this.pz);
        const s = st.seed(SPARK, this.px, y + high, this.pz, high / 13, 0.007, 0.007);
        s.vy = -13;
        s.vx = st.ctx.env.windX;
        s.vz = st.ctx.env.windZ;
        s.stretch = 0.045;
        s.r = 0.5;
        s.g = 0.62;
        s.b = 0.8;
        s.alpha = 0.55;
        s.ground = y;
        st.emit();
      }
    }
    if (rand() < dt * 7 || !this.started) this.bolt(st, high);
  }

  private bolt(st: Stage, high: number): void {
    this.pick(0.95);
    const { px, pz } = this;
    const y = st.ground(px, pz);
    const top = y + high;
    if (!st.calm) {
      st.beams.add(st.now, px + spread() * 1.4, top, pz + spread() * 1.4, px, y, pz, 0.26, 0.1, 0.55, 2.2, 3.4, 8);
      for (let i = 0; i < 2; i++) {
        const k = between(0.3, 0.7);
        st.beams.add(st.now, px + spread() * 0.3, y + high * k, pz + spread() * 0.3, px + spread() * 1.8, y + high * k * between(0, 0.5), pz + spread() * 1.8, 0.18, 0.045, 0.32, 1.6, 2.6, 7);
      }
      // The cloud lights up from within, in patches.
      for (let i = 0; i < 4; i++) st.glow(px + spread() * 1.3, top + spread() * 0.4, pz + spread() * 1.3, between(1.1, 2.2), between(0.12, 0.3), 0.45, 0.65, 1.5);
    }
    st.glow(px, y + 0.15, pz, 0.9, 0.16, 5, 7, 12);
    st.light(px, y + 1.6, pz, 13, 32, 0.24, 0.62, 0.76, 1);
    st.sparks(px, y + 0.05, pz, 16, 3, 0.6, 0.8);
    st.smoke(px, y + 0.1, pz, 0, 0.8, 0, 0.12, 0.5, 1.4, 0.25, 0.5, 0.4);
    st.scorch(px, pz, 0.42, 25, 1.6);
    st.shake(px, y, pz, 0.16);
  }

  /** Hammerfall: heavy shells coming down one after another. */
  private barrage(st: Stage, dt: number, area: number): void {
    for (let i = this.due(dt, 5.5 * area) + (this.started ? 0 : 1); i > 0; i--) {
      this.pick(0.97);
      const { px, pz } = this;
      const py = st.ground(px, pz);
      const s = between(0.6, 0.95);
      const hit = () => {
        explode(st, px, py, pz, s, { debris: 5, scorch: 28, smoke: 0.9 });
        fountain(st, px, py, pz, s * 1.15);
        shockwave(st, px, pz, s * 2.2, 0.35, 0.5);
      };
      if (st.calm) {
        hit();
        continue;
      }
      const b = st.bodies.launch('shell', st.now, 0.34, 2.4, px - 2.4, py + 10, pz - 1.6, px, py, pz);
      b.trail = 'shell';
      b.onEnd = hit;
      st.tracer(px - 2.4, py + 10, pz - 1.6, px, py, pz, 10.6 / 0.34, 1.6, 0.03, 5, 3, 1.4);
    }
  }

  private generic(st: Stage, dt: number, area: number): void {
    for (let i = this.due(dt, 30 * area * st.density); i > 0; i--) {
      this.pick();
      const y = st.ground(this.px, this.pz);
      st.smoke(this.px, y + 0.3, this.pz, 0, 0.4, 0, 0.5, between(1, 1.7), between(1.8, 3), 0.3, 0.45, 0.3);
    }
  }
}
