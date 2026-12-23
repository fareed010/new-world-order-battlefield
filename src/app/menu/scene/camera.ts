/** The camera of the menu: it leans a little to and fro before the picture, and climbs away over the base when the menu looks at the Earth. */

import { MathUtils, Vector3, type Group } from 'three';
import type { CameraRig, Frame, ModuleContext, ModuleExports } from '@/app/play/[matchId]/game3d/contract';
import { placer } from './cast';
import { Dressing } from './dressing';
import { coverFov, shapeFor, type Poster } from './poster';
import type { MenuNation } from './posters';

/** Seconds of one sway to the side, and of one up and down; tiles it goes each way. */
const SWAY = { side: 47, rise: 31, sideways: 0.075, up: 0.022, ahead: 0.05 } as const;
/** Seconds until the sway has its full width: it starts from exactly the still. */
const EASE_IN_S = 9;
export const CLIMB_S = 1.7;
/** Tiles the camera ends above the base and behind where it stood, and how far ahead it then looks. */
const CLIMB = { up: 46, back: 6, ahead: 9 } as const;
/** Never nearer to the ground than this. */
const LEAST_UP = 0.08;

export class MenuCamera implements CameraRig {
  readonly object: Group;
  readonly ready: Promise<void>;
  private readonly dressing: Dressing;
  readonly flying = false;
  /** The camera stands where the still was taken from. */
  still = false;
  private time = 0;
  private climbing = false;
  /** 0 = before the picture, 1 = high over the base. */
  private climbed = 0;
  private readonly place: ReturnType<typeof placer>;
  private readonly eye = new Vector3();
  private readonly look = new Vector3();
  /** Known once the buildings have levelled their ground. */
  private floor: number | null = null;

  constructor(
    private readonly ctx: ModuleContext,
    private readonly poster: Poster,
    nation: MenuNation,
  ) {
    this.place = placer(poster);
    this.dressing = new Dressing(nation, poster, ctx.terrain, ctx.env, ctx.reducedMotion, () => ctx.modules.units);
    this.ready = this.dressing.ready;
    this.object = this.dressing.object;
  }

  climb(up: boolean): void {
    this.climbing = up;
  }

  snap(): void {}

  update({ camera, view, viewW, viewH, dpr, dt }: Frame): void {
    this.floor ??= this.ctx.terrain.heightAt(this.poster.origin[0], this.poster.origin[1]);
    const aspect = viewW / Math.max(1, viewH);
    const shape = shapeFor(aspect);
    const shot = this.poster[shape];
    if (!this.still) this.time += dt;
    this.climbed = MathUtils.clamp(this.climbed + ((this.climbing ? 1 : -1) * dt) / CLIMB_S, 0, 1);
    const t = this.time;
    const wide = MathUtils.smoothstep(t, 0, EASE_IN_S);
    const side = Math.sin((t * 2 * Math.PI) / SWAY.side) * SWAY.sideways * wide;
    const rise = Math.sin((t * 2 * Math.PI) / SWAY.rise) * SWAY.up * wide;
    const ahead = Math.sin((t * 2 * Math.PI) / (SWAY.side * 1.6)) * SWAY.ahead * wide;
    // Slow off the ground, then away.
    const k = this.climbed * this.climbed * this.climbed;
    const turn = MathUtils.smoothstep(this.climbed, 0, 0.75);

    this.put(this.eye, shot.eye[0] + ahead - CLIMB.back * k, shot.eye[1] + side, shot.eye[2] + rise + CLIMB.up * k);
    const { x, z } = this.eye;
    this.eye.y = Math.max(this.eye.y, this.ctx.terrain.heightAt(x, z) + LEAST_UP);
    this.put(this.look, MathUtils.lerp(shot.look[0], CLIMB.ahead, turn), shot.look[1] + side * 0.35, shot.look[2] * (1 - turn));
    camera.position.copy(this.eye);
    camera.fov = coverFov(shot, shape, aspect);
    camera.near = 0.03;
    camera.far = 900;
    camera.updateProjectionMatrix();
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
    view.focusX = this.look.x;
    view.focusZ = this.look.z;
    view.lookYaw = Math.atan2(this.look.z - this.eye.z, this.look.x - this.eye.x);
    view.altitude = Math.max(0.3, this.eye.y - this.ctx.terrain.heightAt(x, z));
    view.globeBlend = 0;
    this.dressing.update(this.still ? 0 : dt, this.eye, viewH * dpr);
  }

  private put(out: Vector3, ahead: number, right: number, up: number): void {
    const { x, z } = this.place([ahead, right]);
    out.set(x, this.floor! + up, z);
  }

  dispose(): void {
    this.dressing.dispose();
  }
}

export const cameraModule = (nation: MenuNation, poster: Poster, made: (camera: MenuCamera) => void): ModuleExports<'camera'> => ({
  create: (ctx) => {
    const camera = new MenuCamera(ctx, poster, nation);
    made(camera);
    return camera;
  },
});
