/** Effects module, first version: glowing puffs at muzzles, impacts, deaths and strikes. Loop 8 builds the real ones. */

import { Color, InstancedMesh, MeshBasicMaterial, Object3D, SphereGeometry } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import type { Frame, Module3D, ModuleContext } from '../contract';

const CAPACITY = 512;
const MUZZLE_MS = 90;
const IMPACT_MS = 280;
const DEATH_MS = 700;
const STRIKE_MS = 1500;
const FIRE = 0xffa040;

class PuffFx implements Module3D {
  readonly object: InstancedMesh<SphereGeometry, MeshBasicMaterial>;
  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private n = 0;

  constructor(private readonly ctx: ModuleContext) {
    this.object = new InstancedMesh(new SphereGeometry(1, 12, 8), new MeshBasicMaterial(), CAPACITY);
    this.object.frustumCulled = false;
    this.object.count = 0;
  }

  /** A puff that swells and burns out over `life` ms. */
  private puff(x: number, z: number, up: number, age: number, life: number, radius: number): void {
    if (age < 0 || age >= life || this.n === CAPACITY) return;
    const t = age / life;
    this.dummy.position.set(x, this.ctx.terrain.heightAt(x, z) + up, z);
    this.dummy.scale.setScalar(radius * Math.sin(Math.PI * Math.sqrt(t)) + 0.001);
    this.dummy.updateMatrix();
    this.object.setMatrixAt(this.n, this.dummy.matrix);
    this.object.setColorAt(this.n, this.color.set(FIRE).multiplyScalar(4 * (1 - t) + 0.05));
    this.n++;
  }

  update(frame: Frame): void {
    const { fx, nowMs } = frame;
    this.n = 0;
    for (const s of fx.shots) {
      const sight = frame.shotSight(s);
      const age = nowMs - s.bornMs;
      if (sight & 1) this.puff(s.fromX / SUBTILES_PER_TILE, s.fromY / SUBTILES_PER_TILE, 0.3, age, MUZZLE_MS, 0.12);
      if (sight & 2) this.puff(s.toX / SUBTILES_PER_TILE, s.toY / SUBTILES_PER_TILE, 0.2, age, IMPACT_MS, 0.2 + s.splashTiles * 0.3);
    }
    for (const d of fx.deaths) this.puff(d.x / SUBTILES_PER_TILE, d.y / SUBTILES_PER_TILE, d.air ? 1.6 : 0.3, nowMs - d.bornMs, DEATH_MS, d.size === 'large' ? 1.4 : 0.5);
    for (const s of fx.strikes) this.puff(s.x + 0.5, s.y + 0.5, 0.5, nowMs - s.bornMs, STRIKE_MS, s.radiusTiles);
    this.object.count = this.n;
    this.object.instanceMatrix.needsUpdate = true;
    if (this.object.instanceColor) this.object.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.object.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

export function create(ctx: ModuleContext): Module3D {
  return new PuffFx(ctx);
}
