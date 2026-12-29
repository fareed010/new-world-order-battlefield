/**
 * Rock, as plain numbers: no three, so that a worker can carve it (survey.ts). The heightfield gives a crag its mass;
 * here that mass is a solid in space, worn back by joints, soft beds and broken faces, and its surface is one
 * continuous skin (surface nets). Weathering only takes rock away at the sides, so none leaves the rock tiles, and
 * what has nothing under it is taken away too, so none hangs in the air.
 */

import { Terrain as Tile } from '@/engine';
import { NODES_PER_TILE, PAD, ROCK_RIM, groundUnder, type Heightfield } from './heightfield';
import { clamp01, facets, lerp, noise2, noise3, smoothstep } from './noise';

/** How finely the rock of a map is carved. */
export interface Grain {
  /** Tiles along one side of a mesh. */
  readonly chunk: number;
  /** Samples per tile, and the same for the plainer rock that throws the shadows. */
  readonly fine: number;
  readonly shadow: number;
}
const LITTLE_ROCK: Grain = { chunk: 10, fine: 11, shadow: 5 };
const MUCH_ROCK: Grain = { chunk: 10, fine: 8, shadow: 5 };
const RANGES_OF_ROCK: Grain = { chunk: 32, fine: 6, shadow: 3 };
/** Tiles of rock from which a map has much of it, and from which it has ranges: they may not hold up the start of a match, nor take many draw calls. */
const MUCH = 300;
const RANGES = 500;
/** Samples beyond the mesh, so that neighbours agree along their seam. */
const MARGIN = 7;
/** The skin goes this far into the ground. */
const SUNK = 0.12;
/** The crest may weather up to this much above the mass of the heightfield. */
const CREST = 0.12;

/** The skin of the rock in one block of the map. */
interface Skin {
  readonly position: Float32Array;
  /** Four signed bytes each, the last unused. */
  readonly normal: Int8Array;
  /** Bytes: light left in the hollow it lies in, tone of its bed, how strongly it is bedded, bend of the beds (see BEND). */
  readonly look: Uint8Array;
  readonly index: Uint32Array;
}

/** What is drawn of it, `shown` indices, and behind that a plainer skin that throws its shadow. */
export interface Rock extends Skin {
  readonly shown: number;
}

type Nodes = 'heights' | 'rock' | 'mass' | 'scree' | 'rockLow' | 'rockHigh';

/** What carving asks of the ground, and where it notes how high the rock stands: a whole Heightfield, or the part round one block (cut). */
export interface Land extends Pick<Heightfield, Nodes> {
  readonly grid: { readonly width: number; readonly height: number };
  /** The first node it holds, and how many in a row and in a column. */
  readonly i0: number;
  readonly j0: number;
  readonly nx: number;
  readonly nz: number;
}

/** Tiles beyond a block that carving it looks at: MARGIN samples of the coarsest grain, and the next node. */
const ROUND = 3;

/** Most the beds are bent up or down, in tiles. */
export const BEND = 2;

/** How far the beds have been bent up at a point. */
function bendAt(x: number, z: number, seed: number): number {
  return 1.3 * noise2(x * 0.11, z * 0.11, seed + 60) + 0.6 * noise2(x * 0.27, z * 0.27, seed + 61);
}

/** Above 0 where rock may stand: inside the rock tiles, and out of the scree. */
function rimAt({ rock, mass, scree }: Land, node: number): number {
  return Math.min((rock[node] - ROCK_RIM) * 1.2, (mass[node] - scree[node]) * 2 - 0.05);
}

export function grainOf({ grid }: Heightfield): Grain {
  let tiles = 0;
  for (const t of grid.tiles) if (t === Tile.Rock) tiles++;
  return tiles > RANGES ? RANGES_OF_ROCK : tiles > MUCH ? MUCH_ROCK : LITTLE_ROCK;
}

