/**
 * Structures module: every building at its footprint, built, working, damaged, remembered and collapsing.
 * Reads the frame, keeps a little animation state per building, and fills one instanced batch per type.
 */

import { Color, Frustum, Group, Matrix4, Quaternion, Vector3 } from 'three';
import { BASE_STRUCTURES, type BaseStructureId } from '@/config/structures';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { Frame, GuidedPose, ModuleContext, ModuleExports, StructureVisuals } from '../contract';
import { Batch, type Look } from './batch';
import { Exits, type Gate } from './exits';
import { Kit } from './kit';
import { LIFE_MODELS, Life } from './life';
import type { SharedUniforms } from './material';
import { MODEL_IDS, modelOf } from './models';
import { BAY, CRANE_HEIGHT, rubble, scaffoldBay, siteCrane } from './modelsField';
import { lineup, night, stages } from './scenes';
import { Smoke } from './smoke';
import { SHADE_SIZE, SurfaceTextures, shadeTexture } from './textures';

/** Tiles from the camera within which small fittings are drawn. */
const DETAIL_RANGE = { low: 14, medium: 26, high: 42 } as const;
/** Camera height in tiles above which small fittings cast no shadow. */
const FINE_SHADOW_ALTITUDE = 7;
const SMOKE_RANGE = 130;
/** Extra room around a building for its shadow when culling. */
const SHADOW_REACH = 3;
/** A build line above everything. */
const BUILT = 1000;
const TICKS_PER_SECOND = 20;

/** The doors start to open this long before a unit is finished. */
const DOORS_AHEAD_S = 1.2;

const COLLAPSE_S = 2.6;
const DISMANTLE_S = 1.1;
const RUBBLE_S = 26;
const RUBBLE_SINK_S = 5;
/** How long after a building vanishes its destruction may still be reported. */
const DEATH_WAIT_MS = 400;

const SMOKE_AT = 0.38;
const FIRE_AT = 0.58;

interface Building extends Gate {
  readonly id: EntityId;
  type: BaseStructureId;
  w: number;
  d: number;
  x: number;
  z: number;
  y: number;
  look: Look;
  /** Machinery speed now, eased to a stop when the power fails. */
  rate: number;
  idle: number;
  drawn: number;
  seenS: number;
  /** Drawn from live data (not from fog memory) in the last frame. */
  live: boolean;
  complete: boolean;
}

interface Ruin {
  building: Building;
  bornMs: number;
  destroyed: boolean;
}

