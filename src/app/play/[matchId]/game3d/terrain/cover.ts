/** What lies on the ground at every node: sand, rock, snow, dryness, plus shape data for shading. */

import { DataTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, Texture } from 'three';
import type { Climate, Rgb } from './climate';
import { NODES_PER_TILE, blur, type Heightfield, type NodeArea, type ReliefSource } from './heightfield';
import { clamp01, fbm, lerp, noise2, smoothstep } from './noise';
import type { Raster } from './relief';

export interface Cover {
  /** RGBA per node: sand, rock, snow, dryness. */
  readonly splat: Uint8Array;
  /** RGBA per node: slope x, slope z (normal, 128 = 0), openness to the sky, shore distance (128 = waterline, 32 per tile). */
  readonly shape: Uint8Array;
}

function byte(v: number): number {
  return Math.round(clamp01(v) * 255);
}

/** Satellite texel as (dryness, trust): bluish or near-black texels are water or shade and say nothing. */
function readSatellite(raster: Raster, u: number, v: number, out: { dry: number; trust: number }): void {
  const x = Math.min(raster.width - 1, Math.max(0, Math.floor(u * raster.width)));
  const y = Math.min(raster.height - 1, Math.max(0, Math.floor(v * raster.height)));
  const p = (y * raster.width + x) * 4;
  const r = raster.data[p] / 255;
  const g = raster.data[p + 1] / 255;
  const b = raster.data[p + 2] / 255;
  out.trust = smoothstep(0.02, -0.08, b - r) * smoothstep(0.08, 0.2, r + g);
  out.dry = smoothstep(-0.03, 0.12, (r - g) / (r + g + 0.01)) * 0.6 + smoothstep(0.45, 0.85, r) * 0.4;
}

export function buildCover(field: Heightfield, climate: Climate, relief: ReliefSource, satellite: Raster | null, seed: number): Cover {
  const { nx, nz, heights, shore, rock, beach, river, ford, grid } = field;
  const n = nx * nz;
  const splat = new Uint8Array(n * 4);
  const shape = new Uint8Array(n * 4);
  const around = heights.slice();
  blur(around, nx, nz, 4);
  const wide = heights.slice();
  blur(wide, nx, nz, 13);
  const slope = { x: 0, z: 0 };
  const sat = { dry: 0, trust: 0 };
  for (let j = 0; j < nz; j++) {
    const z = field.nodeX(j);
    const v = z / grid.height;
    for (let i = 0; i < nx; i++) {
      const x = field.nodeX(i);
      const u = x / grid.width;
      const p = j * nx + i;
      const s = shore[p];
      field.nodeSlope(i, j, slope);
      const len = Math.sqrt(slope.x * slope.x + slope.z * slope.z + 1);
      const up = 1 / len;
      const patchy = fbm(x * 0.21, z * 0.21, 3, seed + 41);

      const steep = smoothstep(0.86, 0.7, up);
      // Fords are beds of gravel.
      const gravel = ford[p] * smoothstep(0.24, -0.04, s + patchy * 0.25) * 0.85;
      const rocky = Math.max(rock[p] * smoothstep(0.985, 0.9, up), steep, rock[p] * 0.55, gravel);
      // Sand on beaches and the seabed, thinning out over the first tiles of land.
      const strand = beach[p] * smoothstep(1.7, 0.5, s + patchy * 0.5);
      // Rivers run in mud, not sand.
      const sand = Math.max(strand, smoothstep(0.3, 0.05, s) * (1 - river[p]));

      let dry = climate.dry + climate.dryEast * u + climate.drySouth * v + patchy * 0.45;
      const above = relief.metresAt ? (relief.metresAt(x, z) - climate.snowLine) / 900 : -1;
      const ragged = patchy * 0.5 + 0.2 * noise2(x * 0.9, z * 0.9, seed + 6);
      let snow = smoothstep(-0.25, 0.9, above + ragged * 0.5 + rock[p] * 0.4) * smoothstep(1.4, 3.4, heights[p]) * smoothstep(2, 5, s);
      if (climate.snowNorth > 0) snow = Math.max(snow, smoothstep(climate.snowNorth + 0.09, climate.snowNorth - 0.13, v + patchy * 0.16 - smoothstep(1.5, 4.5, heights[p]) * 0.07));
      if (satellite) {
        // Off the map its edge goes on for the few tiles that are left.
        readSatellite(satellite, u, v, sat);
        dry = lerp(dry, sat.dry + patchy * 0.25, sat.trust * 0.75);
      }
      const q = p * 4;
      splat[q] = byte(sand);
      splat[q + 1] = byte(rocky);
      // Wind strips the crests and fills the hollows; nothing holds on steep faces.
      const hollow = Math.max(-0.35, Math.min(0.35, (wide[p] - heights[p]) * 1.6));
      splat[q + 2] = byte(snow * (1 + hollow) * smoothstep(0.05, 0.9, s) * smoothstep(0.72, 0.95, up));
      splat[q + 3] = byte(dry);

      shape[q] = byte(0.5 - (slope.x / len) * 0.5);
      shape[q + 1] = byte(0.5 - (slope.z / len) * 0.5);
      shape[q + 2] = byte(1 - 1.5 * Math.max(0, around[p] - heights[p]) - 0.4 * Math.max(0, wide[p] - heights[p]));
      shape[q + 3] = byte((128 + s * 32) / 255);
    }
  }
  return { splat, shape };
}

