/**
 * Rivers one tile wide, drawn as winding water. The line through a chain of river tiles swings from side to side and
 * its width changes, within bounds: every river tile stays wet at its centre and every tile beside it dry, so
 * what looks like water is water to the simulation too.
 */

import { Terrain as Tile } from '@/engine';
import { lerp, noise2, smoothstep } from './noise';

/** From the middle of the stream to its banks, in tiles: at a tile's centre, and between two tiles. */
const HALF_WIDTH = 0.37;
const HALF_NECK = 0.24;
const HALF_FORD = 0.46;
/** Largest swing off the straight line between two tiles. */
const SWING = 0.43;
/** Distances to a stream are known up to here. */
export const STREAM_REACH = 2.4;

interface Bend {
  x: number;
  z: number;
  half: number;
  /** 1 where the water is a shallow crossing. */
  ford: number;
}

/** A quadratic curve of the middle of a stream. */
type Curve = readonly [Bend, Bend, Bend];

export interface Crossing {
  x: number;
  z: number;
  /** Direction of travel across the river, a unit vector. */
  dx: number;
  dz: number;
}

export interface Streams {
  readonly curves: readonly Curve[];
  /** Tracks run through the river here. */
  readonly crossings: readonly Crossing[];
}

/** `isStream` tells rivers of the country from the wide water along its borders, which has the same tile. */
export function traceStreams(tiles: Uint8Array, width: number, height: number, isStream: (i: number) => boolean, seed: number): Streams {
  const curves: Curve[] = [];
  const crossings: Crossing[] = [];
  const run = new Set<number>();
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < width && z < height;
  const stream = (x: number, z: number) => inside(x, z) && isStream(z * width + x);
  const open = (x: number, z: number) => inside(x, z) && !isStream(z * width + x) && (tiles[z * width + x] === Tile.Water || tiles[z * width + x] === Tile.River);
  const isFord = (x: number, z: number) => inside(x, z) && tiles[z * width + x] === Tile.Ford;

  const heart = (x: number, z: number): Bend => {
    const ford = isFord(x, z) ? 1 : 0;
    const wide = noise2(x * 0.31 + 3, z * 0.31, seed + 61) * 0.075;
    return { x: x + 0.5 + noise2(x * 0.7, z * 0.7, seed + 62) * 0.15, z: z + 0.5 + noise2(x * 0.7, z * 0.7, seed + 63) * 0.15, half: lerp(HALF_WIDTH + wide, HALF_FORD, ford), ford };
  };
  /** Where the stream passes from one tile to the next. The same from both sides. */
  const neck = (ax: number, az: number, bx: number, bz: number): Bend => {
    if (ax > bx || (ax === bx && az > bz)) [ax, az, bx, bz] = [bx, bz, ax, az];
    const [dx, dz] = [bx - ax, bz - az];
    const length = Math.hypot(dx, dz);
    const along = dx ? ax : az;
    // Bends of uneven length: the phase drifts.
    const swing = Math.sin(along * 1.95 + noise2(ax * 0.17, az * 0.17, seed + 64) * 3.2) * SWING * (0.78 + 0.22 * noise2(ax * 0.4, az * 0.4, seed + 65));
    const ford = (Number(isFord(ax, az)) + Number(isFord(bx, bz))) / 2;
    const off = swing * (1 - 0.6 * ford);
    return {
      x: (ax + bx + 1) / 2 - (dz / length) * off,
      z: (az + bz + 1) / 2 + (dx / length) * off,
      half: lerp(HALF_NECK - 0.1 * Math.abs(off) + noise2(ax * 0.5, az * 0.5, seed + 66) * 0.05, HALF_FORD * 0.9, ford),
      ford,
    };
  };

  for (let z = 0; z < height; z++) {
    for (let x = 0; x < width; x++) {
      if (!stream(x, z)) continue;
      const next: [number, number][] = [];
      const mouths: [number, number][] = [];
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          // Across a corner only where no tile beside it carries the water round.
          const around = dx && dz ? (test: (x: number, z: number) => boolean) => test(x + dx, z) || test(x, z + dz) : () => false;
          if (stream(x + dx, z + dz) && !around(stream)) next.push([dx, dz]);
          else if (open(x + dx, z + dz) && !around(open)) mouths.push([dx, dz]);
        }
      const middle = heart(x, z);
      const ends = next.map(([dx, dz]) => neck(x, z, x + dx, z + dz));
      if (ends.length < 2 && mouths.length) {
        const [dx, dz] = mouths[Math.floor(mouths.length / 2)];
        ends.push({ x: x + 0.5 + dx, z: z + 0.5 + dz, half: 0.44, ford: 0 });
      }
      if (ends.length < 2) {
        // A spring, or where the river sinks into the ground.
        const from = ends[0] ?? middle;
        ends.push({ x: middle.x + (middle.x - from.x) * 0.3, z: middle.z + (middle.z - from.z) * 0.3, half: 0.16, ford: middle.ford });
        if (ends.length < 2) ends.push(middle);
      }
      for (let a = 0; a < ends.length; a++) for (let b = a + 1; b < ends.length; b++) {
          // Pull the curve towards the tile's centre, which a strong bend would leave dry.
          const pull = 0.55;
          const bow = { ...middle, x: middle.x + pull * (middle.x - (ends[a].x + ends[b].x) / 2), z: middle.z + pull * (middle.z - (ends[a].z + ends[b].z) / 2) };
          curves.push([ends[a], bow, ends[b]]);
        }
      const pool: Bend = { x: x + 0.5, z: z + 0.5, half: 0.2, ford: middle.ford };
      curves.push([pool, pool, pool]);

      if (!middle.ford) continue;
      // One track for each run of ford tiles, at its middle.
      if (run.has(z * width + x)) continue;
      const tilesOfRun = [[x, z]];
      run.add(z * width + x);
      for (const [cx, cz] of tilesOfRun)
        for (let dz = -1; dz <= 1; dz++)
          for (let dx = -1; dx <= 1; dx++) {
            const i = (cz + dz) * width + cx + dx;
            if (!isFord(cx + dx, cz + dz) || run.has(i)) continue;
            run.add(i);
            tilesOfRun.push([cx + dx, cz + dz]);
          }
      const mean = [0, 1].map((k) => tilesOfRun.reduce((sum, t) => sum + t[k], 0) / tilesOfRun.length);
      const [mx, mz] = tilesOfRun.reduce((best, t) => (Math.hypot(t[0] - mean[0], t[1] - mean[1]) < Math.hypot(best[0] - mean[0], best[1] - mean[1]) ? t : best));
      const flow = { x: ends[1].x - ends[0].x, z: ends[1].z - ends[0].z };
      const l = Math.hypot(flow.x, flow.z);
      if (l > 0.1) crossings.push({ x: mx + 0.5, z: mz + 0.5, dx: -flow.z / l, dz: flow.x / l });
    }
  }
  return { curves, crossings };
}

