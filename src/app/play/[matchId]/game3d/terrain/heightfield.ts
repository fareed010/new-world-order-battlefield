/**
 * The shape of the battlefield. Real elevation gives the lie of the land; the gameplay tiles have the last
 * word: rock stands up as crags, passable ground stays drivable, water lies below the water level.
 *
 * Heights are nodes on a regular grid (NODES_PER_TILE per tile) that reaches PAD tiles beyond the map; from
 * there the hinterland (hinterland.ts) carries on. Every query reads the same triangles the mesh draws, except on
 * crags, where rock.ts carves the rock that is drawn.
 */

import type { Vector3 } from 'three';
import { Terrain as Tile } from '@/engine';
import type { RayHit } from '../contract';
import { clamp01, fbm, lerp, noise2, smoothstep } from './noise';
import { stampStreams, traceStreams, type Crossing } from './rivers';

export const NODES_PER_TILE = 6;
/** Tiles of ground around the map. */
export const PAD = 8;
export const WATER_LEVEL = 0;
/** Steepest climb of passable ground, tiles up per tile. */
const MAX_GRADE = 0.23;
const SEABED = -1.7;
const RIVERBED = -0.42;
const FORDBED = -0.075;
/** Share of rock where the rock of rock.ts ends. Drivable ground has less. */
export const ROCK_RIM = 0.5;
/** Tiles over which the ground round a building runs out into the open country. */
export const BANK = 3.2;
/** Yards this many tiles apart or less are laid out on one level, with no more earth than MOST_FILL moved up or down for it. */
const YARD_GAP = 2;
const MOST_FILL = 0.7;

export interface ReliefSource {
  /** Elevation at a map point as 0 (lowlands) .. 1 (highest ground of the map). */
  at(x: number, z: number): number;
  /** Height of that highest ground above the sea, in tiles. */
  readonly amplitude: number;
  /** Real elevation in metres, when it is known; off the map too. */
  metresAt?(x: number, z: number): number;
}

/** A block of nodes, both ends included. */
export interface NodeArea {
  readonly i0: number;
  readonly j0: number;
  readonly i1: number;
  readonly j1: number;
}

export interface TileGrid {
  readonly width: number;
  readonly height: number;
  readonly tiles: Uint8Array;
  /** Base sites, levelled for building. */
  readonly spawns: readonly { x: number; y: number }[];
  /** 1 on rivers one tile wide, which wind (all river and ford tiles, unless told). */
  readonly streams?: Uint8Array;
  /** Whether there is land at a point off the map; without it, all is sea. */
  landBeyond?(x: number, z: number): boolean;
}

/** Quadratic B-spline weights of a node's own tile and its two neighbours, per position inside the tile. */
const SPLINE = Array.from({ length: NODES_PER_TILE }, (_, i) => {
  const t = i / NODES_PER_TILE;
  return [0.5 * (1 - t) * (1 - t), 0.75 - (t - 0.5) * (t - 0.5), 0.5 * t * t] as const;
});

/** Height of a node of the ground mesh. Under the rock of rock.ts it stays down, or its slopes would stick out of their faces. */
export function groundUnder({ heights, rock, mass, scree }: Pick<Heightfield, 'heights' | 'rock' | 'mass' | 'scree'>, node: number): number {
  const h = heights[node];
  return rock[node] > ROCK_RIM ? Math.min(h, Math.max(0.03, h - mass[node] + scree[node])) : h;
}

