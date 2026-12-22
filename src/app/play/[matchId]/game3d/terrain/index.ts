/** Terrain module, first version: level ground coloured by tile type and fog. Loop 4 builds the real one. */

import { DataTexture, LinearFilter, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Vector3 } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Frame, ModuleContext, RayHit, Terrain } from '../contract';

const TILE_RGB: Readonly<Record<number, readonly [number, number, number]>> = {
  [Tile.Grass]: [104, 118, 72],
  [Tile.Rock]: [110, 100, 88],
  [Tile.Water]: [28, 66, 96],
  [Tile.Ore]: [190, 150, 60],
  [Tile.Beach]: [198, 178, 128],
  [Tile.River]: [44, 92, 124],
  [Tile.Ford]: [104, 138, 142],
};
/** Brightness by visibility: unexplored, explored, visible. */
const FOG = [0.05, 0.42, 1];

class TileTerrain implements Terrain {
  readonly object: Mesh<PlaneGeometry, MeshStandardMaterial>;
  readonly waterLevel = 0;
  private readonly pixels: Uint8Array;
  private readonly texture: DataTexture;
  private tick = -2;
  private vis: Uint8Array | null = null;

  constructor(private readonly ctx: ModuleContext) {
    const { width, height } = ctx;
    this.pixels = new Uint8Array(width * height * 4).fill(255);
    this.texture = new DataTexture(this.pixels, width, height);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.magFilter = LinearFilter;
    const geometry = new PlaneGeometry(width, height);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate(width / 2, 0, height / 2);
    // Texture row 0 is tile row 0 (north).
    const uv = geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    this.object = new Mesh(geometry, new MeshStandardMaterial({ map: this.texture, roughness: 1 }));
    this.object.receiveShadow = true;
  }

  heightAt(): number {
    return 0;
  }

  normalAt(_x: number, _z: number, out: Vector3): Vector3 {
    return out.set(0, 1, 0);
  }

  raycast(origin: Readonly<Vector3>, direction: Readonly<Vector3>, out: RayHit, maxDistance = Infinity): boolean {
    if (direction.y === 0) return false;
    const distance = -origin.y / direction.y;
    const x = origin.x + direction.x * distance;
    const z = origin.z + direction.z * distance;
    if (distance < 0 || distance > maxDistance || x < 0 || z < 0 || x > this.ctx.width || z > this.ctx.height) return false;
    out.x = x;
    out.y = 0;
    out.z = z;
    out.distance = distance;
    return true;
  }

  update(frame: Frame): void {
    const { tick, tiles } = frame.state;
    if (tick === this.tick && frame.vis === this.vis) return;
    this.tick = tick;
    this.vis = frame.vis;
    for (let i = 0, p = 0; i < tiles.length; i++, p += 4) {
      const c = TILE_RGB[tiles[i]] ?? TILE_RGB[Tile.Grass];
      const f = FOG[frame.vis[i]];
      this.pixels[p] = c[0] * f;
      this.pixels[p + 1] = c[1] * f;
      this.pixels[p + 2] = c[2] * f;
    }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
    this.texture.dispose();
  }
}

export function create(ctx: ModuleContext): Terrain {
  return new TileTerrain(ctx);
}
