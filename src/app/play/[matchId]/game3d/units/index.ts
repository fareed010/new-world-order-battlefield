/**
 * Units: every type's model, painted for its nation and animated from the simulation.
 * kit.ts builds geometry, models/ describes the machines, rig.ts moves them, batch.ts and shader.ts draw them.
 */

import { Frustum, Group, MathUtils, Matrix4, Sphere, Vector3 } from 'three';
import type { Entity } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { Frame, ModuleContext, ModuleFactory, Quality, UnitAnchors, UnitPose, UnitVisuals } from '../contract';
import { UnitBatch, type Drawn } from './batch';
import { camoIndex } from './camo';
import type { Lod } from './kit';
import { FALLBACK_MODEL, MODELS } from './models';
import type { UnitModel } from './models/model';
import { noiseTexture } from './noise';
import { UnitRig } from './rig';
import { unitMaterials, type SharedUniforms } from './shader';

/** Smallest radius on screen, in pixels, that gets the close-up and the middle model. */
const LOD_PX: Readonly<Record<Quality, readonly [number, number]>> = { low: [200, 48], medium: [150, 34], high: [110, 26] };
/** How far outside the picture a unit may stand and still throw a shadow into it, in tiles. */
const SHADOW_MARGIN = 2.5;
/** From high above, soldiers and machines are drawn up to this much larger than life, between these camera heights over the ground in tiles. */
const GROW = { foot: 1.5, machine: 1.2, from: 9, to: 24 } as const;
/** Frames a rig outlives the last sight of its unit. */
const FORGET_FRAMES = 30;

/** UnitAnchors plus where a vessel cuts and churns the water (bow, then stern), in model space. */
export interface NavalAnchors extends UnitAnchors {
  readonly wake?: readonly Readonly<Vector3>[];
}

interface Held extends Drawn {
  batch: UnitBatch;
}

export class Units implements UnitVisuals {
  readonly object = new Group();
  readonly ready: Promise<void>;
  private readonly shared: SharedUniforms;
  private readonly batches = new Map<string, UnitBatch>();
  private readonly held = new Map<EntityId, Held>();
  private readonly anchorsOf = new Map<string, NavalAnchors>();
  private readonly sizes = new Map<string, { radius: number; height: number }>();
  private readonly teams = new Map<string, number>();
  private readonly nations = new Map<PlayerId, number>();
  private readonly unknown = new Set<string>();
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly ball = new Sphere();
  private frameNo = 0;
  private disposed = false;

  constructor(private readonly ctx: ModuleContext) {
    this.shared = { noise: noiseTexture(), time: { value: 0 }, coverage: ctx.quality !== 'low' };
    this.ready = this.prepare();
  }

  /** Build the types this match can field, letting the page breathe between them. */
  private async prepare(): Promise<void> {
    const types = new Set<string>();
    for (const p of this.ctx.state.players) for (const id of p.techTree.unitIds) types.add(id);
    for (const id of types) {
      if (this.disposed) return;
      this.batch(id);
      await new Promise((r) => setTimeout(r));
    }
  }

  private model(typeId: string): UnitModel {
    const m = MODELS[typeId];
    if (m) return m;
    if (!this.unknown.has(typeId)) console.error(`[units] no model for "${typeId}": add it to units/models/index.ts`);
    this.unknown.add(typeId);
    return FALLBACK_MODEL;
  }

  private batch(typeId: string): UnitBatch {
    let b = this.batches.get(typeId);
    if (!b) {
      const model = this.model(typeId);
      const [t, u] = [model.turret ?? [0, 0, 0], model.trunnion];
      b = new UnitBatch(
        model,
        unitMaterials(this.shared, { scale: model.scale, turret: new Vector3(...t), trunnion: new Vector3(...u), swayY: model.swayY, look: model.look, bones: model.skeleton?.bones ?? null }),
      );
      this.batches.set(typeId, b);
      this.object.add(b.object);
    }
    return b;
  }

  anchors(typeId: string): NavalAnchors | undefined {
    const model = MODELS[typeId];
    if (!model) return undefined;
    let a = this.anchorsOf.get(typeId);
    if (!a) {
      const at = (p: readonly [number, number, number]) => new Vector3(...p).multiplyScalar(model.scale);
      a = {
        muzzles: model.muzzles.map(at),
        eye: at(model.eye),
        boomLength: model.boom[0],
        boomHeight: model.boom[1],
        hasTurret: model.turret !== null,
        motion: model.motion,
        eyeOn: model.eyeOn ?? (model.turret ? 'turret' : 'hull'),
        turretPivot: at(model.turret ?? [0, model.trunnion[1], 0]),
        ...(model.wake ? { wake: model.wake.map(at) } : {}),
      };
      this.anchorsOf.set(typeId, a);
    }
    return a;
  }

  pose(id: EntityId, out: UnitPose): boolean {
    const h = this.held.get(id);
    if (!h || h.rig.seenFrame !== this.frameNo) return false;
    Object.assign(out, h.rig.pose);
    out.pitch += h.rig.swayPitch;
    out.roll += h.rig.swayRoll;
    return true;
  }

