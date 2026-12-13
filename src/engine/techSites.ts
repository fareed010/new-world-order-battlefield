/**
 * Deterministic placement of neutral tech buildings on any map (static country maps and the
 * procedural one). Pure integer grid math, no randomness: identical on every client.
 *
 * - Oil derricks (one per spawn): contested ground, about equally far by walking distance from
 *   the two nearest spawns, spread apart from each other.
 * - Central buildings (hospital, radar tower): tiles whose walking distance to every spawn is as
 *   even as possible (minimise the max-min spread), kept apart from each other.
 */

import type { TilePos } from '@/shared/types';
import { isTerrainBuildable, isTerrainPassable } from './types';

export interface TechSiteRequest {
  typeId: string;
  w: number;
  h: number;
}

export interface TechSite {
  typeId: string;
  /** Top-left anchor tile. */
  x: number;
  y: number;
}

/** No tech building within this many tiles (Chebyshev) of a spawn. */
const SPAWN_CLEARANCE = 10;
/** Minimum walking distance from the nearest spawn for a derrick. */
const DERRICK_MIN_DIST = 12;
/** Minimum spacing (squared tiles) between any two tech buildings. */
const MIN_SPACING_SQ = 8 * 8;
const UNREACHABLE = 0x7fffffff;

function bfs(width: number, height: number, tiles: Uint8Array, from: TilePos): Int32Array {
  const n = width * height;
  const dist = new Int32Array(n).fill(UNREACHABLE);
  const queue = new Int32Array(n);
  const start = from.y * width + from.x;
  if (start < 0 || start >= n) return dist;
  let head = 0;
  let tail = 0;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const i = queue[head++];
    const x = i % width;
    const y = (i - x) / width;
    const d = dist[i] + 1;
    if (x + 1 < width && dist[i + 1] === UNREACHABLE && isTerrainPassable(tiles[i + 1])) {
      dist[i + 1] = d;
      queue[tail++] = i + 1;
    }
    if (x > 0 && dist[i - 1] === UNREACHABLE && isTerrainPassable(tiles[i - 1])) {
      dist[i - 1] = d;
      queue[tail++] = i - 1;
    }
    if (y + 1 < height && dist[i + width] === UNREACHABLE && isTerrainPassable(tiles[i + width])) {
      dist[i + width] = d;
      queue[tail++] = i + width;
    }
    if (y > 0 && dist[i - width] === UNREACHABLE && isTerrainPassable(tiles[i - width])) {
      dist[i - width] = d;
      queue[tail++] = i - width;
    }
  }
  return dist;
}

