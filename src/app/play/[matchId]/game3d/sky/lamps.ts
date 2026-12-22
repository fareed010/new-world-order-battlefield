/**
 * Light in the dark: floodlights on buildings, headlights, muzzle and blast light, and flares that hang over a
 * fight. AirPass lights the finished picture with them, so they cost no shader of anyone else's. Only what the
 * player sees carries a lamp, and a lamp lights only ground he sees.
 */

import { Color, Frustum, Matrix4, Sphere, Vector3, Vector4 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { Frame, ModuleContext, Quality, UnitPose } from '../contract';
import { STRIKE_WARNING_S } from '../shotPath';

/** Lamps in one picture. */
export const LAMP_SLOTS = 16;
const SLOTS: Readonly<Record<Quality, number>> = { low: 0, medium: 10, high: LAMP_SLOTS };
/** Of these, so many are kept for flares, blasts and shots. */
const BRIEF = 5;
const FLARES = 2;
/** Seconds a flare burns, and between two of them. */
const FLARE_S = 17;
const FLARE_GAP_S = 9;
const FLARE_HEIGHT = 6.5;
const FLASH_MS = 110;
const BLAST_MS = 900;
const STRIKE_MS = 2600;
/** cos of the edge of a beam, wide enough to drive by. */
const BEAM = Math.cos(0.44);
const ROUND = -2;
/** Seconds after its last move until a parked vehicle has put its headlights out, and how long they take to go. */
const PARKED_S = 4;
const DIM_S = 1.2;
/** Glow of the air in a beam seen from above, where it lies over the ground it lights. */
const AIR_FROM_ABOVE = 0.2;

interface Flare {
  x: number;
  y: number;
  z: number;
  born: number;
}

export class Lamps {
  /** Place and reach; way it shines and cosine of the beam's edge (ROUND: all ways); colour and glow of the air in it. */
  readonly at = Array.from({ length: LAMP_SLOTS }, () => new Vector4());
  readonly way = Array.from({ length: LAMP_SLOTS }, () => new Vector4(0, -1, 0, ROUND));
  readonly glow = Array.from({ length: LAMP_SLOTS }, () => new Vector4());
  readonly count = { value: 0 };
  private readonly slots: number;
  private limit: number;
  private readonly near = new Float32Array(LAMP_SLOTS);
  private readonly flares: Flare[] = [];
  private lastFlare = -FLARE_GAP_S;
  private readonly frustum = new Frustum();
  private readonly projection = new Matrix4();
  private readonly ball = new Sphere();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  /** Where each vehicle stood when it last moved, and when. */
  private readonly moved = new Map<number, { x: number; y: number; at: number }>();
  private readonly tint = new Color();
  private readonly eye = new Vector3();

  constructor(private readonly ctx: ModuleContext) {
    this.limit = this.slots = SLOTS[ctx.quality];
  }

  lighten(level: 0 | 1 | 2): void {
    this.limit = Math.min(this.slots, [LAMP_SLOTS, 10, 6][level]);
  }

  /** `dark` 0..1: how much the lamps are needed. `time` in seconds. */
  update(frame: Frame, dark: number, time: number): void {
    this.count.value = 0;
    if (dark <= 0.01 || this.limit === 0 || frame.view.globeBlend >= 1) {
      this.flares.length = 0;
      this.moved.clear();
      return;
    }
    const { camera, view } = frame;
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const above = view.mode === 'command' || view.mode === 'globe';
    if (above) this.eye.set(view.focusX, this.ctx.terrain.heightAt(view.focusX, view.focusZ), view.focusZ);
    else this.eye.copy(camera.position);

    this.brief(frame, dark, time);
    const brief = this.count.value;
    const room = this.limit - brief;
    for (let i = 0; i < frame.structures.length; i++) this.floodlight(frame.structures[i], dark, brief, brief + Math.ceil(room * 0.45));
    const from = this.count.value;
    for (let i = 0; i < frame.units.length; i++) this.headlight(frame, frame.units[i], dark, from, above ? AIR_FROM_ABOVE : 1, time);
    if (this.moved.size > frame.units.length * 2 + 64) this.moved.clear();
  }

  private floodlight(e: Entity, dark: number, from: number, to: number): void {
    if (!e.complete || e.tileW * e.tileH < 4) return;
    // On the corner of its yard, another one for each building.
    const [sx, sz] = [e.id & 1 ? 1 : -1, e.id & 2 ? 1 : -1];
    const x = e.x / SUBTILES_PER_TILE + e.tileW * (0.5 + 0.5 * sx);
    const z = e.y / SUBTILES_PER_TILE + e.tileH * (0.5 + 0.5 * sz);
    const y = Math.max(this.ctx.terrain.heightAt(x, z), this.ctx.terrain.waterLevel) + 1.15;
    this.put(from, to, x, y, z, 2.6 + Math.max(e.tileW, e.tileH) * 0.6, 0, -1, 0, ROUND, 1.15 * dark, 0.86 * dark, 0.52 * dark, 0.5);
  }

  /** 1 on the move, 0 when it has been parked for a while. */
  private awake(e: Entity, time: number): number {
    const last = this.moved.get(e.id);
    if (!last) this.moved.set(e.id, { x: e.x, y: e.y, at: time });
    else if (last.x !== e.x || last.y !== e.y) [last.x, last.y, last.at] = [e.x, e.y, time];
    else return Math.min(1, Math.max(0, (PARKED_S + DIM_S - (time - last.at)) / DIM_S));
    return 1;
  }

  private headlight(frame: Frame, e: Entity, dark: number, from: number, air: number, time: number): void {
    const { units } = this.ctx.modules;
    const kind = units?.anchors(e.typeId)?.motion;
    if (!kind || kind === 'foot' || kind === 'jet' || kind === 'ship' || e.transportId !== null) return;
    const p = this.pose;
    const size = units!.sizeOf(e.typeId);
    if (!size || !units!.pose(e.id, p)) return;
    const flies = kind === 'helicopter';
    const on = flies || e.id === frame.view.followId ? 1 : this.awake(e, time);
    if (on <= 0) return;
    const [cy, sy] = [Math.cos(p.yaw), Math.sin(p.yaw)];
    const ahead = size.radius * 0.72;
    const down = (flies ? -0.75 : -0.12) + (flies ? 0 : Math.sin(p.pitch));
    const l = Math.hypot(1, down);
    // Its own beam would hang as a white veil right before the eyes of whoever sits behind it.
    const own = frame.view.mode === 'first' && e.id === frame.view.followId;
    const k = on * dark * (flies ? 5 : 3.6);
    this.put(from, this.limit, p.x + cy * ahead, p.y + (flies ? 0 : Math.max(0.12, size.height * 0.42)) + Math.sin(p.pitch) * ahead, p.z + sy * ahead, flies ? 8 : 7, cy / l, down / l, sy / l, BEAM, 1.0 * k, 0.92 * k, 0.74 * k, own ? 0 : air);
  }

  /** Shots, deaths and flares: they come first, and nobody else gets their places. */
  private brief(frame: Frame, dark: number, time: number): void {
    const { fx, nowMs } = frame;
    let fightX = 0;
    let fightZ = 0;
    let fights = false;
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      const age = time - f.born;
      if (age > FLARE_S) {
        this.flares.splice(i, 1);
        continue;
      }
      const burn = Math.min(1, age / 0.7) * Math.min(1, (FLARE_S - age) / 3) * (0.92 + 0.08 * Math.sin(time * 23) * Math.sin(time * 9.1));
      const x = f.x + this.ctx.env.windX * 0.12 * age + Math.sin(time * 0.9) * 0.25;
      const z = f.z + this.ctx.env.windZ * 0.12 * age + Math.cos(time * 0.8) * 0.25;
      const k = 8 * burn * dark;
      this.put(0, BRIEF, x, f.y - age * 0.2, z, 15, 0, -1, 0, ROUND, k, k * 0.8, k * 0.56, 1);
    }
    for (let i = fx.shots.length - 1; i >= 0; i--) {
      const s = fx.shots[i];
      const age = nowMs - s.bornMs;
      if (age < 0 || age > 1500) continue;
      const sight = frame.shotSight(s);
      if (sight & 2) {
        fights = true;
        fightX = s.toX / SUBTILES_PER_TILE;
        fightZ = s.toY / SUBTILES_PER_TILE;
      }
      if (!(sight & 1) || age > FLASH_MS || frame.reducedMotion) continue;
      const x = s.fromX / SUBTILES_PER_TILE;
      const z = s.fromY / SUBTILES_PER_TILE;
      const big = s.warhead === 'small_arms' ? 0.5 : 1.5;
      const k = big * 3 * (1 - age / FLASH_MS) * dark;
      this.put(0, BRIEF, x, this.ctx.terrain.heightAt(x, z) + 0.5, z, 2.5 + big * 2, 0, -1, 0, ROUND, k, k * 0.66, k * 0.3, 0);
    }
    for (const d of fx.deaths) {
      const age = nowMs - d.bornMs;
      if (age < 0 || age > BLAST_MS || frame.reducedMotion) continue;
      const x = d.x / SUBTILES_PER_TILE;
      const z = d.y / SUBTILES_PER_TILE;
      const k = (d.size === 'large' ? 9 : 5) * (1 - age / BLAST_MS) ** 2 * dark;
      this.put(0, BRIEF, x, this.ctx.terrain.heightAt(x, z) + 0.8, z, d.size === 'large' ? 11 : 7, 0, -1, 0, ROUND, k, k * 0.55, k * 0.2, 0);
    }
    for (const s of fx.strikes) {
      const age = nowMs - s.bornMs - STRIKE_WARNING_S * 1000;
      if (age < 0 || age > STRIKE_MS || frame.reducedMotion) continue;
      const k = 14 * (1 - age / STRIKE_MS) ** 1.5 * dark;
      this.put(0, BRIEF, s.x + 0.5, this.ctx.terrain.heightAt(s.x + 0.5, s.y + 0.5) + 1 + s.radiusTiles, s.y + 0.5, 9 + s.radiusTiles * 5, 0, -1, 0, ROUND, k, k * 0.62, k * 0.3, 0.2);
    }
    if (!fights || dark < 0.6 || this.flares.length >= FLARES || time - this.lastFlare < FLARE_GAP_S) return;
    if (this.flares.some((f) => Math.hypot(f.x - fightX, f.z - fightZ) < 9)) return;
    this.lastFlare = time;
    this.flares.push({ x: fightX, y: this.ctx.terrain.heightAt(fightX, fightZ) + FLARE_HEIGHT, z: fightZ, born: time });
  }

  /** Take a place between `from` and `to`; when they are all taken, that of the farthest lamp if this one is nearer. */
  private put(from: number, to: number, x: number, y: number, z: number, reach: number, dx: number, dy: number, dz: number, edge: number, r: number, g: number, b: number, air: number): void {
    this.ball.center.set(x, y, z);
    this.ball.radius = reach;
    if (!this.frustum.intersectsSphere(this.ball)) return;
    const d = this.eye.distanceTo(this.ball.center) - reach;
    let i = this.count.value;
    if (i < Math.min(to, this.limit)) this.count.value++;
    else {
      i = -1;
      let most = d;
      for (let j = from; j < Math.min(to, this.count.value); j++) if (this.near[j] > most) most = this.near[(i = j)];
      if (i < 0) return;
    }
    this.near[i] = d;
    this.at[i].set(x, y, z, reach);
    this.way[i].set(dx, dy, dz, edge);
    this.tint.setRGB(r, g, b);
    this.glow[i].set(this.tint.r, this.tint.g, this.tint.b, air);
  }
}