export class Heightfield {
  /** The first node it holds, as in a Land (rock.ts) that was cut out of it. */
  readonly i0 = 0;
  readonly j0 = 0;
  /** Nodes per row and column. */
  readonly nx: number;
  readonly nz: number;
  readonly heights: Float32Array;
  /** Distance to the waterline in tiles, positive on land. */
  readonly shore: Float32Array;
  /** Share of rock, beach and river around each node, 0..1. */
  readonly rock: Float32Array;
  /** What the crags add to `heights`. */
  readonly mass: Float32Array;
  /** How much of that is broken rock heaped against the walls. */
  readonly scree: Float32Array;
  /** Lowest and highest top of the rock that rock.ts carved between each node and the next ones; -Infinity where there is none. */
  readonly rockLow: Float32Array;
  readonly rockHigh: Float32Array;
  readonly beach: Float32Array;
  /** 1 in and beside a river, and in and beside a ford, fading out with distance. */
  readonly river: Float32Array;
  readonly ford: Float32Array;
  /** Tiles from the edge of an ore field, inside it; 0 elsewhere. */
  readonly quarry: Float32Array;
  readonly crossings: readonly Crossing[];
  /** Highest ground per tile of the padded grid, for skipping air in raycast. */
  private readonly tileTop: Float32Array;
  /** Tiles already levelled for a building; a neighbour built later leaves them as they are. */
  private readonly built: Uint8Array;
  private readonly tilesX: number;
  private readonly tilesZ: number;

  constructor(
    readonly grid: TileGrid,
    relief: ReliefSource,
    private readonly seed: number,
  ) {
    this.tilesX = grid.width + PAD * 2;
    this.tilesZ = grid.height + PAD * 2;
    this.nx = this.tilesX * NODES_PER_TILE + 1;
    this.nz = this.tilesZ * NODES_PER_TILE + 1;
    const n = this.nx * this.nz;
    this.heights = new Float32Array(n);
    this.shore = new Float32Array(n);
    this.rock = new Float32Array(n);
    this.mass = new Float32Array(n);
    this.scree = new Float32Array(n);
    this.rockLow = new Float32Array(n).fill(-Infinity);
    this.rockHigh = new Float32Array(n).fill(-Infinity);
    this.beach = new Float32Array(n);
    this.river = new Float32Array(n);
    this.ford = new Float32Array(n);
    this.quarry = this.oreFields();
    this.built = new Uint8Array(grid.width * grid.height);
    this.crossings = this.shape(relief);
    this.tileTop = this.findTops();
  }

  nodeX(i: number): number {
    return i / NODES_PER_TILE - PAD;
  }

  private tile(tx: number, tz: number): number {
    const { width, height, tiles } = this.grid;
    if (tx >= 0 && tz >= 0 && tx < width && tz < height) return tiles[tz * width + tx];
    return this.grid.landBeyond?.(tx + 0.5, tz + 0.5) ? Tile.Grass : Tile.Water;
  }

  /** Height of open country before its slopes are eased. */
  openHeight(relief: ReliefSource, x: number, z: number): number {
    return 0.35 + relief.at(x, z) * relief.amplitude + (0.5 + fbm(x * 0.085, z * 0.085, 3, this.seed + 5)) * 0.9;
  }

  private oreFields(): Float32Array {
    const { nx, nz } = this;
    const { width, height, tiles } = this.grid;
    if (!tiles.includes(Tile.Ore)) return new Float32Array(nx * nz);
    const out = distanceTo(nx, nz, (p) => {
      const x = Math.floor(this.nodeX(p % nx));
      const z = Math.floor(this.nodeX(Math.floor(p / nx)));
      return x < 0 || z < 0 || x >= width || z >= height || tiles[z * width + x] !== Tile.Ore;
    });
    for (let p = 0; p < out.length; p++) out[p] /= NODES_PER_TILE;
    return out;
  }

  /** How deep ore is dug: broad benches, one below the other, with broken edges. */
  private benches(x: number, z: number, inside: number): number {
    if (inside <= 0) return 0;
    const { seed } = this;
    const d = inside * 0.95 + 0.45 * noise2(x * 0.8, z * 0.8, seed + 21) + 0.14 * noise2(x * 2.9, z * 2.9, seed + 22);
    let depth = 0;
    for (const edge of [0.5, 1.5, 2.6]) depth += 0.12 * smoothstep(edge - 0.3, edge + 0.3, d);
    return depth + 0.022 * noise2(x * 4.3, z * 4.3, seed + 23) * smoothstep(0, 0.5, inside);
  }