/** How far weathering has worn the rock back at a point in space, in tiles; about 0 at the most resistant. */
function worn(x: number, y: number, z: number, bed: number, bedded: number, seed: number): number {
  const [wx, wz] = [x + 0.16 * noise3(x * 1.7, y * 1.7, z * 1.7, seed + 70), z + 0.16 * noise3(x * 1.7, y * 1.7, z * 1.7, seed + 71)];
  const lumps = 0.5 + 0.5 * noise3(x * 1.15, y * 0.8, z * 1.15, seed + 72);
  const broken = 0.5 + 0.5 * facets(wx * 1.9, y * 1.5, wz * 1.9, seed + 73);
  const chips = 0.5 + 0.5 * facets(wx * 4.6, y * 4.1, wz * 4.6, seed + 76);
  // Soft beds are eaten back under hard ones, here deep and there hardly.
  const soft = 0.5 + 0.5 * noise2(bed * 2.6, 3.7 + 0.25 * (x + z), seed + 79);
  const thin = 0.5 + 0.5 * noise2(bed * 7.5, 1.9 + 0.4 * (x - z), seed + 80);
  // Joints run almost upright through all beds.
  const joint = smoothstep(0.13, 0, Math.abs(noise3(wx * 0.95, y * 0.16, wz * 0.95, seed + 81)));
  const crack = smoothstep(0.1, 0, Math.abs(noise3(wx * 2.3, y * 0.45, wz * 2.3, seed + 82)));
  return 0.1 * lumps + 0.24 * broken + 0.1 * chips + bedded * (0.17 * smoothstep(0.4, 0.62, soft) + 0.05 * thin) + 0.12 * joint + 0.05 * crack;
}

/** The first node of a block. */
const firstOf = (cx: number, cz: number, chunk: number) => [(cx * chunk + PAD) * NODES_PER_TILE, (cz * chunk + PAD) * NODES_PER_TILE] as const;

/** The nodes of a block row by row, as far as the land goes: where each row starts and ends in its arrays. */
function eachRow({ i0, j0, nx, nz }: Land, n0: number, m0: number, chunk: number, row: (from: number, to: number) => void): void {
  const cells = chunk * NODES_PER_TILE;
  for (let j = m0 - j0; j < Math.min(nz, m0 - j0 + cells); j++) row(j * nx + n0 - i0, j * nx + Math.min(nx, n0 - i0 + cells));
}

/** The rock in one block of the map, or null where there is none. Notes in the field how high it stands. */
export function carve(field: Land, cx: number, cz: number, seed: number, { chunk, fine, shadow }: Grain): Rock | null {
  const [n0, m0] = firstOf(cx, cz, chunk);
  eachRow(field, n0, m0, chunk, (from, to) => {
    field.rockLow.fill(-Infinity, from, to);
    field.rockHigh.fill(-Infinity, from, to);
  });

  if (!anyRock(field, n0, m0, chunk)) return null;
  const seen = skin(field, cx, cz, seed, chunk, fine, true);
  if (!seen) return null;
  const plain = skin(field, cx, cz, seed, chunk, shadow, false);
  const [vertices, shown] = [seen.position.length / 3, seen.index.length];
  if (!plain) return { ...seen, shown };
  const index = new Uint32Array(shown + plain.index.length);
  index.set(seen.index);
  for (let i = 0; i < plain.index.length; i++) index[shown + i] = plain.index[i] + vertices;
  return { position: joined(Float32Array, seen.position, plain.position), normal: joined(Int8Array, seen.normal, plain.normal), look: joined(Uint8Array, seen.look, plain.look), index, shown };
}

/** Whether there is rock in the block that starts at a node, or just beyond it. */
function anyRock({ i0, j0, nx, nz, rock }: Land, n0: number, m0: number, chunk: number): boolean {
  const cells = chunk * NODES_PER_TILE;
  const edge = 2 * NODES_PER_TILE;
  for (let j = m0 - edge - j0; j < Math.min(nz, m0 + cells + edge - j0); j++) for (let i = n0 - edge - i0; i < Math.min(nx, n0 + cells + edge - i0); i++) if (rock[j * nx + i] > ROCK_RIM) return true;
  return false;
}

