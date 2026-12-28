/**
 * Structures module: every building at its footprint, built, working, damaged, remembered and collapsing.
 * Reads the frame, keeps a little animation state per building, and fills one instanced batch per type.
 */

import { Color, Frustum, Matrix4, Quaternion, Vector3, type Group } from 'three';
import { afloat, aimOf, defOf, isStructureType, type StructureTypeId } from './kinds';
import type { PlayableCountryId } from '@/config/countries';
import { isLent } from '@/config/theatre/arms';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { Frame, GuidedPose, ModuleContext, ModuleExports, Spare, StructureVisuals, UnitPose } from '../contract';
import { nationOf } from '../arms';
import { bodyAt } from '../drawnAt';
import { breathe, inSlices } from '../offthread';
import { Batch, Shape, kitsOf, type Look } from './batch';
import { Earthworks, SUNK } from './earthworks';
import { Exits, type Gate } from './exits';
import { WHOLE, heightOn, suffer, towards, type Blow, type Scars, type Wound } from './damage';
import { Eye, House, NationParts } from './house';
import { Kit, SHADE_SIZE } from './kit';
import { Launches } from './launches';
import { LIFE_MODELS, Life, type Mood } from './life';
import type { SharedUniforms } from './material';
import { MODEL_IDS, modelOf } from './models';
import { BATTERY_NATIONS, OWN_IDS, ownModel, partsOf, type Battery, type OwnId } from './modelsBattery';
import { BAY, CRANE_HEIGHT, scaffoldBay, siteCrane } from './modelsField';
import { mechanismAt, styleOf } from './nations';
import { chunk, roofWreck, scrap, wreckage } from './modelsRuin';
import { Ruins } from './ruins';
import { batteries, batteryRuins, crisis, crisisBatteries, launches, lineup, nations, night, ownLaunches, ruins, stages } from './scenes';
import { FLIGHT_S, flownFar } from './silo';
import type { Parting } from './sight';
import { Smoke } from './smoke';
import { Stock } from './stock';
import { CLEAR_S, Threat, chargeLeft, siloOpen, type Post } from './threat';
import { PICTURES, shadeTexture, type SurfaceTextures } from './textures';

/** How far batteries raise their launchers against what flies. */
const FLIGHT_PITCH = 0.85;
/** Tiles from the camera within which small fittings are drawn. */
const DETAIL_RANGE = { low: 14, medium: 26, high: 42 } as const;
/** Camera height in tiles above which small fittings cast no shadow. */
const FINE_SHADOW_ALTITUDE = 7;
const SMOKE_RANGE = 130;
/** Extra room around a building for its shadow when culling. */
const SHADOW_REACH = 3;
/** How far from a falling building its pieces land. */
const FLUNG = 4.5;
/** A build line above everything. */
const BUILT = 1000;
const TICKS_PER_SECOND = 20;

/** The doors start to open this long before a unit is finished. */
const DOORS_AHEAD_S = 1.2;

/** How far a building out of sight is drained of light and colour: in any match, in a theatre, and there while an own strike comes down on it. */
const DIMMED = { plain: 1, theatre: 0.6, struck: 0.12 } as const;
/** A place that was hit out of sight goes on burning in the picture for so many ticks after the last blow. */
const BURNS_TICKS = 1200;
/** Tiles from the middle of a blow within which a building was meant. */
const STRUCK_REACH = 3.5;

/** Damage from which the holes smoke, and from which they burn. */
const SMOKE_AT = 0.34;
const FIRE_AT = 0.42;
/** A wall sheds dust for this long after a hit, in seconds. */
const DUST_S = 1.6;
/** A blow counts for a hole that opens within this long of it, in seconds. */
const BLOW_S = 1.5;
/** Weapons with at least this splash, in tiles, come down on roofs. */
const LOBBED = 0.5;

interface Building extends Gate, Post {
  readonly id: EntityId;
  type: StructureTypeId;
  /** The nation of its owner, if that one's own weapons are switched on. */
  native: PlayableCountryId | undefined;
  w: number;
  d: number;
  x: number;
  z: number;
  y: number;
  look: Look;
  /** Machinery speed now, eased to a stop when the power fails. */
  rate: number;
  idle: number;
  /** Which way a superweapon points, and how fast its machinery turns. */
  heading: number;
  spin: number;
  drawn: number;
  seenS: number;
  /** Drawn from live data (not from fog memory) in the last frame. */
  live: boolean;
  complete: boolean;
  /** Holes, oldest first (damage.ts). */
  readonly wounds: Wound[];
  readonly blow: Blow;
  blowS: number;
}