  private shape(relief: ReliefSource): readonly Crossing[] {
    const { nx, nz, seed, heights, shore, rock, mass, scree, beach, river, ford } = this;
    const { width, height, tiles, streams } = this.grid;
    const n = nx * nz;
    const wet = new Float32Array(n);
    const winds = (i: number) => (streams ? streams[i] === 1 : tiles[i] === Tile.River || tiles[i] === Tile.Ford);
    const course = traceStreams(tiles, width, height, winds, seed);
    const stream = stampStreams(course, { nx, nz, perTile: NODES_PER_TILE, pad: PAD }, seed);

    // 1. Smooth outlines from the tile classes. The spline keeps every tile centre on its own side, and the
    // noise that roughens the outline fades out at the centres.
    for (let j = 0; j < nz; j++) {
      const z = this.nodeX(j);
      const tz = Math.floor(z);
      const wz = SPLINE[j % NODES_PER_TILE];
      for (let i = 0; i < nx; i++) {
        const x = this.nodeX(i);
        const tx = Math.floor(x);
        const wx = SPLINE[i % NODES_PER_TILE];
        let w = 0;
        let ro = 0;
        let be = 0;
        let dry = 0;
        let ri = 0;
        for (let b = 0; b < 3; b++) {
          for (let a = 0; a < 3; a++) {
            const k = wx[a] * wz[b];
            const t = this.tile(tx + a - 1, tz + b - 1);
            if (t === Tile.Water) w += k;
            else if (t === Tile.River || t === Tile.Ford) {
              const [cx, cz] = [tx + a - 1, tz + b - 1];
              // Winding streams are cut into the land below.
              if (winds(cz * width + cx)) {
                w -= k;
                dry += k;
              } else {
                w += k * 1.45;
                ri += k;
              }
            } else {
              w -= k;
              if (t === Tile.Rock) ro += k;
              else dry += k;
              if (t === Tile.Beach) be += k;
            }
          }
        }
        const p = j * nx + i;
        const off = clamp01(Math.hypot(x - tx - 0.5, z - tz - 0.5) * 2.2);
        wet[p] = w + off * Math.max(0, 1 - w * w) * (1 - 0.35 * smoothstep(0, 0.25, ri)) * (0.3 * noise2(x * 0.9, z * 0.9, seed + 1) + 0.18 * noise2(x * 2.3, z * 2.3, seed + 2));
        // Rock against open ground: above 0 on every rock tile's centre, below 0 along every drivable route.
        rock[p] = ro > 0.02 ? ro * 1.35 - dry * 0.95 + off * 0.3 * fbm(x * 1.9, z * 1.9, 3, seed + 3) : -1;
        beach[p] = be;
        river[p] = smoothstep(0.1, 0.5, ri);
      }
    }

    // 2. Distance to the waterline: from the outline itself close by, from a distance transform further out.
    const toWet = distanceTo(nx, nz, (p) => wet[p] > 0 || stream.bank[p] <= 0);
    const toDry = distanceTo(nx, nz, (p) => wet[p] <= 0);
    for (let p = 0; p < n; p++) {
      const near = -wet[p] * 0.5;
      const far = (toWet[p] - toDry[p]) / NODES_PER_TILE;
      shore[p] = lerp(near, far, smoothstep(0.35, 0.95, Math.abs(wet[p])));
      const bank = stream.bank[p];
      const beside = smoothstep(1.1, 0.35, bank);
      river[p] = Math.max(river[p], beside * smoothstep(-0.7, 0.1, shore[p]));
      ford[p] = beside * stream.ford[p];
      shore[p] = Math.min(shore[p], bank);
    }

    // 3. Land: relief, capped so that no slope is steeper than MAX_GRADE, down to the waterline.
    const land = new Float32Array(n);
    const sites = this.grid.spawns.map((s) => ({ x: s.x + 0.5, z: s.y + 0.5, h: 0.5 + relief.at(s.x, s.y) * relief.amplitude }));
    for (let j = 0; j < nz; j++) {
      const z = this.nodeX(j);
      for (let i = 0; i < nx; i++) {
        const p = j * nx + i;
        if (shore[p] <= 0) continue;
        const x = this.nodeX(i);
        let h = this.openHeight(relief, x, z);
        for (const s of sites) h = lerp(s.h, h, smoothstep(9, 18, Math.hypot(x - s.x, z - s.z)));
        land[p] = Math.max(0.05, h);
      }
    }
    limitGrade(land, nx, nz, MAX_GRADE / NODES_PER_TILE);
    blur(land, nx, nz, 4);
    blur(land, nx, nz, 4);

    for (let j = 0; j < nz; j++) {
      const z = this.nodeX(j);
      for (let i = 0; i < nx; i++) {
        const x = this.nodeX(i);
        const p = j * nx + i;
        const s = shore[p];
        if (s > 0) {
          const beachRise = 0.2 * Math.min(s, 12) + 0.03 * smoothstep(0, 0.06, s);
          const inland = smoothstep(0.3, 1.8, s);
          let h = lerp(beachRise, Math.max(beachRise * 0.8, land[p]), inland);
          h += inland * (0.035 * noise2(x * 1.1, z * 1.1, seed + 8) + 0.012 * noise2(x * 3.7, z * 3.7, seed + 9));
          h = Math.max(h, beachRise * 0.8);
          scree[p] = this.talus(x, z, rock[p]);
          mass[p] = Math.max(scree[p], this.crag(x, z, rock[p]));
          heights[p] = Math.max(Math.min(h, 0.16), h - this.benches(x, z, this.quarry[p]) * smoothstep(0.3, 1.2, s)) + mass[p];
          rock[p] = smoothstep(-0.12, 0.3, rock[p]);
        } else {
          rock[p] = 0;
          const d = -s;
          const sea = Math.max(SEABED, -0.04 * smoothstep(0, 0.06, d) - 0.45 * d - 0.1 * d * d);
          const stream = Math.max(RIVERBED, -1.1 * d);
          const bed = lerp(sea, stream, river[p]);
          heights[p] = lerp(bed, Math.max(FORDBED, bed), smoothstep(0.15, 0.6, ford[p]));
        }
      }
    }
    return course.crossings;
  }