/** Turn the slopes with ground that was levelled. */
export function turnSlopes(field: Heightfield, { i0, j0, i1, j1 }: NodeArea, shape: Uint8Array): void {
  const { nx, nz } = field;
  const slope = { x: 0, z: 0 };
  for (let j = Math.max(0, j0 - 1); j <= Math.min(nz - 1, j1 + 1); j++)
    for (let i = Math.max(0, i0 - 1); i <= Math.min(nx - 1, i1 + 1); i++) {
      field.nodeSlope(i, j, slope);
      const len = Math.sqrt(slope.x * slope.x + slope.z * slope.z + 1);
      const q = (j * nx + i) * 4;
      shape[q] = byte(0.5 - (slope.x / len) * 0.5);
      shape[q + 1] = byte(0.5 - (slope.z / len) * 0.5);
    }
}

export function reshade(field: Heightfield, area: NodeArea, texture: DataTexture): void {
  turnSlopes(field, area, texture.image.data as Uint8Array);
  texture.needsUpdate = true;
}

export function nodeTexture(field: Heightfield, data: Uint8Array): DataTexture {
  const texture = new DataTexture(data, field.nx, field.nz);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Roads and fields (places.ts). Its channels do not average, so it has no smaller copies. */
export function landTexture(field: Heightfield, data: Uint8Array): DataTexture {
  const texture = new DataTexture(data, field.nx, field.nz);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function pictureTexture(bitmap: ImageBitmap, anisotropy: number): Texture {
  const texture = new Texture(bitmap);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(8, anisotropy);
  texture.needsUpdate = true;
  return texture;
}

/** Satellite colour of the map for the GPU; without imagery, painted from the cover. */
export function macroTexture(field: Heightfield, cover: Cover, climate: Climate, bitmap: ImageBitmap | null, anisotropy: number): Texture {
  if (bitmap) return pictureTexture(bitmap, anisotropy);
  let texture: Texture;
  {
    const w = field.grid.width * 2;
    const h = field.grid.height * 2;
    const data = new Uint8Array(w * h * 4);
    const encode = (c: number) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
    const mix: [number, number, number] = [0, 0, 0];
    const toward = (c: Rgb, t: number) => {
      for (let k = 0; k < 3; k++) mix[k] = lerp(mix[k], c[k], t);
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (x / 2 + 8.25) * NODES_PER_TILE;
        const j = (y / 2 + 8.25) * NODES_PER_TILE;
        const q = (Math.round(j) * field.nx + Math.round(i)) * 4;
        const shade = 1 + 0.35 * fbm(x * 0.09, y * 0.09, 4, 77);
        mix[0] = mix[1] = mix[2] = 0;
        toward(climate.grass, 1);
        toward(climate.arid, smoothstep(0.3, 0.75, cover.splat[q + 3] / 255));
        toward(climate.rock, cover.splat[q + 1] / 255);
        const p = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) data[p + k] = encode(clamp01(mix[k] * shade));
        data[p + 3] = 255;
      }
    }
    texture = new DataTexture(data, w, h);
  }
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(8, anisotropy);
  texture.needsUpdate = true;
  return texture;
}
