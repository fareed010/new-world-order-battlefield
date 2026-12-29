/**
 * Units: every type's model, painted for its nation and animated from the simulation.
 * kit.ts builds geometry, models/ describes the machines, rig.ts moves them, batch.ts and shader.ts draw them.
 */

import { Frustum, Group, MathUtils, Matrix4, Sphere, Vector3 } from 'three';
import { farthestReach, mayHit } from '@/config/reach';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { TICK_RATE_HZ, type EntityId, type PlayerId } from '@/shared/types';
import type { Aftermath, DeathFx, Frame, GuidedPose, ModuleContext, ModuleFactory, OwnedUnit, Quality, UnitAnchors, UnitPose, UnitVisuals } from '../contract';
import { breathe, inSlices, offThread } from '../offthread';
import { drawnScale } from '../drawnScale';
import { lookTurn, pointOnUnit } from '../unitPoint';
import { armyOf, type Army } from './armies';
import { UnitBatch, type Drawn } from './batch';
import { camoIndex } from './camo';
import { Debris, type Source } from './debris';
import { Flares } from './flares';
import { LAYERS, STATION } from './flight';
import { Formation, March } from './formation';
import { Insides } from './insides';
import { Landing } from './landing';
import { readInstruments } from './instruments';
import type { Lod } from './kit';
import { forge, geometryOf, type Shape } from './forge';
import { MODELS, modelFor, modelOf, shapeOf, type ShapeId } from './models';
import type { UnitModel } from './models/model';
import { noiseTexture } from './noise';
import { HEADING_YAW, UnitRig } from './rig';
import { MOST, Room, fleetRoom, type Body } from './room';
import { unitMaterials, type SharedUniforms } from './shader';
import { WayClear } from './wayClear';
import { Wrecks, type Cause } from './wrecks';

/** Workers that build the models. */
const SMITHS = 4;
/** Smallest radius on screen, in pixels, that gets the close-up and the middle model. */
const LOD_PX: Readonly<Record<Quality, readonly [number, number]>> = { low: [200, 48], medium: [150, 34], high: [110, 26] };
/** How far outside the picture a unit may stand and still throw a shadow into it, in tiles. */
const SHADOW_MARGIN = 2.5;
/** Seconds in which units go over to life size when the player gets on one, and back. */
const GROW_S = 0.7;
/** Frames a rig outlives the last sight of its unit. */
const FORGET_FRAMES = 30;
/** Share of its health a unit must lose at once for pieces to come off, and how far from a death its unit may stand, in tiles. */
const CHIPPED = 0.035;
const DEATH_REACH = 0.8;
/** A shot this long before a death may have been its cause, in milliseconds. */
const KILLING_MS = 700;
/** Soot hides detail, and a tank in two pieces is drawn twice: wrecks turn to coarser models this much sooner. */
const WRECK_CARE = 0.55;
/** How fast aircraft on one station part. */
const ROOM_RATE = 2.2;
/** A gun follows the nearest enemy from this far beyond its range, in tiles, and looks round for one this often, in seconds. */
const WATCH = 2;
const LOOK_ROUND_S = 0.25;
/** Aircraft whose rotors or wings would meet fly at different heights: how near that is, as a share of both radii. */
const CROSSING = 1.02;
/** An aircraft that is shot at throws flares, at most this often, in seconds; every second jet also as it breaks off a run. */
const FLARE_REST_S = 5;
/** How fast a helicopter's station moves over to where it lands, and back, in tiles per second; and how long after a shot it stays up. */
const APPROACH = 0.9;
const GUNS_COLD_S = 6;
/**
 * A pilot looks out into open sky: friends keep out of a circle this wide that lies this far before the nose, so that a
 * squadron falls in behind and beside. How far they may leave their stations for that, how fast, and how fast they come back, in tiles (per second).
 */
const PILOT = { room: 1.7, ahead: 1.1, most: 3.2, rate: 2.6, back: 1.2 } as const;
/** Friends this near to a rider, in tiles, may go farther from their places to clear his view. */
const ESCORTS = 1.6;
/** Nothing is drawn nearer to a rider's eye than this, in tiles; one that was left out returns only when it is a little farther off. */
export const NEAR_SPACE = { ground: 0.1, air: 0.28, again: 1.3 } as const;
/** How strongly outlines show whose a unit is: from high above, and at eye level. Rings, bars and the marking panels say it too; more than this dyes the camouflage. */
const EDGE = { above: 0.24, eye: 0.22 } as const;

/** Seen from above, paint gives off this much light of its own, so that camouflage does not do its work on the player; on pale sand and snow none, where dark stands out. */
const LIFT = { day: 0.3, night: 0.16 } as const;

/** UnitAnchors plus where a vessel cuts and churns the water (bow, then stern), in model space. */
export interface NavalAnchors extends UnitAnchors {
  readonly wake?: readonly Readonly<Vector3>[];
}

/** A ship or launcher the side only knows the last place of (World Crisis) is drawn see-through: this share of it when it was just seen, and before it is forgotten. */
const LAST_SEEN = { fresh: 0.8, old: 0.5, ticks: 1800 } as const;

