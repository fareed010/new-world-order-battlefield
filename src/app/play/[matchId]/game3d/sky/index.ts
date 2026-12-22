/** Sky module, first version: a sun with soft shadows, sky light and haze. Loop 8 builds the real one. */

import { Color, DirectionalLight, Fog, Group, HemisphereLight } from 'three';
import type { Frame, Module3D, ModuleContext } from '../contract';

const SKY = 0x9db4c8;
const SHADOW_MAP: Readonly<Record<ModuleContext['quality'], number>> = { low: 1024, medium: 2048, high: 4096 };

class DaySky implements Module3D {
  readonly object = new Group();
  private readonly sun = new DirectionalLight(0xfff0d8, 3.2);
  private readonly ambient = new HemisphereLight(0xbcd4ee, 0x5a4a38, 1.4);
  private readonly haze = new Fog(SKY, 60, 400);
  private readonly background = new Color(SKY);
  private reach = 0;

  constructor(private readonly ctx: ModuleContext) {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(SHADOW_MAP[ctx.quality]);
    this.sun.shadow.normalBias = 0.015;
    this.object.add(this.sun, this.sun.target, this.ambient);
    ctx.scene.background = this.background;
    ctx.scene.fog = this.haze;
  }

  update({ view }: Frame): void {
    const space = view.mode === 'globe';
    this.background.set(space ? 0x02040a : SKY);
    this.haze.near = space ? 1e6 : Math.max(60, view.altitude * 3);
    this.haze.far = space ? 2e6 : Math.max(400, view.altitude * 12);
    // Shadows cover what the camera can see around its focus: tight at eye level, wide from above.
    const reach = Math.min(120, Math.max(12, view.altitude * 1.6));
    const y = this.ctx.terrain.heightAt(view.focusX, view.focusZ);
    this.sun.target.position.set(view.focusX, y, view.focusZ);
    this.sun.position.copy(this.ctx.env.sunDirection).multiplyScalar(reach * 2).add(this.sun.target.position);
    if (Math.abs(reach - this.reach) < reach * 0.05) return;
    this.reach = reach;
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -reach;
    box.right = box.top = reach;
    box.near = 0.1;
    box.far = reach * 4;
    box.updateProjectionMatrix();
  }

  dispose(): void {
    this.ctx.scene.background = null;
    this.ctx.scene.fog = null;
    this.sun.dispose();
    this.ambient.dispose();
  }
}

export function create(ctx: ModuleContext): Module3D {
  return new DaySky(ctx);
}
