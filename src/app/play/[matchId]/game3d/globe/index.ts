/** Globe module, first version: a plain sphere under the map, seen in globe view only. Loop 3 builds the Earth. */

import { MathUtils, Mesh, MeshStandardMaterial, SphereGeometry } from 'three';
import type { Frame, Globe, ModuleContext } from '../contract';

/** Sphere radius and the heights the hand-over runs between, in map widths. */
const RADIUS = 3;
const BLEND_FROM = 1.5;
const BLEND_TO = 4;

class PlainGlobe implements Globe {
  readonly object: Mesh<SphereGeometry, MeshStandardMaterial>;
  private readonly size: number;

  constructor(ctx: ModuleContext) {
    this.size = Math.max(ctx.width, ctx.height);
    this.object = new Mesh(new SphereGeometry(this.size * RADIUS, 96, 64), new MeshStandardMaterial({ color: 0x1d4c78, roughness: 0.6 }));
    // The map lies flat on the top of the sphere, just above it.
    this.object.position.set(ctx.width / 2, -this.size * (RADIUS + 0.12), ctx.height / 2);
    this.object.visible = false;
  }

  blendAt(altitude: number): number {
    return MathUtils.smoothstep(altitude / this.size, BLEND_FROM, BLEND_TO);
  }

  update({ view }: Frame): void {
    this.object.visible = view.globeBlend > 0;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

export function create(ctx: ModuleContext): Globe {
  return new PlainGlobe(ctx);
}