  /**
   * Level the ground under a building, with banks round it. Shores stay as they are. Returns the nodes that moved,
   * or null when the site needs no work, as one that was levelled before. On a draft of the heights nothing moves before take().
   */
  level(x: number, z: number, w: number, d: number, heights = this.heights): NodeArea | null {
    if (this.isLevelled(x, z, w, d)) return null;
    const { nx, nz, shore } = this;
    const at = (v: number) => (v + PAD) * NODES_PER_TILE;
    let sum = 0;
    let n = 0;
    let wet = 0;
    let low = Infinity;
    let high = -Infinity;
    const shared = { sum: 0, n: 0 };
    for (let j = at(z); j <= at(z + d); j++)
      for (let i = at(x); i <= at(x + w); i++) {
        const h = heights[j * nx + i];
        if (h < WATER_LEVEL) {
          wet++;
          continue;
        }
        sum += h;
        n++;
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    // Quays stand in the water.
    if (wet > n / 4) return null;
    const claim = () => {
      for (let tz = z; tz < z + d; tz++) this.built.fill(1, tz * this.grid.width + x, tz * this.grid.width + x + w);
    };
    if (high - low < 0.02) {
      claim();
      return null;
    }
    // A yard takes the level of those beside it, or comes as near to it as MOST_FILL lets it, as a base would be laid out.
    const beside = YARD_GAP * NODES_PER_TILE;
    for (let j = Math.max(0, at(z) - beside); j <= Math.min(nz - 1, at(z + d) + beside); j++)
      for (let i = Math.max(0, at(x) - beside); i <= Math.min(nx - 1, at(x + w) + beside); i++)
        if (heights[j * nx + i] >= WATER_LEVEL && this.isBuilt(this.nodeX(i), this.nodeX(j))) {
          shared.sum += heights[j * nx + i];
          shared.n++;
        }
    const own = sum / n;
    const level = shared.n ? own + Math.min(MOST_FILL, Math.max(-MOST_FILL, shared.sum / shared.n - own)) : own;
    const reach = Math.ceil(BANK * NODES_PER_TILE);
    const area = { i0: Math.max(0, at(x) - reach), j0: Math.max(0, at(z) - reach), i1: Math.min(nx - 1, at(x + w) + reach), j1: Math.min(nz - 1, at(z + d) + reach) };
    for (let j = area.j0; j <= area.j1; j++)
      for (let i = area.i0; i <= area.i1; i++) {
        const p = j * nx + i;
        const [px, pz] = [this.nodeX(i), this.nodeX(j)];
        if (shore[p] <= 0 || this.isBuilt(px, pz)) continue;
        const off = Math.hypot(Math.max(0, x - px, px - x - w), Math.max(0, z - pz, pz - z - d));
        const bank = 1 - smoothstep(0.08, BANK, off);
        // The strand keeps its slope into the water.
        heights[p] = lerp(heights[p], level, off > 0 ? bank * smoothstep(0.05, 0.5, shore[p]) : 1);
      }
    claim();
    if (heights === this.heights) this.raiseTops(area);
    return area;
  }

  /**
   * Blow a crater: a bowl with a raised, ragged lip. Ground under buildings and the shore stay as they are, and
   * no crater reaches down to the water. Returns the nodes that moved.
   */
  crater(x: number, z: number, radius: number, depth: number, heights = this.heights): NodeArea {
    const { nx, nz, shore, seed } = this;
    const { width, height } = this.grid;
    const reach = radius * 1.7;
    const node = (v: number, most: number) => Math.min(most, Math.max(0, Math.round((v + PAD) * NODES_PER_TILE)));
    const area = { i0: node(x - reach, nx - 1), j0: node(z - reach, nz - 1), i1: node(x + reach, nx - 1), j1: node(z + reach, nz - 1) };
    const yards: [number, number][] = [];
    for (let tz = Math.max(0, Math.floor(z - reach) - 1); tz <= Math.min(height - 1, z + reach + 1); tz++)
      for (let tx = Math.max(0, Math.floor(x - reach) - 1); tx <= Math.min(width - 1, x + reach + 1); tx++) if (this.built[tz * width + tx]) yards.push([tx, tz]);
    for (let j = area.j0; j <= area.j1; j++)
      for (let i = area.i0; i <= area.i1; i++) {
        const p = j * nx + i;
        if (shore[p] <= 0) continue;
        const [px, pz] = [this.nodeX(i), this.nodeX(j)];
        const d = Math.hypot(px - x, pz - z) / (radius * (1 + 0.16 * noise2(px * 1.1, pz * 1.1, seed + 31)));
        const bowl = d < 1 ? -((1 - d * d) ** 1.5) : 0;
        const lip = 0.24 * Math.exp(-(((d - 1.06) / 0.2) ** 2)) * (1 + 0.5 * noise2(px * 2.7, pz * 2.7, seed + 32));
        let clear = smoothstep(0.1, 0.8, shore[p]);
        for (const [tx, tz] of yards) clear = Math.min(clear, smoothstep(0.05, 0.7, Math.hypot(Math.max(0, tx - px, px - tx - 1), Math.max(0, tz - pz, pz - tz - 1))));
        const h = heights[p];
        heights[p] = Math.max(Math.min(h, 0.12), h + (bowl + lip) * depth * clear);
      }
    if (heights === this.heights) this.raiseTops(area);
    return area;
  }

  /** The ground in an area gets the heights of a draft. */
  take(area: NodeArea, draft: Float32Array): void {
    const { nx, heights } = this;
    for (let j = area.j0; j <= area.j1; j++) heights.set(draft.subarray(j * nx + area.i0, j * nx + area.i1 + 1), j * nx + area.i0);
    this.raiseTops(area);
  }

  private isLevelled(x: number, z: number, w: number, d: number): boolean {
    const { width } = this.grid;
    for (let tz = z; tz < z + d; tz++) if (this.built.subarray(tz * width + x, tz * width + x + w).includes(0)) return false;
    return true;
  }

  /** Whether a node lies in or on the edge of a tile levelled before. */
  private isBuilt(x: number, z: number): boolean {
    const { width, height } = this.grid;
    for (const tz of [Math.floor(z), Math.ceil(z) - 1])
      for (const tx of [Math.floor(x), Math.ceil(x) - 1]) if (tx >= 0 && tz >= 0 && tx < width && tz < height && this.built[tz * width + tx]) return true;
    return false;
  }

  groundUnder(node: number): number {
    return groundUnder(this, node);
  }

  /** 0 where the walls come down to the open ground, 1 where they are buried in what fell off them. */
  private fallen(x: number, z: number): number {
    return smoothstep(-0.35, 0.45, noise2(x * 0.75, z * 0.75, this.seed + 15));
  }

  /** Height of the scree at the foot of a crag: fans that lean on the walls, with bare rock between them. */
  private talus(x: number, z: number, cover: number): number {
    if (cover < 0) return 0;
    const fan = this.fallen(x, z);
    return smoothstep(-0.12, 0.5 + 0.2 * fan, cover) * smoothstep(0, 0.06, cover) * (0.07 + 0.42 * fan + 0.03 * noise2(x * 4.1, z * 4.1, this.seed + 17));
  }

  /** Height of the rock itself: a wall, and a crest broken into blocks and gaps. rock.ts carves it. */
  private crag(x: number, z: number, cover: number): number {
    if (cover < 0) return 0;
    const { seed } = this;
    const foot = 0.17 + 0.14 * this.fallen(x, z);
    const wall = smoothstep(foot, foot + 0.34, cover + 0.07 * noise2(x * 2.7, z * 2.7, seed + 16));
    const core = smoothstep(0.3, 1.2, cover);
    const rise = noise2(x * 0.29, z * 0.29, seed + 12);
    const block = noise2(x * 0.95 + z * 0.4, z * 0.7 - x * 0.3, seed + 11);
    const tooth = noise2(x * 1.9 - z * 0.8, z * 1.7 + x * 0.6, seed + 18);
    const gap = smoothstep(0.22, 0, Math.abs(noise2(x * 0.55, z * 0.55, seed + 19)));
    return wall * (0.72 + 0.28 * rise + 0.3 * block + 0.2 * tooth - 0.35 * gap) + core * (0.7 + 0.7 * rise + 0.6 * block + 0.35 * tooth - 0.35 * gap);
  }

  private findTops(): Float32Array {
    const tops = new Float32Array(this.tilesX * this.tilesZ);
    this.measureTops(tops, 0, 0, this.tilesX - 1, this.tilesZ - 1);
    return tops;
  }

  private raiseTops({ i0, j0, i1, j1 }: NodeArea): void {
    const tile = (n: number, most: number) => Math.min(most, Math.max(0, Math.floor(n / NODES_PER_TILE)));
    this.measureTops(this.tileTop, tile(i0 - 1, this.tilesX - 1), tile(j0 - 1, this.tilesZ - 1), tile(i1, this.tilesX - 1), tile(j1, this.tilesZ - 1));
  }

  private measureTops(tops: Float32Array, x0: number, z0: number, x1: number, z1: number): void {
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        let top = -Infinity;
        for (let b = 0; b <= NODES_PER_TILE; b++) {
          const row = (tz * NODES_PER_TILE + b) * this.nx + tx * NODES_PER_TILE;
          for (let a = 0; a <= NODES_PER_TILE; a++) top = Math.max(top, this.heights[row + a]);
        }
        tops[tz * this.tilesX + tx] = top;
      }
    }
  }

  /** Ground height on the drawn triangles. Points off the map clamp to its edge. */
  heightAt(x: number, z: number): number {
    const { width, height } = this.grid;
    const gx = ((x > 0 ? (x < width ? x : width) : 0) + PAD) * NODES_PER_TILE;
    const gz = ((z > 0 ? (z < height ? z : height) : 0) + PAD) * NODES_PER_TILE;
    const i = Math.floor(gx);
    const j = Math.floor(gz);
    const u = gx - i;
    const v = gz - j;
    const p = j * this.nx + i;
    const h = this.heights;
    const b = h[p + 1];
    const c = h[p + this.nx];
    if (u + v <= 1) return h[p] + (b - h[p]) * u + (c - h[p]) * v;
    const d = h[p + this.nx + 1];
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normalAt(x: number, z: number, out: Vector3): Vector3 {
    const e = 0.5 / NODES_PER_TILE;
    const dx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const dz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    return out.set(-dx, e * 2, -dz).normalize();
  }

  /** Smooth normal of a node, from its neighbours. */
  nodeSlope(i: number, j: number, out: { x: number; z: number }): void {
    const { nx, nz, heights: h } = this;
    const l = Math.max(0, i - 1);
    const r = Math.min(nx - 1, i + 1);
    const u = Math.max(0, j - 1);
    const d = Math.min(nz - 1, j + 1);
    out.x = ((h[j * nx + r] - h[j * nx + l]) * NODES_PER_TILE) / (r - l);
    out.z = ((h[d * nx + i] - h[u * nx + i]) * NODES_PER_TILE) / (d - u);
  }

  /**
   * First hit of a unit-length ray on the map, on the ground or on the water surface where the ground lies
   * below it (what a click on the sea points at).
   */
  raycast(o: Readonly<Vector3>, d: Readonly<Vector3>, out: RayHit, maxDistance = Infinity): boolean {
    const { width, height } = this.grid;
    let t0 = 0;
    let t1 = maxDistance;
    for (let axis = 0; axis < 2; axis++) {
      const from = axis ? o.z : o.x;
      const dir = axis ? d.z : d.x;
      const size = axis ? height : width;
      if (Math.abs(dir) < 1e-9) {
        if (from < 0 || from > size) return false;
        continue;
      }
      const a = -from / dir;
      const b = (size - from) / dir;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 > t1) return false;
    const water = d.y < 0 ? (WATER_LEVEL - o.y) / d.y : Infinity;

    // Tiles along the ray; inside a tile whose ground reaches the ray, its node cells.
    let tx = Math.min(width - 1, Math.max(0, Math.floor(o.x + d.x * t0)));
    let tz = Math.min(height - 1, Math.max(0, Math.floor(o.z + d.z * t0)));
    const sx = d.x > 0 ? 1 : -1;
    const sz = d.z > 0 ? 1 : -1;
    let t = t0;
    for (;;) {
      const nextX = Math.abs(d.x) < 1e-9 ? Infinity : (tx + (sx > 0 ? 1 : 0) - o.x) / d.x;
      const nextZ = Math.abs(d.z) < 1e-9 ? Infinity : (tz + (sz > 0 ? 1 : 0) - o.z) / d.z;
      const end = Math.min(nextX, nextZ, t1);
      const low = o.y + d.y * (d.y < 0 ? end : t);
      if (low <= this.tileTop[(tz + PAD) * this.tilesX + tx + PAD]) {
        const hit = this.cellHit(o, d, tx, tz, t - 1e-4, end + 1e-4);
        if (hit < Infinity) return this.report(o, d, Math.min(hit, water >= 0 ? water : Infinity), out);
      }
      if (water >= 0 && water <= end) return this.report(o, d, water, out);
      if (end >= t1) return false;
      if (nextX <= nextZ) tx += sx;
      else tz += sz;
      if (tx < 0 || tz < 0 || tx >= width || tz >= height) return false;
      t = end;
    }
  }

  private report(o: Readonly<Vector3>, d: Readonly<Vector3>, t: number, out: RayHit): true {
    out.x = o.x + d.x * t;
    out.y = o.y + d.y * t;
    out.z = o.z + d.z * t;
    out.distance = t;
    return true;
  }

  /** Nearest crossing with the triangles of one tile between two ray distances. */
  private cellHit(o: Readonly<Vector3>, d: Readonly<Vector3>, tx: number, tz: number, from: number, to: number): number {
    const h = this.heights;
    let best = Infinity;
    for (let b = 0; b < NODES_PER_TILE; b++) {
      for (let a = 0; a < NODES_PER_TILE; a++) {
        const p = ((tz + PAD) * NODES_PER_TILE + b) * this.nx + (tx + PAD) * NODES_PER_TILE + a;
        const ox = (o.x - tx) * NODES_PER_TILE - a;
        const oz = (o.z - tz) * NODES_PER_TILE - b;
        const dx = d.x * NODES_PER_TILE;
        const dz = d.z * NODES_PER_TILE;
        const h1 = h[p + 1];
        const h2 = h[p + this.nx];
        for (let half = 0; half < 2; half++) {
          // Plane y = base + gu * u + gv * v of this triangle.
          const h3 = h[p + this.nx + 1];
          const gu = half ? h3 - h2 : h1 - h[p];
          const gv = half ? h3 - h1 : h2 - h[p];
          const base = half ? h1 + h2 - h3 : h[p];
          const slope = d.y - gu * dx - gv * dz;
          if (Math.abs(slope) < 1e-12) continue;
          const t = (base + gu * ox + gv * oz - o.y) / slope;
          if (t < from || t < 0 || t > to || t >= best) continue;
          const u = ox + dx * t;
          const v = oz + dz * t;
          const e = 1e-6;
          if (u < -e || v < -e || u > 1 + e || v > 1 + e || (half ? u + v < 1 - e : u + v > 1 + e)) continue;
          best = t;
        }
      }
    }
    return best;
  }
}