/** What a player's country paints and builds its machines like. */
interface Nation {
  camo: number;
  army: Army;
}

interface Held extends Drawn {
  id: EntityId;
  ownerId: PlayerId;
  typeId: string;
  batch: UnitBatch;
  /** Where the simulation last had it, in tiles, and its health. */
  x: number;
  z: number;
  hp: number;
  /** When it last threw flares, in seconds. */
  flared: number;
  /** When it next looks round for an enemy, in seconds. */
  looks: number;
  /** Left out of the picture, because it fills the rider's near space. */
  tooNear: boolean;
  /** Helicopters only. */
  landing: Landing | null;
  /** Whoever goes on foot, wheels or tracks. */
  march: March | null;
}

/** Height of a model's roof, in tiles. */
const heightOf = (model: UnitModel): number => model.eye[1] * model.scale * 1.08;

/** It is exactly where somebody takes it. */
const steered = (e: Entity, frame: Frame): boolean => e.transportId !== null || e.id === frame.drive?.unitId || !!e.drive;

/** Only asked whether there is one. */
const exit: GuidedPose = { x: 0, y: null, z: 0, yaw: 0 };

export class Units implements UnitVisuals {
  readonly object = new Group();
  readonly ready: Promise<void>;
  private readonly shared: SharedUniforms;
  private readonly batches = new Map<ShapeId, UnitBatch>();
  private readonly held = new Map<EntityId, Held>();
  /** Those last seen somewhere, by the same ids; never among the held, which stand for units in sight. */
  private readonly lastSeen = new Map<EntityId, Held>();
  private readonly anchorsOf = new Map<UnitModel, NavalAnchors>();
  private readonly sizes = new Map<UnitModel, { radius: number; height: number }>();
  private readonly teams = new Map<string, number>();
  private readonly nations = new Map<PlayerId, Nation>();
  /** Who knows the players, from the first frame on. */
  private sim: Frame['sim'] | null = null;
  private readonly unknown = new Set<string>();
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly ball = new Sphere();
  private readonly debris: Debris;
  private readonly wrecks: Wrecks;
  private readonly insides = new Insides();
  private readonly flares = new Flares();
  private readonly room: Room;
  private readonly formation = new Formation();
  /** What stands for each of frame.units, in the same order. */
  private readonly rows: Held[] = [];
  /** Shots that have already drawn flares or been let past. */
  private readonly dodged = new WeakSet<object>();
  /** Deaths seen, and those shown here. */
  private readonly mourned = new WeakSet<object>();
  private readonly shown = new WeakSet<object>();
  /** Pixels a tile covers at one tile's distance, this frame. */
  private pxAtOne = 0;
  /** The unit somebody looks out of, and where his eye is. */
  private rider: Held | null = null;
  private readonly riderEye = new Vector3();
  private readonly way = new WayClear();
  private dt = 0;
  private frameNo = 0;
  /** Times life size this frame, and how far the player is from the ground's own view of things: 0 on a unit, 1 above them all. */
  private readonly grown = { foot: 1, machine: 1, aloft: 1 };
  private disposed = false;

  constructor(
    private readonly ctx: ModuleContext,
    noise = noiseTexture(),
  ) {
    this.shared = { noise, time: { value: 0 }, edge: { value: new Vector3() } };
    this.room = new Room(ctx.terrain);
    this.debris = new Debris(ctx, this.shared);
    this.object.add(this.debris.object, this.flares.object);
    this.wrecks = new Wrecks(ctx, (d, count, force) => this.debris.throw(this.source(d), count, force));
    this.ready = this.prepare();
  }

  /** Build what this match can field: in workers, then put together with pauses between them. */
  private async prepare(): Promise<void> {
    const shapes = new Set<ShapeId>();
    for (const p of this.ctx.state.players) for (const id of p.techTree.unitIds) shapes.add(shapeOf(id, armyOf(p.countryId)));
    const shares: ShapeId[][] = Array.from({ length: SMITHS }, () => []);
    [...shapes].forEach((shape, i) => shares[i % SMITHS].push(shape));
    const forged = await Promise.all(shares.filter((ids) => ids.length > 0).map((ids) => offThread(() => new Worker(new URL('./forge.worker.ts', import.meta.url), { type: 'module' }), ids, forge)));
    await inSlices(
      forged.flatMap((f) => Object.entries(f)),
      ([id, shapes]) => {
        if (!this.disposed) this.shape(id as ShapeId, shapes);
      },
    );
  }

  private batch(typeId: string, army: Army): UnitBatch {
    if (!MODELS[typeId] && !this.unknown.has(typeId)) {
      console.error(`[units] no model for "${typeId}": add it to units/models/index.ts`);
      this.unknown.add(typeId);
    }
    return this.shape(shapeOf(typeId, army));
  }

