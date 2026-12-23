/**
 * What a battle does to the air over it, on top of its single shots and blasts: smoke that gathers in layers and
 * drifts off, ash and torn leaves coming down, and at a distance the flashes of the guns on the clouds.
 */

import { Terrain } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import { CELL, BattleHeat } from './heat';
import { CLOUDLIT, FLAT, PUFF, SPARK } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

const TAU = Math.PI * 2;
/** Clouds one cell at full heat gives off in a second, and how opaque the thickest of them are. */
const VEILS_PER_S = 0.6;
export const VEIL_ALPHA = { low: 0.32, high: 0.17 } as const;
/** Clouds in the air at once, all cells together: a hundred cells on fire cost no more than twenty. */
export const MOST_VEILS = 120;
const VEIL_S = 11;
/** No veil starts this near to a riding player's eye (tiles). */
const EYE_CLEAR = 5;
/** Ash is only worth drawing this near to the eye. */
const ASH_TILES = 16;
/** From here on (tiles) a blast is distant: it lights the clouds over it. Never more often than every GAP_S. */
const FAR = 16;
const GAP_S = 0.4;

export class Atmosphere {
  readonly heat: BattleHeat;
  private riding = false;
  private flashedAt = -1;

  constructor(
    private readonly st: Stage,
    ctx: ModuleContext,
  ) {
    this.heat = new BattleHeat(ctx.width, ctx.height);
  }

  /** Something blew up in sight; `s` = radius of its fireball in tiles. */
  blast(x: number, y: number, z: number, s: number, air: boolean): void {
    this.heat.add(x, z, 0.1 + s * 0.3);
    this.cloudlight(x, y, z, s);
    if (!air && !this.st.calm) this.litter(x, y, z, s);
  }

  /** A gun went off in sight. */
  shot(x: number, z: number, big: boolean): void {
    this.heat.add(x, z, big ? 0.05 : 0.012);
  }

  /** A round that glances off armour and whirls away, still glowing. */
  ricochet(x: number, y: number, z: number, dx: number, dz: number): void {
    const { st } = this;
    if (st.calm) return;
    const turn = spread() * 1.1;
    const speed = between(9, 17);
    const s = st.seed(SPARK, x, y + 0.05, z, between(0.45, 1), 0.011, 0.006);
    s.vx = (dx * Math.cos(turn) - dz * Math.sin(turn)) * speed;
    s.vz = (dx * Math.sin(turn) + dz * Math.cos(turn)) * speed;
    s.vy = between(3, 11);
    s.drag = 0.5;
    s.lift = -8;
    s.stretch = 0.045;
    s.r = 12;
    s.g = 6.2;
    s.b = 1.9;
    s.ground = st.ground(x, z);
    st.emit();
  }

  update(frame: Frame): void {
    const { st, heat } = this;
    this.riding = frame.view.mode === 'third' || frame.view.mode === 'first';
    heat.cool(frame.dt);
    const { hot } = heat;
    // Shared out: the more of the map burns, the thinner each place is veiled.
    const share = Math.min(1, MOST_VEILS / Math.max(1, hot.length * VEILS_PER_S * VEIL_S));
    const eye = frame.camera.position;
    for (let i = 0; i < hot.length; i++) {
      const cell = hot[i];
      const h = heat.of(cell);
      const x = ((cell % heat.across) + rand()) * CELL;
      const z = (Math.floor(cell / heat.across) + rand()) * CELL;
      // By chance and not by count, or places that caught fire together would all smoke in step.
      if (rand() < h * VEILS_PER_S * share * st.density * frame.dt) {
        const off = Math.hypot(x - eye.x, z - eye.z);
        if (frame.seesPoint(x, z) && !(this.riding && off < EYE_CLEAR)) this.veil(x, z, h);
      }
      if (this.riding && !st.calm && rand() < h * st.density * frame.dt * 7) this.ash(frame, eye.x + spread() * ASH_TILES, eye.z + spread() * ASH_TILES, x, z);
    }
  }