/** Distance in nodes from every node to the nearest one inside (Felzenszwalb and Huttenlocher). */
function distanceTo(nx: number, nz: number, inside: (p: number) => boolean): Float32Array {
  const far = 1e9;
  const out = new Float32Array(nx * nz);
  for (let p = 0; p < out.length; p++) out[p] = inside(p) ? 0 : far;
  const m = Math.max(nx, nz);
  const f = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  const line = (start: number, stride: number, len: number) => {
    for (let q = 0; q < len; q++) f[q] = out[start + q * stride];
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < len; q++) {
      let s: number;
      do s = (f[q] + q * q - f[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]);
      while (s <= z[k] && --k >= 0);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      out[start + q * stride] = (q - v[k]) * (q - v[k]) + f[v[k]];
    }
  };
  for (let i = 0; i < nx; i++) line(i, nx, nz);
  for (let j = 0; j < nz; j++) line(j * nx, 1, nx);
  for (let p = 0; p < out.length; p++) out[p] = Math.sqrt(out[p]);
  return out;
}

/** Lower every node to at most `step` per node above any other. */
function limitGrade(h: Float32Array, nx: number, nz: number, step: number): void {
  const diagonal = step * Math.SQRT2;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const p = j * nx + i;
      let v = h[p];
      if (i > 0) v = Math.min(v, h[p - 1] + step);
      if (j > 0) {
        v = Math.min(v, h[p - nx] + step);
        if (i > 0) v = Math.min(v, h[p - nx - 1] + diagonal);
        if (i < nx - 1) v = Math.min(v, h[p - nx + 1] + diagonal);
      }
      h[p] = v;
    }
  }
  for (let j = nz - 1; j >= 0; j--) {
    for (let i = nx - 1; i >= 0; i--) {
      const p = j * nx + i;
      let v = h[p];
      if (i < nx - 1) v = Math.min(v, h[p + 1] + step);
      if (j < nz - 1) {
        v = Math.min(v, h[p + nx] + step);
        if (i > 0) v = Math.min(v, h[p + nx - 1] + diagonal);
        if (i < nx - 1) v = Math.min(v, h[p + nx + 1] + diagonal);
      }
      h[p] = v;
    }
  }
}

/** Box blur, edges repeated. */
export function blur(h: Float32Array, nx: number, nz: number, radius: number): void {
  const tmp = new Float32Array(Math.max(nx, nz));
  const line = (start: number, stride: number, len: number) => {
    const at = (q: number) => h[start + (q < 0 ? 0 : q >= len ? len - 1 : q) * stride];
    let sum = 0;
    for (let q = -radius; q <= radius; q++) sum += at(q);
    for (let q = 0; q < len; q++) {
      tmp[q] = sum / (radius * 2 + 1);
      sum += at(q + radius + 1) - at(q - radius);
    }
    for (let q = 0; q < len; q++) h[start + q * stride] = tmp[q];
  };
  for (let j = 0; j < nz; j++) line(j * nx, 1, nx);
  for (let i = 0; i < nx; i++) line(i, nx, nz);
}
