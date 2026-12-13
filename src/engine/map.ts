/**
 * Deterministic procedural map generation from the match seed (Mulberry32 only).
 */

import type { TilePos } from '@/shared/types';
import { BASE_CLEAR_RADIUS, MAX_SPAWNS } from './constants';
import type { Mulberry32 } from './prng';
import { Terrain } from './types';

export interface GeneratedMap {
  width: number;
  height: number;
  tiles: Uint8Array;
  ore: Uint16Array;
  /** Spawn centre tiles, index = spawn slot. Corners first, then edge midpoints. */
  spawns: TilePos[];
}

export function spawnPoints(width: number, height: number): TilePos[] {
  const m = 7;
  const mx = Math.floor(width / 2);
  const my = Math.floor(height / 2);
  const pts: TilePos[] = [
    { x: m, y: m },
    { x: width - 1 - m, y: height - 1 - m },
    { x: width - 1 - m, y: m },
    { x: m, y: height - 1 - m },
    { x: mx, y: m },
    { x: mx, y: height - 1 - m },
    { x: m, y: my },
    { x: width - 1 - m, y: my },
  ];
  return pts.slice(0, MAX_SPAWNS);
}

export function generateMap(prng: Mulberry32, width: number, height: number): GeneratedMap {
  const tiles = new Uint8Array(width * height); // all Grass (0)
  const ore = new Uint16Array(width * height);
  const spawns = spawnPoints(width, height);
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);

  const inB = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const nearSpawn = (x: number, y: number, r: number) =>
    spawns.some((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) <= r * r);

  // 1. Rock / water blobs with ragged edges.
  const blobCount = 16;
  for (let b = 0; b < blobCount; b++) {
    const bx = prng.nextInt(width);
    const by = prng.nextInt(height);
    const r = prng.range(1, 4);
    const t = prng.nextInt(3) === 0 ? Terrain.Water : Terrain.Rock;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r + r) continue;
        const edge = d2 > r * r - r;
        const skip = prng.nextInt(4) === 0; // always consume, keep sequence stable
        if (edge && skip) continue;
        const x = bx + dx;
        const y = by + dy;
        if (inB(x, y)) tiles[y * width + x] = t;
      }
    }
  }

  // 2. Clear base areas.
  for (const s of spawns) {
    const r = BASE_CLEAR_RADIUS;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dy * dy > r * r + r) continue;
        const x = s.x + dx;
        const y = s.y + dy;
        if (inB(x, y)) tiles[y * width + x] = Terrain.Grass;
      }
    }
  }

  // 3. Corridors (3 wide) from every spawn to the centre so all bases are connected.
  for (const s of spawns) {
    const dx = cx - s.x;
    const dy = cy - s.y;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i++) {
      const px = s.x + Math.trunc((dx * i) / steps);
      const py = s.y + Math.trunc((dy * i) / steps);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (inB(px + ox, py + oy)) tiles[(py + oy) * width + px + ox] = Terrain.Grass;
        }
      }
    }
  }

  // 4. Ore fields: one per base (on the corridor towards the centre), a big centre field, extras.
  const paintOre = (ox: number, oy: number, r: number, minAmt: number, maxAmt: number) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r * r + r) continue;
        const amt = prng.range(minAmt, maxAmt);
        const skip = d2 > r * r - r && prng.nextInt(3) === 0;
        const x = ox + dx;
        const y = oy + dy;
        if (skip || !inB(x, y) || nearSpawn(x, y, BASE_CLEAR_RADIUS + 1)) continue;
        const i = y * width + x;
        tiles[i] = Terrain.Ore;
        ore[i] = amt;
      }
    }
  };
  for (const s of spawns) {
    const ox = s.x + Math.trunc(((cx - s.x) * 4) / 10);
    const oy = s.y + Math.trunc(((cy - s.y) * 4) / 10);
    paintOre(ox, oy, prng.range(2, 3), 30, 60);
  }
  paintOre(cx, cy, 4, 50, 90);
  for (let k = 0; k < 4; k++) {
    const ox = cx + prng.range(-14, 14);
    const oy = cy + prng.range(-14, 14);
    paintOre(ox, oy, 2, 30, 60);
  }

  return { width, height, tiles, ore, spawns };
}
