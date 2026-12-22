/**
 * Camera module: one camera for every view. The command view hangs over the logical 2D camera and climbs
 * with its zoom until the Earth curves away; 'third' rides a boom behind a unit and 'first' looks out of
 * it. Changing view flies there from wherever the camera is; nothing ever cuts unless motion is reduced.
 */

import { Group, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import { commandDistance, commandPitch, worldToGrid } from '../commandCamera';
import type { CameraRig, Frame, ModuleContext, UnitPose, ViewMode } from '../contract';
import { pointOnUnit } from '../unitPoint';
import { boomReach, type Block } from './boom';

const COMMAND_FOV = 45;
const THIRD_FOV = 50;
const FIRST_FOV = 58;
/** Field of view through the sight: about 2x in third person, 4x in first. */
const THIRD_SIGHT_FOV = 27;
const FIRST_SIGHT_FOV = 15;

/** Seconds a flight between two views takes. */
const FLIGHT_S = { toUnit: 0.95, betweenUnits: 0.6, toCommand: 0.9, eye: 0.42 } as const;
/** How fast the command camera catches up with panning and zooming (per second). */
const COMMAND_EASE = 13;
const NEAR_PLANE = { command: 0.1, unit: 0.03 } as const;
const FAR_PLANE = { command: 4000, unit: 900 } as const;
/** Screen up is north-west on the battlefield and north on the globe (direction of the eye from the ground, degrees). */
const AZIMUTH = { battlefield: 45, globe: 90 } as const;
const WALL_GAP = 0.12;
/** The models' own boom frames the unit tightly; this keeps all of it above the bottom of the picture. */
const BOOM = { length: 1.35, height: 0.8 } as const;

class Rig implements CameraRig {
  readonly object = new Group();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly at = new Vector3();
  private readonly dir = new Vector3();
  private readonly turn = new Quaternion();
  private readonly fromAt = new Vector3();
  private readonly fromTurn = new Quaternion();
  private readonly tilt = new Quaternion();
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
  private reach = 0;
  private sight = 0;
  private snapNext = true;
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
    const rides = (view.mode === 'third' || view.mode === 'first') && view.followId !== null && !!units?.pose(view.followId, this.pose);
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
    if (snap) this.flight = 1;
    this.mode = mode;
    this.followId = view.followId;

    this.hover(frame, snap);
    if (rides) this.ride(frame, mode === 'first', snap);

    this.flight = Math.min(1, this.flight + dt / this.flightS);
    if (this.flight < 1) {
      const k = MathUtils.smootherstep(this.flight, 0, 1);
      // Up and over rather than through the hills.
      const hop = Math.sin(Math.PI * k) * Math.min(1.2, this.fromAt.distanceTo(this.at) * 0.05);
      camera.position.lerpVectors(this.fromAt, this.at, k);
      camera.position.y = Math.max(camera.position.y + hop, this.floor(camera.position.x, camera.position.z));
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

  // -------------------------------------------------------------------------
  // Command view and globe: one distance from the ground to orbit
  // -------------------------------------------------------------------------

  private hover(frame: Frame, snap: boolean): void {
    const { cam, view, dt } = frame;
    const { terrain, modules } = this.ctx;
    const g = worldToGrid(cam.x, cam.y);
    const k = snap || this.mode !== 'command' ? 1 : 1 - Math.exp(-COMMAND_EASE * dt);
    this.x += (g.x - this.x) * k;
    this.z += (g.y - this.z) * k;
    this.zoomLog += (Math.log(cam.zoom) - this.zoomLog) * k;
    const here = Math.max(terrain.heightAt(this.x, this.z), terrain.waterLevel);
    this.ground += (here - this.ground) * (snap ? 1 : 1 - Math.exp(-6 * dt));

    const zoom = Math.exp(this.zoomLog);
    const pitch = commandPitch(zoom);
    const distance = commandDistance({ viewH: cam.viewH, zoom }, MathUtils.degToRad(COMMAND_FOV));
    const blend = modules.globe?.blendAt(distance * Math.sin(pitch)) ?? 0;
    const azimuth = MathUtils.degToRad(MathUtils.lerp(AZIMUTH.battlefield, AZIMUTH.globe, MathUtils.smoothstep(blend, 0, 0.8)));
    const flat = Math.cos(pitch) * distance;
    this.at.set(this.x + Math.cos(azimuth) * flat, this.ground + Math.sin(pitch) * distance, this.z + Math.sin(azimuth) * flat);
    this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z) + 0.5);
    this.aimAt(this.ahead.set(this.x, this.ground, this.z));
    this.fov = COMMAND_FOV;
    view.focusX = this.x;
    view.focusZ = this.z;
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
    const anchors = this.ctx.modules.units!.anchors(sim.getEntity(view.followId!)?.typeId ?? '');
    const cosP = Math.cos(view.lookPitch);
    this.dir.set(Math.cos(view.lookYaw) * cosP, Math.sin(view.lookPitch), Math.sin(view.lookYaw) * cosP);
    this.sight += (view.sight - this.sight) * (snap ? 1 : 1 - Math.exp(-14 * dt));
    view.focusX = p.x;
    view.focusZ = p.z;

    if (first) {
      if (anchors) {
        const head = anchors.eyeOn === 'head';
        pointOnUnit(anchors.eye, anchors.eyeOn === 'hull' ? null : anchors.turretPivot, head ? view.lookYaw - p.yaw : p.turretYaw, head ? view.lookPitch : 0, p, this.at);
      } else this.at.set(p.x, p.y + 0.5, p.z);
      this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z));
      this.fov = MathUtils.lerp(FIRST_FOV, FIRST_SIGHT_FOV, this.sight);
      this.aimAt(this.ahead.copy(this.at).add(this.dir));
      // Slopes, engines and recoil are felt in the head, softened.
      this.tilt.setFromAxisAngle(this.dir, p.roll * Math.cos(view.lookYaw - p.yaw) * 0.45);
      this.turn.premultiply(this.tilt);
      return;
    }

    const boom = (anchors?.boomLength ?? 2) * BOOM.length * MathUtils.lerp(1, 0.72, this.sight);
    // Over the right shoulder, so the unit never hides what the crosshair is on.
    this.side.set(-Math.sin(view.lookYaw), 0, Math.cos(view.lookYaw)).multiplyScalar(Math.min(0.3, boom * 0.14) * (1 + this.sight * 0.6));
    this.pivot.set(p.x, p.y + (anchors?.boomHeight ?? 0.8) * BOOM.height, p.z).add(this.side);
    this.gather(frame, boom);
    const free = boomReach(this.pivot, this.dir, boom, this.blocks, this.blockCount, (x, z) => this.floor(x, z));
    // In at once when something is in the way, out again gently.
    this.reach = free < this.reach || snap || this.reach === 0 ? free : this.reach + (free - this.reach) * (1 - Math.exp(-4 * dt));
    this.at.copy(this.pivot).addScaledVector(this.dir, -this.reach);
    this.at.y = Math.max(this.at.y, this.floor(this.at.x, this.at.z));
    this.fov = MathUtils.lerp(THIRD_FOV, THIRD_SIGHT_FOV, this.sight);
    this.aimAt(this.ahead.copy(this.at).add(this.dir));
  }

  /** Buildings near enough to be in the way of the boom. */
  private gather(frame: Frame, boom: number): void {
    const heights = this.ctx.modules.structures;
    this.blockCount = 0;
    for (const list of [frame.structures, frame.remembered]) {
      for (const e of list) {
        const x0 = e.x / SUBTILES_PER_TILE;
        const z0 = e.y / SUBTILES_PER_TILE;
        if (this.pivot.x < x0 - boom || this.pivot.x > x0 + e.tileW + boom || this.pivot.z < z0 - boom || this.pivot.z > z0 + e.tileH + boom) continue;
        const b = (this.blocks[this.blockCount] ??= { x0: 0, z0: 0, x1: 0, z1: 0, top: 0 });
        this.blockCount++;
        b.x0 = x0 + 0.12;
        b.z0 = z0 + 0.12;
        b.x1 = x0 + e.tileW - 0.12;
        b.z1 = z0 + e.tileH - 0.12;
        b.top = this.ctx.terrain.heightAt((x0 + x0 + e.tileW) / 2, (z0 + z0 + e.tileH) / 2) + (heights?.heightOf(e.typeId) ?? 1) + WALL_GAP;
      }
    }
  }

  dispose(): void {}
}

export function create(ctx: ModuleContext): CameraRig {
  return new Rig(ctx);
}
