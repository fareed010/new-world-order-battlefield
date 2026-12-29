/**
 * Fire, light and smoke of a superweapon site at work, one sequence per way of firing (silo.ts). Everything follows
 * from the seconds since the order, so a site that comes into view half way through shows the right moment.
 */

import type { ModuleContext } from '../contract';
import { PAD } from './props';
import { BARREL_UP, FLIGHT_S, HOP, RISE, SEAT, fly, type Drill, type Mechanism, type Way } from './silo';
import { dyed, type Smoke } from './smoke';
import { PYLON, type Post, type Threat } from './threat';

const TAU = Math.PI * 2;
const fract = (v: number) => v - Math.floor(v);
const noise = (n: number) => fract(Math.sin(n * 12.9898 + 4.1) * 43758.5453);
/** Puffs of smoke: sprite and turn in one number. */
const spin = (a: number, b: number) => Math.floor(a * 4) + b * 0.999;
/** Where the works stand when they are up. */
const FLOOR = PAD - 1.15 + RISE;
/** Seconds between two flashes of lightning. */
const FLASH_S = 0.085;
const CLOUD_UP = 7.5;

export class Launches {
  private readonly way: Way = { along: 0, up: 0, lean: 0 };
  /** Where the last `tail` was. */
  private tx = 0;
  private ty = 0;
  private tz = 0;
  private readonly plays: Readonly<Record<Drill, (b: Post, m: Mechanism, t: number) => void>>;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly lights: Threat,
    private readonly smoke: Smoke,
  ) {
    const rockets = (b: Post, m: Mechanism, t: number) => this.rockets(b, m, t);
    this.plays = {
      rocket: rockets,
      cells: rockets,
      rack: rockets,
      battery: (b, m, t) => this.battery(b, m, t),
      uplink: (b, m, t) => this.uplink(b, m, t),
      coil: (b, m, t) => this.coil(b, m, t),
      fan: (b, m, t) => this.fan(b, m, t),
      flares: (b, m, t) => this.flares(b, m, t),
      canisters: (b, m, t) => this.canisters(b, m, t),
      signal: (b, m, t) => this.signal(b, m, t),
      pairs: rockets,
      drones: rockets,
    };
  }

  /** `b` fired `t` seconds ago. */
  play(b: Post, m: Mechanism, t: number): void {
    if (t >= 0 && t < m.lasts) this.plays[m.drill](b, m, t);
  }

  // -------------------------------------------------------------------------
  // Rockets
  // -------------------------------------------------------------------------

  /** The tail of the rocket on `seat`, `s` seconds after it left. */
  private tail(b: Post, drill: Drill, sx: number, sy: number, sz: number, s: number): void {
    const { way } = this;
    fly(drill, s, way);
    const [c, k] = [Math.cos(b.look.yaw), Math.sin(b.look.yaw)];
    if (drill === 'cells') {
      // It turns about its middle.
      const along = way.along - Math.sin(way.lean) * SEAT.cells.half;
      this.tx = b.x + sx + along * c;
      this.tz = b.z + sz + along * k;
      this.ty = b.y + FLOOR + SEAT.cells.y + SEAT.cells.half + way.up - Math.cos(way.lean) * SEAT.cells.half;
      return;
    }
    const seat = drill === 'rack' || drill === 'drones' ? SEAT[drill] : null;
    const x = sx + (seat?.x ?? 0) + way.along;
    this.tx = b.x + x * c - sz * k;
    this.tz = b.z + x * k + sz * c;
    this.ty = b.y + FLOOR + sy + (seat?.y ?? 0) + way.up;
  }

  private rockets(b: Post, m: Mechanism, t: number): void {
    const { drill } = m;
    const { lights, smoke } = this;
    const { windX, windZ } = this.ctx.env;
    const heavy = drill === 'rocket';
    const big = heavy ? 1 : drill === 'pairs' ? 0.6 : drill === 'rack' ? 0.42 : 0.36;
    const n = Math.round(smoke.puffs * (heavy ? 3 : 2.6));
    const hang = m.lasts - m.shots[m.shots.length - 1].at - FLIGHT_S;
    let blaze = 0;
    for (let i = 0; i < m.shots.length; i++) {
      const shot = m.shots[i];
      const s = t - shot.at;
      if (s <= 0) continue;
      const lit = drill === 'cells' ? HOP.light : 0;
      for (let k = 0; k < n; k++) {
        // Close together low down, where the rocket was slow.
        const passed = lit + ((k + 0.5) / n) ** (heavy ? 0.8 : 1.1) * (FLIGHT_S - lit) * (heavy ? 1 : 0.62);
        const age = s - passed;
        if (age <= 0) continue;
        const life = hang + 0.6;
        if (age > life) continue;
        this.tail(b, drill, shot.x, shot.y, shot.z, passed);
        const [a, c] = [noise(k + i * 31 + b.look.seed), noise(k * 3.7 + i * 17 + b.look.seed)];
        const wide = (0.12 + 0.12 * age) * (heavy ? 2 : 1);
        smoke.puff(this.tx + (a - 0.5) * wide + windX * 0.5 * age, this.ty, this.tz + (c - 0.5) * wide + windZ * 0.5 * age, (heavy ? 0.4 + passed * 0.6 : 0.22 + passed * 0.3) + age * (heavy ? 0.3 : 0.24), (heavy ? 0.65 : 0.34) * Math.min(1, age * 8) * (1 - age / life) ** 1.6, drill === 'rack' ? 0.38 + 0.25 * a : 0.62 + 0.3 * a, 0, spin(c, a));
      }
      if (drill === 'cells' && s < 1.6) {
        // Thrown out by gas, before its own motor lights.
        const [x, z] = [b.x + shot.x, b.z + shot.z];
        for (let k = 0; k < 4; k++) smoke.puff(x + (noise(k + i) - 0.5) * 0.3 * s, b.y + PAD + 1.05 + k * 0.22 * Math.min(1, s * 3) + s * 0.25, z + (noise(k * 5 + i) - 0.5) * 0.3 * s, 0.24 + s * 0.5, 0.6 * Math.min(1, s * 12) * (1 - s / 1.6) ** 1.5, 0.95, 0, spin(noise(k), noise(i)));
      }
      if (s < lit || s >= FLIGHT_S) continue;
      this.tail(b, drill, shot.x, shot.y, shot.z, s);
      const { tx, ty, tz } = this;
      const burn = Math.min(1, (s - lit) * 10);
      const k = burn * (0.85 + 0.15 * Math.sin(t * 71 + i * 2));
      const [r, g, u] = drill === 'rack' ? [5, 1.7, 0.25] : drill === 'cells' ? [4.6, 3.2, 1.6] : [5, 2.6, 0.9];
      lights.glow(tx, ty - 0.1 * big, tz, 0.95 * big, r * k, g * k, u * k);
      if (heavy) lights.glow(tx, ty - 0.45, tz, 0.55, 4 * k, 1.5 * k, 0.4 * k);
      const { lean } = this.way;
      const back = Math.sin(lean);
      lights.beam(tx, ty, tz, -back * Math.cos(b.look.yaw), -Math.cos(lean), -back * Math.sin(b.look.yaw), Math.min(2.6, 0.7 + 3 * s * s) * (heavy ? 1 : 0.55), 0.17 * big, 0.3 * big, r * 0.7 * k, g * 0.7 * k, u * 0.7 * k);
      blaze += burn * Math.max(0, 1 - (s - lit) / 1.4) * (heavy ? 1 : 0.4);
    }
    smoke.billow(b.x, b.y + PAD + 0.25, b.z, t - m.shots[0].at, heavy ? 2.9 : 1.7, m.lasts, windX * 0.5, windZ * 0.5, b.look.seed);
    if (blaze > 0.02) lights.pool(b.x, b.z, heavy ? 5.5 : 4, Math.min(1, blaze) * (0.7 + 6 * lights.dark));
  }

  // -------------------------------------------------------------------------
  // Guns
  // -------------------------------------------------------------------------

  private battery(b: Post, m: Mechanism, t: number): void {
    const { lights, smoke } = this;
    const { windX, windZ } = this.ctx.env;
    const [c, k] = [Math.cos(b.look.yaw), Math.sin(b.look.yaw)];
    const [flat, up] = [Math.cos(BARREL_UP), Math.sin(BARREL_UP)];
    const { every, x: seat, y: rest, length } = SEAT.battery;
    let flash = 0;
    for (let i = 0; i < m.shots.length; i++) {
      const shot = m.shots[i];
      const s = t - shot.at;
      if (s <= 0) continue;
      const x = seat + flat * length;
      const [mx, my, mz] = [b.x + x * c - shot.z * k, b.y + FLOOR + rest + up * length, b.z + x * k + shot.z * c];
      const last = Math.floor(Math.min(s, m.fires - shot.at - 1e-3) / every);
      for (let j = Math.max(0, last - 3); j <= last; j++) {
        const age = s - j * every;
        if (age < 0.1) {
          const f = 1 - age / 0.1;
          lights.glow(mx + flat * c * 0.15, my + up * 0.15, mz + flat * k * 0.15, 0.62, 6 * f, 3.6 * f, 1.3 * f);
          lights.beam(mx, my, mz, flat * c, up, flat * k, 1.3, 0.09, 0.34, 6 * f, 3 * f, 0.9 * f);
          flash = Math.max(flash, f);
        }
        if (age < 0.3) {
          const far = age * 55;
          lights.beam(mx + flat * c * (far + 1.6), my + up * (far + 1.6), mz + flat * k * (far + 1.6), -flat * c, -up, -flat * k, 1.8, 0.05, 0.01, 4, 2.2, 0.8);
        }
        const life = 3;
        if (age > life) continue;
        for (let p = 0; p < smoke.puffs * 0.6; p++) {
          const [a, d] = [noise(p + j * 7.3 + i * 13), noise(p * 2.9 + j * 3.1 + i)];
          const out = (0.2 + a * 1.5) * (1 - Math.exp(-age * 5));
          smoke.puff(mx + flat * c * out + (d - 0.5) * 0.5 * age + windX * 0.5 * age, my + up * out + age * 0.15, mz + flat * k * out + (a - 0.5) * 0.5 * age + windZ * 0.5 * age, 0.25 + age * 0.45, 0.42 * Math.min(1, age * 14) * (1 - age / life) ** 1.7, 0.6 + 0.3 * d, 0, spin(d, a));
        }
      }
    }
    if (flash > 0) lights.pool(b.x, b.z, 4.5, flash * (0.6 + 5 * lights.dark));
  }

  // -------------------------------------------------------------------------
  // Beams, lightning
  // -------------------------------------------------------------------------

  private uplink(b: Post, m: Mechanism, t: number): void {
    const { lights, smoke } = this;
    const top = b.y + FLOOR + SEAT.uplink.y;
    const { windX, windZ } = this.ctx.env;
    smoke.billow(b.x, b.y + PAD + 0.25, b.z, t, 1.5, m.lasts, windX * 0.5, windZ * 0.5, b.look.seed);
    if (t >= m.fires) return;
    const on = Math.min(1, t * 5) * Math.min(1, (m.fires - t) * 3);
    const k = on * (0.9 + 0.1 * Math.sin(t * 90));
    const day = 1.6 - 0.8 * lights.dark;
    lights.beam(b.x, top, b.z, 0, 1, 0, 70, 0.17 * on, 0.17 * on, 0.35 * k * day, 1.5 * k * day, 2.6 * k * day, 1);
    lights.beam(b.x, top, b.z, 0, 1, 0, 70, 0.05, 0.05, 3 * k, 4 * k, 5 * k, 1);
    lights.beam(b.x, top, b.z, 0, 1, 0, 9, 0.3, 0.7, 0.25 * k * day, 0.9 * k * day, 1.6 * k * day);
    // Three thin rays from the rim of the dish meet in the feed.
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU + t * 2.2;
      const [dx, dz] = [Math.cos(a) * 0.42, Math.sin(a) * 0.42];
      const far = Math.hypot(0.42, 0.42);
      lights.beam(b.x + dx, top - 0.42, b.z + dz, -dx / far, 0.42 / far, -dz / far, far, 0.016, 0.016, k, 3 * k, 4.5 * k, 1);
    }
    // Pulses that run up the beam.
    for (let i = 0; i < 5; i++) {
      const up = fract(t * 0.9 + i / 5);
      const f = k * (1 - up);
      lights.glow(b.x, top + up * up * 26, b.z, 0.5, 0.8 * f, 2.6 * f, 4 * f);
    }
    lights.glow(b.x, top, b.z, 0.8, 1.2 * k, 3.4 * k, 5 * k);
    lights.pool(b.x, b.z, 3.6, on * (0.3 + 4 * lights.dark));
  }

  /** The dish calls: rings of light run up from the feed, two and a pause. No smoke, as nothing leaves, and no beam comes back. */
  private signal(b: Post, m: Mechanism, t: number): void {
    const { lights } = this;
    const top = b.y + FLOOR + SEAT.uplink.y;
    if (t >= m.fires) return;
    const on = Math.min(1, t * 5) * Math.min(1, (m.fires - t) * 3);
    const beat = fract(t / 0.75);
    const k = on * Math.max(Math.exp(-beat * 9), 0.8 * Math.exp(-Math.abs(beat - 0.28) * 14));
    lights.glow(b.x, top, b.z, 0.55, 1.2 * k, 3.4 * k, 5 * k);
    for (let i = 0; i < 3; i++) {
      const up = fract(t / 0.75 + i / 3);
      const f = on * (1 - up) ** 2;
      for (let j = 0; j < 16; j++) {
        const a = (j / 16) * TAU;
        const r = 0.12 + up * 0.5;
        lights.glow(b.x + Math.cos(a) * r, top + 0.1 + up * 2.2, b.z + Math.sin(a) * r, 0.1, 0.5 * f, 1.8 * f, 2.8 * f);
      }
    }
    lights.pool(b.x, b.z, 2.4, k * (0.1 + 2 * lights.dark));
  }

  /** A jagged line of light. */
  private bolt(x: number, y: number, z: number, x1: number, y1: number, z1: number, steps: number, wild: number, seed: number, wide: number, k: number): void {
    let [px, py, pz] = [x, y, z];
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const w = i === steps ? 0 : wild;
      const [nx, ny, nz] = [x + (x1 - x) * f + (noise(seed + i) - 0.5) * w, y + (y1 - y) * f + (noise(seed + i * 5.3) - 0.5) * w * 0.7, z + (z1 - z) * f + (noise(seed + i * 9.1) - 0.5) * w];
      const [dx, dy, dz] = [nx - px, ny - py, nz - pz];
      const l = Math.hypot(dx, dy, dz) || 1;
      this.lights.beam(px, py, pz, dx / l, dy / l, dz / l, l * 1.03, wide, wide, 2.4 * k, 3 * k, 6 * k, 1);
      [px, py, pz] = [nx, ny, nz];
    }
  }

  private coil(b: Post, m: Mechanism, t: number): void {
    const { lights, smoke } = this;
    const top = b.y + FLOOR + SEAT.coil.y;
    const { windX, windZ } = this.ctx.env;
    // The cloud it gathers overhead.
    const gone = Math.max(0, 1 - Math.max(0, t - m.fires) / (m.lasts - m.fires));
    const n = smoke.puffs * 3;
    for (let k = 0; k < n; k++) {
      const [a, c] = [noise(k * 1.7 + b.look.seed), noise(k * 4.3 + b.look.seed)];
      const turn = a * TAU + t * 0.35;
      const out = Math.sqrt(c) * 2.8 * (1.7 - 0.7 * Math.min(1, t));
      smoke.puff(b.x + Math.cos(turn) * out + windX * 0.1 * t, b.y + CLOUD_UP + (a - 0.5) * 0.9, b.z + Math.sin(turn) * out + windZ * 0.1 * t, 1.5 + c, 0.75 * Math.min(1, t * 1.6) * gone, 0.26 + 0.2 * a, dyed('storm'), spin(c, fract(a * 7 + t * 0.03)));
    }
    if (t >= m.fires) return;
    const step = Math.floor(t / FLASH_S);
    const seed = step * 3.31 + b.look.seed * 50;
    const k = 1 - 0.55 * fract(t / FLASH_S);
    lights.glow(b.x, top, b.z, 0.75, 1.7 * k, 2 * k, 4.6 * k);
    // Arcs to two of the pylons, a stroke into the cloud every third time.
    const tip = PYLON.x - PYLON.beaconIn * Math.SQRT1_2;
    for (let i = 0; i < 2; i++) {
      const p = Math.floor(noise(seed + i * 2.7) * 4);
      const [sx, sz] = [p === 0 || p === 3 ? -1 : 1, p < 2 ? -1 : 1];
      this.bolt(b.x + sx * 0.2, top - 0.12, b.z + sz * 0.2, b.x + sx * tip, b.y + PYLON.beacon, b.z + sz * tip, 5, 0.34, seed + i * 7, 0.018, k);
      lights.glow(b.x + sx * tip, b.y + PYLON.beacon, b.z + sz * tip, 0.32, 1.4 * k, 1.8 * k, 4 * k);
    }
    if (step % 3 !== 1) {
      const [ex, ez] = [(noise(seed) - 0.5) * 2.4, (noise(seed + 1) - 0.5) * 2.4];
      this.bolt(b.x, top + 0.2, b.z, b.x + ex, b.y + CLOUD_UP, b.z + ez, 8, 0.9, seed, 0.035, k * 1.3);
      lights.glow(b.x + ex, b.y + CLOUD_UP, b.z + ez, 2.2, 0.9 * k, 1.1 * k, 2.4 * k);
    }
    lights.pool(b.x, b.z, 4.5, k * (0.3 + 5 * lights.dark));
  }

  // -------------------------------------------------------------------------
  // Wind, flares, smoke
  // -------------------------------------------------------------------------

  private fan(b: Post, m: Mechanism, t: number): void {
    const { smoke } = this;
    const mouth = b.y + FLOOR + SEAT.fan.y;
    const [c, s] = [Math.cos(b.look.yaw), Math.sin(b.look.yaw)];
    const life = m.lasts - m.fires;
    const n = smoke.puffs * 7;
    for (let k = 0; k < n; k++) {
      const first = ((k + 0.5) / n) * life;
      const born = first + Math.floor((t - first) / life) * life;
      const age = t - born;
      if (born < 0.25 || born > m.fires) continue;
      const [a, d] = [noise(k * 1.3 + born), noise(k * 3.9 + born)];
      // A spinning column that opens out and leans over towards the target.
      const f = age / life;
      const out = (0.16 + 0.3 * a) * (1 + age * 1.5);
      const turn = d * TAU + age * 3.4;
      const lean = 3.4 * age * f;
      smoke.puff(b.x + Math.cos(turn) * out + c * lean, mouth + 5.6 * age * (1 - 0.36 * f), b.z + Math.sin(turn) * out + s * lean, 0.45 + age * 0.95, 0.66 * Math.min(1, age * 9) * (1 - f) ** 1.1, 0.62 + 0.34 * a, dyed('dust'), spin(d, fract(a + age * 0.3)));
    }
    const drawn = Math.min(1, t) * Math.max(0, 1 - Math.max(0, t - m.fires));
    // Dust runs in over the ground to where the air is sucked in.
    if (drawn > 0) {
      for (let k = 0; k < smoke.puffs * 2; k++) {
        const f = fract(t * 0.7 + k / (smoke.puffs * 2));
        const a = noise(k * 2.3) * TAU + f * 0.9;
        const r = 2.3 - 1.5 * f;
        smoke.puff(b.x + Math.cos(a) * r, b.y + PAD + 0.12 + 0.25 * f * f, b.z + Math.sin(a) * r, 0.5, 0.34 * drawn * Math.sin(Math.PI * f), 0.7, dyed('dust'), spin(noise(k), f));
      }
    }
  }

  private flares(b: Post, m: Mechanism, t: number): void {
    const { lights, smoke } = this;
    const { windX, windZ } = this.ctx.env;
    let lit = 0;
    for (let i = 0; i < m.shots.length; i++) {
      const shot = m.shots[i];
      const s = t - shot.at;
      if (s <= 0) continue;
      const mouth = b.y + FLOOR + SEAT.flares.y;
      const high = 5.6 + i * 1.1;
      const [ox, oz] = [shot.x * 5.5, shot.z * 5.5];
      const rise = 1.2;
      const f = Math.min(1, s / rise);
      const way = 1 - (1 - f) ** 2;
      const hung = Math.max(0, s - rise);
      const [x, y, z] = [b.x + shot.x + ox * way + windX * 0.25 * hung, mouth + high * way - 0.34 * hung, b.z + shot.z + oz * way + windZ * 0.25 * hung];
      if (s < 0.12) lights.glow(b.x + shot.x, mouth, b.z + shot.z, 0.5, 5, 3, 1);
      const burns = Math.max(0, Math.min(1, (m.fires - t) * 1.2));
      const k = burns * (0.8 + 0.2 * Math.sin(t * 37 + i * 2)) * (hung > 0 ? 1 : 0.6);
      const [r, g, u] = i % 2 ? [5, 3.4, 0.7] : [5.5, 0.75, 0.3];
      lights.glow(x, y, z, hung > 0 ? 0.95 : 0.4, r * k, g * k, u * k);
      if (hung > 0) lights.glow(x, y, z, 0.3, 6 * k, 5 * k, 4 * k);
      lit += hung > 0 ? k / 3 : 0;
      // The line it drew going up, then coloured smoke off the burning star.
      const n = smoke.puffs;
      for (let p = 0; p < n; p++) {
        const at = ((p + 0.5) / n) * rise;
        const age = s - at;
        if (age <= 0 || age > 3.4) continue;
        const w = 1 - (1 - at / rise) ** 2;
        smoke.puff(b.x + shot.x + ox * w + windX * 0.5 * age, mouth + high * w, b.z + shot.z + oz * w + windZ * 0.5 * age, 0.16 + age * 0.2, 0.55 * Math.min(1, age * 9) * (1 - age / 3.4) ** 1.3, 0.8, 0, spin(noise(p), noise(p + i)));
      }
      for (let p = 0; p < n; p++) {
        const life = 2.6;
        const first = (p / n) * life;
        const born = first + Math.floor((s - rise - first) / life) * life;
        const age = s - rise - born;
        if (born < 0 || born + rise + shot.at > m.fires) continue;
        smoke.puff(b.x + shot.x + ox + windX * (0.25 * born + 0.6 * age) + (noise(p + born) - 0.5) * 0.3 * age, mouth + high - 0.34 * born + 0.35 * age, b.z + shot.z + oz + windZ * (0.25 * born + 0.6 * age), 0.24 + age * 0.4, 0.6 * Math.min(1, age * 6) * (1 - age / life) ** 1.3, 0.8, dyed(i % 2 ? 'dust' : 'red'), spin(noise(p), noise(p * 3)));
      }
    }
    if (lit > 0.02) lights.pool(b.x, b.z, 5.5, Math.min(1, lit) * (0.12 + 3 * lights.dark));
  }

  private canisters(b: Post, m: Mechanism, t: number): void {
    const { lights, smoke } = this;
    const { terrain, env } = this.ctx;
    const { windX, windZ } = env;
    smoke.billow(b.x, b.y + PAD + 0.45, b.z, t, 1.9, m.lasts, windX * 0.5, windZ * 0.5, b.look.seed, 'green');
    for (let i = 0; i < m.shots.length; i++) {
      const shot = m.shots[i];
      const s = t - shot.at;
      if (s <= 0) continue;
      const [ux, uz] = [shot.x / SEAT.canisters.r, shot.z / SEAT.canisters.r];
      const mouth = b.y + FLOOR + SEAT.canisters.y;
      const fuse = 0.85;
      const place = Math.min(s, fuse);
      const out = 0.35 + 2.7 * place;
      const [x, y, z] = [b.x + ux * out, mouth + 5.4 * place - 4 * place * place, b.z + uz * out];
      if (s < 0.1) lights.glow(b.x + ux * 0.35, mouth, b.z + uz * 0.35, 0.4, 3, 3, 1.4);
      if (s < fuse) lights.glow(x, y, z, 0.16, 1.2, 3.4, 0.9);
      const trail = 6;
      for (let p = 0; p < trail; p++) {
        const at = ((p + 0.5) / trail) * fuse;
        const age = s - at;
        if (age <= 0 || age > 2) continue;
        const o = 0.35 + 2.7 * at;
        smoke.puff(b.x + ux * o, mouth + 5.4 * at - 4 * at * at, b.z + uz * o, 0.14 + age * 0.22, 0.5 * (1 - age / 2), 0.8, dyed('green'), spin(noise(p), noise(p + i)));
      }
      const burst = s - fuse;
      if (burst <= 0) continue;
      if (burst < 0.16) lights.glow(x, y, z, 0.6, 2.2 * (1 - burst / 0.16), 4 * (1 - burst / 0.16), 1.4);
      // Curtains of smoke that sink to the ground and roll outwards.
      const n = smoke.puffs * 1.8;
      const gone = Math.max(0, 1 - burst / (m.lasts - fuse - shot.at));
      for (let p = 0; p < n; p++) {
        const [a, c] = [noise(p * 1.9 + i * 11), noise(p * 5.1 + i * 7)];
        const spread = (1 - Math.exp(-burst * 3)) * (0.7 + burst * 0.14);
        const [px, pz] = [x + Math.cos(a * TAU) * spread * (0.3 + c) + ux * burst * 0.1 + windX * 0.3 * burst, z + Math.sin(a * TAU) * spread * (0.3 + c) + uz * burst * 0.1 + windZ * 0.3 * burst];
        const low = terrain.heightAt(px, pz) + 0.45 + 0.75 * c;
        smoke.puff(px, low + Math.max(0, y - low) * Math.exp(-burst * (0.45 + 0.9 * c)), pz, 0.32 + Math.min(0.62, burst * 0.4) * (0.6 + 0.8 * a), 0.72 * Math.min(1, burst * 8) * gone ** 1.3, 0.42 + 0.6 * a, dyed('green'), spin(c, fract(a * 5 + burst * 0.04)));
      }
    }
  }
}