  sizeOf(typeId: string): { readonly radius: number; readonly height: number } | undefined {
    let s = this.sizes.get(typeId);
    const model = MODELS[typeId];
    if (!s && model) this.sizes.set(typeId, (s = { radius: model.radius * model.scale, height: model.eye[1] * model.scale * 1.08 }));
    return s;
  }

  /** Build a type before its first unit appears. */
  warm(typeId: string): void {
    this.batch(typeId);
  }

  /** The animation state of a unit in sight, for the showcase scenes. */
  rig(id: EntityId): UnitRig | undefined {
    return this.held.get(id)?.rig;
  }

  update(frame: Frame): void {
    const { ctx } = this;
    this.frameNo++;
    this.shared.time.value = (frame.nowMs * 0.001) % 1000;
    const { camera } = frame;
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    const eye = camera.position;
    const pxAtOne = (frame.viewH * Math.min(frame.dpr, 1.5) * camera.projectionMatrix.elements[5]) / 2;
    const [near, middle] = LOD_PX[ctx.quality];
    const inside = frame.view.mode === 'first' ? frame.view.followId : null;
    const above = frame.view.mode === 'command' ? MathUtils.smoothstep(eye.y - ctx.terrain.waterLevel, GROW.from, GROW.to) : 0;
    const night = 1 - ctx.env.daylight;

    for (let i = 0; i < frame.units.length; i++) {
      const e = frame.units[i];
      const h = this.hold(e);
      const { rig } = h;
      rig.seenFrame = this.frameNo;
      rig.update(e, frame, ctx);
      const { model } = rig;
      // Through the sight nothing of the own machine is in the picture; the models leave out what is in the way of the plain eye.
      h.inside = e.id === inside;
      if (h.inside && frame.view.sight > 0) continue;
      h.grow = 1 + above * ((model.motion === 'foot' ? GROW.foot : GROW.machine) - 1);
      const r = model.radius * model.scale * h.grow;
      this.ball.center.set(rig.pose.x, rig.pose.y + r * 0.3, rig.pose.z);
      this.ball.radius = r;
      const onScreen = h.inside || this.frustum.intersectsSphere(this.ball);
      if (!onScreen) {
        this.ball.radius = r + SHADOW_MARGIN;
        if (!this.frustum.intersectsSphere(this.ball)) continue;
      }
      h.team = this.team(frame.colorOf(e.ownerId));
      h.nation = this.nation(e.ownerId, frame);
      h.damage = 1 - Math.max(0, e.hp) / Math.max(1, e.maxHp);
      h.load = e.cargoCapacity > 0 ? e.cargo / e.cargoCapacity : 0;
      const blink = frame.reducedMotion ? 0.7 : Math.max(0, Math.sin(frame.nowMs * 0.0042 + rig.seed * 6.3)) ** 6;
      h.light = 0.3 + night * 0.25 + blink * 0.45;
      const px = (r * pxAtOne) / Math.max(0.05, eye.distanceTo(this.ball.center));
      const lod: Lod = px > near ? 0 : px > middle ? 1 : 2;
      h.batch.add(h, lod, onScreen);
    }
    for (const b of this.batches.values()) b.flush();
    if (this.frameNo % FORGET_FRAMES === 0) for (const [id, h] of this.held) if (this.frameNo - h.rig.seenFrame > FORGET_FRAMES) this.held.delete(id);
  }

  private hold(e: Entity): Held {
    let h = this.held.get(e.id);
    // A unit that comes back into sight starts afresh where it is now, not where it was lost.
    if (!h || h.rig.seenFrame < this.frameNo - 1) {
      const batch = this.batch(e.typeId);
      h = { batch, rig: new UnitRig(batch.model, e.id), team: 0, nation: 0, damage: 0, load: 0, light: 0, inside: false, grow: 1 };
      this.held.set(e.id, h);
    }
    return h;
  }

  private team(color: string): number {
    let v = this.teams.get(color);
    if (v === undefined) this.teams.set(color, (v = parseInt(color.slice(1), 16) || 0));
    return v;
  }

  private nation(id: PlayerId, frame: Frame): number {
    let v = this.nations.get(id);
    if (v === undefined) this.nations.set(id, (v = camoIndex(frame.sim.findPlayer(id)?.countryId ?? '')));
    return v;
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.batches.values()) b.dispose();
    this.batches.clear();
    this.held.clear();
    this.shared.noise.dispose();
  }
}

export function create(ctx: ModuleContext): UnitVisuals {
  return new Units(ctx);
}

/** /dev3d showcases: `lineup`, `formation`, `march`, and one per unit type (`scene=heavy_tank`). See scenes.ts. */
export const scenes: Readonly<Record<string, ModuleFactory<'units'>>> = Object.fromEntries(
  ['lineup', 'formation', 'march', ...Object.keys(MODELS)].map((name) => [name, async (ctx: ModuleContext) => (await import('./scenes')).showcase(ctx, name)]),
);
