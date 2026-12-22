/** Units module, first version: one instanced box per unit. Loop 5 builds the real models. */

import { BoxGeometry, Color, InstancedMesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import { facingYaw, type Frame, type ModuleContext, type UnitAnchors, type UnitPose, type UnitVisuals } from '../contract';

const CAPACITY = 2048;
const AIR_HEIGHT = 1.6;
const ANCHORS: UnitAnchors = {
  muzzles: [new Vector3(0.45, 0.25, 0)],
  eye: new Vector3(0.1, 0.45, 0),
  boomLength: 3,
  boomHeight: 1.2,
  hasTurret: false,
  turretPivot: new Vector3(0, 0.2, 0),
};

class BoxUnits implements UnitVisuals {
  readonly object: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private frame: Frame | null = null;

  constructor(private readonly ctx: ModuleContext) {
    const geometry = new BoxGeometry(0.7, 0.3, 0.42);
    geometry.translate(0, 0.15, 0);
    this.object = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.7, metalness: 0.2 }), CAPACITY);
    this.object.castShadow = this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.count = 0;
  }

  anchors(): UnitAnchors {
    return ANCHORS;
  }

  pose(id: EntityId, out: UnitPose): boolean {
    const e = this.frame?.sim.getEntity(id);
    if (!e || !this.frame || !this.frame.sees(e)) return false;
    this.place(e, this.frame, out);
    return true;
  }

  private place(e: Entity, frame: Frame, out: UnitPose): void {
    const driven = frame.drive?.unitId === e.id ? frame.drive : null;
    out.x = driven ? driven.x : (e.prevX + (e.x - e.prevX) * frame.alpha) / SUBTILES_PER_TILE;
    out.z = driven ? driven.z : (e.prevY + (e.y - e.prevY) * frame.alpha) / SUBTILES_PER_TILE;
    out.y = this.ctx.terrain.heightAt(out.x, out.z) + (e.layer === 'air' ? AIR_HEIGHT : 0);
    out.yaw = driven ? driven.yaw : facingYaw(e.facing);
    out.pitch = out.roll = out.turretYaw = out.barrelPitch = 0;
  }

  private readonly scratch: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };

  update(frame: Frame): void {
    this.frame = frame;
    const hidden = frame.view.mode === 'first' ? frame.view.followId : null;
    let n = 0;
    for (const e of frame.units) {
      if (e.id === hidden || n === CAPACITY) continue;
      this.place(e, frame, this.scratch);
      this.dummy.position.set(this.scratch.x, this.scratch.y, this.scratch.z);
      this.dummy.rotation.y = -this.scratch.yaw;
      this.dummy.updateMatrix();
      this.object.setMatrixAt(n, this.dummy.matrix);
      this.object.setColorAt(n, this.color.set(frame.colorOf(e.ownerId)));
      n++;
    }
    this.object.count = n;
    this.object.instanceMatrix.needsUpdate = true;
    if (this.object.instanceColor) this.object.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.frame = null;
    this.object.dispose();
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

export function create(ctx: ModuleContext): UnitVisuals {
  return new BoxUnits(ctx);
}