function joined<T extends Float32Array | Int8Array | Uint8Array>(kind: new (n: number) => T, a: T, b: T): T {
  const out = new kind(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** Room for the samples of a block, used again for the next. */
const room: Float32Array[] = [];
const marks: Uint8Array[] = [];

function skin(field: Land, cx: number, cz: number, seed: number, chunk: number, fine: number, note: boolean): Skin | null {
  const { grid, nx } = field;
  const [n0, m0] = firstOf(cx, cz, chunk);
  // 1. Columns: what the heightfield says at every sample.
  const step = 1 / fine;
  const side = chunk * fine + 1 + 2 * MARGIN;
  const at = (i: number) => (i - MARGIN) * step;
  const [rim, top, ground, slant] = [0, 1, 2, 3].map(() => new Float32Array(side * side));
  rim.fill(-1);
  const columns: number[] = [];
  /** The part of the block that has rock in it, with a rim of air. */
  const box = { i0: side, j0: side, i1: 0, j1: 0 };
  let [low, high] = [Infinity, -Infinity];
  for (let q = 0; q < side * side; q++) {
    const [x, z] = [cx * chunk + at(q % side), cz * chunk + at(Math.floor(q / side))];
    if (x < 0 || z < 0 || x > grid.width || z > grid.height) continue;
    const [gx, gz] = [(x + PAD) * NODES_PER_TILE, (z + PAD) * NODES_PER_TILE];
    const [i, j] = [Math.floor(gx + 1e-6), Math.floor(gz + 1e-6)];
    const [u, v] = [Math.max(0, gx - i), Math.max(0, gz - j)];
    const p = (j - field.j0) * nx + i - field.i0;
    const { rock } = field;
    if (rock[p] + rock[p + 1] + rock[p + nx] + rock[p + nx + 1] === 0) continue;
    const mix = (f: (node: number) => number) => lerp(lerp(f(p), f(p + 1), u), lerp(f(p + nx), f(p + nx + 1), u), v);
    rim[q] = mix((node) => rimAt(field, node));
    ground[q] = mix((node) => groundUnder(field, node));
    if (rim[q] <= 0) continue;
    top[q] = mix((node) => field.heights[node]);
    const h = field.heights;
    const [sx, sz] = [(h[p + 1] - h[p]) * NODES_PER_TILE, (h[p + nx] - h[p]) * NODES_PER_TILE];
    slant[q] = 1 / Math.sqrt(1 + sx * sx + sz * sz);
    columns.push(q);
    box.i0 = Math.min(box.i0, Math.max(0, (q % side) - 2));
    box.i1 = Math.max(box.i1, Math.min(side - 1, (q % side) + 2));
    box.j0 = Math.min(box.j0, Math.max(0, Math.floor(q / side) - 2));
    box.j1 = Math.max(box.j1, Math.min(side - 1, Math.floor(q / side) + 2));
    low = Math.min(low, ground[q]);
    high = Math.max(high, top[q]);
  }
  if (!columns.length) return null;

  // 2. The solid: above 0 inside, about in tiles from the surface.
  const y0 = Math.floor((low - SUNK) * fine) - 2;
  const layers = Math.ceil((high + CREST) * fine) + 3 - y0;
  const slab = side * side;
  const size = slab * layers;
  if (!room[0] || room[0].length < size) {
    room[0] = new Float32Array(size);
    marks[0] = new Uint8Array(size);
    marks[1] = new Uint8Array(size);
  }
  const solid = room[0].subarray(0, size);
  for (let q = 0; q < slab; q++) solid[q] = Math.min(-0.02, rim[q]);
  for (let k = 1; k < layers; k++) solid.copyWithin(k * slab, 0, slab);
  const crest = new Float32Array(slab).fill(-Infinity);
  const bends = new Float32Array(slab);
  const beds = new Float32Array(slab);
  for (const q of columns) {
    const [x, z] = [cx * chunk + at(q % side), cz * chunk + at(Math.floor(q / side))];
    bends[q] = bendAt(x, z, seed);
    beds[q] = smoothstep(-0.3, 0.25, noise2(x * 0.07, z * 0.07, seed + 62));
    for (let k = 0; k < layers; k++) {
      const y = (y0 + k) * step;
      const over = (top[q] + CREST - y) * slant[q];
      const lean = rim[q] * 1.15 - 0.07 * Math.max(0, y - ground[q]);
      const whole = Math.min(lean, over);
      // Only near the surface does wear make a difference.
      solid[k * slab + q] = whole < 0 || whole > 0.84 ? whole : Math.min(rim[q], whole - worn(x, y, z, y - bends[q], beds[q], seed));
    }
  }
  // Rock that nothing joins to the ground goes, and hollows that nothing joins to the open air are filled.
  const kept = flood(solid, slab, side, box, columns.filter((q) => solid[slab + q] > 0).map((q) => slab + q), true, marks[0]);
  const airy = flood(solid, slab, side, box, [(layers - 1) * slab + box.j0 * side + box.i0], false, marks[1]);
  for (const q of columns)
    for (let p = q; p < solid.length; p += slab) {
      if (solid[p] > 0 && !kept[p]) solid[p] = -0.01;
      else if (solid[p] <= 0 && !airy[p]) solid[p] = 0.01;
    }
  for (const q of columns)
    for (let k = layers - 2; k >= 0; k--) {
      const [a, b] = [solid[k * slab + q], solid[(k + 1) * slab + q]];
      if (a <= 0) continue;
      crest[q] = (y0 + k + a / (a - b)) * step;
      break;
    }
  if (note) noteHeights(field, crest, n0, m0, chunk, fine, side);

  // 3. The skin: one vertex in every cell the surface runs through, and a quad round every edge it crosses.
  const position: number[] = [];
  const normal: number[] = [];
  const look: number[] = [];
  const vertices = new Map<number, number>();
  const corners = [0, 1, side, side + 1, slab, slab + 1, slab + side, slab + side + 1];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  /** Open space at a point: how far outside the rock and above the ground it lies. */
  const open = (i: number, k: number, j: number) => {
    const q = Math.round(Math.min(side - 1, Math.max(0, j))) * side + Math.round(Math.min(side - 1, Math.max(0, i)));
    const s = solid[Math.round(Math.min(layers - 1, Math.max(0, k))) * slab + q];
    return Math.min(-s, (y0 + k) * step - ground[q] + 0.04);
  };
  const vertex = (cell: number): number => {
    const known = vertices.get(cell);
    if (known !== undefined) return known;
    let [n, x, y, z] = [0, 0, 0, 0];
    const s = corners.map((d) => solid[cell + d]);
    for (const [a, b] of EDGES) {
      if (s[a] > 0 === s[b] > 0) continue;
      const t = s[a] / (s[a] - s[b]);
      x += lerp(a & 1, b & 1, t);
      z += lerp((a >> 1) & 1, (b >> 1) & 1, t);
      y += lerp(a >> 2, b >> 2, t);
      n++;
    }
    const q = cell % slab;
    const [i, j, k] = [(q % side) + x / n, Math.floor(q / side) + z / n, Math.floor(cell / slab) + y / n];
    const g = [s[0] + s[2] + s[4] + s[6] - s[1] - s[3] - s[5] - s[7], s[0] + s[1] + s[2] + s[3] - s[4] - s[5] - s[6] - s[7], s[0] + s[1] + s[4] + s[5] - s[2] - s[3] - s[6] - s[7]];
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    const [ux, uy, uz] = [g[0] / l, g[1] / l, g[2] / l];
    let light = 0;
    for (const reach of [0.13, 0.32]) light += 0.5 * clamp01((open(i + ux * reach * fine, k + uy * reach * fine, j + uz * reach * fine) / reach) * 1.15);
    const inner = corners.slice(0, 4).map((d) => q + d).find((c) => rim[c] > 0) ?? q;
    const level = (y0 + k) * step - bends[inner];
    const tone = 0.5 + 0.38 * noise2(level * 2.6, 9.1, seed + 45) + 0.22 * noise2(level * 6.7, 2.3, seed + 46);
    position.push(cx * chunk + at(i), (y0 + k) * step, cz * chunk + at(j));
    normal.push(ux * 127, uy * 127, uz * 127, 0);
    look.push(light * 255, clamp01(tone) * 255, beds[inner] * 255, clamp01(0.5 + bends[inner] / (2 * BEND)) * 255);
    vertices.set(cell, position.length / 3 - 1);
    return position.length / 3 - 1;
  };
  const index: number[] = [];
  const quad = (inside: boolean, a: number, b: number, c: number, d: number) => {
    const deep = [a, b, c, d].every((cell) => (y0 + Math.floor(cell / slab) + 1) * step < ground[cell % slab] - SUNK);
    if (deep) return;
    const v = [vertex(a), vertex(b), vertex(c), vertex(d)];
    if (inside) v.reverse();
    // Along the shorter diagonal.
    const gap = (p: number, q: number) => Math.hypot(...[0, 1, 2].map((e) => position[p * 3 + e] - position[q * 3 + e]));
    const turn = gap(v[0], v[2]) > gap(v[1], v[3]) ? 1 : 0;
    const w = [0, 1, 2, 3].map((e) => v[(e + turn) % 4]);
    index.push(w[0], w[1], w[2], w[0], w[2], w[3]);
  };
  const last = side - 1 - MARGIN;
  for (let k = 1; k < layers - 1; k++)
    for (let j = Math.max(MARGIN, box.j0); j < Math.min(last, box.j1); j++)
      for (let i = Math.max(MARGIN, box.i0); i < Math.min(last, box.i1); i++) {
        const c = k * slab + j * side + i;
        const inside = solid[c] > 0;
        // An edge belongs to the block it starts in.
        if (inside !== solid[c + slab] > 0) quad(inside, c, c - 1, c - 1 - side, c - side);
        if (inside !== solid[c + 1] > 0) quad(inside, c, c - side, c - side - slab, c - slab);
        if (inside !== solid[c + side] > 0) quad(inside, c, c - slab, c - slab - 1, c - 1);
      }
  if (!position.length) return null;
  return {
    position: Float32Array.from(position),
    normal: Int8Array.from(normal),
    look: Uint8Array.from(look),
    index: Uint32Array.from(index),
  };
}

/** Everything that is rock, or that is air, and joined to the given samples. */
function flood(solid: Float32Array, slab: number, side: number, { i0, j0, i1, j1 }: { i0: number; j0: number; i1: number; j1: number }, from: number[], rock: boolean, seen: Uint8Array): Uint8Array {
  seen.fill(0, 0, solid.length);
  const queue = from;
  for (const p of from) seen[p] = 1;
  const visit = (q: number) => {
    if (q < 0 || q >= solid.length || seen[q] || solid[q] > 0 !== rock) return;
    seen[q] = 1;
    queue.push(q);
  };
  while (queue.length) {
    const p = queue.pop()!;
    const q = p % slab;
    const i = q % side;
    const j = (q - i) / side;
    if (i > i0) visit(p - 1);
    if (i < i1) visit(p + 1);
    if (j > j0) visit(p - side);
    if (j < j1) visit(p + side);
    visit(p - slab);
    visit(p + slab);
  }
  return seen;
}

/** For every cell between four nodes: the lowest and the highest that the skin can lie in it. */
function noteHeights(field: Land, crest: Float32Array, n0: number, m0: number, chunk: number, fine: number, side: number): void {
  const { grid, i0, j0, nx, rockLow, rockHigh } = field;
  const cells = chunk * NODES_PER_TILE;
  const scale = fine / NODES_PER_TILE;
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      if (n0 + i >= (grid.width + PAD) * NODES_PER_TILE || m0 + j >= (grid.height + PAD) * NODES_PER_TILE) continue;
      let [low, high] = [Infinity, -Infinity];
      // A triangle over the cell has corners up to two samples away.
      for (let b = Math.floor(j * scale) - 2; b <= Math.ceil((j + 1) * scale) + 2; b++)
        for (let a = Math.floor(i * scale) - 2; a <= Math.ceil((i + 1) * scale) + 2; a++) {
          const c = crest[(b + MARGIN) * side + a + MARGIN];
          high = Math.max(high, c);
          if (b >= Math.floor(j * scale) - 1 && b <= Math.ceil((j + 1) * scale) + 1 && a >= Math.floor(i * scale) - 1 && a <= Math.ceil((i + 1) * scale) + 1) low = Math.min(low, c);
        }
      const cell = (m0 + j - j0) * nx + n0 + i - i0;
      rockLow[cell] = low;
      rockHigh[cell] = high;
    }
}

/** The cell between four nodes that a point of the map lies in; -1 off the map. */
function cellAt({ grid, nx }: Heightfield, x: number, z: number): number {
  if (x < 0 || z < 0 || x >= grid.width || z >= grid.height) return -1;
  return Math.floor((z + PAD) * NODES_PER_TILE) * nx + Math.floor((x + PAD) * NODES_PER_TILE);
}

/** Height at which things lie on the drawn surface: the rock where it is all round the point, or the ground. Never above what is drawn. */
export function surfaceAt(field: Heightfield, x: number, z: number): number {
  const cell = cellAt(field, x, z);
  if (cell < 0) return field.heightAt(x, z);
  const [gx, gz] = [(x + PAD) * NODES_PER_TILE, (z + PAD) * NODES_PER_TILE];
  const [u, v] = [gx - Math.floor(gx), gz - Math.floor(gz)];
  const [a, b, c, d] = [0, 1, field.nx, field.nx + 1].map((e) => field.groundUnder(cell + e));
  return Math.max(field.rockLow[cell], lerp(lerp(a, b, u), lerp(c, d, u), v));
}

/** Height that clears all rock drawn at a point. */
export function crestAt(field: Heightfield, x: number, z: number): number {
  const cell = cellAt(field, x, z);
  if (cell < 0) return field.heightAt(x, z);
  return Math.max(field.rockHigh[cell], ...[0, 1, field.nx, field.nx + 1].map((e) => field.groundUnder(cell + e)));
}

/** The rock of the whole map, block by block, row by row. */
export function carveAll(field: Heightfield, seed: number): (Rock | null)[] {
  const grain = grainOf(field);
  const out: (Rock | null)[] = [];
  for (let cz = 0; cz < Math.ceil(field.grid.height / grain.chunk); cz++) for (let cx = 0; cx < Math.ceil(field.grid.width / grain.chunk); cx++) out.push(carve(field, cx, cz, seed, grain));
  return out;
}

/** Blocks to be carved again, each with its own piece of the ground, so that a worker can do it (rock.worker.ts). */
export interface CarveJob {
  readonly seed: number;
  readonly grain: Grain;
  readonly blocks: readonly { readonly cx: number; readonly cz: number; readonly land: Land }[];
}

export type Carved = Pick<Land, 'rockLow' | 'rockHigh'> & { readonly rock: Rock | null };

/** The ground one block is carved from, copied. */
export function cut(field: Heightfield, cx: number, cz: number, { chunk }: Grain): Land {
  const [n0, m0] = firstOf(cx, cz, chunk);
  const [i0, j0] = [n0 - ROUND * NODES_PER_TILE, m0 - ROUND * NODES_PER_TILE];
  const across = (chunk + 2 * ROUND) * NODES_PER_TILE + 1;
  const [nx, nz] = [Math.min(across, field.nx - i0), Math.min(across, field.nz - j0)];
  const piece = (whole: Float32Array) => {
    const out = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) out.set(whole.subarray((j0 + j) * field.nx + i0, (j0 + j) * field.nx + i0 + nx), j * nx);
    return out;
  };
  const { heights, rock, mass, scree, rockLow, rockHigh } = field;
  return { grid: { width: field.grid.width, height: field.grid.height }, i0, j0, nx, nz, heights: piece(heights), rock: piece(rock), mass: piece(mass), scree: piece(scree), rockLow: piece(rockLow), rockHigh: piece(rockHigh) };
}

export const carveBlocks = ({ seed, grain, blocks }: CarveJob): Carved[] => blocks.map(({ cx, cz, land }) => ({ rock: carve(land, cx, cz, seed, grain), rockLow: land.rockLow, rockHigh: land.rockHigh }));

/** Notes in the whole field how high the rock stands in a block that was carved from a piece of it. */
export function note(field: Heightfield, { cx, cz, land }: CarveJob['blocks'][number], { chunk }: Grain, { rockLow, rockHigh }: Carved): void {
  const [n0, m0] = firstOf(cx, cz, chunk);
  const rows: [number, number][] = [];
  eachRow(land, n0, m0, chunk, (from, to) => rows.push([from, to]));
  let k = 0;
  eachRow(field, n0, m0, chunk, (from) => {
    const [a, b] = rows[k++];
    field.rockLow.set(rockLow.subarray(a, b), from);
    field.rockHigh.set(rockHigh.subarray(a, b), from);
  });
}
