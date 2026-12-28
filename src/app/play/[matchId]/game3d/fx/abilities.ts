/** What a driven unit's ability looks like while it works: smoke screen, dust of a dash, flares, repairs. */

import { activeAbility, type Entity } from '@/engine';
import type { Frame, ModuleContext, UnitPose } from '../contract';
import { WAVE } from './marks';
import { PUFF, SPARK } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

/** A smoke screen is meant to be seen, from above too: haze keeps most of its thickness there. */
const SCREEN_HAZE = 0.7;
/** Puffs, sparks or flares a second. A drone's boost shows in its speed. */
const RATE = { smoke: 26, sprint: 9, dash: 24, siege: 3, flares: 11, repair: 16, boost: 0 } as const;
const RING_EVERY_S = 1;

export class AbilityFx {
  /** The use (its last tick) last seen starting, per unit. */
  private readonly begun = new Map<number, number>();
  private ringAt = 0;
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };

  constructor(
    private readonly st: Stage,
    private readonly ctx: ModuleContext,
  ) {}

  update(frame: Frame): void {
    const { state } = frame;
    for (const e of frame.units) {
      if (!e.ability || !activeAbility(e, state.tick)) continue;
      const p = this.pose;
      if (!this.ctx.modules.units?.pose(e.id, p) || !this.st.inView(p.x, p.y, p.z, 4)) continue;
      const fresh = this.begun.get(e.id) !== e.ability.untilTick;
      if (fresh) this.begun.set(e.id, e.ability.untilTick);
      this.show(e, frame, fresh);
    }
  }

  private show(e: Entity, frame: Frame, fresh: boolean): void {
    const { st } = this;
    const { x, y, z, yaw } = this.pose;
    const id = e.ability!.id;
    const [fx, fz] = [Math.cos(yaw), Math.sin(yaw)];
    // The driver must see out of its own cloud: low and thin for whoever rides here, dense for the rest.
    const ridden = (frame.view.mode === 'first' || frame.view.mode === 'third') && frame.view.followId === e.id;
    const due = frame.dt * RATE[id] * st.density;
    const n = Math.floor(due) + (rand() < due % 1 ? 1 : 0);
    switch (id) {
      case 'smoke': {
        for (let i = 0; i < (fresh ? st.many(30) : n); i++) {
          const a = ridden ? this.pose.turretYaw + yaw + spread() * 2 : rand() * Math.PI * 2;
          const r = ridden ? between(0.7, 1.2) : between(0.25, 0.8);
          const v = fresh ? between(0.8, 1.8) : between(0.1, 0.3);
          const thin = ridden ? 0.55 : 1;
          st.smoke(x + Math.cos(a) * r, y + between(0.02, 0.25) * thin, z + Math.sin(a) * r, Math.cos(a) * v, between(0.1, 0.35) * thin, Math.sin(a) * v, 0.2 * thin, between(0.5, 0.9) * thin, between(1.4, 2.4) * thin, between(0.62, 0.8), 0.6 * thin, 0, ridden ? 0.03 : 0.16, ridden ? 0 : SCREEN_HAZE);
        }
        return;
      }
      case 'sprint':
      case 'dash': {
        if (e.x === e.prevX && e.y === e.prevY) return;
        const c = st.dustAt(x, z);
        const wet = st.isWater(x, z);
        const s = id === 'dash' ? 1 : 0.4;
        for (let i = 0; i < n; i++) {
          const d = st.seed(PUFF, x - fx * 0.35 * s + spread() * 0.2 * s, y + 0.05, z - fz * 0.35 * s + spread() * 0.2 * s, between(0.6, 1.2), 0.1 * s, 0.6 * s);
          d.vx = -fx * s;
          d.vy = 0.35 * s;
          d.vz = -fz * s;
          d.drag = 1.6;
          d.lift = 0.2;
          d.wind = 0.6;
          d.fadeIn = 0.06;
          d.alpha = ridden ? 0.28 : 0.5;
          d.r = wet ? 0.85 : c.r * 1.3;
          d.g = wet ? 0.87 : c.g * 1.3;
          d.b = wet ? 0.9 : c.b * 1.3;
          st.emit();
        }
        return;
      }
      case 'siege': {
        if (fresh) {
          st.dust(x, z, 26, 0.7, 0.4, 1.6, 0.5);
          st.shake(x, y, z, 0.12);
        }
        for (let i = 0; i < n; i++) st.dust(x, z, 1, 0.3, 0.2, 1, 0.2);
        return;
      }
      case 'boost':
        return;
      case 'flares': {
        for (let i = 0; i < (fresh ? 4 : n); i++) this.flare(x, y, z, fx, fz, i % 2 ? 1 : -1);
        return;
      }
      case 'repair': {
        if (fresh) this.ringAt = 0;
        if (st.now >= this.ringAt) {
          this.ringAt = st.now + RING_EVERY_S;
          st.marks.add(WAVE, st.now, x, z, 2.2, 0.9, 0.3, 1.7, 0.8, 0.7);
        }
        for (let i = 0; i < n; i++) {
          const s = st.seed(SPARK, x + spread() * 0.5, y + between(0.1, 0.5), z + spread() * 0.5, between(0.25, 0.7), 0.013, 0.004);
          s.vx = spread() * 1.2;
          s.vy = between(0.4, 1.6);
          s.vz = spread() * 1.2;
          s.drag = 1;
          s.lift = -5;
          s.stretch = 0.04;
          s.r = 2.4;
          s.g = 7.5;
          s.b = 4;
          st.emit();
        }
      }
    }
  }

  /** A burning decoy thrown out behind and to one side, with its trail of smoke. */
  private flare(x: number, y: number, z: number, fx: number, fz: number, side: number): void {
    const { st } = this;
    const out = side * between(1.6, 2.6);
    const [vx, vz] = [-fz * out - fx * 0.9, fx * out - fz * 0.9];
    const s = st.seed(SPARK, x, y, z, between(0.9, 1.5), 0.024, 0.01);
    s.vx = vx;
    s.vy = 0.7;
    s.vz = vz;
    s.drag = 0.9;
    s.lift = -1.8;
    s.stretch = 0.07;
    s.r = 14;
    s.g = 9;
    s.b = 4;
    st.emit();
    st.glow(x + vx * 0.1, y, z + vz * 0.1, 0.22, 0.12, 5, 3, 1.2);
    for (let i = 0; i < 7; i++) {
      const k = i * 0.09;
      st.smoke(x + vx * k, y + 0.7 * k - 0.9 * k * k, z + vz * k, vx * 0.12, 0, vz * 0.12, 0.025, between(0.07, 0.13), between(0.4, 0.8), 0.75, 0.16, 0, 0.1);
    }
  }
}
