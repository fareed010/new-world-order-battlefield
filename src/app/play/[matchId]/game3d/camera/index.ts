/**
 * Camera module: one camera for every view. The command view hangs over the logical 2D camera and climbs
 * with its zoom until the Earth curves away; 'third' rides a boom behind a unit and 'first' looks out of
 * it, and out of a drone that is flown by hand (fpv.ts). Changing view flies there from wherever the camera is; nothing ever cuts unless motion is reduced.
 */

import { Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { commandDistance, commandPitch, worldToGrid } from '../commandCamera';
import type { CameraRig, Frame, ModuleContext, UnitPose, ViewMode } from '../contract';
import { HANDLING, type Handling } from '../handling';
import { closeness, flightS, passing, type Pass } from '../shotPath';
import { lookTurn, pointOnUnit, standUp } from '../unitPoint';
import { boomReach, clearOfHulls, insideBlock, reachPastHulls, type Block, type Hull } from './boom';
import { Feel } from './feel';
import { LENS, Skim, bankFor, lensFor, tiltFor } from './fpv';

const COMMAND_FOV = 45;
const THIRD_FOV = 50;
const FIRST_FOV = 58;
/** Field of view through the sight: about 2x in third person, 4x in first. */
const THIRD_SIGHT_FOV = 27;
const FIRST_SIGHT_FOV = 15;

/** Circling the end of a match: room above a roof, and how many tiles the camera rises for each tile nearer to a building. */
const CIRCLE_CLEAR = 0.8;
const CIRCLE_CLIMB = 1.6;
/** Seconds a flight between two views takes, on the picture's own clock: slow when the match ends (toOrbit), then fast. */
const FLIGHT_S = { toUnit: 0.95, betweenUnits: 0.6, toCommand: 0.9, eye: 0.42, toDrone: 0.45, toOrbit: 0.6, fromOrbit: 1.6 } as const;
/** How fast the command camera catches up with panning and zooming (per second). */
const COMMAND_EASE = 13;
const NEAR_PLANE = { command: 0.1, unit: 0.03 } as const;
const FAR_PLANE = { command: 4000, unit: 900 } as const;
/** Screen up is north-west on the battlefield and north on the globe (direction of the eye from the ground, degrees). */
const GLOBE_PITCH = MathUtils.degToRad(87);
const AZIMUTH = { battlefield: 45, globe: 90 } as const;
const WALL_GAP = 0.12;
/** Over a roof or a ledge the near plane is all that needs room. */
const LEAST_GAP = 0.04;
/** Lower things (a garden wall) are looked over rather than backed away from. */
const STILE = 0.2;
/** The models' own boom frames the unit tightly; this keeps all of it above the bottom of the picture. */
const BOOM = { length: 1.35, height: 0.8 } as const;
/**
 * The driven unit stays in the picture however the player looks. Looking up, the camera stays behind it instead of sinking into the ground, and
 * goes down until the unit's roof is no farther below the middle of the picture than `roof` (share of half its height). Where the ground or another
 * hull stops it, it comes as near as `nearest` tiles until that share is `near`; what is still missing to `edge` the picture widens by.
 */
const KEEP = { roof: 0.55, near: 0.62, edge: 0.8, widest: 66, nearest: 0.5, step: 0.12, ease: 9 } as const;
const ROOF = 0.3;
/**
 * An upright screen shows little to the sides and has buttons over its lower part. From this width a height on, fully so at `full`, the camera
 * stands farther back by `back` and low enough that the unit's roof is `roof` below the middle: the unit then stands over the buttons.
 */
const UPRIGHT = { from: 1, full: 0.6, back: 1.5, roof: 0.16 } as const;
/** What another unit's bounding circle leaves for its body: half its length and half its width. */
const BODY = { long: 0.85, wide: 0.45 } as const;
/** Nothing solid comes nearer to a rider's eye than this. */
const EYE_ROOM = 0.6;
/** Damage of a shot that shakes its own crew (or its target) with full force. */
const FULL_SHOT = 90;
/** What a near miss is felt as, against a hit of the same shot. */
const FLINCH = 0.6;
/** Tiles at which a blast is felt half as hard as at its edge. */
const BLAST_REACH = { small: 2.2, large: 4 } as const;

class Rig implements CameraRig {
  readonly object = new Group();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly at = new Vector3();
  private readonly dir = new Vector3();
  private readonly turn = new Quaternion();
  private readonly fromAt = new Vector3();
  private readonly fromTurn = new Quaternion();
  private readonly pivot = new Vector3();
  private readonly side = new Vector3();
  private readonly look = new Matrix4();
  private readonly ahead = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly blocks: Block[] = [];
  private blockCount = 0;
  private fov = COMMAND_FOV;
  private fromFov = COMMAND_FOV;
  private mode: ViewMode | null = null;
  private followId: number | null = null;
  private flight = 1;
  private flightS = 1;
  private readonly hulls: Hull[] = [];
  private hullCount = 0;
  private reach = 0;
  private readonly feel = new Feel();
  private feltId: number | null = null;
  private shotTick = -1;
  private hitMs = 0;
  private blastMs = 0;
  /** Height the flight under way must rise to at its middle to pass over the buildings; null = not looked yet. */
  private hop: number | null = null;
  private readonly body = new Vector3();
  private readonly toPivot = new Vector3();
  private readonly right = new Vector3();
  private readonly shaken = new Quaternion();
  private readonly floorAt = (x: number, z: number): number => this.floor(x, z);
  private readonly solidAt = (x: number, z: number): number => this.solid(x, z);
  private sight = 0;
  private readonly back = new Vector3();
  /** 0 on a wide screen, 1 on a phone held upright. */
  private upright = 0;
  /** Degrees the picture is widened by to keep the unit in it. */
  private widened = 0;
  private snapNext = true;
  private orbiting = false;
  /** Ground under what the camera goes along with, smoothed: it flies on over a ridge instead of jumping. */
  private under: number | null = null;
  // Eased copy of the logical camera.
  private x = 0;
  private z = 0;
  private ground = 0;
  private zoomLog = 0;

  constructor(private readonly ctx: ModuleContext) {}

  get flying(): boolean {
    return this.flight < 1;
  }

  snap(): void {
    this.snapNext = true;
  }

  update(frame: Frame): void {
    const { view, camera, dt } = frame;
    const units = this.ctx.modules.units;
    const fpv = view.fpv ?? null;
    const rides = !!fpv || ((view.mode === 'third' || view.mode === 'first') && view.followId !== null && !!units?.pose(view.followId, this.pose));
    if (!rides && view.mode !== 'command' && view.followId === this.followId && (this.mode === 'third' || this.mode === 'first')) {
      // The unit has just been lost: stay and watch until the view moves on.
      this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z) + 0.25);
      camera.position.lerp(this.at, 1 - Math.exp(-4 * dt));
      this.settle(frame);
      return;
    }
    const mode: ViewMode = rides ? view.mode : 'command';
    const snap = this.snapNext || frame.reducedMotion;
    this.snapNext = false;

    if (this.mode !== null && (mode !== this.mode || (rides && view.followId !== this.followId))) this.depart(camera, mode);
    const orbit = rides ? null : (view.orbit ?? null);
    if (this.mode !== null && !!orbit !== this.orbiting) {
      this.depart(camera, mode);
      this.flightS = orbit ? FLIGHT_S.toOrbit : FLIGHT_S.fromOrbit;
    }
    this.orbiting = !!orbit;
    if (!orbit) this.under = null;
    if (snap) this.flight = 1;
    this.mode = mode;
    this.followId = view.followId;

    if (fpv && !this.goggles) {
      this.flightS = FLIGHT_S.toDrone;
      this.skim.forget();
      this.wide = this.lean = 0;
    }
    this.goggles = !!fpv;
    this.hover(frame, snap);
    if (fpv) this.soar(frame, fpv);
    else if (rides) this.ride(frame, mode === 'first', snap);
    else if (orbit) this.circle(frame, orbit);

    this.flight = Math.min(1, this.flight + dt / this.flightS);
    if (this.flight < 1) {
      const k = MathUtils.smootherstep(this.flight, 0, 1);
      // Up and over rather than through the hills.
      this.hop ??= Math.max(Math.min(1.2, this.fromAt.distanceTo(this.at) * 0.05), this.overRoofs(frame));
      const hop = Math.sin(Math.PI * k) * this.hop;
      camera.position.lerpVectors(this.fromAt, this.at, k);
      camera.position.y = Math.max(camera.position.y + hop, this.solid(camera.position.x, camera.position.z));
      camera.quaternion.slerpQuaternions(this.fromTurn, this.turn, k);
      this.lens(camera, MathUtils.lerp(this.fromFov, this.fov, k), rides && k > 0.6);
    } else {
      camera.position.copy(this.at);
      camera.quaternion.copy(this.turn);
      this.lens(camera, this.fov, rides);
    }
    this.settle(frame);
  }

  private settle({ camera, view }: Frame): void {
    camera.updateMatrixWorld();
    view.altitude = camera.position.y - this.ctx.terrain.heightAt(view.focusX, view.focusZ);
    view.globeBlend = this.ctx.modules.globe?.blendAt(view.altitude) ?? 0;
  }

  /** Start a flight from where the camera is now. */
  private depart(camera: Frame['camera'], mode: ViewMode): void {
    this.fromAt.copy(camera.position);
    this.fromTurn.copy(camera.quaternion);
    this.fromFov = camera.fov;
    this.flight = 0;
    this.hop = null;
    const onUnit = this.mode === 'third' || this.mode === 'first';
    this.flightS = mode === 'command' ? FLIGHT_S.toCommand : !onUnit ? FLIGHT_S.toUnit : mode !== this.mode ? FLIGHT_S.eye : FLIGHT_S.betweenUnits;
    if (!onUnit) this.reach = 0;
  }

  private lens(camera: Frame['camera'], fov: number, onUnit: boolean): void {
    const near = onUnit ? NEAR_PLANE.unit : NEAR_PLANE.command;
    const far = onUnit ? FAR_PLANE.unit : FAR_PLANE.command;
    if (camera.fov === fov && camera.near === near && camera.far === far) return;
    camera.fov = fov;
    camera.near = near;
    camera.far = far;
    camera.updateProjectionMatrix();
  }

  private floor(x: number, z: number): number {
    const { terrain } = this.ctx;
    return Math.max(terrain.heightAt(x, z), terrain.waterLevel) + WALL_GAP;
  }

  /** The same over rock, houses and walls: anywhere below is inside one of them. */
  private solid(x: number, z: number): number {
    return Math.max(this.floor(x, z), (this.ctx.terrain.solidAt?.(x, z) ?? -Infinity) + LEAST_GAP);
  }

  // -------------------------------------------------------------------------
  // Command view and globe: one distance from the ground to orbit
  // -------------------------------------------------------------------------

  private hover(frame: Frame, snap: boolean): void {
    const { cam, view, dt } = frame;
    const { terrain, modules } = this.ctx;
    const g = worldToGrid(cam.x, cam.y);
    const k = snap || this.mode !== 'command' ? 1 : 1 - Math.exp(-COMMAND_EASE * dt);
    // Round the Earth the short way, also over the line where the map begins again.
    const around = view.globeBlend > 0.4 ? (modules.globe?.tilesAround ?? 0) : 0;
    if (around) this.x += around * Math.round((g.x - this.x) / around);
    this.x += (g.x - this.x) * k;
    this.z += (g.y - this.z) * k;
    this.zoomLog += (Math.log(cam.zoom) - this.zoomLog) * k;
    const here = Math.max(terrain.heightAt(this.x, this.z), terrain.waterLevel);
    this.ground += (here - this.ground) * (snap ? 1 : 1 - Math.exp(-6 * dt));

    const zoom = Math.exp(this.zoomLog);
    let pitch = commandPitch(zoom);
    const distance = commandDistance({ viewH: cam.viewH, zoom }, MathUtils.degToRad(COMMAND_FOV));
    const blend = modules.globe?.blendAt(distance * Math.sin(pitch)) ?? 0;
    // Straight down on the finished globe, so that all of it is in the picture.
    pitch = MathUtils.lerp(pitch, Math.max(pitch, GLOBE_PITCH), MathUtils.smoothstep(blend, 0.45, 1));
    const azimuth = MathUtils.degToRad(MathUtils.lerp(AZIMUTH.battlefield, AZIMUTH.globe, MathUtils.smoothstep(blend, 0, modules.globe?.northAt ?? 0.8)));
    const flat = Math.cos(pitch) * distance;
    this.at.set(this.x + Math.cos(azimuth) * flat, this.ground + Math.sin(pitch) * distance, this.z + Math.sin(azimuth) * flat);
    this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z) + 0.5, this.solid(this.at.x, this.at.z));
    this.aimAt(this.ahead.set(this.x, this.ground, this.z));
    this.fov = COMMAND_FOV;
    view.focusX = this.x;
    view.focusZ = this.z;
  }

  /** Round a place at a steady height over it, never through a hill or a building that still stands beside it. */
  private circle(frame: Frame, { x, z, yaw, reach, rise, up }: NonNullable<Frame['view']['orbit']>): void {
    const floor = this.floor(x, z);
    this.under = up === undefined || this.under === null ? floor : this.under + (floor - this.under) * (1 - Math.exp(-5 * frame.dt));
    const ground = this.under;
    this.at.set(x + Math.cos(yaw) * reach, ground + rise, z + Math.sin(yaw) * reach);
    this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z) + 1.5, this.overBuildings(frame));
    this.aimAt(this.ahead.set(x, ground + 0.7 + (up ?? 0), z));
    frame.view.focusX = x;
    frame.view.focusZ = z;
  }

  /** Height that clears the buildings round the camera. It rises on the way to one, so that the camera climbs over instead of jumping. */
  private overBuildings(frame: Frame): number {
    let least = -Infinity;
    const b = this.roof;
    for (const list of [frame.structures, frame.remembered]) {
      for (const e of list) {
        this.block(e, e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE, b);
        const away = Math.hypot(Math.max(b.x0 - this.at.x, 0, this.at.x - b.x1), Math.max(b.z0 - this.at.z, 0, this.at.z - b.z1));
        least = Math.max(least, b.top + CIRCLE_CLEAR - away * CIRCLE_CLIMB);
      }
    }
    return least;
  }

  private aimAt(target: Vector3): void {
    this.turn.setFromRotationMatrix(this.look.lookAt(this.at, target, this.up));
  }

  // -------------------------------------------------------------------------
  // On a unit
  // -------------------------------------------------------------------------

  private ride(frame: Frame, first: boolean, snap: boolean): void {
    const { view, sim, dt } = frame;
    const p = this.pose;
    const unit = sim.getEntity(view.followId!);
    const anchors = unit && this.ctx.modules.units!.anchors(unit);
    const handling = HANDLING[anchors?.motion ?? 'tracked'];
    const cosP = Math.cos(view.lookPitch);
    this.dir.set(Math.cos(view.lookYaw) * cosP, Math.sin(view.lookPitch), Math.sin(view.lookYaw) * cosP);
    this.right.set(-Math.sin(view.lookYaw), 0, Math.cos(view.lookYaw));
    this.sight += (view.sight - this.sight) * (snap ? 1 : 1 - Math.exp(-14 * dt));
    view.focusX = p.x;
    view.focusZ = p.z;
    if (unit) this.shake(frame, unit, handling, first);
    const { feel } = this;

    if (first) {
      if (anchors) {
        const head = anchors.eyeOn === 'head';
        pointOnUnit(anchors.eye, anchors.eyeOn === 'hull' ? null : anchors.turretPivot, head ? view.lookYaw - p.yaw : lookTurn(this.dir, p), head ? view.lookPitch : 0, p, this.at);
        if (anchors.eyeOn === 'turret') this.at.y += standUp(this.dir, p);
      } else this.at.set(p.x, p.y + 0.5, p.z);
      this.at.addScaledVector(this.dir, feel.shove * 0.4);
      this.at.y += feel.lift * 0.5;
      this.gather(frame, this.at, EYE_ROOM);
      this.stepOut(p.x, p.z);
      this.at.y = Math.max(clearOfHulls(this.hulls, this.hullCount, this.at.x, this.at.y, this.at.z), this.floor(this.at.x, this.at.z));
      this.fov = MathUtils.lerp(FIRST_FOV, FIRST_SIGHT_FOV, this.sight) + feel.fov;
      // Slopes, engines and recoil are felt in the head, softened.
      this.lookOut(p.roll * Math.cos(view.lookYaw - p.yaw) * handling.leanFirst);
      return;
    }

    // Shorter at speed: the picture widens and the camera trails, but the unit keeps most of its size.
    this.upright = MathUtils.clamp((UPRIGHT.from - frame.camera.aspect) / (UPRIGHT.from - UPRIGHT.full), 0, 1);
    const boom = (anchors?.boomLength ?? 2) * BOOM.length * MathUtils.lerp(1, UPRIGHT.back, this.upright) * MathUtils.lerp(1, 0.72, this.sight) * (1 - 0.14 * Math.min(1, feel.pace));
    // Over the right shoulder, so the unit never hides what the crosshair is on.
    this.side.copy(this.right).multiplyScalar(Math.min(0.3, boom * 0.14) * (1 + this.sight * 0.6));
    this.body.set(p.x, p.y + (anchors?.boomHeight ?? 0.8) * BOOM.height, p.z);
    this.gather(frame, this.body, boom + 1);
    // The pivot trails behind the unit, but never into a wall beside it.
    this.toPivot.set(feel.trailX, 0, feel.trailZ).multiplyScalar(1 - this.sight * 0.6).add(this.side);
    const aside = this.toPivot.length();
    this.toPivot.divideScalar(-aside || 1);
    this.pivot.copy(this.body).addScaledVector(this.toPivot, -boomReach(this.body, this.toPivot, aside, this.blocks, this.blockCount, this.floorAt, 0, this.solidAt));

    const level = Math.min(view.lookPitch, 0);
    this.back.set(Math.cos(view.lookYaw) * Math.cos(level), Math.sin(level), Math.sin(view.lookYaw) * Math.cos(level));
    const free = boomReach(this.pivot, this.back, boom, this.blocks, this.blockCount, this.floorAt, undefined, this.solidAt);
    const roof = p.y + (unit ? (this.ctx.modules.units!.sizeOf(unit)?.height ?? ROOF) : ROOF);
    const open = this.downhill(Math.min(free, reachPastHulls(this.pivot, this.back, boom, this.hulls, this.hullCount)), view.lookPitch, roof);
    // In at once when a wall is in the way, quickly for a passing unit, and out again gently.
    if (snap || this.reach === 0) this.reach = open;
    else this.reach = Math.min(free, this.reach + (open - this.reach) * (1 - Math.exp((open < this.reach ? -22 : -4) * dt)));
    this.at.copy(this.pivot).addScaledVector(this.back, feel.shove - this.reach);
    this.at.y += feel.lift * 0.8;
    this.goDown(view.lookPitch, roof);
    this.at.y = Math.max(clearOfHulls(this.hulls, this.hullCount, this.at.x, this.at.y, this.at.z), this.floor(this.at.x, this.at.z));
    const widen = this.missing(view.lookPitch, roof);
    this.widened += (widen - this.widened) * (snap ? 1 : 1 - Math.exp(-KEEP.ease * dt));
    this.fov = MathUtils.lerp(THIRD_FOV + this.widened, THIRD_SIGHT_FOV, this.sight) + feel.fov;
    this.lookOut(p.roll * Math.cos(view.lookYaw - p.yaw) * handling.leanThird);
  }

  /** Out of a drone: low over the ground and over every roof, leaning into its turns, and down into its target once it is committed. */
  private soar(frame: Frame, fpv: NonNullable<Frame['view']['fpv']>): void {
    const { dt, nowMs, camera, view, reducedMotion: still } = frame;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const { x, z, dive } = fpv;
    view.focusX = x;
    view.focusZ = z;
    this.roofs(frame, x, z, fpv.over);
    let y = this.skim.update(dt, x, z, fpv.yaw, fpv.lookYaw, fpv.speed, this.floorAt, this.topAt);
    this.wide += ((fpv.boost && !still ? LENS.boost : 0) - this.wide) * ease(6);
    this.lean += ((still ? 0 : bankFor(fpv.turn)) - this.lean) * ease(8);
    this.fov = lensFor(camera.aspect, this.wide);
    let pitch = tiltFor(this.fov) + fpv.lookPitch;
    if (dive) {
      const k = 1 - MathUtils.smoothstep(dive.s, 0.1, 0.9);
      y = MathUtils.lerp(y, Math.max(dive.y, this.floor(x, z)), k);
      this.fall += (1 - this.fall) * ease(4);
      const down = Math.atan2(dive.y - y, Math.max(0.3, Math.hypot(dive.x - x, dive.z - z)));
      pitch = MathUtils.lerp(pitch, down, this.fall * 0.75);
    } else this.fall = 0;
    this.at.set(x, y, z);
    const shake = still ? 0 : 0.0016 * (fpv.boost ? 2 : 1);
    const t = nowMs / 1000;
    const yaw = fpv.lookYaw + Math.sin(t * 71) * shake;
    pitch += Math.sin(t * 93) * shake;
    this.dir.set(Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), Math.sin(yaw) * Math.cos(pitch));
    this.aimAt(this.ahead.copy(this.at).add(this.dir));
    this.turn.premultiply(this.shaken.setFromAxisAngle(this.dir, this.lean));
  }
  private readonly skim = new Skim();
  private goggles = false;
  private wide = 0;
  private lean = 0;
  private fall = 0;

  /** Buildings that the drone may come over in the next second and a half, but for the one it is meant to hit. */
  private roofs(frame: Frame, x: number, z: number, but: number | null): void {
    this.blockCount = 0;
    const room = 7;
    for (const list of [frame.structures, frame.remembered])
      for (const e of list) {
        const [x0, z0] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
        if (e.id === but || x < x0 - room || x > x0 + e.tileW + room || z < z0 - room || z > z0 + e.tileH + room) continue;
        this.block(e, x0, z0, (this.blocks[this.blockCount++] ??= { x0: 0, z0: 0, x1: 0, z1: 0, top: 0 }));
      }
  }

  private readonly topAt = (x: number, z: number): number => {
    let top = this.ctx.terrain.solidAt?.(x, z) ?? -Infinity;
    for (let i = 0; i < this.blockCount; i++) {
      const b = this.blocks[i];
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) top = Math.max(top, b.top);
    }
    return top;
  };

  /** How far before the camera the unit is, along the look on the ground. */
  private ahead2d(): number {
    const { dir, pose: p, at } = this;
    return Math.max(0.05, ((p.x - at.x) * dir.x + (p.z - at.z) * dir.z) / Math.hypot(dir.x, dir.z));
  }

  /** With rising ground at the unit's back the camera would climb it until only the view beyond the unit is left: the reach from which its roof still shows. */
  private downhill(reach: number, pitch: number, roof: number): number {
    const { pivot, back, hulls, hullCount } = this;
    const flat = Math.hypot(back.x, back.z);
    const most = Math.tan(Math.atan(KEEP.near * Math.tan(MathUtils.degToRad(THIRD_FOV / 2))) - pitch);
    let best = Math.min(reach, KEEP.nearest);
    let least = Infinity;
    for (let d = reach; d > KEEP.nearest; d -= KEEP.step) {
      const [x, z] = [pivot.x - back.x * d, pivot.z - back.z * d];
      const low = Math.max(this.floor(x, z), roof + d * flat * most);
      const over = (clearOfHulls(hulls, hullCount, x, low, z) - roof) / (d * flat) - most;
      if (over < 0.01) return d;
      if (over >= least) continue;
      least = over;
      best = d;
    }
    return best;
  }

  /** Lower the camera until the unit's roof is inside the picture, unless that would end in a building. */
  private goDown(pitch: number, roof: number): void {
    const { at } = this;
    const below = Math.atan(MathUtils.lerp(KEEP.roof, UPRIGHT.roof, this.upright) * Math.tan(MathUtils.degToRad(THIRD_FOV / 2)));
    const most = roof + this.ahead2d() * Math.tan(below - pitch);
    if (at.y <= most) return;
    const y = at.y;
    at.y = MathUtils.lerp(Math.max(most, this.solid(at.x, at.z)), y, this.sight);
    for (let i = 0; i < this.blockCount; i++) if (insideBlock(this.blocks[i], at.x, at.y, at.z)) at.y = y;
  }

  /** Degrees the picture has to widen by for the roof to be in it. */
  private missing(pitch: number, roof: number): number {
    const below = pitch + Math.atan2(this.at.y - roof, this.ahead2d());
    if (below <= 0) return 0;
    const half = Math.atan(Math.tan(Math.min(below, 1.2)) / KEEP.edge);
    return MathUtils.clamp(MathUtils.radToDeg(half) * 2 - THIRD_FOV, 0, KEEP.widest - THIRD_FOV);
  }

  /** Turn the camera along the look, leaning by `lean` and shaken by the ride. */
  private lookOut(lean: number): void {
    const { feel } = this;
    this.aimAt(this.ahead.copy(this.at).add(this.dir));
    this.shaken.setFromAxisAngle(this.dir, lean * (1 - this.sight * 0.5) + feel.roll);
    this.turn.premultiply(this.shaken);
    this.shaken.setFromAxisAngle(this.right, feel.pitch);
    this.turn.premultiply(this.shaken);
    this.shaken.setFromAxisAngle(this.up, -feel.yaw);
    this.turn.premultiply(this.shaken);
  }

  /** Everything that throws the rider about this frame. */
  private shake(frame: Frame, unit: Entity, handling: Handling, first: boolean): void {
    const { feel } = this;
    const { fx, sim, nowMs, view } = frame;
    const p = this.pose;
    const hit = fx.hits.get(unit.id) ?? 0;
    if (this.feltId !== unit.id || frame.reducedMotion) {
      this.feltId = unit.id;
      feel.reset();
      this.shotTick = unit.lastFireTick;
      this.hitMs = hit;
      this.blastMs = this.incomingMs = nowMs;
      this.coming.length = 0;
      if (frame.reducedMotion) return;
    }
    const def = sim.getUnitDef(unit);
    if (unit.lastFireTick > this.shotTick) feel.shot(MathUtils.clamp((def?.weapon?.damage ?? 0) / FULL_SHOT, 0.07, 1.2), handling);
    this.shotTick = unit.lastFireTick;
    if (hit > this.hitMs) {
      this.hitMs = hit;
      let known = false;
      for (const s of fx.shots) known ||= s.targetId === unit.id && s.bornMs > this.incomingMs;
      // A burst beside it, fire or gas: no direction to throw the rider in.
      if (!known) feel.struck(0.3, 0, handling);
    }
    this.incoming(frame, unit, handling);
    let latest = this.blastMs;
    for (const d of fx.deaths) {
      if (d.bornMs <= this.blastMs) continue;
      latest = Math.max(latest, d.bornMs);
      const large = d.size === 'large';
      this.blast(frame, d.x / SUBTILES_PER_TILE, d.y / SUBTILES_PER_TILE, large ? BLAST_REACH.large : BLAST_REACH.small, large ? 1 : 0.6, handling);
    }
    for (const s of fx.strikes) {
      if (s.bornMs <= this.blastMs) continue;
      latest = Math.max(latest, s.bornMs);
      this.blast(frame, s.x + 0.5, s.y + 0.5, s.radiusTiles * 2, 1.6, handling);
    }
    this.blastMs = latest;

    const r = this.felt;
    [r.x, r.y, r.z, r.pitch, r.lookYaw] = [p.x, p.y, p.z, p.pitch, view.lookYaw];
    r.topSpeed = ((def?.speed ?? 20) * TICK_RATE_HZ) / SUBTILES_PER_TILE;
    feel.update(frame.dt, r, handling, first, this.sight);
  }
  private readonly felt = { x: 0, y: 0, z: 0, pitch: 0, lookYaw: 0, topSpeed: 1 };

  /** Shots at this unit throw it about as they land; those that only pass, or burst close by, make its rider flinch. */
  private incoming(frame: Frame, unit: Entity, handling: Handling): void {
    const { fx, nowMs, view } = frame;
    const p = this.pose;
    let latest = this.incomingMs;
    for (const s of fx.shots) {
      if (s.bornMs <= this.incomingMs) continue;
      latest = Math.max(latest, s.bornMs);
      const shooter = frame.sim.getEntity(s.shooterId);
      if (s.shooterId === unit.id || !shooter || !frame.sim.isHostile(frame.localNationId, shooter.ownerId)) continue;
      const [ax, az, bx, bz] = [s.fromX / SUBTILES_PER_TILE, s.fromY / SUBTILES_PER_TILE, s.toX / SUBTILES_PER_TILE, s.toY / SUBTILES_PER_TILE];
      const flight = flightS(s.warhead, Math.hypot(bx - ax, bz - az)) * 1000;
      const hits = s.targetId === unit.id;
      const pass = passing(ax, az, bx, bz, p.x, p.z, this.passed);
      const force = hits ? MathUtils.clamp(s.damage / FULL_SHOT, 0.12, 1) : closeness(s.warhead, s.damage, pass, Math.hypot(bx - p.x, bz - p.z)) * FLINCH;
      if (force > 0.02 && this.coming.length < 24) this.coming.push({ atMs: s.bornMs + flight * (hits || s.warhead === 'he_shell' ? 1 : pass.along), force, yaw: Math.atan2(az - p.z, ax - p.x) });
    }
    this.incomingMs = latest;
    for (let i = this.coming.length - 1; i >= 0; i--) {
      const c = this.coming[i];
      if (c.atMs > nowMs) continue;
      this.feel.struck(c.force, c.yaw - view.lookYaw, handling);
      this.coming.splice(i, 1);
    }
  }
  private incomingMs = 0;
  private readonly coming: { atMs: number; force: number; yaw: number }[] = [];
  private readonly passed: Pass = { x: 0, z: 0, miss: 0, along: 0 };

  /** A blast in sight, felt less with distance. */
  private blast(frame: Frame, x: number, z: number, reach: number, force: number, handling: Handling): void {
    if (!frame.seesPoint(x, z)) return;
    const [dx, dz] = [x - this.pose.x, z - this.pose.z];
    const near = force / (1 + (dx * dx + dz * dz) / (reach * reach));
    if (near > 0.03) this.feel.struck(near, Math.atan2(dz, dx) - frame.view.lookYaw, handling);
  }

  /**
   * Buildings and other units within `room` of a point. Over a shoulder only an enemy is in the camera's way: a friend there fades out of the
   * picture (units/wayClear.ts), and backing off from him would end so near and high that the driven unit is half below the picture.
   */
  private gather(frame: Frame, at: Readonly<Vector3>, room: number): void {
    this.blockCount = this.hullCount = 0;
    for (const list of [frame.structures, frame.remembered]) {
      for (const e of list) {
        const x0 = e.x / SUBTILES_PER_TILE;
        const z0 = e.y / SUBTILES_PER_TILE;
        if (at.x < x0 - room || at.x > x0 + e.tileW + room || at.z < z0 - room || at.z > z0 + e.tileH + room) continue;
        this.block(e, x0, z0, (this.blocks[this.blockCount++] ??= { x0: 0, z0: 0, x1: 0, z1: 0, top: 0 }));
      }
    }
    const units = this.ctx.modules.units!;
    const p = this.other;
    const over = frame.view.mode === 'third';
    for (const e of frame.units) {
      if (e.id === frame.view.followId || (over && frame.relationOf(e.ownerId) !== 'enemy')) continue;
      if (Math.abs(e.x / SUBTILES_PER_TILE - at.x) > room + 1.5 || Math.abs(e.y / SUBTILES_PER_TILE - at.z) > room + 1.5) continue;
      const size = units.sizeOf(e);
      if (!size || !units.pose(e.id, p)) continue;
      const h = (this.hulls[this.hullCount++] ??= { x: 0, z: 0, c: 1, s: 0, long: 0, wide: 0, base: 0, top: 0 });
      [h.x, h.z, h.c, h.s] = [p.x, p.z, Math.cos(p.yaw), Math.sin(p.yaw)];
      [h.long, h.wide, h.base, h.top] = [size.radius * BODY.long, size.radius * BODY.wide, p.y, p.y + size.height];
    }
  }
  private readonly other: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };

  private block(e: { typeId: string; tileW: number; tileH: number }, x0: number, z0: number, b: Block): void {
    b.x0 = x0 + 0.12;
    b.z0 = z0 + 0.12;
    b.x1 = x0 + e.tileW - 0.12;
    b.z1 = z0 + e.tileH - 0.12;
    b.top = this.ctx.terrain.heightAt(x0 + e.tileW / 2, z0 + e.tileH / 2) + (this.ctx.modules.structures?.heightOf(e.typeId) ?? 1) + WALL_GAP;
  }

  /** An eye far out on the bow or in a cab may reach into a wall its unit only touches: back it out towards the unit. */
  private stepOut(x: number, z: number): void {
    for (let i = 0; i < this.blockCount; i++) {
      const b = this.blocks[i];
      for (let n = 0; n < 8 && insideBlock(b, this.at.x, this.at.y, this.at.z); n++) {
        this.at.x += (x - this.at.x) * 0.25;
        this.at.z += (z - this.at.z) * 0.25;
      }
    }
    for (let n = 0; n < 8 && this.solid(this.at.x, this.at.z) > this.at.y + STILE; n++) {
      this.at.x += (x - this.at.x) * 0.25;
      this.at.z += (z - this.at.z) * 0.25;
    }
    const over = this.solid(this.at.x, this.at.z);
    if (over <= this.at.y + STILE) this.at.y = Math.max(this.at.y, over);
  }

  /** How much higher than its straight line a flight must be at its middle to pass over the buildings under it. */
  private overRoofs(frame: Frame): number {
    let hop = 0;
    const [from, to] = [this.fromAt, this.at];
    const b = this.roof;
    for (let k = 0.1; k < 0.91; k += 0.04) {
      const short = this.solid(MathUtils.lerp(from.x, to.x, k), MathUtils.lerp(from.z, to.z, k)) - MathUtils.lerp(from.y, to.y, k);
      if (short > 0) hop = Math.max(hop, short / Math.sin(Math.PI * k));
    }
    for (const e of frame.structures) {
      const [x0, z0] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
      this.block(e, x0, z0, b);
      for (let k = 0.08; k < 0.95; k += 0.04) {
        const y = MathUtils.lerp(from.y, to.y, k);
        if (y > b.top + WALL_GAP || !insideBlock(b, MathUtils.lerp(from.x, to.x, k), y, MathUtils.lerp(from.z, to.z, k))) continue;
        hop = Math.max(hop, (b.top + WALL_GAP - y) / Math.sin(Math.PI * k));
      }
    }
    return Math.min(hop, 6);
  }
  private readonly roof: Block = { x0: 0, z0: 0, x1: 0, z1: 0, top: 0 };

  dispose(): void {}
}

export function create(ctx: ModuleContext): CameraRig {
  return new Rig(ctx);
}