const seedOf = (id: number) => {
  const v = Math.sin(id * 127.1) * 43758.5453;
  return v - Math.floor(v);
};
const ease = (now: number, goal: number, k: number) => now + (goal - now) * k;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** The nation's own missile battery that stands there, if it is one. */
const batteryAt = (b: Pick<Building, 'type' | 'native'>): Battery | null => ownModel(b.type, b.native);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class Structures implements StructureVisuals {
  readonly object: Group;
  readonly ready: Promise<void>;
  private readonly houses = {} as Record<StructureTypeId, House>;
  /** What nations with their own weapons build otherwise. */
  private readonly batteries = new Map<OwnId, House>();
  private readonly ownSite: House;
  private readonly eye = new Eye();
  private readonly parting: Parting;
  private readonly scaffold: Batch;
  private readonly crane: Batch;
  private readonly wreckage: Shape;
  private readonly roofWreck: Batch;
  private readonly scars: Scars;
  private readonly ruins: Ruins;
  private readonly textures: SurfaceTextures;
  private readonly shared: SharedUniforms;
  private readonly smoke: Smoke;
  private readonly life: Life;
  private readonly earth: Earthworks;
  private readonly exits: Exits;
  private readonly threat: Threat;
  private readonly launches: Launches;
  private readonly all: Batch[] = [];

  private readonly buildings = new Map<EntityId, Building>();
  private readonly colors = new Map<string, Color>();
  private readonly frustum = new Frustum();
  private readonly view = new Matrix4();
  private readonly matrix = new Matrix4();
  private readonly local = new Matrix4();
  private readonly turn = new Quaternion();
  private readonly at = new Vector3();
  private readonly mark = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly size = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly blank: Look = { r: 1, g: 1, b: 1, line: BUILT, damage: 0, light: 0, dim: 0, yaw: 0, pitch: 0, recoil: 0, door: 0, clock: 0, wind: 0, seed: 0, scar: 0, style: 0 };
  private frame: Frame | null = null;
  private frameNo = 0;
  private sparing: Spare = 0;
  /** Seconds of a frame that was left out. */
  private missed: number | null = null;
  private readonly stood = new Matrix4();
  private seconds = 0;

  constructor(
    private readonly ctx: ModuleContext,
    stock = Stock.full(ctx.quality),
    smoke = new Smoke(ctx.quality),
  ) {
    const { models } = stock;
    const batteries = [...stock.batteries];
    // The last layer is flat: nothing stands round the props.
    const flat = models.length + batteries.length;
    ({ object: this.object, textures: this.textures, scars: this.scars, parting: this.parting, shared: this.shared } = stock);
    const props = [
      { w: 1, d: 1, build: scaffoldBay, parts: 'cut' as const },
      { w: 1, d: 1, build: siteCrane, parts: 'cut' as const },
      { w: 1, d: 1, build: roofWreck },
      { w: 1, d: 1, build: chunk },
      ...LIFE_MODELS.map((m) => ({ ...m, parts: 'whole' as const })),
    ];
    this.shared.uShade.value = shadeTexture([...models, ...batteries.map(([, m]) => m)].map((m) => m.relief.map).concat(new Float32Array(SHADE_SIZE * SHADE_SIZE)));
    const parts = new NationParts(this.shared, this.object, this.all, stock.ownSites);
    MODEL_IDS.forEach((id, i) => {
      const { shape, relief } = models[i];
      this.all.push(...shape.levels);
      this.houses[id] = new House(id, shape, relief, parts, this.eye);
    });
    for (const [id, { shape, relief }] of batteries) {
      this.all.push(...shape.levels);
      this.batteries.set(id, new House(partsOf(id)[0], shape, relief, parts, this.eye));
    }
    const site = models[MODEL_IDS.indexOf('superweapon_site')];
    this.ownSite = new House('superweapon_site', site.shape, site.relief, parts, this.eye, stock.ownSites);
    const batches = props.map((s) => {
      const k = new Kit();
      s.build(k);
      return new Batch(s, k, flat, this.shared, this.object);
    });
    const [scaffold, crane, roofs, chunks] = batches;
    [this.scaffold, this.crane, this.roofWreck] = [scaffold, crane, roofs];
    const heap = { w: 1, d: 1, build: wreckage };
    this.wreckage = new Shape(heap, kitsOf(heap), flat, this.shared, this.object);
    const torn = { w: 1, d: 1, build: scrap };
    const steel = new Shape(torn, kitsOf(torn), flat, this.shared, this.object);
    this.all.push(...this.wreckage.levels, ...steel.levels);
    this.life = new Life(ctx, batches.slice(-LIFE_MODELS.length));
    this.exits = new Exits(ctx);
    this.earth = new Earthworks(ctx, this.shared.uColor);
    this.object.add(this.earth.object);
    this.all.push(...batches);
    this.smoke = smoke;
    this.threat = new Threat(ctx);
    this.launches = new Launches(ctx, this.threat, smoke);
    this.object.add(this.smoke.mesh, this.threat.object);
    this.ruins = new Ruins(ctx, {
      house: (b) => this.houseOf(b),
      wreckage: this.wreckage,
      scrap: steel,
      eye: this.eye,
      inView: (b, height) => this.inView(this.at.set(b.x, b.y, b.z), Math.hypot(b.w, b.d) / 2 + height + FLUNG),
      chunk: chunks,
      smoke: this.smoke,
      scars: this.scars,
      scaffold: (b, progress) => this.site(b, progress),
      earthworks: (b, frame) => this.earth.keep(b, frame),
      done: (b) => this.life.forget(b.id),
    });
    this.ready = this.textures.ready;
  }

  /** Triangles per type, for the budget. */
  get triangles(): Record<string, { core: number; detail: number }> {
    return Object.fromEntries(MODEL_IDS.map((id) => [id, this.houses[id].full.triangles]));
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
    const batch = this.houseOf(b).full;
    const e = this.frame?.sim.getEntity(id);
    if (!e || !batch.muzzles.length) return false;
    // Tubes take turns, shot by shot.
    const every = this.frame?.sim.getStructureDef(e)?.weapon?.cooldownTicks ?? 1;
    const m = batch.muzzles[Math.floor(Math.max(0, e.lastFireTick) / every) % batch.muzzles.length];
    const { pivot: p, args } = batch.parts[batch.gunPart];
    // The upright axis it turns on.
    const [, ax, az] = args;
    const { yaw, pitch, recoil } = b.look;
    const [dx, dy] = [m.x - p.x - recoil, m.y - p.y];
    const x = p.x + dx * Math.cos(pitch) - dy * Math.sin(pitch);
    const y = p.y + dx * Math.sin(pitch) + dy * Math.cos(pitch);
    const [rx, rz] = [x - ax, m.z - az];
    out.set(b.x + ax + rx * Math.cos(yaw) - rz * Math.sin(yaw), b.y + y, b.z + az + rx * Math.sin(yaw) + rz * Math.cos(yaw));
    return true;
  }

  /** A unit on its way out of the building that made it. */
  guide(id: EntityId, out: GuidedPose): boolean {
    return this.exits.pose(id, out);
  }

  lighten(level: 0 | 1 | 2): void {
    this.life.crowded = level < 2;
  }

  spare(level: Spare): void {
    this.sparing = level;
  }

  /** What a building is drawn as: its type's model, or what its owner's nation has instead. */
  private houseOf({ type, native }: Pick<Building, 'type' | 'native'>): House {
    if (type === 'superweapon_site' && native) return this.ownSite;
    return (native && this.batteries.get(`${type}@${native}`)) || this.houses[type];
  }

  private typeOf(typeId: string): StructureTypeId {
    return isStructureType(typeId) ? typeId : 'barracks';
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  /** Seen from a camera that stands still, dishes and smoke may move every other frame. While it moves, buildings come into view. */
  private rests({ camera, dt }: Frame): boolean {
    const still = this.stood.equals(camera.matrixWorldInverse);
    this.stood.copy(camera.matrixWorldInverse);
    if (!still || this.sparing < 2 || this.missed !== null) return false;
    this.missed = dt;
    return true;
  }

  update(frame: Frame): void {
    if (this.rests(frame)) return;
    if (this.missed !== null) {
      frame = Object.create(frame, { dt: { value: frame.dt + this.missed } }) as Frame;
      this.missed = null;
    }
    this.frame = frame;
    this.frameNo++;
    this.seconds += frame.dt;
    const { env } = this.ctx;
    this.shared.uNight.value = clamp01(1 - env.daylight);
    this.shared.uTime.value = frame.reducedMotion ? 0 : this.seconds;
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(frame.camera.projectionMatrix, frame.camera.matrixWorldInverse));
    this.eye.set(frame.camera, frame.viewH);
    this.parting.update(frame, this.ctx.modules.units);
    for (const b of this.all) b.begin();
    this.smoke.begin(frame.camera.position);
    for (const u of frame.units) {
      if (u.layer !== 'ground' || u.transportId !== null) continue;
      const [x, z] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
      if (this.inView(this.at.set(x, this.ctx.terrain.heightAt(x, z) + 0.2, z), 0.5)) this.smoke.sight.watch(this.at.x, this.at.y, this.at.z);
    }
    this.earth.begin();
    this.scars.begin();
    this.threat.begin(frame, this.seconds);
    this.blows(frame);
    this.exits.update(frame, this.buildings);

    for (const e of frame.structures) if (this.stands(e)) this.live(e, frame);
    for (const e of frame.remembered) if (this.stands(e)) this.remembered(e, frame);
    for (const b of this.buildings.values()) if (b.drawn !== this.frameNo) this.gone(b, frame);
    this.ruins.update(frame, this.seconds);
    this.earth.end();

    const fineShadows = frame.quality === 'high' && frame.view.altitude < FINE_SHADOW_ALTITUDE;
    for (const b of this.all) b.end(fineShadows);
    this.threat.end();
    this.smoke.end(env, frame.camera);
    this.scars.end();
  }

  /** A building that has come into sight stands there as soon as its ground is level. */
  private stands(e: Readonly<Entity>): boolean {
    return this.buildings.has(e.id) || !this.ctx.terrain.moving(e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE, e.tileW, e.tileH);
  }

  private track(e: Readonly<Entity>, frame: Frame): Building {
    let b = this.buildings.get(e.id);
    if (!b) {
      const seed = seedOf(e.id);
      b = {
        id: e.id,
        type: this.typeOf(e.typeId),
        native: undefined,
        w: e.tileW,
        d: e.tileH,
        x: e.x / SUBTILES_PER_TILE + e.tileW / 2,
        z: e.y / SUBTILES_PER_TILE + e.tileH / 2,
        y: 0,
        look: { ...this.blank, seed, clock: seed * 40, wind: seed * 9, yaw: 0.9 + (seed - 0.5) * 1.6 },
        rate: 1,
        idle: 0,
        heading: seed * Math.PI * 2,
        spin: 0,
        drawn: 0,
        seenS: 0,
        live: false,
        complete: e.complete,
        wounds: [],
        blow: { dx: 0, dz: 0, above: false },
        blowS: Infinity,
        watch: null,
        alert: 0,
        lookIn: 0,
        launchS: Infinity,
      };
      b.y = this.groundFor(b);
      this.buildings.set(e.id, b);
      this.ruins.clear(b);
    }
    // The terrain may finish loading after the building appears.
    if (((this.frameNo + e.id) & 15) === 0) b.y = this.groundFor(b);
    b.drawn = this.frameNo;
    b.complete = e.complete;
    const c = this.colorOf(e.ownerId, frame);
    b.look.r = c.r;
    b.look.g = c.g;
    b.look.b = c.b;
    // Neutral buildings stay what they were, whoever holds them.
    const owner = frame.sim.findPlayer(e.ownerId);
    b.look.style = defOf(b.type).role === 'tech' ? 0 : styleOf(owner?.countryId);
    // What a neighbour lends is his.
    b.native = frame.theatre && isLent(frame.theatre.def.sites, { x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) }) ? undefined : nationOf(owner?.techTree);
    if (batteryAt(b)?.aim.still) b.look.yaw = 0;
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

  /** Yards are sunk into the highest ground under them until only a low kerb shows; earthworks.ts meets the rest. */
  private groundFor(b: Building): number {
    const { terrain } = this.ctx;
    if (afloat(b.type)) return terrain.waterLevel;
    let y = -Infinity;
    const [nx, nz] = [b.w * 2, b.d * 2];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) y = Math.max(y, terrain.heightAt(b.x + (i / nx - 0.5) * (b.w - 0.4), b.z + (j / nz - 0.5) * (b.d - 0.4)));
    return y - SUNK;
  }

  private live(e: Entity, frame: Frame): void {
    const b = this.track(e, frame);
    const { look } = b;
    const { dt } = frame;
    const house = this.houseOf(b);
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
    if (silo) this.arm(b, e, frame);
    else {
      const open = e.complete && (this.exits.busy(b) || (working && this.almostDone(e, frame)));
      const rate = open ? 1.5 : 0.6;
      look.door += Math.max(-dt * rate, Math.min(dt * rate, (open ? 1 : 0) - look.door));
    }
    if (house.full.gunPart) this.aim(b, e, frame);
    else if (!silo) look.recoil = ease(look.recoil, working ? 1 : 0, 1 - Math.exp(-dt * 3));

    const progress = e.complete || e.buildTimeTicks <= 0 ? 1 : e.constructionProgress / e.buildTimeTicks;
    look.line = e.complete ? BUILT : 0.03 + progress * house.height(look.style);
    this.wound(b, dt);
    this.earth.keep(b, frame);
    if (!this.draw(b, frame)) return;
    if (!e.complete) {
      this.site(b, progress);
      this.life.site(b, frame, this.seconds);
    } else this.life.update(b, e, frame, working, silo ? this.readiness(b, e, frame) : b.alert > 0.3 ? 'drill' : 'calm');
    this.fumes(b, e, frame);
  }

  /** The next unit is about to leave the works. */
  private almostDone(e: Entity, frame: Frame): boolean {
    const next = e.productionQueue[0];
    const total = next ? frame.sim.findPlayer(e.ownerId)?.techTree.units[next]?.buildTimeTicks : undefined;
    return total !== undefined && total - e.productionProgress < TICKS_PER_SECOND * DOORS_AHEAD_S;
  }

  private remembered(e: Readonly<Entity>, frame: Frame): void {
    const fresh = !this.buildings.has(e.id);
    const b = this.track(e, frame);
    const { look } = b;
    b.live = false;
    b.seenS = 0;
    look.damage = 1 - clamp01(e.hp / Math.max(1, e.maxHp));
    const place = frame.theatre?.struck.find((p) => Math.hypot(p.x - b.x, p.z - b.z) < STRUCK_REACH);
    const dim = !frame.theatre ? DIMMED.plain : place ? DIMMED.struck : DIMMED.theatre;
    look.dim = fresh ? dim : ease(look.dim, dim, 1 - Math.exp(-frame.dt * 2.5));
    look.light = 0;
    look.recoil = b.type === 'superweapon_site' ? -1 : 0;
    look.line = e.complete || e.buildTimeTicks <= 0 ? BUILT : 0.03 + (e.constructionProgress / e.buildTimeTicks) * this.houseOf(b).height(look.style);
    this.wound(b, 0);
    this.earth.keep(b, frame);
    if (this.draw(b, frame) && frame.theatre && frame.state.tick - e.lastHitTick < BURNS_TICKS) this.fumes(b, e, frame);
  }

  /** Put a building in its batch; false when it is out of view. */
  private draw(b: Building, frame: Frame): boolean {
    const house = this.houseOf(b);
    const reach = Math.hypot(b.w, b.d) / 2 + house.height(b.look.style) + (b.launchS < Infinity ? flownFar(mechanismAt(b.look.style, !!b.native), b.launchS) : 0);
    this.at.set(b.x, b.y, b.z);
    if (!this.inView(this.at, reach + SHADOW_REACH)) return false;
    const near = frame.camera.position.distanceTo(this.at) < DETAIL_RANGE[frame.quality];
    b.look.scar = b.wounds.length ? this.scars.row(b.wounds, WHOLE, b.live ? clamp01((b.look.damage - FIRE_AT + 0.1) * 4) : 0) : 0;
    house.add(this.matrix.makeTranslation(b.x, b.y, b.z), b.look, near);
    if (b.wounds.length && near) this.wreck(b);
    return true;
  }

  private inView(p: Vector3, radius: number): boolean {
    for (const plane of this.frustum.planes) if (plane.distanceToPoint(p) < -radius) return false;
    return true;
  }

  // -------------------------------------------------------------------------
  // Damage
  // -------------------------------------------------------------------------

  /** Note where this frame's shots and bombs came from. A gun the player cannot see gives nothing away. */
  private blows(frame: Frame): void {
    for (const b of this.buildings.values()) b.blowS += frame.dt;
    for (const s of frame.fx.shots) {
      const b = this.buildings.get(s.targetId);
      if (!b || (frame.nowMs - s.bornMs) / 1000 > BLOW_S) continue;
      b.blowS = 0;
      b.blow.above = s.splashTiles >= LOBBED;
      if (!(frame.shotSight(s) & 1)) b.blow.dx = b.blow.dz = 0;
      else towards(b.blow, b.x, b.z, this.at.set(s.fromX / SUBTILES_PER_TILE, 0, s.fromY / SUBTILES_PER_TILE));
    }
    for (const s of frame.fx.strikes) {
      if ((frame.nowMs - s.bornMs) / 1000 > BLOW_S) continue;
      for (const b of this.buildings.values()) {
        if (Math.hypot(b.x - s.x - 0.5, b.z - s.y - 0.5) > s.radiusTiles + Math.max(b.w, b.d)) continue;
        b.blowS = 0;
        // Struck squarely: through the roof. Near the edge: the wall facing the blast.
        b.blow.above = !towards(b.blow, b.x, b.z, this.at.set(s.x + 0.5, 0, s.y + 0.5)) || Math.hypot(b.x - s.x, b.z - s.y) < s.radiusTiles * 0.6;
      }
    }
  }

  private wound(b: Building, dt: number): void {
    // Seen for the first time already damaged: the holes are simply there.
    const settled = b.seenS <= dt;
    suffer(this.houseOf(b).relief(b.look.style), b.wounds, b.look.seed, b.complete ? b.look.damage : 0, b.blowS < BLOW_S ? b.blow : null, settled ? 0 : dt);
  }

  /** What fell in under a hole in the roof, and out under a hole in a wall. */
  private wreck(b: Building): void {
    const relief = this.houseOf(b).relief(b.look.style);
    const look = this.blank;
    look.r = b.look.r;
    look.g = b.look.g;
    look.b = b.look.b;
    look.style = b.look.style;
    look.damage = 0.9;
    look.dim = b.look.dim;
    look.light = look.scar = 0;
    look.line = BUILT;
    for (let i = 0; i < b.wounds.length; i++) {
      const w = b.wounds[i];
      if (w.r < 0.03) continue;
      look.seed = b.look.seed + i * 0.13;
      this.turn.setFromAxisAngle(this.up, look.seed * 40);
      if (w.roof) {
        this.at.set(b.x + w.x, b.y + w.y, b.z + w.z);
        this.size.setScalar(w.r);
        this.roofWreck.add(this.matrix.compose(this.at, this.turn, this.size), look, false);
        continue;
      }
      const out = w.r * 0.6;
      const [x, z] = [w.x + w.ox * out, w.z + w.oz * out];
      const reach = w.r * 1.1;
      if (Math.abs(x) + reach > b.w / 2 || Math.abs(z) + reach > b.d / 2 || heightOn(relief, x + w.ox * out, z + w.oz * out) > 0.12) continue;
      this.at.set(b.x + x, b.y + 0.045, b.z + z);
      this.wreckage.add(this.matrix.compose(this.at, this.turn, this.size.set(reach * 2, 0.7, reach * 2)), look, this.eye.level(this.matrix));
    }
  }

  // -------------------------------------------------------------------------
  // Defences
  // -------------------------------------------------------------------------

  private readonly groundAt = (x: number, z: number): number => this.ctx.terrain.heightAt(x, z);
  private readonly aimPose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };

  private aim(b: Building, e: Entity, frame: Frame): void {
    const { look } = b;
    const { sim, state, dt } = frame;
    const own = batteryAt(b);
    const { missile, drop, rest, lights, still } = own?.aim ?? aimOf(b.type);
    const sinceShot = e.lastFireTick < 0 ? 1e6 : (state.tick - e.lastFireTick + frame.alpha) / TICKS_PER_SECOND;
    this.threat.guard(b, e, frame, sinceShot);
    const targetId = e.targetId ?? (sinceShot < 2 ? e.lastFireTargetId : null) ?? b.watch;
    const target = targetId === null ? undefined : sim.getEntity(targetId);
    let yaw = look.yaw;
    // At rest the tubes lie flat and the gun hangs; on guard they come up.
    let pitch = rest + (missile ? 0.4 : 0.12) * b.alert;
    let aimed: Vector3 | null = null;
    const round = frame.theatre?.intercepts.findLast((i) => i.batteryId === e.id);
    if (e.complete && target && target.hp > 0 && frame.sees(target)) {
      aimed = this.mark;
      if (target.kind === 'structure') {
        const [x, z] = [target.x / SUBTILES_PER_TILE + target.tileW / 2, target.y / SUBTILES_PER_TILE + target.tileH / 2];
        aimed.set(x, this.groundAt(x, z), z);
      } else {
        const at = bodyAt(this.ctx.modules.units, target, frame.alpha, this.groundAt, this.aimPose);
        aimed.set(at.x, at.y, at.z);
      }
      aimed.y += 0.15;
      const [dx, dz] = [aimed.x - b.x, aimed.z - b.z];
      yaw = Math.atan2(dz, dx);
      pitch = Math.max(-0.18, Math.min(1.2, Math.atan2(aimed.y - (b.y + 0.35), Math.hypot(dx, dz)))) + (missile ? 0.2 : 0);
      b.idle = 0;
    } else if (e.complete && round) {
      // A flight it has just fired at.
      yaw = Math.atan2(round.y / SUBTILES_PER_TILE - b.z, round.x / SUBTILES_PER_TILE - b.x);
      pitch = FLIGHT_PITCH;
      b.idle = 0;
    } else if (e.complete && !frame.reducedMotion) {
      // Nobody about: sweep the arc in front, slowly.
      b.idle += dt;
      if (b.idle > 4) yaw += Math.sin(b.idle * 0.35 + look.seed * 6) * dt * 0.35;
    }
    const k = 1 - Math.exp(-dt * 9);
    look.yaw = still ? 0 : wrap(look.yaw + wrap(yaw - look.yaw) * k);
    look.pitch = ease(look.pitch, drop ? 0 : pitch, k);
    if (e.complete && lights) this.threat.defence(b, missile, aimed, own?.light);
    look.recoil = missile ? 0.05 * Math.exp(-sinceShot * 7) : sinceShot < 0.45 ? 0.018 * (0.5 + 0.5 * Math.sin(sinceShot * 75)) : 0;
  }

  // -------------------------------------------------------------------------
  // Superweapons
  // -------------------------------------------------------------------------

  /**
   * The silo opens as the charge runs out, so that the weapon stands ready when it may be fired; it does its work when
   * it is. Everybody who sees the site sees this: the HUD counts down every site the player knows of. Only its own
   * side sees which way it points.
   */
  private arm(b: Building, e: Entity, frame: Frame): void {
    const { look } = b;
    const { dt, sim, state } = frame;
    const owner = sim.findPlayer(e.ownerId);
    look.recoil = -1;
    if (!e.complete || !owner) return;
    const { superweapon } = owner.techTree;
    const works = mechanismAt(look.style, !!b.native);
    b.launchS += dt;
    if (!frame.reducedMotion && b.launchS > FLIGHT_S)
      for (const ev of sim.getPowerEvents(state.tick - 4)) {
        if (ev.ownerId !== e.ownerId || ev.powerId !== superweapon.id) continue;
        b.launchS = 0;
        const relation = frame.relationOf(e.ownerId);
        if (relation === 'self' || relation === 'ally') b.heading = Math.atan2(ev.y + 0.5 - b.z, ev.x + 0.5 - b.x);
      }
    const left = chargeLeft(owner);
    const goal = b.launchS < works.vent ? 1 : siloOpen(left);
    // Seen for the first time: as it is. A weapon fired at once is still brought up first.
    if (b.seenS <= dt) look.door = goal;
    else look.door += Math.max(-dt * 0.3, Math.min(dt * 0.3, goal - look.door));
    look.yaw = wrap(look.yaw + wrap(b.heading - look.yaw) * (1 - Math.exp(-dt * 9)));
    // Rings and blades turn over slowly while they stand ready, and spin up when it fires.
    const spin = b.launchS < works.fires ? 17 : look.door * 1.6;
    b.spin = ease(b.spin, spin, 1 - Math.exp(-dt * 3));
    if (!frame.reducedMotion) look.pitch = (look.pitch + b.spin * dt) % (Math.PI * 2);
    // The next one is wheeled in behind closed doors.
    if (b.launchS > works.vent && look.door <= 0) b.launchS = Infinity;
    if (b.launchS !== Infinity) look.recoil = b.launchS;
    this.threat.silo(b, 1 - left / Math.max(1, owner.superweaponChargeTicks / TICKS_PER_SECOND), left, works.light);
    if (b.launchS !== Infinity && !frame.reducedMotion) this.launches.play(b, works, b.launchS);
  }

  private readiness(b: Building, e: Entity, frame: Frame): Mood {
    if (b.launchS < mechanismAt(b.look.style, !!b.native).vent) return 'cover';
    const owner = frame.sim.findPlayer(e.ownerId);
    const left = owner ? chargeLeft(owner) : Infinity;
    return left < CLEAR_S ? 'cover' : left < 60 ? 'drill' : 'calm';
  }

  // -------------------------------------------------------------------------
  // Building sites, smoke
  // -------------------------------------------------------------------------

  private site(b: { readonly type: StructureTypeId; readonly x: number; readonly y: number; readonly z: number; readonly w: number; readonly d: number; readonly look: Look }, progress: number): void {
    if (b.w * b.d < 2) return;
    const look = this.blank;
    look.r = b.look.r;
    look.g = b.look.g;
    look.b = b.look.b;
    look.seed = b.look.seed;
    look.style = 0;
    look.damage = look.dim = look.light = look.scar = 0;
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

  private fumes(b: Building, e: Readonly<Entity>, frame: Frame): void {
    if (this.at.set(b.x, b.y, b.z).distanceTo(frame.camera.position) > SMOKE_RANGE) return;
    const batch = this.houseOf(b).full;
    const { look } = b;
    const { windX, windZ } = this.ctx.env;
    const time = frame.reducedMotion ? look.seed * 10 : this.seconds;
    if (e.complete && b.rate > 0.05) {
      for (let i = 0; i < batch.chimneys.length; i++) {
        const c = batch.chimneys[i];
        this.smoke.column(b.x + c.at.x, b.y + c.at.y, b.z + c.at.z, c.size, time, (c.steam ? 0.34 : 0.4) * b.rate, c.steam ? 0.92 : 0.5, 0.34, c.steam ? 3.6 : 4.4, windX * 0.5, windZ * 0.5, look.seed + i * 0.37);
      }
    }
    if (!e.complete || !b.wounds.length) return;
    const shed = frame.reducedMotion ? 0 : clamp01(1 - b.blowS / DUST_S);
    const hurt = clamp01((look.damage - SMOKE_AT) / (1 - SMOKE_AT));
    // Fire and holes tell how badly it is hurt. One thin column marks it from afar, off the highest hole, clear of the street.
    let top: Wound | null = null;
    for (let i = 0; i < b.wounds.length; i++) {
      const w = b.wounds[i];
      if (w.r < 0.05) continue;
      if (!top || w.y > top.y) top = w;
      const out = w.roof ? 0 : w.r * 0.45;
      const [x, y, z] = [b.x + w.x + w.ox * out, b.y + w.y, b.z + w.z + w.oz * out];
      if (shed > 0 && !w.roof) this.smoke.crumble(x, y, z, w.ox, w.oz, w.y, 0.12 + w.r * 0.8, time, 0.5 * shed, look.seed + i * 0.29);
      if (look.damage > FIRE_AT + i * 0.07) this.smoke.flames(x, y - w.r * (w.roof ? 0.25 : 0.55), z, w.r * (0.75 + hurt * 0.55), time, 1, look.seed + i * 0.43);
    }
    if (!top || look.damage < SMOKE_AT) return;
    const out = top.roof ? 0 : top.r * 0.45;
    this.smoke.mark(b.x + top.x + top.ox * out, b.y + top.y + (top.roof ? 0 : top.r * 0.5), b.z + top.z + top.oz * out, top.r, hurt, time, windX, windZ, look.seed);
  }

  // -------------------------------------------------------------------------
  // The end
  // -------------------------------------------------------------------------

  /** A building the frame no longer lists: dead, sold, or lost from sight. */
  private gone(b: Building, frame: Frame): void {
    this.buildings.delete(b.id);
    const e = frame.sim.getEntity(b.id);
    const dead = !e || e.hp <= 0;
    // Only what was in plain sight and is still in sight may be seen falling.
    // An own strike that took down what stood out of sight is known to have done so.
    const razed = !b.live && !!frame.theatre?.struck.some((p) => p.blowTick >= 0 && Math.hypot(p.x - b.x, p.z - b.z) < STRUCK_REACH);
    if (dead && (razed || (b.live && frame.seesPoint(b.x, b.z)))) this.ruins.add(b, frame);
    else this.life.forget(b.id);
  }

  dispose(): void {
    this.frame = null;
    this.buildings.clear();
    this.ruins.dispose();
    this.earth.dispose();
    this.scars.dispose();
    this.threat.dispose();
    for (const b of this.all) b.dispose();
    this.smoke.dispose();
    this.textures.dispose();
    this.shared.uShade.value?.dispose();
    this.shared.uStyles.value.dispose();
  }
}

