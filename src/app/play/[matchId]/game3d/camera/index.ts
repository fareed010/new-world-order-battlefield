/** Camera module, first version: one eased pose per view mode. Loop 9 builds the real rig. */

import { Group, MathUtils, Vector3 } from 'three';
import { TILE_W, focusOffset, worldToGrid } from '../../game/iso';
import type { CameraRig, Frame, ModuleContext, UnitPose } from '../contract';

const COMMAND_PITCH = MathUtils.degToRad(48);
/** CSS px per tile at zoom 1 across the screen: a tile's diagonal is TILE_W px in the 2D view. */
const PX_PER_TILE = TILE_W / Math.SQRT2;
const EASE_PER_SECOND = 5;

class SimpleRig implements CameraRig {
  readonly object = new Group();
  private readonly eye = new Vector3();
  private readonly target = new Vector3();
  private readonly look = new Vector3();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private snapNext = true;

  constructor(private readonly ctx: ModuleContext) {}

  snap(): void {
    this.snapNext = true;
  }

  update(frame: Frame): void {
    const { view, camera } = frame;
    const units = this.ctx.modules.units;
    const following = (view.mode === 'third' || view.mode === 'first') && view.followId !== null && units?.pose(view.followId, this.pose);
    if (following) this.follow(frame);
    else if (view.mode === 'globe') this.orbit(frame);
    else this.command(frame);

    const k = this.snapNext || frame.reducedMotion ? 1 : 1 - Math.exp(-EASE_PER_SECOND * frame.dt);
    this.snapNext = false;
    camera.position.lerp(this.eye, k);
    this.look.lerp(this.target, k);
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
    view.altitude = camera.position.y - this.ctx.terrain.heightAt(view.focusX, view.focusZ);
    view.globeBlend = this.ctx.modules.globe?.blendAt(view.altitude) ?? 0;
  }

  private follow({ view, sim }: Frame): void {
    const p = this.pose;
    const e = sim.getEntity(view.followId!);
    const a = this.ctx.modules.units!.anchors(e?.typeId ?? '');
    const yaw = view.lookYaw;
    const dirX = Math.cos(yaw) * Math.cos(view.lookPitch);
    const dirY = Math.sin(view.lookPitch);
    const dirZ = Math.sin(yaw) * Math.cos(view.lookPitch);
    view.focusX = p.x;
    view.focusZ = p.z;
    if (view.mode === 'first') {
      const eyeY = a?.eye.y ?? 0.5;
      const eyeX = a?.eye.x ?? 0;
      this.eye.set(p.x + Math.cos(p.yaw) * eyeX, p.y + eyeY, p.z + Math.sin(p.yaw) * eyeX);
    } else {
      const back = a?.boomLength ?? 3;
      this.eye.set(p.x - dirX * back, p.y + (a?.boomHeight ?? 1.2) - dirY * back, p.z - dirZ * back);
      this.eye.y = Math.max(this.eye.y, this.ctx.terrain.heightAt(this.eye.x, this.eye.z) + 0.2);
    }
    this.target.set(this.eye.x + dirX * 10, this.eye.y + dirY * 10, this.eye.z + dirZ * 10);
  }

  /** The 2D camera's centre and scale, from the same side (south-east, looking north-west). */
  private command({ cam, camera, view }: Frame): void {
    const off = focusOffset(cam);
    const g = worldToGrid(cam.x + off.x, cam.y + off.y);
    view.focusX = g.x;
    view.focusZ = g.y;
    const distance = cam.viewH / (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * PX_PER_TILE * cam.zoom);
    const flat = (Math.cos(COMMAND_PITCH) * distance) / Math.SQRT2;
    this.target.set(g.x, this.ctx.terrain.heightAt(g.x, g.y), g.y);
    this.eye.set(g.x + flat, this.target.y + Math.sin(COMMAND_PITCH) * distance, g.y + flat);
  }

  private orbit({ view }: Frame): void {
    const size = Math.max(this.ctx.width, this.ctx.height);
    view.focusX = this.ctx.width / 2;
    view.focusZ = this.ctx.height / 2;
    this.target.set(view.focusX, -size * 3, view.focusZ);
    this.eye.set(view.focusX, size * 7, view.focusZ + size * 3);
  }

  dispose(): void {}
}

export function create(ctx: ModuleContext): CameraRig {
  return new SimpleRig(ctx);
}