  private shape(name: ShapeId, shapes?: readonly Shape[]): UnitBatch {
    let b = this.batches.get(name);
    if (!b) {
      const model = modelOf(name);
      const [t, u] = [model.turret ?? [0, 0, 0], model.trunnion];
      b = new UnitBatch(
        model,
        unitMaterials(this.shared, { scale: model.scale, turret: new Vector3(...t), trunnion: new Vector3(...u), swayY: model.swayY, look: model.look, bones: model.skeleton?.bones ?? null, foot: model.motion === 'foot' }),
        shapes?.map(geometryOf),
      );
      this.batches.set(name, b);
      this.object.add(b.object);
    }
    return b;
  }

  /** The one answer to what machine a unit is: everything asked about its model goes through here. */
  private machine({ typeId, ownerId }: OwnedUnit): UnitModel | undefined {
    return modelFor(typeId, this.nation(ownerId).army);
  }

  anchors(unit: OwnedUnit): NavalAnchors | undefined {
    const model = this.machine(unit);
    if (!model) return undefined;
    let a = this.anchorsOf.get(model);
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
      this.anchorsOf.set(model, a);
    }
    return a;
  }

  pose(id: EntityId, out: UnitPose): boolean {
    const h = this.held.get(id);
    if (!h || h.rig.seenFrame !== this.frameNo) return false;
    Object.assign(out, h.rig.pose);
    out.turretYaw = h.rig.gunYaw;
    out.barrelPitch = h.rig.gunPitch;
    // The muzzle of a kneeling or lying soldier is that much lower.
    out.y -= h.rig.sunk * h.rig.model.scale * h.grow;
    out.scale = h.grow;
    out.pitch += h.rig.swayPitch;
    out.roll += h.rig.swayRoll;
    return true;
  }

  sizeOf(unit: OwnedUnit): { readonly radius: number; readonly height: number } | undefined {
    const model = this.machine(unit);
    if (!model) return undefined;
    let s = this.sizes.get(model);
    if (!s) this.sizes.set(model, (s = { radius: model.radius * model.scale, height: heightOf(model) }));
    return s;
  }

  growOf(unit: OwnedUnit): number {
    return this.machine(unit)?.motion === 'foot' ? this.grown.foot : this.grown.machine;
  }

  /** The box a unit's hull stands in. */
  bodyOf({ typeId, ownerId }: OwnedUnit): Body {
    return this.batch(typeId, this.nation(ownerId).army).body;
  }

  /** Build a type before its first unit appears. */
  warm(typeId: string, countryId: string): void {
    this.batch(typeId, armyOf(countryId));
  }

  /** Whether a unit was left out of the last picture for filling the rider's near space. */
  tooNear(id: EntityId): boolean {
    return this.held.get(id)?.tooNear ?? false;
  }

  /** How much of a unit was in the last picture: less than 1 where it stands between the player and the unit he rides. */
  shareDrawn(id: EntityId): number {
    return this.held.get(id)?.shown ?? 0;
  }

  /** The animation state of a unit in sight, for the showcase scenes. */
  rig(id: EntityId): UnitRig | undefined {
    return this.held.get(id)?.rig;
  }

  get aftermath(): readonly Readonly<Aftermath>[] {
    return this.wrecks.events;
  }

  mourns(death: DeathFx): boolean {
    return this.shown.has(death);
  }

  update(frame: Frame): void {
    const { ctx } = this;
    this.frameNo++;
    this.sim = frame.sim;
    this.shared.time.value = (frame.nowMs * 0.001) % 1000;
    const { camera } = frame;
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection);
    const eye = camera.position;
    this.pxAtOne = (frame.viewH * Math.min(frame.dpr, 1.5) * camera.projectionMatrix.elements[5]) / 2;
    const inside = frame.view.mode === 'first' ? frame.view.followId : null;
    this.growAll(frame);
    const night = 1 - ctx.env.daylight;
    const pale = Math.max(ctx.terrain.dryness ?? 0, ctx.env.snow);
    const eyeLevel = frame.view.mode === 'command' ? 0 : 1;
    // By night the light is low and the same glow says more.
    this.shared.edge.value.set(MathUtils.lerp(EDGE.above, EDGE.eye, eyeLevel) * (1 - night * 0.6), eyeLevel, this.grown.aloft * MathUtils.lerp(LIFT.day * (1 - pale), LIFT.night, night));
    this.wrecks.begin();

    this.rider = null;
    this.placeAll(frame, inside);

    for (let i = 0; i < frame.units.length; i++) {
      const e = frame.units[i];
      const h = this.rows[i];
      const { rig } = h;
      rig.seenFrame = this.frameNo;
      if (rig.flight) {
        this.settle(h, e, frame);
        this.spread(h, e, frame);
      }
      rig.update(e, frame, ctx, this.whereDrawn);
    }
    if (this.rider) this.lookOut(this.rider, frame.view);
    this.dt = frame.dt;
    const ridden = frame.view.mode === 'third' && frame.view.followId !== null ? this.held.get(frame.view.followId) : undefined;
    if (ridden && ridden.rig.seenFrame === this.frameNo) this.way.watch(eye, ridden.rig.pose, ridden.batch.body, heightOf(ridden.rig.model));
    else this.way.rest();
    for (let i = 0; i < frame.units.length; i++) {
      const e = frame.units[i];
      const h = this.rows[i];
      const { rig } = h;
      if (rig.flight?.breaking && h.id % 2 === 0) this.flare(h, frame);
      const { model } = rig;
      h.nation = this.nation(e.ownerId).camo;
      if (h.hp - e.hp > e.maxHp * CHIPPED && !frame.reducedMotion) this.debris.throw(this.source(h), 1 + Math.round(Math.min(3, ((h.hp - e.hp) / e.maxHp) * 9)), 1);
      h.hp = e.hp;
      h.x = e.x / SUBTILES_PER_TILE;
      h.z = e.y / SUBTILES_PER_TILE;
      // Through the sight nothing of the own machine is in the picture; the models leave out what is in the way of the plain eye.
      h.inside = e.id === inside;
      if (e.ownerId === frame.localNationId || (e.id === frame.view.followId && frame.view.mode !== 'command')) this.insides.want(shapeOf(e.typeId, this.nation(e.ownerId).army), h.batch);
      // The eye has arrived and nothing is there to see from within: it cannot wait any longer.
      if (h.inside && !h.batch.furnished && eye.distanceTo(this.riderEye) < model.radius * model.scale) h.batch.furnish();
      if (h.inside && frame.view.sight > 0) continue;
      if (h.inside) readInstruments(frame, e, rig, Math.max(ctx.terrain.waterLevel, ctx.terrain.heightAt(rig.pose.x, rig.pose.z)), model.turret !== null && model.eyeOn === undefined);
      h.grow = model.motion === 'foot' ? this.grown.foot : this.grown.machine;
      let seen = this.inPicture(h);
      h.shown = h.foe || h === ridden ? 1 : this.way.fade(h.shown, rig.pose, h.batch.body, heightOf(model), frame.dt);
      if (seen === null) continue;
      if (h.shown === 0) seen = false;
      if (inside !== null && !h.inside && this.fillsNearSpace(h)) seen = false;
      h.team = this.team(frame.colorOf(e.ownerId));
      h.damage = 1 - Math.max(0, e.hp) / Math.max(1, e.maxHp);
      h.load = e.cargoCapacity > 0 ? e.cargo / e.cargoCapacity : 0;
      const blink = frame.reducedMotion ? 0.7 : Math.max(0, Math.sin(frame.nowMs * 0.0042 + rig.seed * 6.3)) ** 6;
      h.light = 0.3 + night * 0.25 + blink * 0.45;
      h.batch.add(h, this.detail(eye), seen);
    }
    this.remember(frame, night);
    for (const d of frame.fx.deaths) {
      if (d.size === 'large' || this.mourned.has(d)) continue;
      this.mourned.add(d);
      if (frame.nowMs - d.bornMs > 500) continue;
      const h = this.fallen(d.x / SUBTILES_PER_TILE, d.y / SUBTILES_PER_TILE);
      if (!h) continue;
      this.shown.add(d);
      const id = h.id;
      this.held.delete(id);
      if (!frame.reducedMotion) this.debris.throw(this.source(h), 8, 1.9);
      this.wrecks.add(h, this.cause(id, frame), frame);
    }
    for (const s of frame.fx.shots) {
      if (this.dodged.has(s)) continue;
      this.dodged.add(s);
      const h = this.held.get(s.targetId);
      if (h?.rig.flight && h.rig.seenFrame === this.frameNo && s.warhead !== 'small_arms') this.flare(h, frame);
    }
    this.flares.update(frame.nowMs * 0.001, ctx.env.daylight);
    this.wrecks.update(frame, this.showWreck);
    for (const b of this.batches.values()) b.flush();
    this.debris.update(frame);
    if (this.frameNo % FORGET_FRAMES === 0) for (const [id, h] of this.held) if (this.frameNo - h.rig.seenFrame > FORGET_FRAMES) this.held.delete(id);
  }

  /**
   * Ships and launchers out of sight, as the side has them in its books. Everything drawn comes from the books and nothing from the
   * unit itself: a false launcher looks like a real one, and how it really stands or where it went stays unknown.
   */
  private remember(frame: Frame, night: number): void {
    const { theatre } = frame;
    if (!theatre) return;
    const { terrain } = this.ctx;
    const ownerId = frame.state.players[1 - theatre.side].id;
    const { berths } = this;
    berths.length = 0;
    for (const c of theatre.contacts) {
      if (!MODELS[c.typeId] || frame.seesPoint(c.x + 0.5, c.y + 0.5) || this.held.get(c.id)?.rig.seenFrame === this.frameNo) continue;
      const fresh = 1 - (frame.state.tick - c.tick) / LAST_SEEN.ticks;
      if (fresh <= 0) continue;
      let h = this.lastSeen.get(c.id);
      if (!h) this.lastSeen.set(c.id, (h = this.stand(c.id, c.typeId, ownerId, 1)));
      const { rig } = h;
      const { pose, model } = rig;
      rig.seenFrame = this.frameNo;
      pose.x = c.x + 0.5;
      pose.z = c.y + 0.5;
      h.grow = model.motion === 'foot' ? this.grown.foot : this.grown.machine;
      if (model.motion === 'ship') this.berth(pose, h.batch.body, h.grow);
      else pose.yaw = (c.x * 7 + c.y * 13) % (2 * Math.PI);
      pose.y = Math.max(terrain.waterLevel, terrain.heightAt(pose.x, pose.z));
      const seen = this.inPicture(h);
      if (seen === null) continue;
      h.foe = true;
      h.nation = this.nation(ownerId).camo;
      h.team = this.team(frame.colorOf(ownerId));
      h.damage = 1 - c.hpPct / 100;
      h.light = 0.2 + night * 0.2;
      h.shown = LAST_SEEN.old + (LAST_SEEN.fresh - LAST_SEEN.old) * fresh;
      h.batch.add(h, this.detail(this.ctx.camera.position), seen);
    }
    if (this.frameNo % FORGET_FRAMES === 0) for (const [id, h] of this.lastSeen) if (this.frameNo - h.rig.seenFrame > FORGET_FRAMES) this.lastSeen.delete(id);
  }

  /** Ships last seen in one place, as drawn so far: all with their bows one way, side by side. */
  private readonly berths: { x: number; z: number; yaw: number; wide: number; long: number }[] = [];
  private berth(pose: UnitPose, body: Body, grown: number): void {
    const [wide, long] = [body.wide * grown, body.long * grown];
    const beside = this.berths.find((b) => Math.hypot(b.x - pose.x, b.z - pose.z) < b.long + long);
    pose.yaw = beside?.yaw ?? (Math.floor(pose.x) * 7 + Math.floor(pose.z) * 13) % (2 * Math.PI);
    const [ax, az] = [-Math.sin(pose.yaw), Math.cos(pose.yaw)];
    for (let i = 0; i < this.berths.length; i++) {
      const b = this.berths[i];
      const across = (pose.x - b.x) * ax + (pose.z - b.z) * az;
      const along = (pose.x - b.x) * az - (pose.z - b.z) * ax;
      const need = (b.wide + wide) * 1.25;
      if (Math.abs(along) >= b.long + long || Math.abs(across) >= need) continue;
      // The next free berth to starboard: every one before it is passed again.
      pose.x += ax * (need - across + 0.01);
      pose.z += az * (need - across + 0.01);
      i = -1;
    }
    this.berths.push({ x: pose.x, z: pose.z, yaw: pose.yaw, wide, long });
  }

  /** Life size for whoever is among them; larger for whoever looks down. The climb of the camera and the time since the change both ease it, so nothing jumps. */
  private growAll(frame: Frame): void {
    const { grown } = this;
    const { terrain } = this.ctx;
    const { mode, focusX, focusZ } = frame.view;
    const looksDown = mode === 'command' || mode === 'globe' ? 1 : 0;
    const step = this.frameNo === 1 || frame.reducedMotion ? 1 : frame.dt / GROW_S;
    grown.aloft = MathUtils.clamp(grown.aloft + Math.sign(looksDown - grown.aloft) * step, 0, 1);
    const height = frame.camera.position.y - Math.max(terrain.waterLevel, terrain.heightAt(focusX, focusZ));
    const k = MathUtils.smoothstep(grown.aloft, 0, 1);
    grown.foot = 1 + (drawnScale(true, height) - 1) * k;
    grown.machine = 1 + (drawnScale(false, height) - 1) * k;
  }

  /** Where a unit was last drawn, while it is in sight. */
  private readonly whereDrawn = (id: EntityId): Readonly<UnitPose> | null => {
    const rig = this.held.get(id)?.rig;
    return rig && rig.seenFrame >= this.frameNo - 1 ? rig.pose : null;
  };

  private flare(h: Held, frame: Frame): void {
    const now = frame.nowMs * 0.001;
    if (frame.reducedMotion || h.inside || now - h.flared < FLARE_REST_S) return;
    h.flared = now;
    const { pose, speed } = h.rig;
    this.flares.drop(pose, Math.cos(pose.yaw) * speed, Math.sin(pose.yaw) * speed, now);
  }

  /** Give everybody on the ground a place of its own before anybody is drawn, and guns something to watch. */
  private placeAll(frame: Frame, inside: EntityId | null): void {
    const { rows, room, formation } = this;
    formation.begin();
    rows.length = frame.units.length;
    room.begin(this.grown.machine, frame.structures);
    for (let i = 0; i < rows.length; i++) {
      const e = frame.units[i];
      const h = this.hold(e);
      rows[i] = h;
      if (e.id === inside) this.rider = h;
      h.foe = frame.relationOf(e.ownerId) === 'enemy';
      const { rig } = h;
      const held = steered(e, frame);
      if (rig.flight) continue;
      const placed = held || !!this.ctx.modules.structures?.guide?.(e.id, exit);
      const first = rig.seenFrame === 0;
      const near = h.foe ? MOST.enemy : e.naval ? MOST.ship : this.escorts(e, inside) ? MOST.escort : e.order === 'harvest' ? MOST.harvester : MOST.friend;
      const most = e.naval ? MathUtils.lerp(near, Math.max(near, fleetRoom(h.batch.body, this.grown.machine)), this.grown.aloft) : near;
      if (h.march) {
        h.march.see(e, rig, most, placed || e.order === 'harvest', frame.dt);
        if (first) rig.pose.yaw = e.heading * HEADING_YAW;
        formation.add(h.march, first);
      }
      room.add(e, rig, h.batch.body, most, placed, first, h.march, e.id === inside);
      if (frame.nowMs * 0.001 >= h.looks) {
        h.looks = frame.nowMs * 0.001 + LOOK_ROUND_S * (0.8 + rig.seed * 0.4);
        rig.watches = held ? null : this.nearestFoe(e, frame);
      }
    }
    formation.update(frame.dt, frame.state);
    room.settle(frame.dt, frame.state);
  }

  /** Whether it is so near to the unit somebody looks out of that it may have to make way. */
  private escorts(e: Entity, inside: EntityId | null): boolean {
    const rider = inside === null || inside === e.id ? undefined : this.held.get(inside);
    return rider !== undefined && rider.rig.seenFrame >= this.frameNo - 1 && Math.abs(e.x / SUBTILES_PER_TILE - rider.rig.pose.x) < ESCORTS && Math.abs(e.y / SUBTILES_PER_TILE - rider.rig.pose.z) < ESCORTS;
  }

  /** The enemy in sight that the simulation will let it shoot at next: the nearest its weapon can hit. */
  private nearestFoe(e: Entity, frame: Frame): EntityId | null {
    const weapon = frame.sim.getUnitDef(e)?.weapon;
    if (!weapon) return null;
    let best: EntityId | null = null;
    let least = ((farthestReach(weapon) + WATCH) * SUBTILES_PER_TILE) ** 2;
    for (const list of [frame.units, frame.structures]) for (const o of list) {
      const building = o.kind === 'structure';
      const dx = o.x + (building ? o.tileW * SUBTILES_PER_TILE * 0.5 : 0) - e.x;
      const dy = o.y + (building ? o.tileH * SUBTILES_PER_TILE * 0.5 : 0) - e.y;
      const d = dx * dx + dy * dy;
      if (d >= least || o.ownerId === e.ownerId || !mayHit(weapon, o) || !frame.sim.isHostile(e.ownerId, o.ownerId)) continue;
      least = d;
      best = o.id;
    }
    return best;
  }

  /** Let a helicopter nobody needs go down near its airfield, and get it up again. */
  private settle(h: Held, e: Entity, frame: Frame): void {
    const { landing, rig } = h;
    if (!landing || e.flight) return;
    const still = e.x === e.prevX && e.y === e.prevY;
    const watched = frame.view.followId === e.id && frame.view.mode !== 'command' && frame.view.mode !== 'globe';
    const cold = e.lastFireTick < 0 || frame.state.tick - e.lastFireTick > GUNS_COLD_S * TICK_RATE_HZ;
    const free = still && cold && e.order === 'idle' && e.targetId === null && e.hp >= h.hp && !watched && !steered(e, frame);
    landing.update(e, free, frame, this.ctx.terrain, (x, z, room) => {
      for (const o of this.held.values()) {
        const b = o === h || o.rig.seenFrame < this.frameNo - 1 ? null : o.landing?.berth;
        if (b && Math.hypot(b.x - x, b.z - z) < room) return true;
      }
      return false;
    });
    rig.berth = landing.berth;
  }

  /** Aircraft of either side spread out over the room sizeOf() gives them, and fly at different heights where that is not enough. */
  private spread(h: Held, e: Entity, frame: Frame): void {
    const { rig } = h;
    const { model } = rig;
    // An FPV drone meets what it is sent at: it is drawn where it is.
    if (steered(e, frame) || e.flight) {
      rig.asideX = rig.asideZ = rig.layer = 0;
      return;
    }
    const [x, z] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
    const own = model.radius * model.scale;
    if (rig.berth) {
      const [dx, dz] = [rig.berth.x - x - rig.asideX, rig.berth.z - z - rig.asideZ];
      const k = Math.min(1, (APPROACH * frame.dt) / Math.max(1e-6, Math.hypot(dx, dz)));
      rig.asideX += dx * k;
      rig.asideZ += dz * k;
      return;
    }
    const was = Math.hypot(rig.asideX, rig.asideZ);
    const { rider } = this;
    const pilot = rider && rider !== h && rider.rig.flight && rider.rig.airborne > 0.5 && !h.foe ? rider : null;
    let [px, pz] = [0, 0];
    /** Heights taken by aircraft it would touch. */
    let taken = 0;
    for (const o of this.held.values()) {
      if (o === h || o.rig.flight === null || o.rig.berth || o.rig.seenFrame < this.frameNo - 1) continue;
      // Behind and beside a pilot there is a rule of its own.
      if (o === pilot) {
        taken |= 1 << o.rig.layer;
        continue;
      }
      const room = own + o.rig.model.radius * o.rig.model.scale;
      if (o.id < h.id && Math.hypot(rig.pose.x - o.rig.pose.x, rig.pose.z - o.rig.pose.z) < room * CROSSING) taken |= 1 << o.rig.layer;
      const [dx, dz] = [x + rig.asideX - o.x - o.rig.asideX, z + rig.asideZ - o.z - o.rig.asideZ];
      if (Math.abs(dx) >= room || Math.abs(dz) >= room) continue;
      const d = Math.hypot(dx, dz);
      if (d >= room) continue;
      // Two on the very same spot part along a way of their own.
      const a = d > 0.02 ? 0 : (h.id < o.id ? 0 : Math.PI) + (h.id + o.id) * 2.4;
      const k = (room - d) / room;
      px += (d > 0.02 ? dx / d : Math.cos(a)) * k;
      pz += (d > 0.02 ? dz / d : Math.sin(a)) * k;
    }
    if (taken & (1 << rig.layer)) for (let i = 0; i < LAYERS.length; i++) if (!(taken & (1 << i))) {
      rig.layer = i;
      break;
    }
    const { dt } = frame;
    if (pilot) {
      const { pose } = pilot.rig;
      const [dx, dz] = [rig.pose.x - pose.x - Math.cos(pose.yaw) * PILOT.ahead, rig.pose.z - pose.z - Math.sin(pose.yaw) * PILOT.ahead];
      const d = Math.max(0.01, Math.hypot(dx, dz));
      const short = PILOT.room + own - d;
      if (short > -0.3) {
        const step = Math.min(PILOT.rate, Math.max(0, short) * PILOT.rate * 1.5) * dt;
        rig.asideX += (dx / d) * step + px * ROOM_RATE * dt;
        rig.asideZ += (dz / d) * step + pz * ROOM_RATE * dt;
        const far = Math.hypot(rig.asideX, rig.asideZ);
        if (far > PILOT.most) {
          rig.asideX *= PILOT.most / far;
          rig.asideZ *= PILOT.most / far;
        }
        return;
      }
    }
    const back = Math.exp(-(px || pz ? 0.15 : 0.9) * dt);
    rig.asideX = rig.asideX * back + px * ROOM_RATE * dt;
    rig.asideZ = rig.asideZ * back + pz * ROOM_RATE * dt;
    const far = Math.hypot(rig.asideX, rig.asideZ);
    const most = Math.max(STATION[rig.flight!.kind], was - PILOT.back * dt);
    if (far > most) {
      rig.asideX *= most / far;
      rig.asideZ *= most / far;
    }
  }

  /** Whether a unit is in the picture, only throws a shadow into it, or (null) neither. Leaves its bounds in `ball`. */
  private inPicture(h: Held): boolean | null {
    const { model, pose } = h.rig;
    const r = model.radius * model.scale * h.grow;
    this.ball.center.set(pose.x, pose.y + r * 0.3, pose.z);
    this.ball.radius = r;
    if (h.inside || this.frustum.intersectsSphere(this.ball)) return true;
    this.ball.radius = r + SHADOW_MARGIN;
    return this.frustum.intersectsSphere(this.ball) ? false : null;
  }

  /** Find the eye of whoever looks out of a unit. */
  private readonly gaze = new Vector3();
  private lookOut(h: Held, { lookYaw }: Frame['view']): void {
    const { rig } = h;
    const a = this.anchors(h);
    if (!a) return void this.riderEye.set(rig.pose.x, rig.pose.y + 0.5, rig.pose.z);
    const turn = a.eyeOn === 'head' ? lookYaw - rig.pose.yaw : lookTurn(this.gaze.set(Math.cos(lookYaw), 0, Math.sin(lookYaw)), rig.pose);
    pointOnUnit(a.eye, a.eyeOn === 'hull' ? null : a.turretPivot, turn, 0, rig.pose, this.riderEye);
  }

  /** Whether a unit comes nearer than NEAR_SPACE to the eye that looks out of another. */
  private fillsNearSpace(h: Held): boolean {
    const { pose, model, flight } = h.rig;
    const { body } = h.batch;
    const eye = this.riderEye;
    const [dx, dz] = [eye.x - pose.x, eye.z - pose.z];
    const [c, s] = [Math.cos(pose.yaw), Math.sin(pose.yaw)];
    const along = Math.max(0, Math.abs(dx * c + dz * s - body.ahead) - body.long);
    const across = Math.max(0, Math.abs(dz * c - dx * s) - body.wide);
    const over = Math.max(0, pose.y - eye.y, eye.y - pose.y - heightOf(model));
    const room = (flight ? NEAR_SPACE.air : NEAR_SPACE.ground) * (h.tooNear ? NEAR_SPACE.again : 1);
    h.tooNear = along * along + across * across + over * over < room * room;
    return h.tooNear;
  }

  /** Level of detail for what `inPicture` measured. */
  private detail(eye: Vector3, care = 1): Lod {
    const px = (this.ball.radius * this.pxAtOne * care) / Math.max(0.05, eye.distanceTo(this.ball.center));
    const [near, middle] = LOD_PX[this.ctx.quality];
    return px > near ? 0 : px > middle ? 1 : 2;
  }

  private readonly showWreck = (d: Drawn): void => {
    const h = d as Held;
    const { model, pose } = h.rig;
    const { terrain } = this.ctx;
    h.grow = model.motion === 'foot' ? this.grown.foot : this.grown.machine;
    // What lies on its side is that much thicker as well.
    const up = pose.y - Math.max(terrain.waterLevel, terrain.heightAt(pose.x, pose.z));
    h.lift = (h.grow - 1) * MathUtils.clamp(up, 0, model.radius * model.scale);
    h.shown = this.way.fade(h.shown, pose, h.batch.body, heightOf(model), this.dt);
    const seen = this.inPicture(h);
    if (seen !== null) h.batch.add(h, this.detail(this.ctx.camera.position, WRECK_CARE), seen && h.shown > 0);
  };

  /** The last shot at a unit, if the player saw both ends of it. */
  private cause(id: EntityId, frame: Frame): Cause | null {
    let last: Cause | null = null;
    for (const s of frame.fx.shots ?? []) {
      if (s.targetId !== id || frame.nowMs - s.bornMs > KILLING_MS || frame.shotSight(s) !== 3) continue;
      const [dx, dz] = [s.toX - s.fromX, s.toY - s.fromY];
      const d = Math.hypot(dx, dz) || 1;
      last = { warhead: s.warhead, dx: dx / d, dz: dz / d };
    }
    return last;
  }

  /** The unit that stood here until now. */
  private fallen(x: number, z: number): Held | null {
    let best: Held | null = null;
    let least = DEATH_REACH;
    for (const h of this.held.values()) {
      const d = Math.hypot(h.x - x, h.z - z);
      if (h.rig.seenFrame === this.frameNo || d >= least) continue;
      least = d;
      best = h;
    }
    return best;
  }

  private source({ rig, nation, grow }: Drawn): Source {
    const { model, pose } = rig;
    return { motion: model.motion, scale: model.scale * grow, radius: model.radius * model.scale * grow, nation, x: pose.x, y: pose.y, z: pose.z };
  }

  private hold(e: Entity): Held {
    let h = this.held.get(e.id);
    // A unit that comes back into sight starts afresh where it is now, not where it was lost; and one that changes hands is another machine.
    if (!h || h.rig.seenFrame < this.frameNo - 1 || h.ownerId !== e.ownerId) {
      h = this.stand(e.id, e.typeId, e.ownerId, e.hp);
      this.held.set(e.id, h);
    }
    return h;
  }

  private stand(id: EntityId, typeId: string, ownerId: PlayerId, hp: number): Held {
    const batch = this.batch(typeId, this.nation(ownerId).army);
    const { motion } = batch.model;
    return { id, ownerId, typeId, foe: false, batch, x: 0, z: 0, hp, flared: -100, looks: 0, tooNear: false, landing: motion === 'helicopter' ? new Landing() : null, march: motion === 'foot' ? new March() : null, rig: new UnitRig(batch.model, id), team: 0, nation: 0, damage: 0, load: 0, light: 0, inside: false, grow: 1, lift: 0, shown: 1 };
  }

  private team(color: string): number {
    let v = this.teams.get(color);
    if (v === undefined) this.teams.set(color, (v = parseInt(color.slice(1), 16) || 0));
    return v;
  }

  private nation(id: PlayerId): Nation {
    let v = this.nations.get(id);
    if (v === undefined) {
      const { sim } = this;
      const country = (sim ? sim.findPlayer(id) : this.ctx.state.players.find((p) => p.id === id))?.countryId;
      v = { camo: camoIndex(country ?? ''), army: armyOf(country) };
      if (sim) this.nations.set(id, v);
    }
    return v;
  }

  dispose(): void {
    this.disposed = true;
    this.insides.dispose();
    for (const b of this.batches.values()) b.dispose();
    this.batches.clear();
    this.debris.dispose();
    this.flares.dispose();
    this.held.clear();
    this.lastSeen.clear();
    this.shared.noise.dispose();
  }
}

export async function create(ctx: ModuleContext): Promise<UnitVisuals> {
  const noise = noiseTexture();
  await breathe();
  return new Units(ctx, noise);
}

/** /dev3d showcases: `lineup`, `armies`, `formation`, `march`, and one per unit type (`scene=heavy_tank`). See scenes.ts. */
export const scenes: Readonly<Record<string, ModuleFactory<'units'>>> = Object.fromEntries(
  ['lineup', 'armies', 'formation', 'march', ...Object.keys(MODELS)].map((name) => [name, async (ctx: ModuleContext) => (await import('./scenes')).showcase(ctx, name)]),
);