  /** One wide, thin cloud: most hang over the ground, every third stands in a sheet above. */
  private veil(x: number, z: number, h: number): void {
    const { st } = this;
    const { env } = st.ctx;
    const upper = rand() < 0.34;
    const ground = st.ground(x, z);
    const y = ground + (upper ? between(1.9, 2.9) : between(0.35, 0.8));
    const p = st.seed(PUFF, x, y, z, VEIL_S * between(0.8, 1.25), upper ? 1.1 : 0.7, upper ? between(2.4, 3.4) : between(1.7, 2.5));
    p.vy = upper ? 0.05 : 0.09;
    p.drag = 0.3;
    p.wind = upper ? 0.75 : 0.4;
    const grey = between(0.34, 0.5);
    const c = st.dustAt(x, z);
    // Near the ground it is half dust.
    const earth = upper || st.isWater(x, z) ? 0 : 0.4 * (1 - env.wet);
    p.r = grey * (1 - earth) + c.r * 1.2 * earth;
    p.g = grey * (1 - earth) + c.g * 1.2 * earth;
    p.b = grey * 1.03 * (1 - earth) + c.b * 1.2 * earth;
    p.alpha = (upper ? VEIL_ALPHA.high : VEIL_ALPHA.low) * (0.45 + 0.55 * h) * (1 - 0.5 * env.rain);
    p.fadeIn = 0.35;
    p.wear = 0.75;
    p.soft = 0.8;
    p.spin = spread() * 0.07;
    p.ground = ground - 0.1;
    st.emit();
  }

  /** A flake of ash on its way down near the eye, if that is close to the fight at (fx, fz). */
  private ash(frame: Frame, x: number, z: number, fx: number, fz: number): void {
    const { st } = this;
    if (Math.hypot(x - fx, z - fz) > ASH_TILES || !frame.seesPoint(x, z)) return;
    const ground = st.ground(x, z);
    const y = Math.max(ground, st.ctx.camera.position.y - 1) + between(0.6, 2.6);
    if (!st.inView(x, y, z, 1.5)) return;
    const p = st.seed(FLAT, x, y, z, between(4, 7), between(0.006, 0.014), 0.01);
    p.vy = -between(0.25, 0.45);
    p.drag = 0.02;
    p.wind = 0.7;
    p.r = p.g = p.b = between(0.14, 0.5);
    p.spin = spread() * 3;
    p.fadeIn = 0.12;
    p.ground = ground + 0.01;
    st.emit();
  }

  /** Leaves, stalks and scraps torn loose: thrown up at once, then a long time coming down. */
  private litter(x: number, y: number, z: number, s: number): void {
    const { st } = this;
    const tile = st.tile(x, z);
    if (st.isWater(x, z) || tile === Terrain.Rock) return;
    const green = tile === Terrain.Grass ? 1 - st.ctx.env.snow : 0;
    const n = st.many(7 + 26 * s);
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU;
      const r = s * between(0.6, 2.2);
      const out = between(0.6, 2.2) * Math.sqrt(s);
      const p = st.seed(FLAT, x + Math.cos(a) * r, y + 0.1, z + Math.sin(a) * r, between(3, 6.5), between(0.011, 0.024), 0.017);
      p.delay = rand() * 0.15;
      p.vx = Math.cos(a) * out;
      p.vz = Math.sin(a) * out;
      p.vy = between(2.4, 6.5) * Math.sqrt(s);
      p.drag = 1.9;
      p.lift = -0.95;
      p.wind = between(0.4, 0.9);
      const dry = rand() < 0.45 + 0.55 * (1 - green);
      p.r = dry ? between(0.2, 0.34) : between(0.1, 0.17);
      p.g = dry ? between(0.13, 0.22) : between(0.16, 0.25);
      p.b = dry ? 0.07 : 0.045;
      p.spin = spread() * 6;
      p.ground = st.ground(p.x, p.z) + 0.012;
      st.emit();
    }
  }

  /** The clouds over a distant blast light up with it, best of all in the dark. */
  private cloudlight(x: number, y: number, z: number, s: number): void {
    const { st } = this;
    if (!this.riding || st.calm || st.now - this.flashedAt < GAP_S) return;
    const eye = st.ctx.camera.position;
    const away = Math.hypot(x - eye.x, z - eye.z);
    const { daylight, rain } = st.ctx.env;
    const dark = 1 - daylight * (0.94 - 0.2 * rain);
    if (away < FAR || dark < 0.1) return;
    this.flashedAt = st.now;
    const power = dark * Math.min(1, 0.35 + s * 0.8);
    const up = Math.max(y + 5, eye.y + away * between(0.1, 0.18));
    // Twice, a moment apart: guns flicker.
    for (let i = 0; i < 2; i++) {
      const p = st.seed(CLOUDLIT, x + spread() * away * 0.12, up, z + spread() * away * 0.12, i === 0 ? 0.24 : 0.5, away * between(0.3, 0.42), away * 0.46);
      p.delay = i * 0.09;
      p.fadeIn = 0.12;
      p.r = 0.17 * power;
      p.g = 0.115 * power;
      p.b = 0.075 * power;
      st.emit();
    }
  }
}