export const pictures = PICTURES;
const BASE_BATTERIES = BATTERY_NATIONS.map((nation): OwnId => `missile_emplacement@${nation}`);

export async function create(ctx: ModuleContext): Promise<StructureVisuals> {
  // Only what somebody in this match can build.
  const own = new Set((ctx.state?.players ?? []).flatMap((p) => OWN_IDS.filter((id) => partsOf(id)[1] === nationOf(p.techTree) && p.techTree.structures[partsOf(id)[0]])));
  const stock = new Stock(ctx.quality, [...own]);
  await inSlices(MODEL_IDS, (id) => stock.add(id));
  await inSlices(stock.own, (id) => stock.addBattery(id));
  await breathe();
  const smoke = new Smoke(ctx.quality);
  await breathe();
  return new Structures(ctx, stock, smoke);
}

export const scenes: ModuleExports<'structures'>['scenes'] = {
  nations: (ctx) => nations(ctx, new Structures(ctx)),
  lineup: (ctx) => lineup(ctx, new Structures(ctx)),
  crisis: (ctx) => crisis(ctx, new Structures(ctx)),
  crisisBatteries: (ctx) => crisisBatteries(ctx, new Structures(ctx, Stock.full(ctx.quality, OWN_IDS))),
  stages: (ctx) => stages(ctx, new Structures(ctx)),
  night: (ctx) => night(ctx, new Structures(ctx)),
  launches: (ctx) => launches(ctx, new Structures(ctx)),
  ruins: (ctx) => ruins(ctx, new Structures(ctx)),
  batteryRuins: (ctx) => batteryRuins(ctx, new Structures(ctx, Stock.full(ctx.quality, BASE_BATTERIES))),
  batteries: (ctx) => batteries(ctx, new Structures(ctx, Stock.full(ctx.quality, BASE_BATTERIES))),
  ownLaunches: (ctx) => ownLaunches(ctx, new Structures(ctx, Stock.full(ctx.quality, BASE_BATTERIES))),
};
