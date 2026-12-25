/** The lie of the land as an atlas knows it, for country nobody has seen: heights, and where mist gathers. */

import { DataUtils } from 'three';

export const LAND_PER_TILE = 2;
/** A hollow is land lower than the mean of what lies this many tiles round it, each way. */
const ROUND = 5;

/** Tiles over the mean of its surroundings from which land is a crag. */
const CRAG = 0.5;

/** A random share for a point of the grid, always the same. */
function broken(x: number, z: number): number {
  let h = Math.imul(x + 0x3c6ef372, 0x85ebca6b) ^ Math.imul(z + 0x5bd1e995, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export interface FarLand {
  /** Two half floats a point: height, and depth below the land round it (negative on hills). */
  readonly pixels: Uint16Array<ArrayBuffer>;
  readonly low: number;
  readonly high: number;
}

/** Mean of each point and `reach` more on both sides of it, along rows of `row` points `step` apart. */
function spread(from: Float32Array, to: Float32Array, rows: number, rowStep: number, row: number, step: number, reach: number): void {
  for (let r = 0; r < rows; r++) {
    const at = (k: number) => from[r * rowStep + Math.min(row - 1, Math.max(0, k)) * step];
    let sum = 0;
    for (let k = -reach; k <= reach; k++) sum += at(k);
    for (let k = 0; k < row; k++) {
      to[r * rowStep + k * step] = sum / (2 * reach + 1);
      sum += at(k + reach + 1) - at(k - reach);
    }
  }
}

/** Reads `heightAt` once, at the start of the match: what happens to the ground later is no part of it. */
export function farLand(width: number, height: number, heightAt: (x: number, z: number) => number): FarLand {
  const [w, h] = [width * LAND_PER_TILE, height * LAND_PER_TILE];
  const land = new Float32Array(w * h);
  let low = Infinity;
  let high = -Infinity;
  for (let j = 0, i = 0; j < h; j++) {
    for (let k = 0; k < w; k++, i++) {
      const y = (land[i] = heightAt((k + 0.5) / LAND_PER_TILE, (j + 0.5) / LAND_PER_TILE));
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  }
  const [half, mean] = [new Float32Array(w * h), new Float32Array(w * h)];
  // Twice, so that the mean has no corners.
  for (let k = 0; k < 2; k++) {
    spread(k ? mean : land, half, h, w, w, 1, ROUND);
    spread(half, mean, w, 1, h, w, ROUND);
  }
  // A lone crag read at so few points is a smooth cone: what stands high over its surroundings is broken into ledges and notches.
  for (let j = 0, i = 0; j < h; j++) {
    for (let k = 0; k < w; k++, i++) {
      const over = land[i] - mean[i] - CRAG;
      if (over <= 0) continue;
      land[i] += over * (0.55 * broken(k, j) + 0.35 * broken(k >> 1, (j >> 1) + 97) - 0.55);
      high = Math.max(high, land[i]);
    }
  }
  const pixels = new Uint16Array(w * h * 2);
  for (let i = 0; i < land.length; i++) {
    pixels[i * 2] = DataUtils.toHalfFloat(land[i]);
    pixels[i * 2 + 1] = DataUtils.toHalfFloat(mean[i] - land[i]);
  }
  return { pixels, low, high };
}
