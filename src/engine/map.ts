/**
 * Deterministic procedural map generation from the match seed (Mulberry32 only).
 */

import { MAP_TILE_CHARS, type MapDefinition, type MapOreField, type MapSpawn } from '@/config/maps/types';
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
  spawns: MapSpawnPoint[];
}

/** A spawn tile; `home` is the country that starts there whatever its slot (maps/spawns.ts). */
export interface MapSpawnPoint extends TilePos {
  home?: string;
}

/** Map JSON ore amounts (per tile) are divided by this to get engine ore units per tile. */
export const MAP_ORE_DIVISOR = 10;

/** Procedural map: radius of every base's own ore field (SIM_VERSION 75; was a random 2 or 3). */
export const HOME_ORE_RADIUS = 3;
/** Procedural map: tiles from a spawn to the centre of its own ore field (SIM_VERSION 75). */
export const HOME_ORE_DIST = 10;
/** Procedural map: ore units in every base's own field ($25,000 at CREDITS_PER_ORE 25; SIM_VERSION 75). */
export const HOME_ORE_TOTAL = 1000;
/** Procedural map: extra ore fields land at least this many tiles from every spawn (SIM_VERSION 75). */
export const EXTRA_ORE_MIN_SPAWN_TILES = 16;
/**
 * Procedural map: extra ore field centres land at least this many tiles from every base field's
 * centre (SIM_VERSION 76): radius 2 (reach sqrt 6) + radius 3 (reach sqrt 12) + a clear tile, so an
 * extra never joins a home field into one bigger blob.
 */
export const EXTRA_ORE_MIN_HOME_FIELD_TILES = 7;

const CHAR_TO_TERRAIN: Readonly<Record<string, number>> = {
  [MAP_TILE_CHARS.WATER]: Terrain.Water,
  [MAP_TILE_CHARS.LAND]: Terrain.Grass,
  [MAP_TILE_CHARS.ORE]: Terrain.Ore,
  [MAP_TILE_CHARS.BEACH]: Terrain.Beach,
  [MAP_TILE_CHARS.RIVER]: Terrain.River,
  [MAP_TILE_CHARS.FORD]: Terrain.Ford,
  [MAP_TILE_CHARS.MOUNTAIN]: Terrain.Rock,
};

/**
 * Build the engine grid from a static map definition (scripts/generateCountryMap.ts output).
 * Pure integer data; consumes no randomness. Ore tiles get their field's amountPerTile, scaled.
 */
export function loadMapDefinition(def: MapDefinition, starts: readonly MapSpawn[] = def.spawns, fields: readonly MapOreField[] = def.oreFields): GeneratedMap {
  const { width, height } = def;
  const tiles = new Uint8Array(width * height);
  const ore = new Uint16Array(width * height);
  for (let y = 0; y < height; y++) {
    const row = def.rows[y] ?? '';
    for (let x = 0; x < width; x++) tiles[y * width + x] = CHAR_TO_TERRAIN[row[x]] ?? Terrain.Water;
  }
  // Each ore tile takes the amount of the nearest field centre (integer squared distance, ties -> first field).
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Terrain.Ore) continue;
    const x = i % width;
    const y = (i - x) / width;
    let best = 0;
    let bestD = Infinity;
    for (const f of fields) {
      const d = (f.x - x) * (f.x - x) + (f.y - y) * (f.y - y);
      if (d < bestD) [bestD, best] = [d, f.amountPerTile];
    }
    const amt = Math.floor(best / MAP_ORE_DIVISOR);
    if (amt > 0) ore[i] = Math.min(65535, amt);
    else tiles[i] = Terrain.Grass;
  }
  const spawns = [...starts].sort((a, b) => a.slot - b.slot).map(({ x, y, home }) => ({ x, y, ...(home !== undefined && { home }) }));
  return { width, height, tiles, ore, spawns };
}

/**
 * MatchConfig.lastingOre: scales the ore within `reach` tiles of every start in use up to `total` units, so that home
 * fields last and no start has more than another. A tile near two starts belongs to the nearer (ties: the first). A
 * start with more already keeps it; one with none gets none.
 */
