/** What moving and damaged things leave behind: dust, track marks, wakes, rotor wash, smoke; and who was where. */

import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import { facingYaw, type Frame, type UnitPose, type UnitVisuals } from '../contract';
import { PUFF } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

export type Build = 'infantry' | 'wheels' | 'tracks' | 'ship' | 'aircraft';

type Hull = ReturnType<NonNullable<UnitVisuals['bodyOf']>>;

export interface Mover {
  build: Build;
  /** Half its length and width, and how far its middle lies before the unit's. */
  hull: Hull;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Smoothed tiles per second. */
  speed: number;
  /** Where the last track mark ended, and tiles driven. */
  markX: number;
  markZ: number;
  driven: number;
  owed: number;
  seenAt: number;
}

/** Until the units module is there. */
const PLAIN: Hull = { long: 0.35, wide: 0.17, ahead: 0 };
const MARK_STEP = 0.3;
const TRACK_LIFE = 45;
/** Seconds a unit that vanished is remembered, so its death can be drawn as what it was. */
const REMEMBER_S = 1.5;
/** Puffs of dust a vehicle leaves on each tile. */
const DUST_PER_TILE = 7;
/** Vehicles this near to a riding player's eye (tiles) share their dust. */
const CROWD_TILES = 9;
/** Tiles from the eye beyond which small dust is not worth drawing. */
const NEAR = 75;

export class Movers {
  private readonly movers = new Map<EntityId, Mover>();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private sweepAt = 0;

  constructor(private readonly st: Stage) {}

  /** The unit last seen at this spot (a dead one keeps its place for a moment). */
  at(x: number, z: number): Mover | null {
    let best: Mover | null = null;
    let least = 0.6;
    for (const m of this.movers.values()) {
      const d = Math.abs(m.x - x) + Math.abs(m.z - z) + (m.seenAt >= this.st.now ? 0.3 : 0);
      if (d < least) {
        least = d;
        best = m;
      }
    }
    return best;
  }

  /** Whether somebody is seen this near to a spot now. */
  near(x: number, z: number, room: number): boolean {
    for (const m of this.movers.values()) if (m.seenAt === this.st.now && Math.hypot(m.x - x, m.z - z) < room) return true;
    return false;
  }

  private buildOf(frame: Frame, e: Entity): Build {
    if (e.layer === 'air') return 'aircraft';
    if (e.naval) return 'ship';
    const def = frame.sim.getUnitDef(e);
    if (def?.category === 'infantry') return 'infantry';
    return def?.armorClass === 'heavy' ? 'tracks' : 'wheels';
  }

  update(frame: Frame): void {
    const { st } = this;
    const { now } = st;
    const units = st.ctx.modules.units;
    const eye = frame.camera.position;
    const p = this.pose;
    // A column at the driver's side raises one cloud between them, not one each.
    const riding = frame.view.mode === 'third' || frame.view.mode === 'first';
    let about = 0;
    if (riding) for (const m of this.movers.values()) if (m.speed > 0.15 && m.seenAt > now - 0.5 && Math.hypot(m.x - eye.x, m.z - eye.z) < CROWD_TILES) about++;
    const share = 1 / Math.sqrt(Math.max(1, about));
    for (let i = 0; i < frame.units.length; i++) {
      const e = frame.units[i];
      if (e.transportId !== null) continue;
      if (!units?.pose(e.id, p)) {
        p.x = (e.prevX + (e.x - e.prevX) * frame.alpha) / SUBTILES_PER_TILE;
        p.z = (e.prevY + (e.y - e.prevY) * frame.alpha) / SUBTILES_PER_TILE;
        p.y = st.ground(p.x, p.z) + (e.layer === 'air' ? 1.6 : 0);
        p.yaw = facingYaw(e.facing);
        p.scale = 1;
      }
      let m = this.movers.get(e.id);
      if (!m) {
        m = { build: this.buildOf(frame, e), hull: units?.bodyOf?.(e.typeId) ?? PLAIN, x: p.x, y: p.y, z: p.z, yaw: p.yaw, speed: 0, markX: p.x, markZ: p.z, driven: 0, owed: 0, seenAt: now };
        this.movers.set(e.id, m);
      }
      const run = Math.hypot(p.x - m.x, p.z - m.z);
      const jumped = run > 1.5 || now - m.seenAt > 0.5;
      m.speed += ((jumped || frame.dt === 0 ? 0 : run / frame.dt) - m.speed) * Math.min(1, frame.dt * 8);
      m.x = p.x;
      m.y = p.y;
      m.z = p.z;
      m.yaw = p.yaw;
      m.seenAt = now;
      if (jumped) {
        m.markX = p.x;
        m.markZ = p.z;
      }
      const near = Math.abs(eye.x - p.x) + Math.abs(eye.z - p.z) + eye.y < NEAR && st.inView(p.x, p.y, p.z, 2);
      // The unit being ridden would drive its passenger blind.
      const own = riding && e.id === frame.view.followId;
      const close = riding && Math.hypot(p.x - eye.x, p.z - eye.z) < CROWD_TILES;
      this.leave(m, run, frame.dt, near, own ? 0.2 : close ? 0.6 * share : 1);
      if (near && m.build !== 'infantry') this.damage(e, m, frame.dt, p.scale ?? 1);
    }
    const roofs = st.ctx.modules.structures;
    for (let i = 0; i < frame.structures.length; i++) {
      const e = frame.structures[i];
      const health = e.hp / e.maxHp;
      if (health >= 0.5 || !e.complete) continue;
      const x = e.x / SUBTILES_PER_TILE + e.tileW * (0.3 + 0.4 * ((e.id * 0.618) % 1));
      const z = e.y / SUBTILES_PER_TILE + e.tileH * (0.3 + 0.4 * ((e.id * 0.377) % 1));
      const top = st.ground(x, z) + (roofs?.heightOf(e.typeId) ?? 1) * 0.75;
      if (!st.inView(x, top, z, 4)) continue;
      burn(st, x, top, z, health < 0.25 ? 0.55 : 0.32, frame.dt, health < 0.25);
    }
    if (now < this.sweepAt) return;
    this.sweepAt = now + 1;
    for (const [id, m] of this.movers) if (now - m.seenAt > REMEMBER_S) this.movers.delete(id);
  }