export function placeTechSites(
  width: number,
  height: number,
  tiles: Uint8Array,
  spawns: readonly TilePos[],
  derrick: TechSiteRequest | null,
  central: readonly TechSiteRequest[],
  checkpoint: TechSiteRequest | null = null,
): TechSite[] {
  if (spawns.length === 0) return [];
  const dists = spawns.map((s) => bfs(width, height, tiles, s));
  const taken = new Uint8Array(width * height);
  const sites: TechSite[] = [];

  /** Footprint + 1-tile ring: footprint buildable and free, ring passable (engineers can reach it). */
  const fits = (ax: number, ay: number, w: number, h: number): boolean => {
    if (ax < 1 || ay < 1 || ax + w + 1 > width || ay + h + 1 > height) return false;
    for (const s of spawns) {
      if (Math.max(Math.abs(s.x - ax), Math.abs(s.y - ay)) < SPAWN_CLEARANCE) return false;
    }
    for (let y = ay - 1; y <= ay + h; y++) {
      for (let x = ax - 1; x <= ax + w; x++) {
        const i = y * width + x;
        if (taken[i]) return false;
        const inner = x >= ax && x < ax + w && y >= ay && y < ay + h;
        if (inner ? !isTerrainBuildable(tiles[i]) : !isTerrainPassable(tiles[i])) return false;
      }
    }
    // Every spawn must be able to walk there.
    for (const d of dists) if (d[(ay - 1) * width + ax] === UNREACHABLE && d[ay * width + ax - 1] === UNREACHABLE) return false;
    return true;
  };
  const spacedOut = (x: number, y: number): boolean =>
    sites.every((s) => (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y) >= MIN_SPACING_SQ);
  const claim = (req: TechSiteRequest, x: number, y: number) => {
    sites.push({ typeId: req.typeId, x, y });
    for (let ty = y - 1; ty <= y + req.h; ty++) for (let tx = x - 1; tx <= x + req.w; tx++) taken[ty * width + tx] = 1;
  };
  /** Walking distances from every spawn to the tile next to the anchor (its top-left ring tile). */
  const spawnDists = (x: number, y: number): number[] | null => {
    const i = (y - 1) * width + x;
    const out: number[] = [];
    for (const d of dists) {
      if (d[i] === UNREACHABLE) return null;
      out.push(d[i]);
    }
    return out;
  };

  // Central buildings: minimise (max - min) walking distance across spawns, then total distance.
  for (const req of central) {
    let best: { x: number; y: number; spread: number; sum: number } | null = null;
    for (let y = 1; y < height - req.h; y++) {
      for (let x = 1; x < width - req.w; x++) {
        if (!spacedOut(x, y) || !fits(x, y, req.w, req.h)) continue;
        const ds = spawnDists(x, y);
        if (!ds) continue;
        const spread = Math.max(...ds) - Math.min(...ds);
        const sum = ds.reduce((a, b) => a + b, 0);
        if (!best || spread < best.spread || (spread === best.spread && sum < best.sum)) best = { x, y, spread, sum };
      }
    }
    if (best) claim(req, best.x, best.y);
  }

  // Derricks: one per spawn. Contested = small gap between the two nearest spawns; farthest from
  // already-placed sites first. Scored as integers so the choice is identical everywhere.
  if (derrick && spawns.length > 0) {
    for (let k = 0; k < spawns.length; k++) {
      let best: { x: number; y: number; score: number } | null = null;
      for (let y = 1; y < height - derrick.h; y++) {
        for (let x = 1; x < width - derrick.w; x++) {
          if (!spacedOut(x, y) || !fits(x, y, derrick.w, derrick.h)) continue;
          const ds = spawnDists(x, y);
          if (!ds) continue;
          const sorted = [...ds].sort((a, b) => a - b);
          if (sorted[0] < DERRICK_MIN_DIST) continue;
          const gap = sorted.length > 1 ? sorted[1] - sorted[0] : 0;
          let near = Infinity;
          for (const s of sites) near = Math.min(near, (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y));
          if (near === Infinity) near = 0;
          // Prefer fair (gap small), not too far from bases, spread from other sites.
          const score = Math.min(near, 40 * 40) - gap * 40 - sorted[0] * 4;
          if (!best || score > best.score) best = { x, y, score };
        }
      }
      if (!best) break;
      claim(derrick, best.x, best.y);
    }
  }
  // Border checkpoints: on the frontier (two nearest spawns as equally far as possible), spread out.
  if (checkpoint) {
    const want = spawns.length + 1;
    for (let k = 0; k < want; k++) {
      let best: { x: number; y: number; score: number } | null = null;
      for (let y = 1; y < height - checkpoint.h; y++) {
        for (let x = 1; x < width - checkpoint.w; x++) {
          if (!spacedOut(x, y) || !fits(x, y, checkpoint.w, checkpoint.h)) continue;
          const ds = spawnDists(x, y);
          if (!ds) continue;
          const sorted = [...ds].sort((a, b) => a - b);
          if (sorted[0] < DERRICK_MIN_DIST) continue;
          const gap = sorted.length > 1 ? sorted[1] - sorted[0] : 0;
          let near = 0;
          if (sites.length) {
            near = Infinity;
            for (const s of sites) near = Math.min(near, (s.x - x) * (s.x - x) + (s.y - y) * (s.y - y));
          }
          // Frontier first (gap weighs most), then spread from everything already placed.
          const score = Math.min(near, 30 * 30) - gap * 80 - sorted[0];
          if (!best || score > best.score) best = { x, y, score };
        }
      }
      if (!best) break;
      claim(checkpoint, best.x, best.y);
    }
  }
  return sites;
}
