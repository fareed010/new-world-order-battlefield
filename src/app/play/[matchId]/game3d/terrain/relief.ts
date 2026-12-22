/** Real elevation and satellite colour of a map (public/geo/maps/<id>), or plausible stand-ins without them. */

import { Terrain as Tile } from '@/engine';
import { climateOf } from './climate';
import type { ReliefSource, TileGrid } from './heightfield';
import { clamp01, fbm, smoothstep } from './noise';

/** RGBA pixels covering the map exactly, row 0 in the north. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

function bilinear(values: Float32Array, w: number, h: number, u: number, v: number): number {
  const x = clamp01(u) * w - 0.5;
  const y = clamp01(v) * h - 0.5;
  const x0 = Math.max(0, Math.min(w - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(h - 2, Math.floor(y)));
  const fx = clamp01(x - x0);
  const fy = clamp01(y - y0);
  const p = y0 * w + x0;
  return (values[p] * (1 - fx) + values[p + 1] * fx) * (1 - fy) + (values[p + w] * (1 - fx) + values[p + w + 1] * fx) * fy;
}

/** The pictures of the surroundings are this many maps wide, with the map in the middle (scripts/buildMapGeo.ts). */
export const AROUND_SPAN = 3;
/** Tiles inside the edge of the map over which its own data blends into the surroundings. */
export const EDGE = 6;

function decodeMetres({ width, height, data }: Raster): Float32Array {
  const metres = new Float32Array(width * height);
  for (let p = 0; p < metres.length; p++) metres[p] = data[p * 4] * 256 + data[p * 4 + 1] + data[p * 4 + 2] / 256 - 32768;
  return metres;
}

/** Elevation from a terrarium-encoded raster, scaled between the map's own low and high ground. */
export function measuredRelief(mapId: string, map: Pick<TileGrid, 'width' | 'height' | 'tiles'>, raster: Raster, around: Raster | null): ReliefSource {
  const { width: w, height: h } = raster;
  const metres = decodeMetres(raster);
  const beyond = around ? decodeMetres(around) : null;
  const metresAt = (x: number, z: number) => {
    const own = bilinear(metres, w, h, x / map.width, z / map.height);
    if (!beyond || !around) return own;
    // The finer picture gives way to the wider one over the last tiles.
    const inside = Math.min(x, z, map.width - x, map.height - z);
    if (inside >= EDGE) return own;
    const wide = bilinear(beyond, around.width, around.height, (x / map.width + (AROUND_SPAN - 1) / 2) / AROUND_SPAN, (z / map.height + (AROUND_SPAN - 1) / 2) / AROUND_SPAN);
    return wide + (own - wide) * smoothstep(0, EDGE, inside);
  };
  // Percentiles of the land tiles, so one peak or a trench does not flatten everything else.
  const land: number[] = [];
  for (let i = 0; i < map.tiles.length; i++) {
    if (map.tiles[i] === Tile.Water) continue;
    land.push(bilinear(metres, w, h, ((i % map.width) + 0.5) / map.width, (Math.floor(i / map.width) + 0.5) / map.height));
  }
  land.sort((a, b) => a - b);
  const low = land[Math.floor(land.length * 0.03)] ?? 0;
  const high = Math.max(low + 150, land[Math.floor(land.length * 0.98)] ?? 1000);
  return {
    amplitude: climateOf(mapId).amplitude,
    metresAt,
    // The root lifts low hills: most countries lie far below their highest range.
    at: (x, z) => Math.pow(clamp01((metresAt(x, z) - low) / (high - low)), 0.72),
  };
}

export function syntheticRelief(mapId: string, map: Pick<TileGrid, 'width' | 'height' | 'tiles'>): ReliefSource {
  const { width, height, tiles } = map;
  // Ranges rise around the rock tiles: spread them out, then add hills.
  const w = width;
  const range = new Float32Array(w * height);
  const reach = 9;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Rock) continue;
    const cx = i % w;
    const cy = Math.floor(i / w);
    for (let y = Math.max(0, cy - reach); y <= Math.min(height - 1, cy + reach); y++) {
      for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++) {
        const near = 1 - Math.hypot(x - cx, y - cy) / reach;
        if (near > range[y * w + x]) range[y * w + x] = near;
      }
    }
  }
  return {
    amplitude: climateOf(mapId).amplitude,
    at: (x, z) => clamp01(0.55 * smoothstep(0, 1, bilinear(range, w, height, x / width, z / height)) + 0.42 * (0.45 + fbm(x * 0.05, z * 0.05, 4, 31))),
  };
}

async function loadRaster(url: string, size?: number): Promise<{ raster: Raster; bitmap: ImageBitmap } | null> {
  const response = await fetch(url);
  // A map without baked data is normal (the procedural one has no place on Earth).
  if (!response.ok) return null;
  const blob = await response.blob();
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }).catch((e) => {
    // A damaged picture costs realism, not the battlefield.
    console.error(`[terrain] ${url} cannot be read:`, e);
    return null;
  });
  if (!bitmap) return null;
  const w = size ?? bitmap.width;
  const h = size ?? bitmap.height;
  const canvas = new OffscreenCanvas(w, h);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bitmap, 0, 0, w, h);
  return { raster: g.getImageData(0, 0, w, h), bitmap };
}

export interface MapImagery {
  height: Raster | null;
  /** Satellite colour: full size for the GPU, and small for deciding what covers each spot. */
  satellite: { bitmap: ImageBitmap; small: Raster } | null;
  /** The country round the map: elevation, and colour for the GPU. */
  around: { height: Raster; bitmap: ImageBitmap } | null;
}

export async function loadImagery(mapId: string, map: Pick<TileGrid, 'width' | 'height' | 'tiles'>, real: boolean): Promise<MapImagery> {
  if (!real) return { height: null, satellite: null, around: null };
  const dir = `/geo/maps/${mapId}`;
  const [height, albedo, aroundHeight, aroundColour] = await Promise.all([loadRaster(`${dir}/height.png`), loadRaster(`${dir}/albedo.webp`, map.width * 2), loadRaster(`${dir}/around.png`), loadRaster(`${dir}/around.webp`, 1)]);
  height?.bitmap.close();
  aroundHeight?.bitmap.close();
  return { height: height?.raster ?? null, satellite: albedo ? { bitmap: albedo.bitmap, small: albedo.raster } : null, around: aroundHeight && aroundColour ? { height: aroundHeight.raster, bitmap: aroundColour.bitmap } : null };
}