export function enrichHomeOre(map: Pick<GeneratedMap, 'width' | 'ore'>, starts: readonly { x: number; y: number }[], reach: number, total: number): void {
  const { width, ore } = map;
  const homes: number[][] = starts.map(() => []);
  for (let i = 0; i < ore.length; i++) {
    if (ore[i] === 0) continue;
    const x = i % width;
    const y = (i - x) / width;
    let owner = -1;
    let bestD = Infinity;
    starts.forEach((s, k) => {
      const dx = Math.abs(s.x - x);
      const dy = Math.abs(s.y - y);
      const d = dx * dx + dy * dy;
      if (Math.max(dx, dy) <= reach && d < bestD) [bestD, owner] = [d, k];
    });
    if (owner >= 0) homes[owner].push(i);
  }
  for (const tiles of homes) {
    const before = tiles.reduce((n, i) => n + ore[i], 0);
    if (before === 0 || before >= total) continue;
    let left = total;
    for (const i of tiles) {
      const share = Math.floor((ore[i] * total) / before);
      ore[i] = Math.min(65535, share);
      left -= share;
    }
    for (let k = 0; k < left; k++) ore[tiles[k % tiles.length]]++;
  }
}

/** Integer square root (floor), no floating point. */
function isqrt(n: number): number {
  let r = 0;
  while ((r + 1) * (r + 1) <= n) r++;
  return r;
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
  // SIM_VERSION 75: every base field has the same radius and (below) the same total. A random radius of
  // 2 or 3 gave bases about 13 or 29 tiles, so one start had a third of another's home ore.
  const homeFields: TilePos[] = [];
  for (const s of spawns) {
    // HOME_ORE_DIST tiles towards the centre (corner bases sat 14 tiles from their field, edge bases 10).
    const len = Math.max(1, isqrt((cx - s.x) * (cx - s.x) + (cy - s.y) * (cy - s.y)));
    const ox = s.x + Math.trunc(((cx - s.x) * HOME_ORE_DIST) / len);
    const oy = s.y + Math.trunc(((cy - s.y) * HOME_ORE_DIST) / len);
    homeFields.push({ x: ox, y: oy });
    paintOre(ox, oy, HOME_ORE_RADIUS, 30, 60);
  }
  paintOre(cx, cy, 4, 50, 90);
  // Extra fields keep clear of every base (an extra beside one spawn doubled that base's ore); a roll
  // that lands too close is re-rolled a bounded number of times, then the field is left out.
  const minD2 = EXTRA_ORE_MIN_SPAWN_TILES * EXTRA_ORE_MIN_SPAWN_TILES;
  const minHomeD2 = EXTRA_ORE_MIN_HOME_FIELD_TILES * EXTRA_ORE_MIN_HOME_FIELD_TILES;
  for (let k = 0; k < 4; k++) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const ox = cx + prng.range(-14, 14);
      const oy = cy + prng.range(-14, 14);
      if (spawns.some((sp) => (sp.x - ox) * (sp.x - ox) + (sp.y - oy) * (sp.y - oy) < minD2)) continue;
      // SIM_VERSION 76: 16 tiles from a spawn on the line to its home field was only 6 from that field.
      if (homeFields.some((h) => (h.x - ox) * (h.x - ox) + (h.y - oy) * (h.y - oy) < minHomeD2)) continue;
      paintOre(ox, oy, 2, 30, 60);
      break;
    }
  }
  // Fair starts: scale each base field's tiles so its total is exactly HOME_ORE_TOTAL (the remainder
  // goes one unit at a time to the first tiles in row order). Edge skips and clipping by the base
  // clearing still vary the tile count; the total does not.
  const hr2 = HOME_ORE_RADIUS * HOME_ORE_RADIUS + HOME_ORE_RADIUS;
  for (const f of homeFields) {
    const idx: number[] = [];
    for (let dy = -HOME_ORE_RADIUS; dy <= HOME_ORE_RADIUS; dy++) {
      for (let dx = -HOME_ORE_RADIUS; dx <= HOME_ORE_RADIUS; dx++) {
        const x = f.x + dx;
        const y = f.y + dy;
        if (dx * dx + dy * dy > hr2 || !inB(x, y)) continue;
        const i = y * width + x;
        if (tiles[i] === Terrain.Ore) idx.push(i);
      }
    }
    if (!idx.length) continue;
    const per = Math.floor(HOME_ORE_TOTAL / idx.length);
    const rem = HOME_ORE_TOTAL - per * idx.length;
    for (let n = 0; n < idx.length; n++) ore[idx[n]] = per + (n < rem ? 1 : 0);
  }

  return { width, height, tiles, ore, spawns };
}