export interface NodeGrid {
  readonly nx: number;
  readonly nz: number;
  readonly perTile: number;
  readonly pad: number;
}

/** Distance from every node to the nearest bank (negative in the water), and how much of a ford that water is. */
export function stampStreams({ curves }: Streams, { nx, nz, perTile, pad }: NodeGrid, seed: number): { bank: Float32Array; ford: Float32Array } {
  const bank = new Float32Array(nx * nz).fill(99);
  const ford = new Float32Array(nx * nz);
  const steps = 5;
  for (const [a, m, b] of curves) {
    let [px, pz, ph, pf] = [a.x, a.z, a.half, a.ford];
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const [u, v, w] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
      const [qx, qz, qh, qf] = [a.x * u + m.x * v + b.x * w, a.z * u + m.z * v + b.z * w, a.half * u + m.half * v + b.half * w, a.ford * u + m.ford * v + b.ford * w];
      const [dx, dz] = [qx - px, qz - pz];
      const l2 = Math.max(1e-6, dx * dx + dz * dz);
      const node = (at: number) => (at + pad) * perTile;
      const i0 = Math.max(0, Math.ceil(node(Math.min(px, qx) - STREAM_REACH)));
      const i1 = Math.min(nx - 1, Math.floor(node(Math.max(px, qx) + STREAM_REACH)));
      const j0 = Math.max(0, Math.ceil(node(Math.min(pz, qz) - STREAM_REACH)));
      const j1 = Math.min(nz - 1, Math.floor(node(Math.max(pz, qz) + STREAM_REACH)));
      for (let j = j0; j <= j1; j++) {
        const z = j / perTile - pad;
        for (let i = i0; i <= i1; i++) {
          const x = i / perTile - pad;
          const s = Math.min(1, Math.max(0, ((x - px) * dx + (z - pz) * dz) / l2));
          const d = Math.hypot(x - px - dx * s, z - pz - dz * s) - lerp(ph, qh, s);
          const p = j * nx + i;
          if (d >= bank[p]) continue;
          bank[p] = d;
          ford[p] = lerp(pf, qf, s);
        }
      }
      [px, pz, ph, pf] = [qx, qz, qh, qf];
    }
  }
  for (let p = 0; p < bank.length; p++) {
    if (bank[p] > STREAM_REACH) continue;
    // Nibbled banks; the middle of the stream and the dry land further off stay as they are.
    const [x, z] = [(p % nx) / perTile - pad, Math.floor(p / nx) / perTile - pad];
    bank[p] += 0.07 * noise2(x * 2.6, z * 2.6, seed + 67) * smoothstep(0.3, 0.05, Math.abs(bank[p]));
  }
  return { bank, ford };
}
