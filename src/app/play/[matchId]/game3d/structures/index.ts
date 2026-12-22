/** Structures module, first version: one instanced block per footprint. Loop 6 builds the real models. */

import { BoxGeometry, Color, InstancedMesh, MeshStandardMaterial, Object3D, type Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { Frame, ModuleContext, StructureVisuals } from '../contract';

const CAPACITY = 1024;
const HEIGHT = 1.1;
const REMEMBERED_SHADE = 0.4;

class BoxStructures implements StructureVisuals {
  readonly object: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  private readonly dummy = new Object3D();
  private readonly color = new Color();
  private frame: Frame | null = null;
  private n = 0;

  constructor(private readonly ctx: ModuleContext) {
    const geometry = new BoxGeometry(1, 1, 1);
    geometry.translate(0, 0.5, 0);
    this.object = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.85 }), CAPACITY);
    this.object.castShadow = this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.count = 0;
  }

  muzzle(id: EntityId, out: Vector3): boolean {
    const e = this.frame?.sim.getEntity(id);
    if (!e || !this.frame?.sees(e) || !this.frame.sim.getStructureDef(e)?.weapon) return false;
    const x = e.x / SUBTILES_PER_TILE + e.tileW / 2;
    const z = e.y / SUBTILES_PER_TILE + e.tileH / 2;
    out.set(x, this.ctx.terrain.heightAt(x, z) + HEIGHT, z);
    return true;
  }

  heightOf(): number {
    return HEIGHT;
  }

  private add(e: Readonly<Entity>, frame: Frame, shade: number): void {
    if (this.n === CAPACITY) return;
    const x = e.x / SUBTILES_PER_TILE + e.tileW / 2;
    const z = e.y / SUBTILES_PER_TILE + e.tileH / 2;
    const built = e.complete ? 1 : Math.max(0.1, e.constructionProgress / Math.max(1, e.buildTimeTicks));
    this.dummy.position.set(x, this.ctx.terrain.heightAt(x, z), z);
    this.dummy.scale.set(e.tileW * 0.86, HEIGHT * built, e.tileH * 0.86);
    this.dummy.updateMatrix();
    this.object.setMatrixAt(this.n, this.dummy.matrix);
    this.object.setColorAt(this.n, this.color.set(frame.colorOf(e.ownerId)).multiplyScalar(shade));
    this.n++;
  }

  update(frame: Frame): void {
    this.frame = frame;
    this.n = 0;
    for (const e of frame.structures) this.add(e, frame, 1);
    for (const e of frame.remembered) this.add(e, frame, REMEMBERED_SHADE);
    this.object.count = this.n;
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

export function create(ctx: ModuleContext): StructureVisuals {
  return new BoxStructures(ctx);
}
