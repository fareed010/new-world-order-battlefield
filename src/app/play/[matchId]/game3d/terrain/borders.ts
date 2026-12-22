/**
 * What the simulation calls water around a country is often its neighbours' land. This decides how each such
 * tile is drawn: open sea where the Earth has sea, a border river along the country's edge, where ships can go,
 * and dimmed foreign country beyond it.
 */

import { Terrain as Tile } from '@/engine';
import type { Raster } from './relief';

/** Tiles of border river between the country and its neighbours. */
const RIVER_WIDTH = 3;

export interface Borders {
  /** The simulation's tiles as they are drawn: foreign land as grass, the border river as river. */
  readonly tiles: Uint8Array;
  /** 255 on foreign land. */
  readonly abroad: Uint8Array;
}

/** Whether the picture shows water: bluish and dark. Snow and haze are bright. */
function looksWet(satellite: Raster, u: number, v: number): boolean {
  const x = Math.min(satellite.width - 1, Math.floor(u * satellite.width));
  const y = Math.min(satellite.height - 1, Math.floor(v * satellite.height));
  const p = (y * satellite.width + x) * 4;
  const [r, g, b] = [satellite.data[p], satellite.data[p + 1], satellite.data[p + 2]];
  return b > r + 8 && r + g + b < 300;
}

export function drawBorders(tiles: Uint8Array, width: number, height: number, metresAt: ((x: number, z: number) => number) | undefined, satellite: Raster | null): Borders {
  const drawn = tiles.slice();
  const abroad = new Uint8Array(tiles.length);
  if (!metresAt || !satellite) return { tiles: drawn, abroad };
  const dry = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    const [x, z] = [(i % width) + 0.5, Math.floor(i / width) + 0.5];
    dry[i] = metresAt(x, z) > 1 && !looksWet(satellite, x / width, z / height) ? 1 : 0;
  }
  // Specks of land at sea and ponds inland go with what surrounds them.
  const land = new Uint8Array(tiles.length);
  const near = (x: number, z: number, reach: number, test: (i: number) => boolean): number => {
    let n = 0;
    for (let dz = -reach; dz <= reach; dz++)
      for (let dx = -reach; dx <= reach; dx++) {
        const [cx, cz] = [Math.min(width - 1, Math.max(0, x + dx)), Math.min(height - 1, Math.max(0, z + dz))];
        if (test(cz * width + cx)) n++;
      }
    return n;
  };
  for (let i = 0; i < tiles.length; i++) land[i] = near(i % width, Math.floor(i / width), 2, (j) => dry[j] === 1) > 12 ? 1 : 0;

  const reach = RIVER_WIDTH * RIVER_WIDTH;
  for (let i = 0; i < tiles.length; i++) {
    const [x, z] = [i % width, Math.floor(i / width)];
    if (tiles[i] === Tile.Beach && land[i]) {
      // No seaside where there is no sea.
      let sea = false;
      for (let dz = -2; dz <= 2 && !sea; dz++)
        for (let dx = -2; dx <= 2 && !sea; dx++) {
          const [cx, cz] = [x + dx, z + dz];
          if (cx >= 0 && cz >= 0 && cx < width && cz < height && tiles[cz * width + cx] === Tile.Water && !land[cz * width + cx]) sea = true;
        }
      if (!sea) drawn[i] = Tile.Grass;
    }
    if (tiles[i] !== Tile.Water || !land[i]) continue;
    let shore = false;
    for (let dz = -RIVER_WIDTH; dz <= RIVER_WIDTH && !shore; dz++)
      for (let dx = -RIVER_WIDTH; dx <= RIVER_WIDTH && !shore; dx++) {
        const [cx, cz] = [x + dx, z + dz];
        if (dx * dx + dz * dz > reach || cx < 0 || cz < 0 || cx >= width || cz >= height) continue;
        const j = cz * width + cx;
        shore = tiles[j] !== Tile.Water || !land[j];
      }
    if (shore) drawn[i] = Tile.River;
    else {
      drawn[i] = Tile.Grass;
      abroad[i] = 255;
    }
  }
  return { tiles: drawn, abroad };
}