const seedOf = (id: number) => {
  const v = Math.sin(id * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
const ease = (now: number, goal: number, k: number) => now + (goal - now) * k;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class Structures implements StructureVisuals {
  readonly object = new Group();
  readonly ready: Promise<void>;
  private readonly batches = {} as Record<BaseStructureId, Batch>;
  private readonly scaffold: Batch;
  private readonly crane: Batch;
  private readonly rubble: Batch;
  private readonly textures: SurfaceTextures;
  private readonly shared: SharedUniforms;
  private readonly smoke: Smoke;
  private readonly life: Life;
  private readonly exits: Exits;
  private readonly all: Batch[] = [];

  private readonly buildings = new Map<EntityId, Building>();
  private readonly ruins: Ruin[] = [];
  private readonly colors = new Map<string, Color>();
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly matrix = new Matrix4();
  private readonly local = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly tilt = new Quaternion();
  private readonly at = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly size = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly side = new Vector3();
  private readonly spare: Look = { r: 1, g: 1, b: 1, line: BUILT, damage: 0, light: 0, dim: 0, yaw: 0, pitch: 0, recoil: 0, door: 0, clock: 0, wind: 0, seed: 0 };
  private frame: Frame | null = null;
  private frameNo = 0;
  private seconds = 0;

  constructor(private readonly ctx: ModuleContext) {
    this.textures = new SurfaceTextures(ctx.quality === 'low' ? 2 : 8);
    this.shared = {
      uColor: { value: this.textures.color },
      uSurface: { value: this.textures.surface },
      uShade: { value: null },
      uNight: { value: 0 },
      uTime: { value: 0 },
    };
    const props = [
      { w: 1, d: 1, build: scaffoldBay },
      { w: 1, d: 1, build: siteCrane },
      { w: 1, d: 1, build: rubble },
      ...LIFE_MODELS,
    ];
    const specs = [...MODEL_IDS.map(modelOf), ...props];
    const kits = specs.map((s) => {
      const k = new Kit();
      s.build(k);
      return k;
    });
    const flat = new Float32Array(SHADE_SIZE * SHADE_SIZE);
    this.shared.uShade.value = shadeTexture(kits.map((k, i) => (i < MODEL_IDS.length ? k.heightMap(specs[i].w, specs[i].d, SHADE_SIZE) : flat)));
    const batches = specs.map((s, i) => new Batch(s, kits[i], i, this.shared, this.object));
    MODEL_IDS.forEach((id, i) => (this.batches[id] = batches[i]));
    [this.scaffold, this.crane, this.rubble] = batches.slice(MODEL_IDS.length);
    this.life = new Life(ctx, batches.slice(-LIFE_MODELS.length));
    this.exits = new Exits(ctx);
    this.all.push(...batches);
    this.smoke = new Smoke(ctx.quality);
    this.object.add(this.smoke.mesh);
    this.ready = this.textures.ready;
  }

  /** Triangles per type, for the budget. */
  get triangles(): Record<string, { core: number; detail: number }> {
    return Object.fromEntries(MODEL_IDS.map((id) => [id, this.batches[id].triangles]));
  }

  // -------------------------------------------------------------------------
  // Contract queries
  // -------------------------------------------------------------------------

  heightOf(typeId: string): number {
    return modelOf(this.typeOf(typeId)).roof;
  }

  muzzle(id: EntityId, out: Vector3): boolean {
    const b = this.buildings.get(id);
    if (!b || !b.live || !b.complete || b.drawn !== this.frameNo) return false;
    const batch = this.batches[b.type];
    const e = this.frame?.sim.getEntity(id);
    if (!e || !batch.muzzles.length) return false;
    // Tubes take turns.
    const m = batch.muzzles[Math.max(0, e.lastFireTick) % batch.muzzles.length];
    const p = batch.parts[batch.gunPart].pivot;
    const { yaw, pitch, recoil } = b.look;
    const [dx, dy] = [m.x - p.x - recoil, m.y - p.y];
    const x = p.x + dx * Math.cos(pitch) - dy * Math.sin(pitch);
    const y = p.y + dx * Math.sin(pitch) + dy * Math.cos(pitch);
    out.set(b.x + x * Math.cos(yaw) - m.z * Math.sin(yaw), b.y + y, b.z + x * Math.sin(yaw) + m.z * Math.cos(yaw));
    return true;
  }

  /** A unit on its way out of the building that made it. */
  guide(id: EntityId, out: GuidedPose): boolean {
    return this.exits.pose(id, out);
  }

  lighten(level: 0 | 1 | 2): void {
    this.life.crowded = level < 2;
  }

  private typeOf(typeId: string): BaseStructureId {
    return Object.hasOwn(BASE_STRUCTURES, typeId) ? (typeId as BaseStructureId) : 'barracks';
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  update(frame: Frame): void {
    this.frame = frame;
    this.frameNo++;
    this.seconds += frame.dt;
    const { env } = this.ctx;
    this.shared.uNight.value = clamp01(1 - env.daylight);
    this.shared.uTime.value = frame.reducedMotion ? 0 : this.seconds;
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(frame.camera.projectionMatrix, frame.camera.matrixWorldInverse));
    for (const b of this.all) b.begin();
    this.smoke.begin();
    this.life.begin();
    this.exits.update(frame, this.buildings);

    for (const e of frame.structures) this.live(e, frame);
    for (const e of frame.remembered) this.remembered(e, frame);
    for (const b of this.buildings.values()) if (b.drawn !== this.frameNo) this.gone(b, frame);
    this.drawRuins(frame);

    const fineShadows = frame.quality === 'high' && frame.view.altitude < FINE_SHADOW_ALTITUDE;
    for (const b of this.all) b.end(fineShadows);
    this.smoke.end(env, frame.camera);
  }

  private track(e: Readonly<Entity>, frame: Frame): Building {
    let b = this.buildings.get(e.id);
    if (!b) {
      const seed = seedOf(e.id);
      b = {
        id: e.id,
        type: this.typeOf(e.typeId),
        w: e.tileW,
        d: e.tileH,
        x: e.x / SUBTILES_PER_TILE + e.tileW / 2,
        z: e.y / SUBTILES_PER_TILE + e.tileH / 2,
        y: 0,
        look: { ...this.spare, seed, clock: seed * 40, wind: seed * 9, yaw: 0.9 + (seed - 0.5) * 1.6 },
        rate: 1,
        idle: 0,
        drawn: 0,
        seenS: 0,
        live: false,
        complete: e.complete,
      };
      b.y = this.groundFor(b);
      this.buildings.set(e.id, b);
      this.clearRuins(b);
    }
    // The terrain may finish loading after the building appears.
    if (((this.frameNo + e.id) & 15) === 0) b.y = this.groundFor(b);
    b.drawn = this.frameNo;
    b.complete = e.complete;
    const c = this.colorOf(e.ownerId, frame);
    b.look.r = c.r;
    b.look.g = c.g;
    b.look.b = c.b;
    return b;
  }

  private colorOf(owner: PlayerId, frame: Frame): Color {
    const hex = frame.colorOf(owner);
    let c = this.colors.get(hex);
    if (!c) {
      // Paint in daylight is duller than a colour on a screen.
      c = new Color(hex);
      const grey = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      c.lerp(new Color(grey, grey, grey), 0.28).multiplyScalar(0.7);
      this.colors.set(hex, c);
    }
    return c;
  }

  /** Foundations stand on the highest ground under them; the footing hides the rest. */
  private groundFor(b: Building): number {
    const { terrain } = this.ctx;
    if (b.type === 'naval_yard') return terrain.waterLevel;
    let y = -Infinity;
    const [nx, nz] = [b.w * 2, b.d * 2];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) y = Math.max(y, terrain.heightAt(b.x + (i / nx - 0.5) * (b.w - 0.4), b.z + (j / nz - 0.5) * (b.d - 0.4)));
    return y + 0.01;
  }

  private live(e: Entity, frame: Frame): void {
    const b = this.track(e, frame);
    const { look } = b;
    const { dt } = frame;
    const batch = this.batches[b.type];
    b.live = true;
    b.seenS += dt;
    // What an enemy's building is doing inside stays unknown, as in the 2D view.
    const relation = frame.relationOf(e.ownerId);
    const ours = relation === 'self' || relation === 'ally';
    const owner = ours ? frame.sim.findPlayer(e.ownerId) : undefined;
    // Overloaded power plants still run flat out; everything they feed goes dark.
    const powered = b.type === 'power_plant' || !owner?.lowPower;
    look.damage = 1 - clamp01(e.hp / Math.max(1, e.maxHp));
    look.dim = 0;
    look.light = ease(look.light, e.complete && powered ? 1 : 0, 1 - Math.exp(-dt * 5));
    b.rate = ease(b.rate, e.complete && powered ? 1 : 0, 1 - Math.exp(-dt * 1.2));
    look.clock += dt * b.rate;
    if (!frame.reducedMotion) look.wind += dt;
    const working = e.complete && ours && powered && e.productionActive;
    const silo = b.type === 'superweapon_site';
    const open = e.complete && (silo ? ours && owner?.superweaponReady === true : this.exits.busy(b) || (working && this.almostDone(e, frame)));
    const rate = silo ? 0.7 : open ? 1.5 : 0.6;
    look.door += Math.max(-dt * rate, Math.min(dt * rate, (open ? 1 : 0) - look.door));
    if (batch.gunPart) this.aim(b, e, frame);
    else look.recoil = ease(look.recoil, working ? 1 : 0, 1 - Math.exp(-dt * 3));

    const progress = e.complete || e.buildTimeTicks <= 0 ? 1 : e.constructionProgress / e.buildTimeTicks;
    look.line = e.complete ? BUILT : 0.03 + progress * batch.height;
    if (!this.draw(b, frame)) return;
    this.life.earthworks(b, frame);
    if (!e.complete) {
      this.site(b, progress);
      this.life.site(b, frame, this.seconds);
    } else this.life.update(b, e, frame, working);
    this.fumes(b, e, frame);
  }

  /** The next unit is about to leave the works. */
  private almostDone(e: Entity, frame: Frame): boolean {
    const next = e.productionQueue[0];
    const total = next ? frame.sim.findPlayer(e.ownerId)?.techTree.units[next]?.buildTimeTicks : undefined;
    return total !== undefined && total - e.productionProgress < TICKS_PER_SECOND * DOORS_AHEAD_S;
  }

  private remembered(e: Readonly<Entity>, frame: Frame): void {
    const b = this.track(e, frame);
    const { look } = b;
    b.live = false;
    b.seenS = 0;
    look.damage = 1 - clamp01(e.hp / Math.max(1, e.maxHp));
    look.dim = 1;
    look.light = 0;
    look.recoil = 0;
    look.line = e.complete || e.buildTimeTicks <= 0 ? BUILT : 0.03 + (e.constructionProgress / e.buildTimeTicks) * this.batches[b.type].height;
    if (this.draw(b, frame)) this.life.earthworks(b, frame);
  }

  /** Put a building in its batch; false when it is out of view. */
  private draw(b: Building, frame: Frame): boolean {
    const batch = this.batches[b.type];
    const reach = Math.hypot(b.w, b.d) / 2 + batch.height;
    this.at.set(b.x, b.y, b.z);
    if (!this.inView(this.at, reach + SHADOW_REACH)) return false;
    const near = frame.camera.position.distanceTo(this.at) < DETAIL_RANGE[frame.quality];
    batch.add(this.matrix.makeTranslation(b.x, b.y, b.z), b.look, near);
    return true;
  }

  private inView(p: Vector3, radius: number): boolean {
    for (const plane of this.frustum.planes) if (plane.distanceToPoint(p) < -radius) return false;
    return true;
  }

  // -------------------------------------------------------------------------
  // Defences
  // -------------------------------------------------------------------------

  private aim(b: Building, e: Entity, frame: Frame): void {
    const { look } = b;
    const { sim, state, dt } = frame;
    const missile = b.type === 'missile_emplacement';
    const sinceShot = e.lastFireTick < 0 ? 1e6 : (state.tick - e.lastFireTick + frame.alpha) / TICKS_PER_SECOND;
    const targetId = e.targetId ?? (sinceShot < 2 ? e.lastFireTargetId : null);
    const target = targetId === null ? undefined : sim.getEntity(targetId);
    let yaw = look.yaw;
    let pitch = missile ? 0.42 : 0.04;
    if (e.complete && target && target.hp > 0 && frame.sees(target)) {
      const half = target.kind === 'structure' ? 0.5 : 0;
      const dx = target.x / SUBTILES_PER_TILE + target.tileW * half - b.x;
      const dz = target.y / SUBTILES_PER_TILE + target.tileH * half - b.z;
      const flat = Math.hypot(dx, dz);
      const ground = this.ctx.terrain.heightAt(b.x + dx, b.z + dz);
      const lift = ground + (target.layer === 'air' ? 1.6 : 0.2) - (b.y + 0.35);
      yaw = Math.atan2(dz, dx);
      pitch = Math.max(-0.18, Math.min(1.2, Math.atan2(lift, flat))) + (missile ? 0.2 : 0);
      b.idle = 0;
    } else if (e.complete && !frame.reducedMotion) {
      // Nobody about: sweep the arc in front, slowly.
      b.idle += dt;
      if (b.idle > 4) yaw += Math.sin(b.idle * 0.35 + look.seed * 6) * dt * 0.35;
    }
    const k = 1 - Math.exp(-dt * 9);
    look.yaw = wrap(look.yaw + wrap(yaw - look.yaw) * k);
    look.pitch = ease(look.pitch, pitch, k);
    look.recoil = missile ? 0.05 * Math.exp(-sinceShot * 7) : sinceShot < 0.45 ? 0.018 * (0.5 + 0.5 * Math.sin(sinceShot * 75)) : 0;
  }

  // -------------------------------------------------------------------------
  // Building sites, smoke
  // -------------------------------------------------------------------------

  private site(b: Building, progress: number): void {
    if (b.w * b.d < 2) return;
    const look = this.spare;
    look.r = b.look.r;
    look.g = b.look.g;
    look.b = b.look.b;
    look.seed = b.look.seed;
    look.damage = look.dim = look.light = 0;
    look.clock = this.seconds + b.look.seed * 30;
    // Scaffolding climbs just ahead of the work and comes down at the end.
    const strike = clamp01((1 - progress) / 0.08);
    const roof = Math.min(this.heightOf(b.type) + 0.15, 1.5);
    const top = Math.min(b.look.line + 0.24, roof) * strike;
    look.line = BUILT;
    for (let level = 0; level * BAY.height < top; level++) {
      for (let s = 0; s < 4; s++) {
        const length = s % 2 === 0 ? b.w : b.d;
        const out = (s % 2 === 0 ? b.d : b.w) / 2 - 0.07;
        const n = Math.round(length / BAY.width);
        for (let i = 0; i < n; i++) {
          this.turn.setFromAxisAngle(this.up, (-s * Math.PI) / 2);
          this.at.set((i + 0.5 - n / 2) * BAY.width, level * BAY.height, out).applyQuaternion(this.turn);
          this.at.x += b.x;
          this.at.y += b.y + 0.045;
          this.at.z += b.z;
          this.scaffold.add(this.matrix.compose(this.at, this.turn, this.one), look, false);
        }
      }
    }
    if (b.w * b.d < 4) return;
    look.line = CRANE_HEIGHT * 1.2 * Math.min(1, progress / 0.06, strike);
    this.crane.add(this.matrix.makeTranslation(b.x - b.w / 2 + 0.2, b.y, b.z - b.d / 2 + 0.2), look, false);
  }

  private fumes(b: Building, e: Entity, frame: Frame): void {
    if (this.at.set(b.x, b.y, b.z).distanceTo(frame.camera.position) > SMOKE_RANGE) return;
    const batch = this.batches[b.type];
    const { look } = b;
    const { windX, windZ } = this.ctx.env;
    const time = frame.reducedMotion ? look.seed * 10 : this.seconds;
    if (e.complete && b.rate > 0.05) {
      for (let i = 0; i < batch.chimneys.length; i++) {
        const c = batch.chimneys[i];
        this.smoke.column(b.x + c.at.x, b.y + c.at.y, b.z + c.at.z, c.size, time, (c.steam ? 0.34 : 0.4) * b.rate, c.steam ? 0.92 : 0.5, 0.34, c.steam ? 3.6 : 4.4, windX * 0.5, windZ * 0.5, look.seed + i * 0.37);
      }
    }
    if (!e.complete || look.damage < SMOKE_AT) return;
    const hurt = (look.damage - SMOKE_AT) / (1 - SMOKE_AT);
    for (let i = 0; i < batch.fires.length; i++) {
      if (i > 0 && look.damage < SMOKE_AT + i * 0.14) break;
      const f = batch.fires[i];
      const [x, y, z] = [b.x + f.at.x, b.y + f.at.y, b.z + f.at.z];
      this.smoke.column(x, y, z, f.size * (0.6 + hurt * 0.5), time, 0.6 + hurt * 0.4, 0.09, 0.5, 4.5, windX * 0.7, windZ * 0.7, look.seed + i * 0.21);
      if (look.damage > FIRE_AT + i * 0.1) this.smoke.flames(x, y - 0.03, z, f.size * (0.5 + hurt * 0.5), time, 1, look.seed + i * 0.43);
    }
  }

  // -------------------------------------------------------------------------
  // Collapse and rubble
  // -------------------------------------------------------------------------

  /** A building the frame no longer lists: dead, sold, or lost from sight. */
  private gone(b: Building, frame: Frame): void {
    this.buildings.delete(b.id);
    this.life.forget(b.id);
    const e = frame.sim.getEntity(b.id);
    const dead = !e || e.hp <= 0;
    // Only what was in plain sight and is still in sight may be seen falling.
    if (dead && b.live && frame.seesPoint(b.x, b.z)) this.ruins.push({ building: b, bornMs: frame.nowMs, destroyed: false });
  }

  private wasDestroyed(r: Ruin, frame: Frame): boolean {
    const b = r.building;
    for (const d of frame.fx.deaths) {
      if (d.size !== 'large' || d.bornMs < r.bornMs - DEATH_WAIT_MS) continue;
      if (Math.abs(d.x / SUBTILES_PER_TILE - b.x) <= b.w / 2 && Math.abs(d.y / SUBTILES_PER_TILE - b.z) <= b.d / 2) return true;
    }
    return false;
  }

  /** New work clears the site. */
  private clearRuins(b: Building): void {
    for (let i = this.ruins.length - 1; i >= 0; i--) {
      const r = this.ruins[i].building;
      if (Math.abs(r.x - b.x) < (r.w + b.w) / 2 && Math.abs(r.z - b.z) < (r.d + b.d) / 2) this.ruins.splice(i, 1);
    }
  }

  private drawRuins(frame: Frame): void {
    for (let i = this.ruins.length - 1; i >= 0; i--) {
      const r = this.ruins[i];
      const age = (frame.nowMs - r.bornMs) / 1000;
      if (!r.destroyed && age * 1000 <= DEATH_WAIT_MS) r.destroyed = this.wasDestroyed(r, frame);
      if (age > (r.destroyed ? COLLAPSE_S + RUBBLE_S + RUBBLE_SINK_S : DISMANTLE_S)) {
        this.ruins.splice(i, 1);
        continue;
      }
      if (!frame.seesPoint(r.building.x, r.building.z)) continue;
      if (r.destroyed) this.collapse(r.building, age, frame);
      else this.dismantle(r.building, age);
    }
  }

  /** Sold: it comes down the way it went up. */
  private dismantle(b: Building, age: number): void {
    const batch = this.batches[b.type];
    b.look.line = batch.height * (1 - age / DISMANTLE_S);
    b.look.light = 0;
    batch.add(this.matrix.makeTranslation(b.x, b.y, b.z), b.look, false);
  }

  private collapse(b: Building, age: number, frame: Frame): void {
    const batch = this.batches[b.type];
    const { look } = b;
    const t = clamp01(age / COLLAPSE_S);
    const { windX, windZ } = this.ctx.env;
    if (t < 1) {
      // Buckles, then drops: the walls crumble from the top as the whole mass goes down.
      const fall = t < 0.12 ? 0 : ((t - 0.12) / 0.88) ** 2;
      look.damage = Math.max(look.damage, 0.75 + 0.2 * t);
      look.light = 0;
      look.line = batch.height * (1 - fall * 0.55);
      const shake = frame.reducedMotion ? 0 : (1 - t) * 0.018;
      this.side.set(Math.cos(look.seed * 6.28), 0, Math.sin(look.seed * 6.28));
      this.tilt.setFromAxisAngle(this.side, fall * 0.2);
      this.at.set(b.x + Math.sin(age * 61) * shake, b.y - fall * batch.height * 0.62, b.z + Math.cos(age * 53) * shake);
      batch.add(this.matrix.compose(this.at, this.tilt, this.one), look, true);
    }
    // The heap grows under the falling walls, lies there, and is finally swallowed by the ground.
    const sink = clamp01((age - COLLAPSE_S - RUBBLE_S) / RUBBLE_SINK_S);
    const heap = clamp01((t - 0.3) / 0.6) * (1 - sink);
    const s = this.spare;
    s.r = look.r;
    s.g = look.g;
    s.b = look.b;
    s.line = BUILT;
    s.damage = 0.5;
    s.dim = s.light = 0;
    if (heap > 0.01) {
      for (let i = 0; i < b.w; i++) {
        for (let j = 0; j < b.d; j++) {
          const [x, z] = [b.x + i + 0.5 - b.w / 2, b.z + j + 0.5 - b.d / 2];
          const seed = seedOf(b.id * 7 + i * 3 + j);
          s.seed = seed;
          const middle = 1 - Math.hypot(x - b.x, z - b.z) / (Math.hypot(b.w, b.d) / 2);
          this.turn.setFromAxisAngle(this.up, Math.floor(seed * 4) * (Math.PI / 2));
          this.at.set(x, Math.max(this.ctx.terrain.heightAt(x, z), b.type === 'naval_yard' ? this.ctx.terrain.waterLevel - 0.1 : -Infinity), z);
          this.size.set(1, heap * (0.7 + middle * 1.1), 1);
          this.rubble.add(this.matrix.compose(this.at, this.turn, this.size), s, false);
        }
      }
    }
    const time = frame.reducedMotion ? look.seed * 10 : this.seconds;
    const width = Math.min(b.w, b.d);
    // Dust rolls out while it falls; the ruin smoulders afterwards.
    const dust = age < COLLAPSE_S + 2 ? Math.min(1, age * 2) * clamp01((COLLAPSE_S + 2 - age) / 2) : 0;
    if (dust > 0) for (let i = 0; i < 3; i++) this.smoke.column(b.x + Math.cos(i * 2.1 + look.seed) * width * 0.3, b.y, b.z + Math.sin(i * 2.1 + look.seed) * width * 0.3, 0.5 * width, time, dust * 0.6, 0.42, 0.35, 2.4, windX, windZ, i * 0.31);
    const smoulder = clamp01(1 - age / (RUBBLE_S * 0.8));
    if (smoulder > 0) {
      this.smoke.column(b.x, b.y + 0.1, b.z, 0.2 * width, time, smoulder * 0.7, 0.12, 0.45, 4.5, windX * 0.7, windZ * 0.7, look.seed);
      if (smoulder > 0.45) this.smoke.flames(b.x + 0.15, b.y + 0.12, b.z - 0.1, 0.14 * width, time, (smoulder - 0.45) * 1.8, look.seed);
    }
  }

  dispose(): void {
    this.frame = null;
    this.buildings.clear();
    this.ruins.length = 0;
    for (const b of this.all) b.dispose();
    this.smoke.dispose();
    this.textures.dispose();
    this.shared.uShade.value?.dispose();
  }
}

export function create(ctx: ModuleContext): StructureVisuals {
  return new Structures(ctx);
}

export const scenes: ModuleExports<'structures'>['scenes'] = {
  lineup: (ctx) => lineup(ctx, new Structures(ctx)),
  stages: (ctx) => stages(ctx, new Structures(ctx)),
  night: (ctx) => night(ctx, new Structures(ctx)),
};
