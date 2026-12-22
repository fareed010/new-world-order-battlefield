/**
 * Bedded rock, as plain numbers: no three, so that a worker can cut it (survey.ts). The heightfield gives a crag its
 * mass; here that mass is cut into folded beds, each a slab with an upright broken face and a tread on top, which a
 * grid of heights cannot show. Every bed is the part of the mass that rises above its level, so the slabs follow the
 * ground wherever it moves, and none leaves the rock tiles.
 */

import { BED_RIM, NODES_PER_TILE, PAD, type Heightfield } from './heightfield';
import { clamp01, lerp, noise2, smoothstep } from './noise';

/** Tiles along one side of a mesh. */
export const CHUNK = 10;
/** Nodes beyond the mesh, so that neighbours agree along their seam. */
const MARGIN = 4;
const SIDE = CHUNK * NODES_PER_TILE + 1 + 2 * MARGIN;
/** Beds that the same joints run through, weathering back as one cliff. */
const CLIFF = 3;
/** Tiles along and across a block between joints. */
const LONG = 0.9;
const SHORT = 0.6;
/** Tiles by which a point is tried on each side for the slope of the beds. */
const REACH = 0.1;

/** Level the beds have been bent to at a point: a dip to the east that every outcrop turns its own way. */
export function fold(x: number, z: number, seed: number): number {
  return x * 0.13 - z * 0.08 + 1.25 * noise2(x * 0.115, z * 0.115, seed + 60);
}

/** Lower faces of the beds before they were bent, over every height a map can have: runs of thin beds between massive ones. */
const LEVELS: readonly number[] = (() => {
  const out = [-40];
  while (out[out.length - 1] < 60) {
    const run = 0.5 + 0.5 * noise2(out.length * 0.41, 4.2, 61);
    const own = 0.5 + 0.5 * noise2(out.length * 7.37, 9.2, 62);
    out.push(out[out.length - 1] + 0.055 + 0.34 * smoothstep(0.3, 0.8, run * 0.6 + own * 0.4) + 0.08 * own);
  }
  return out;
})();

