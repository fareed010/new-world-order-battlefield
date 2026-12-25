/** Where a shot or a wreck has burnt the grass off: finer and cheaper to change than the scars of big blasts, which reshape the ground's own picture. */

import { DataTexture, LinearFilter, RedFormat } from 'three';

const PER_TILE = 4;

export class Singed {
  /** 0 = untouched .. 255 = nothing grows, over the whole map. */
  readonly texture: DataTexture;
  private readonly burnt: Uint8Array;
  private readonly w: number;
  private readonly h: number;

  constructor(width: number, height: number) {
    this.w = width * PER_TILE;
    this.h = height * PER_TILE;
    this.burnt = new Uint8Array(this.w * this.h);
    this.texture = new DataTexture(this.burnt, this.w, this.h, RedFormat);
    this.texture.magFilter = this.texture.minFilter = LinearFilter;
    this.texture.unpackAlignment = 1;
    this.texture.needsUpdate = true;
  }

  burn(x: number, z: number, radius: number): void {
    const { burnt, w, h } = this;
    const i0 = Math.max(0, Math.floor((x - radius) * PER_TILE));
    const i1 = Math.min(w - 1, Math.floor((x + radius) * PER_TILE));
    const j0 = Math.max(0, Math.floor((z - radius) * PER_TILE));
    const j1 = Math.min(h - 1, Math.floor((z + radius) * PER_TILE));
    let changed = false;
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const away = Math.hypot((i + 0.5) / PER_TILE - x, (j + 0.5) / PER_TILE - z) / radius;
        const value = Math.round(255 * Math.min(1, Math.max(0, (1 - away) * 2.5)));
        if (value <= burnt[j * w + i]) continue;
        burnt[j * w + i] = value;
        changed = true;
      }
    if (changed) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