  private leave(m: Mover, run: number, dt: number, near: boolean, dusty: number): void {
    const { st } = this;
    const { x, z } = m;
    const cx = Math.cos(m.yaw);
    const cz = Math.sin(m.yaw);
    const { long, wide, ahead } = m.hull;
    if (m.build === 'aircraft') {
      if (near && !st.calm && rand() < dt * 26 * st.density) this.wash(m);
      return;
    }
    if (m.build === 'infantry' || m.speed < 0.15) return;
    if (m.build === 'ship') {
      if (!near) return;
      const y = st.ground(x, z);
      // A broad craft has more foam behind it, not larger bubbles.
      const size = Math.min(wide, 0.25);
      m.owed += run * 22 * st.density;
      for (; m.owed >= 1; m.owed--) {
        const side = rand() < 0.5 ? 1 : -1;
        // Most of it is churned up behind the stern, the rest runs back along the sides.
        const astern = rand() < 0.6;
        const along = ahead + long * (astern ? between(-1, -0.72) : between(-0.9, 0.7));
        const out = side * wide * (astern ? rand() * 0.8 : between(0.95, 1.15));
        st.foam(x + cx * along - cz * out, y, z + cz * along + cx * out, size * 0.4, size * between(0.9, 1.9), between(1.8, 3.6), astern ? 0.55 : 0.35);
      }
      // White water thrown to both sides of the bow.
      const thrown = dt * 26 * st.density * Math.min(1, m.speed);
      if (rand() < thrown) {
        const side = rand() < 0.5 ? 1 : -1;
        const along = ahead + long * between(0.86, 0.98);
        const out = side * wide * 0.35;
        const v = side * between(0.25, 0.6);
        st.smoke(x + cx * along - cz * out, y + 0.03, z + cz * along + cx * out, cx * m.speed * 0.5 - cz * v, between(0.3, 0.6), cz * m.speed * 0.5 + cx * v, wide * 0.2, wide * between(0.5, 0.9), between(0.4, 0.7), 0.95, 0.45, 0, -0.9, 0.5);
      }
      return;
    }
    const water = st.isWater(x, z);
    const step = Math.hypot(x - m.markX, z - m.markZ);
    if (step >= MARK_STEP) {
      const tracked = m.build === 'tracks';
      if (!water) st.tracks.add(st.now, m.markX, m.markZ, x, z, tracked ? 0.2 : 0.15, tracked ? 0.52 : 0.68, tracked ? 13 : 24, m.driven, TRACK_LIFE, tracked ? 0.5 : 0.34);
      m.driven += step;
      m.markX = x;
      m.markZ = z;
    }
    if (!near) return;
    // Close enough together that they run into one band of haze; fewer of them are thicker.
    m.owed += run * DUST_PER_TILE * st.density;
    const thick = 1 / Math.sqrt(st.density);
    for (; m.owed >= 1; m.owed--) {
      const side = rand() < 0.5 ? 1 : -1;
      const wx = x - cx * long * 0.9 - cz * side * wide * 0.7 * rand();
      const wz = z - cz * long * 0.9 + cx * side * wide * 0.7 * rand();
      const y = st.ground(wx, wz);
      const c = st.dustAt(wx, wz);
      const s = st.seed(PUFF, wx, y + 0.1, wz, between(1.5, 2.9) * (0.4 + 0.6 * dusty), 0.16, between(0.5, 0.8) * (0.3 + 0.7 * dusty));
      s.soft = 1;
      s.vx = -cx * m.speed * 0.25 + spread() * 0.25;
      s.vz = -cz * m.speed * 0.25 + spread() * 0.25;
      s.vy = between(0.08, 0.3);
      s.drag = 1.8;
      s.lift = 0.1;
      s.wind = 0.6;
      // Fine dust hangs paler than the clods an explosion throws.
      s.r = c.r * 1.4;
      s.g = c.g * 1.42;
      s.b = c.b * 1.5;
      s.alpha = Math.min(0.5, 0.24 + m.speed * 0.1) * thick * (0.35 + 0.65 * dusty) * (1 - 0.8 * st.ctx.env.wet);
      s.fadeIn = 0.15;
      s.spin = spread() * 0.3;
      s.ground = y - 0.12;
      st.emit();
    }
  }

