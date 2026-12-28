/** What big blasts leave behind for the rest of the match: craters in the ground, and burnt, churned earth round them. */

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat } from 'three';
import type { Frame } from '../contract';
import { NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { noise2, smoothstep } from './noise';

export interface Blast {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Depth of the crater in tiles; 0 = the ground is burnt and keeps its shape. */
  readonly depth: number;
}

export class Craters {
  /** 0 = untouched .. 255 = burnt black, per node of the heightfield. */
  readonly texture: DataTexture;
  private readonly scars: Uint8Array;
  private readonly known = new WeakSet<object>();
  private readonly landed: Blast[] = [];

  constructor(private readonly field: Heightfield, private readonly seed: number) {
    this.scars = new Uint8Array(field.nx * field.nz);
    this.texture = new DataTexture(this.scars, field.nx, field.nz, RedFormat);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  /**
   * Blasts of this frame, each once. The events are those the local nation may see. The ground gives way at
   * once: fx/ updates later in the frame and lays its scorch marks on the ground as it is then.
   */
  take({ fx }: Frame): readonly Blast[] {
    this.landed.length = 0;
    for (const s of fx.strikes) this.land(s, s.x + 0.5, s.y + 0.5, s.radiusTiles * 0.62, 0.3 + s.radiusTiles * 0.1);
    for (const p of fx.powers) if (p.kind === 'strike') this.land(p, p.x + 0.5, p.y + 0.5, p.radiusTiles * 0.5, 0.14 + p.radiusTiles * 0.07);
    for (const d of fx.deaths) if (d.size === 'large') this.land(d, d.x / 256, d.y / 256, Math.max(d.tileW, d.tileH) * 0.5, 0);
    return this.landed;
  }

  private land(event: object, x: number, z: number, radius: number, depth: number): void {
    if (this.known.has(event)) return;
    this.known.add(event);
    this.landed.push({ x, z, radius, depth });
  }

  /** Burn the ground, and dig the crater into `heights`. Returns the nodes whose height changed, or null. */
  strike({ x, z, radius, depth }: Blast, heights: Float32Array): NodeArea | null {
    const { field, scars, seed } = this;
    const reach = radius * 2.1;
    const node = (v: number, most: number) => Math.min(most, Math.max(0, Math.round((v + PAD) * NODES_PER_TILE)));
    const [i0, i1] = [node(x - reach, field.nx - 1), node(x + reach, field.nx - 1)];
    const [j0, j1] = [node(z - reach, field.nz - 1), node(z + reach, field.nz - 1)];
    let before = 0;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const [px, pz] = [field.nodeX(i), field.nodeX(j)];
        const d = Math.hypot(px - x, pz - z) / radius;
        const a = Math.atan2(pz - z, px - x);
        // Earth thrown out lies in rays.
        const rays = 0.3 * noise2(Math.cos(a) * 4 + x, Math.sin(a) * 4 + z, seed + 33) + 0.2 * noise2(px * 1.7, pz * 1.7, seed + 34);
        const burnt = 255 * (1 - smoothstep(0.55, 1.75, d + rays * Math.min(1, d)));
        const p = j * field.nx + i;
        if (d < 0.5) before = Math.max(before, scars[p]);
        scars[p] = Math.max(scars[p], burnt);
      }
    this.texture.needsUpdate = true;
    // Ground that is churned already gives way less.
    return depth > 0 ? field.crater(x, z, radius, depth * (1 - 0.6 * (before / 255)), heights) : null;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