/** Index of the bed a level lies in. */
function bedAt(level: number): number {
  let [low, high] = [0, LEVELS.length - 2];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (LEVELS[middle] <= level) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Vertices of the beds in one block of the map. The upright faces come first, `faces` vertices of them; the treads follow. */
export interface Beds {
  readonly position: Float32Array;
  /** Four signed bytes each, the last unused. */
  readonly normal: Int8Array;
  /** Bytes: light left in the corner it lies in, tone and rust of its bed, height within the bed. */
  readonly look: Uint8Array;
  readonly faces: number;
}

class Sheet {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly look: number[] = [];

  put(x: number, y: number, z: number, n: readonly number[], light: number, tone: number, rust: number, up: number): void {
    this.position.push(x, y, z);
    this.normal.push(n[0] * 127, n[1] * 127, n[2] * 127, 0);
    this.look.push(light * 255, tone * 255, rust * 255, up * 255);
  }
}

/** The nodes of one block of the map, and what the heightfield says there. */
class Block {
  /** Node of the heightfield at every sample; -1 off the map. */
  readonly node = new Int32Array(SIDE * SIDE).fill(-1);
  readonly rim = new Float32Array(SIDE * SIDE).fill(-1);
  /** Bend of the beds. */
  readonly bend = new Float32Array(SIDE * SIDE);
  /** The ground mesh at the foot of the beds, unbent. */
  readonly ground = new Float32Array(SIDE * SIDE);
  readonly rock: number[] = [];
  /** The cliff whose joints were found last at every sample; with it how high its block stands, how far out, and how it leans back. */
  private readonly jointed = new Int32Array(SIDE * SIDE).fill(-1);
  private readonly top = new Float32Array(SIDE * SIDE);
  private readonly hold = new Float32Array(SIDE * SIDE);
  private readonly lean = new Float32Array(SIDE * SIDE);
  low = Infinity;
  high = -Infinity;

  constructor(
    private readonly field: Heightfield,
    readonly cx: number,
    readonly cz: number,
    private readonly seed: number,
  ) {
    const { grid, nx } = field;
    const [i0, j0] = [(cx * CHUNK + PAD) * NODES_PER_TILE - MARGIN, (cz * CHUNK + PAD) * NODES_PER_TILE - MARGIN];
    for (let p = 0; p < SIDE * SIDE; p++) {
      const [i, j] = [i0 + (p % SIDE), j0 + Math.floor(p / SIDE)];
      const [x, z] = [field.nodeX(i), field.nodeX(j)];
      if (x < 0 || z < 0 || x > grid.width || z > grid.height) continue;
      const node = (this.node[p] = j * nx + i);
      this.rim[p] = rimAt(field, node);
      this.bend[p] = fold(x, z, seed);
      this.ground[p] = field.groundUnder(node) - this.bend[p];
      if (this.rim[p] <= 0) continue;
      this.rock.push(p);
      this.low = Math.min(this.low, this.ground[p]);
      this.high = Math.max(this.high, field.heights[node] - this.bend[p]);
    }
  }

  x(p: number): number {
    return this.cx * CHUNK + ((p % SIDE) - MARGIN) / NODES_PER_TILE;
  }

  z(p: number): number {
    return this.cz * CHUNK + (Math.floor(p / SIDE) - MARGIN) / NODES_PER_TILE;
  }

  /** Whether a bed reaches a sample (above 0). Joints cut it into blocks, and each block stands or falls as one. */
  reach(p: number, bed: number): number {
    // Buried: there is rock all the way down.
    if (LEVELS[bed + 1] < this.ground[p]) return this.rim[p];
    const cliff = Math.floor(bed / CLIFF);
    if (this.jointed[p] !== cliff) this.joint(p, cliff);
    const chips = 0.05 * noise2(this.x(p) * 5.3, this.z(p) * 5.3 + bed * 9.1, this.seed + 44);
    // Thin beds are soft and weather back, and every bed of a cliff stands back a little from the one below.
    const back = smoothstep(0.24, 0.1, LEVELS[bed + 1] - LEVELS[bed]) * 0.06 + (bed % CLIFF) * this.lean[p];
    return Math.min(this.rim[p] - back, this.hold[p] - back + chips, this.top[p] - LEVELS[bed] + chips);
  }

  /** Finds the block a sample belongs to in a cliff, and what holds for all its beds. */
  private joint(p: number, cliff: number): void {
    const { field, seed } = this;
    const [x, z] = [this.x(p), this.z(p)];
    const turn = 0.6 + 0.5 * noise2(x * 0.09, z * 0.09, seed + 47);
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const wobble = 0.09 * noise2(x * 1.9, z * 1.9, seed + 41);
    // Some cliffs break into long blocks, some into short ones, and no two rows alike.
    const size = 0.8 + 0.35 * noise2(cliff * 1.7, 3.1, seed + 50);
    const short = SHORT * size;
    const across = (z * c - x * s + wobble) / short + cliff * 0.37;
    const row = Math.floor(across);
    const long = LONG * size * (1 + 0.45 * noise2(row * 3.3, cliff * 2.3, seed + 51));
    const along = (x * c + z * s + wobble) / long;
    const column = Math.floor(along);
    // The block is judged by a point nearer its middle.
    const [da, db] = [(column + 0.5 - along) * long * 0.5, (row + 0.5 - across) * short * 0.5];
    const node = nodeAt(field, x + da * c - db * s, z + da * s + db * c);
    const loose = 0.5 + 0.5 * noise2(column * 7.31 + 0.5, row * 5.17 + cliff * 3.7 + 0.5, seed + 43);
    this.jointed[p] = cliff;
    this.top[p] = field.heights[node] - fold(field.nodeX(node % field.nx), field.nodeX(Math.floor(node / field.nx)), seed) - 0.12 * loose;
    this.hold[p] = rimAt(field, node) + 0.16 - 0.26 * loose;
    this.lean[p] = 0.035 * (1 + noise2(x * 1.3, z * 1.3 + cliff, seed + 49));
  }
}

function nodeAt(field: Heightfield, x: number, z: number): number {
  const { width, height } = field.grid;
  return Math.round((Math.min(height, Math.max(0, z)) + PAD) * NODES_PER_TILE) * field.nx + Math.round((Math.min(width, Math.max(0, x)) + PAD) * NODES_PER_TILE);
}

/** Above 0 where beds may stand: inside the rock tiles, and out of the scree. */
function rimAt({ rock, mass, scree }: Heightfield, node: number): number {
  return Math.min((rock[node] - BED_RIM) * 1.2, (mass[node] - scree[node]) * 2 - 0.05);
}

/** The four nodes round a point where one of them is in the rock, or null. */
function rockRound({ grid, nx, rock }: Heightfield, x: number, z: number): readonly number[] | null {
  if (x < 0 || z < 0 || x >= grid.width || z >= grid.height) return null;
  const at = Math.floor((z + PAD) * NODES_PER_TILE) * nx + Math.floor((x + PAD) * NODES_PER_TILE);
  const around = [at, at + 1, at + nx, at + nx + 1];
  return around.some((p) => rock[p] > BED_RIM) ? around : null;
}

/** Height at which things lie on the drawn surface: a tread where it is all round the point, or the ground. Never above what is drawn. */
export function surfaceAt(field: Heightfield, x: number, z: number): number {
  const around = rockRound(field, x, z);
  if (!around) return field.heightAt(x, z);
  const [gx, gz] = [(x + PAD) * NODES_PER_TILE, (z + PAD) * NODES_PER_TILE];
  const [u, v] = [gx - Math.floor(gx), gz - Math.floor(gz)];
  const [a, b, c, d] = around.map((p) => field.groundUnder(p));
  return Math.max(Math.min(...around.map((p) => field.tread[p])), lerp(lerp(a, b, u), lerp(c, d, u), v));
}

/** A tread that slopes rises this much at most between two nodes. */
const SLACK = 0.1;

/** Height that clears all rock drawn at a point. */
export function crestAt(field: Heightfield, x: number, z: number): number {
  const around = rockRound(field, x, z);
  return around ? Math.max(...around.map((p) => Math.max(field.tread[p] + SLACK, field.groundUnder(p)))) : field.heightAt(x, z);
}

/** The beds of one block of the map, or null where there is no rock. Notes the height of their treads in the field. */
export function bedded(field: Heightfield, cx: number, cz: number, seed: number): Beds | null {
  const block = new Block(field, cx, cz, seed);
  const { node, bend, ground } = block;
  const within = (p: number) => p % SIDE >= MARGIN && p % SIDE < SIDE - MARGIN && p >= MARGIN * SIDE && p < (SIDE - MARGIN) * SIDE;
  for (let p = 0; p < node.length; p++) if (node[p] >= 0 && within(p)) field.tread[node[p]] = -Infinity;
  if (!block.rock.length) return null;

  const [faces, treads] = [new Sheet(), new Sheet()];
  /**
   * Where a bed is: only on top of the one below, and nowhere as a splinter. Splinters are judged on beds that still
   * have theirs, or the choice would run on from bed to bed and across the seam to a neighbour that chose otherwise.
   */
  let whole: Float32Array | null = null;
  const inside = (bed: number, stands: Float32Array | null) => {
    const below = whole;
    const raw = (whole = new Float32Array(SIDE * SIDE).fill(-0.1));
    for (const p of block.rock) raw[p] = below && below[p] <= 0 ? -0.1 : Math.max(-0.2, Math.min(block.reach(p, bed), below ? below[p] : 1));
    const out = raw.slice();
    for (const p of block.rock) {
      if (stands) out[p] = Math.min(out[p], stands[p]);
      const [i, j] = [p % SIDE, Math.floor(p / SIDE)];
      if (raw[p] <= 0 || i < 2 || j < 2 || i >= SIDE - 2 || j >= SIDE - 2 || LEVELS[bed + 1] < ground[p]) continue;
      let beside = 0;
      for (const d of [1, -1, SIDE, -SIDE, SIDE + 1, SIDE - 1, 1 - SIDE, -1 - SIDE]) if (raw[p + d] > 0) beside++;
      let wide = 0;
      for (const d of [2, -2, 2 * SIDE, -2 * SIDE, 2 * SIDE + 2, 2 * SIDE - 2, 2 - 2 * SIDE, -2 - 2 * SIDE]) if (raw[p + d] > 0) wide++;
      if (beside < 3 || wide < 3) out[p] = -0.02;
    }
    return out;
  };
  let under: Float32Array | null = null;
  let bed = bedAt(block.low) - 1;
  bed -= bed % CLIFF;
  let here = inside(bed, null);
  for (; bed + 2 < LEVELS.length && LEVELS[bed] < block.high; bed++) {
    const above = inside(bed + 1, here);
    const top = LEVELS[bed + 1];
    const sole = LEVELS[bed] - 0.04;
    const tone = clamp01(0.5 + 0.75 * noise2(bed * 3.7, 1.3, seed + 45));
    const rust = clamp01(1.6 * noise2(bed * 1.9, 7.3, seed + 48));
    for (const p of block.rock) if (here[p] > 0 && within(p)) field.tread[node[p]] = top + bend[p];
    // A sample, or a point between two where the bed ends.
    type Spot = { x: number; z: number; bend: number; ground: number; above: number; ledge: number; gx: number; gz: number; end: boolean };
    const spot = (p: number, q: number, t: number): Spot => {
      const mix = (a: number, b: number) => a + (b - a) * t;
      const gx = mix(here[p + 1] - here[p - 1], here[q + 1] - here[q - 1]);
      const gz = mix(here[p + SIDE] - here[p - SIDE], here[q + SIDE] - here[q - SIDE]);
      const l = Math.hypot(gx, gz) || 1;
      return {
        x: mix(block.x(p), block.x(q)),
        z: mix(block.z(p), block.z(q)),
        bend: mix(bend[p], bend[q]),
        ground: mix(ground[p], ground[q]),
        above: mix(above[p], above[q]),
        ledge: under ? mix(under[p], under[q]) : 0,
        gx: gx / l,
        gz: gz / l,
        end: t > 0,
      };
    };
    const up = (s: Spot) => {
      const n = [fold(s.x - REACH, s.z, seed) - fold(s.x + REACH, s.z, seed), 2 * REACH, fold(s.x, s.z - REACH, seed) - fold(s.x, s.z + REACH, seed)];
      const l = Math.hypot(n[0], n[1], n[2]);
      return n.map((v) => v / l);
    };
    const triangle = (a: number, b: number, c: number) => {
      if (here[a] <= 0 && here[b] <= 0 && here[c] <= 0) return;
      if (ground[a] > top && ground[b] > top && ground[c] > top) return;
      const around: Spot[] = [];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        if (here[p] > 0) around.push(spot(p, p, 0));
        if (here[p] > 0 !== here[q] > 0) {
          const [from, to] = p < q ? [p, q] : [q, p];
          around.push(spot(from, to, Math.min(1, Math.max(1e-4, here[from] / (here[from] - here[to])))));
        }
      }
      // Not where the next bed lies on it.
      if (around.some((s) => s.above <= 0)) {
        const n = up(around[0]);
        const lay = (s: Spot) => treads.put(s.x, top + s.bend, s.z, n, 0.45 + 0.55 * clamp01(-s.above / 0.1), tone, rust, 1);
        for (let k = 1; k + 1 < around.length; k++) [around[0], around[k], around[k + 1]].forEach(lay);
      }
      for (let k = 0; k < around.length; k++) {
        const [s, e] = [around[k], around[(k + 1) % around.length]];
        if (!s.end || !e.end) continue;
        const run = Math.hypot(e.x - s.x, e.z - s.z);
        if (run < 1e-5) continue;
        const n = [-(e.z - s.z) / run, 0.12, (e.x - s.x) / run];
        if (n[0] * (s.gx + e.gx) + n[2] * (s.gz + e.gz) > 0) [n[0], n[2]] = [-n[0], -n[2]];
        const l = Math.hypot(n[0], n[1], n[2]);
        for (let i = 0; i < 3; i++) n[i] /= l;
        // Dark at the foot only where a ledge or the ground runs out before it: beds that end together are one wall.
        const foot = (v: Spot) => (v.ground > LEVELS[bed] - 0.1 ? 0.35 : 0.85 - 0.5 * clamp01(v.ledge / 0.08));
        const stand = (v: Spot, h: number) => faces.put(v.x, h + v.bend, v.z, n, h === top ? 1 : foot(v), tone, rust, h === top ? 1 : 0);
        stand(s, sole);
        stand(e, top);
        stand(s, top);
        stand(s, sole);
        stand(e, sole);
        stand(e, top);
      }
    };
    for (let j = MARGIN; j < SIDE - MARGIN - 1; j++)
      for (let i = MARGIN; i < SIDE - MARGIN - 1; i++) {
        const p = j * SIDE + i;
        // Seen from above, counter-clockwise.
        triangle(p, p + SIDE, p + 1);
        triangle(p + 1, p + SIDE, p + SIDE + 1);
      }
    under = here;
    here = above;
  }
  if (!faces.position.length && !treads.position.length) return null;
  const all = (key: 'position' | 'normal' | 'look') => faces[key].concat(treads[key]);
  return { position: Float32Array.from(all('position')), normal: Int8Array.from(all('normal')), look: Uint8Array.from(all('look')), faces: faces.position.length / 3 };
}

/** The beds of the whole map, block by block, row by row. */
export function cutBeds(field: Heightfield, seed: number): (Beds | null)[] {
  const out: (Beds | null)[] = [];
  for (let cz = 0; cz < Math.ceil(field.grid.height / CHUNK); cz++) for (let cx = 0; cx < Math.ceil(field.grid.width / CHUNK); cx++) out.push(bedded(field, cx, cz, seed));
  return out;
}