  /** Dust or spray blown outwards under a helicopter. */
  private wash(m: Mover): void {
    const { st } = this;
    const y = st.ground(m.x, m.z);
    const high = m.y - y;
    // On its wheels the rotor is running down.
    if (high > 3 || high < 0.05) return;
    const a = rand() * Math.PI * 2;
    const r = between(0.25, 0.55);
    const x = m.x + Math.cos(a) * r;
    const z = m.z + Math.sin(a) * r;
    const water = st.isWater(x, z);
    if (water) st.foam(x, y, z, 0.12, 0.5, 0.9, 0.5);
    const c = st.dustAt(x, z);
    const s = st.seed(PUFF, x, y + 0.05, z, between(0.7, 1.3), 0.12, between(0.4, 0.7));
    s.vx = Math.cos(a) * between(1.6, 3);
    s.vz = Math.sin(a) * between(1.6, 3);
    s.vy = 0.12;
    s.drag = 2.2;
    s.lift = 0.25;
    s.r = water ? 0.9 : c.r;
    s.g = water ? 0.93 : c.g;
    s.b = water ? 0.96 : c.b;
    s.alpha = (water ? 0.035 : 0.24 * (1 - 0.7 * st.ctx.env.wet)) / Math.max(1, high * 0.7);
    s.fadeIn = 0.15;
    s.soft = 0.8;
    s.ground = y - 0.05;
    st.emit();
  }

  private damage(e: Entity, m: Mover, dt: number, grown: number): void {
    const health = e.hp / e.maxHp;
    if (health < 0.5) burn(this.st, m.x - Math.cos(m.yaw) * 0.18 * grown, m.y + 0.26 * grown, m.z - Math.sin(m.yaw) * 0.18 * grown, (health < 0.25 ? 0.2 : 0.12) * grown, dt, health < 0.25);
  }

  clear(): void {
    this.movers.clear();
  }
}

/** Smoke, and flames when `fire`, from one spot; `s` = its size in tiles. Call every frame. */
export function burn(st: Stage, x: number, y: number, z: number, s: number, dt: number, fire: boolean): void {
  if (rand() < dt * 9 * st.density) {
    const grey = fire ? between(0.05, 0.12) : between(0.16, 0.3);
    st.smoke(x + spread() * s * 0.4, y + s * 0.5, z + spread() * s * 0.4, spread() * 0.12, between(0.9, 1.6), spread() * 0.12, s * 0.45, s * between(1.7, 3), between(3, 5.5), grey, fire ? 0.6 : 0.42, fire ? 0.4 : 0, 1.15);
  }
  if (fire) st.shimmer?.offer(x, y + s * 0.4, z, s * 1.6, 1);
  if (!fire || rand() >= dt * 34 * st.density) return;
  const p = st.seed(PUFF, x + spread() * s * 0.75, y, z + spread() * s * 0.75, between(0.3, 0.7), s * between(0.3, 0.5), s * between(0.25, 0.7));
  p.vy = between(0.6, 2) * Math.sqrt(s * 2);
  p.lift = 1;
  p.drag = 0.6;
  p.wind = 0.8;
  p.r = p.g = p.b = 0.05;
  p.alpha = 0.8;
  p.heat = between(0.75, 1.05);
  p.fadeIn = 0.15;
  p.spin = spread() * 1.5;
  st.emit();
}
