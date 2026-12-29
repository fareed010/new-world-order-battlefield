/**
 * Where people live and what they have made of the land: villages, roads, fields and power lines. Visual only.
 * Houses stand where the simulation has small outcrops of rock, which nothing can drive over, and on foreign
 * land. All else is low enough to be driven flat.
 */

import { Vector3 } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Borders } from './borders';
import { NODES_PER_TILE, PAD, type Heightfield } from './heightfield';
import { CROPS, type Living } from './living';
import { fbm, noise2, randomFrom, smoothstep } from './noise';
import type { Crossing } from './rivers';

export interface Point {
  readonly x: number;
  readonly z: number;
}
/** Tiles of one village, as indices into the map. */
export type Village = readonly number[];

export interface Homes {
  /** The drawn tiles, with the outcrops that became villages as open ground. */
  readonly tiles: Uint8Array;
  /** 1 on tiles with a house: nothing drives there. */
  readonly built: Uint8Array;
  readonly villages: readonly Village[];
}

/** The largest outcrop that becomes a village; larger ones stay hills. */
const LARGEST_VILLAGE = 7;
/** Tiles of a longer ridge for each village on it, and the same where a map has so many tiles of crag that they are whole ranges. */
const RIDGE_PER_VILLAGE = 11;
const RANGE_PER_VILLAGE = 30;
const RANGES = 1000;
/** Tiles round a nation's start that are left to its base. */
const BASE = 7;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const AROUND = [...SIDES, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

export function settle(tiles: Uint8Array, { tiles: drawn, abroad }: Pick<Borders, 'tiles' | 'abroad'>, width: number, height: number, spawns: readonly { x: number; y: number }[], seed: number): Homes {
  const out = drawn.slice();
  const built = new Uint8Array(tiles.length);
  const villages: Village[] = [];
  const rnd = randomFrom(seed + 601);
  const done = new Uint8Array(tiles.length);
  const near = (i: number, reach: number, test: (j: number) => boolean) => {
    const [x, z] = [i % width, Math.floor(i / width)];
    for (let dz = -reach; dz <= reach; dz++)
      for (let dx = -reach; dx <= reach; dx++) {
        const [cx, cz] = [x + dx, z + dz];
        if (cx >= 0 && cz >= 0 && cx < width && cz < height && test(cz * width + cx)) return true;
      }
    return false;
  };
  const wet = (j: number) => out[j] === Tile.Water || out[j] === Tile.River || out[j] === Tile.Ford;
  // Crags by the water and by a base stay.
  const fit = tiles.map((t, i) => (t === Tile.Rock && !near(i, 1, wet) && !spawns.some((s) => Math.hypot(s.x - (i % width), s.y - Math.floor(i / width)) < BASE) ? 1 : 0));
  const perVillage = fit.reduce((n, f) => n + f, 0) > RANGES ? RANGE_PER_VILLAGE : RIDGE_PER_VILLAGE;
  /** Up to `most` tiles that hang together, from one on. */
  const gather = (first: number, most: number): number[] => {
    const patch = [first];
    done[first] = 1;
    for (let k = 0; k < patch.length; k++)
      for (const [dx, dz] of AROUND) {
        const [x, z] = [(patch[k] % width) + dx, Math.floor(patch[k] / width) + dz];
        const j = z * width + x;
        if (patch.length >= most || x < 0 || z < 0 || x >= width || z >= height || done[j] || !fit[j]) continue;
        done[j] = 1;
        patch.push(j);
      }
    return patch;
  };
  for (let i = 0; i < tiles.length; i++) {
    if (!fit[i] || done[i]) continue;
    const patch = gather(i, Infinity);
    if (patch.length <= LARGEST_VILLAGE) {
      villages.push(patch);
      continue;
    }
    // A long ridge keeps most of its crags: villages lie at its ends and in its gaps.
    for (const j of patch) done[j] = 0;
    for (let n = Math.ceil(patch.length / perVillage); n > 0; n--) {
      let end = -1;
      let fewest = 9;
      for (const j of patch) {
        if (done[j]) continue;
        const beside = AROUND.filter(([dx, dz]) => fit[j + dx + dz * width] && !done[j + dx + dz * width]).length + rnd();
        if (beside < fewest) [end, fewest] = [j, beside];
      }
      if (end >= 0) villages.push(gather(end, 3 + Math.floor(rnd() * 3)));
    }
    for (const j of patch) done[j] = 1;
  }
  // Life goes on across the border.
  let foreign = 0;
  for (const a of abroad) if (a) foreign++;
  for (let n = Math.round(foreign / 170), tries = n * 12; n > 0 && tries > 0; tries--) {
    const i = Math.floor(rnd() * tiles.length);
    if (!abroad[i] || near(i, 3, (j) => !abroad[j]) || near(i, 5, (j) => built[j] === 1)) continue;
    const patch = [i];
    for (let k = 3 + Math.floor(rnd() * 5); k > 0; k--) {
      const [dx, dz] = AROUND[Math.floor(rnd() * AROUND.length)];
      const from = patch[Math.floor(rnd() * patch.length)];
      const j = from + dx + dz * width;
      if (abroad[j] && !patch.includes(j)) patch.push(j);
    }
    for (const j of patch) built[j] = 1;
    villages.push(patch);
    n--;
  }
  for (const v of villages)
    for (const j of v) {
      built[j] = 1;
      out[j] = Tile.Grass;
    }
  return { tiles: out, built, villages };
}

export interface Field {
  readonly x: number;
  readonly z: number;
  /** Direction of its rows, and half its length along and across them; a circle has one radius. */
  readonly angle: number;
  readonly long: number;
  readonly wide: number;
  readonly round: boolean;
  readonly crop: number;
}
export interface Road {
  readonly line: readonly Point[];
  readonly main: boolean;
}
export interface Country {
  readonly homes: Homes;
  readonly roads: readonly Road[];
  /** The way wheels take through each ford, bank to bank: along the roads that meet in it, and up the bare bank where none does. */
  readonly passages: readonly (readonly Point[])[];
  readonly fields: readonly Field[];
  /**
   * RGBA per node: nearness to a road's middle (255 there, 153 at its edge), tiles to the edge of the field a point
   * is in, kind of crop, direction of its rows (0..PI).
   */
  readonly use: Uint8Array;
}

/**
 * Whether the yard of the house on tile `i` stays open towards the side `dx, dz`: to a road, so that people get in and
 * out, and to a lane between houses, so that nobody who drives into a village is walled in there.
 */
export function opensTo({ homes, use }: Pick<Country, 'homes' | 'use'>, field: Pick<Heightfield, 'nx' | 'grid'>, i: number, dx: number, dz: number): boolean {
  const { width, height } = field.grid;
  const [x, z] = [(i % width) + dx, Math.floor(i / width) + dz];
  if (x < 1 || z < 1 || x >= width - 1 || z >= height - 1) return true;
  const next = z * width + x;
  let houses = 0;
  for (const [ax, az] of SIDES) houses += homes.built[next + ax + az * width];
  if (houses >= 2) return true;
  for (let v = 0; v <= NODES_PER_TILE; v++)
    for (let u = 0; u <= NODES_PER_TILE; u++) if (use[((z + PAD) * NODES_PER_TILE + v) * field.nx * 4 + ((x + PAD) * NODES_PER_TILE + u) * 4] > ON_ROAD) return true;
  return false;
}

/** What `use` says of ground that belongs to a road, its verge included. */
const ON_ROAD = 120;
const HALF_ROAD = { main: 0.34, minor: 0.2 } as const;
/** How far from its middle a road is known in the texture, in half widths. */
export const ROAD_REACH = 2.5;

export function planCountry(field: Heightfield, homes: Homes, living: Living, snow: (node: number) => number, abroad: Uint8Array, seed: number): Country {
  const use = new Uint8Array(field.nx * field.nz * 4);
  const roads = layRoads(field, homes, abroad, seed);
  for (const r of roads) stampRoad(field, use, r);
  const passages = field.crossings.map((c) => {
    const [near, far] = [-1, 1].map((side) => roadFrom(c, side, roads) ?? bareBank(field, use, c, side));
    return [...near.reverse(), { x: c.x, z: c.z }, ...far];
  });
  const fields = layFields(field, homes, living, snow, abroad, use, seed);
  return { homes, roads, passages, fields, use };
}

/** How far from the middle of a ford its passage follows a road, and how far up a bank without one the mud reaches, in tiles. */
const FOLLOWED = 2;
const BARE_BANK = 1.1;
/** Nearness to a road's middle that shows as its dusty edge. */
const MUD = 0.76;

/** The road that leaves a ford on one side of the river (-1 or 1), from the water on; the straightest, where there are more. */
function roadFrom(c: Crossing, side: number, roads: readonly Road[]): Point[] | null {
  let best: Point[] | null = null;
  let straightest = 0.35;
  for (const { line } of roads) {
    const points = [...along(line, 0.1), line[line.length - 1]].map(({ x, z }) => ({ x, z }));
    const off = points.map((p) => Math.hypot(p.x - c.x, p.z - c.z));
    const middle = off.indexOf(Math.min(...off));
    if (off[middle] > 0.6) continue;
    for (const step of [-1, 1]) {
      const arm: Point[] = [];
      for (let k = middle + step; k >= 0 && k < points.length && off[k] < FOLLOWED; k += step) if (off[k] > 0.3) arm.push(points[k]);
      const end = arm[arm.length - 1];
      if (!end || Math.hypot(end.x - c.x, end.z - c.z) < BARE_BANK) continue;
      const straight = (side * ((end.x - c.x) * c.dx + (end.z - c.z) * c.dz)) / Math.hypot(end.x - c.x, end.z - c.z);
      if (straight > straightest) [best, straightest] = [arm, straight];
    }
  }
  return best;
}

/** Mud where wheels climb out of a ford into open country: as wide as a road at the water, gone within half a tile, and nowhere paved. */
function bareBank(field: Heightfield, use: Uint8Array, c: Crossing, side: number): Point[] {
  const bank = Array.from({ length: 11 }, (_, k) => (k / 10) * BARE_BANK).map((d) => ({ x: c.x + c.dx * side * d, z: c.z + c.dz * side * d }));
  bank.forEach(({ x, z }, k) => stamp(field, use, x, z, HALF_ROAD.main * ROAD_REACH, MUD - 0.26 * smoothstep(0.45, 1, k / 10)));
  return bank.slice(3);
}

/** The cheapest ways between all places, each new one branching off what is there already. */
function layRoads(field: Heightfield, homes: Homes, abroad: Uint8Array, seed: number): Road[] {
  const { width, height, tiles, spawns } = field.grid;
  const n = tiles.length;
  const cost = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [x, z] = [i % width, Math.floor(i / width)];
    const t = tiles[i];
    if (homes.built[i] || t === Tile.Water || t === Tile.River || t === Tile.Rock) continue;
    const here = field.heightAt(x + 0.5, z + 0.5);
    const slope = Math.abs(field.heightAt(x + 1.5, z + 0.5) - here) + Math.abs(field.heightAt(x + 0.5, z + 1.5) - here);
    cost[i] = 1 + slope * 4 + 1.1 * (noise2(x * 0.3, z * 0.3, seed + 61) + 1) + (t === Tile.Ore ? 5 : t === Tile.Beach ? 1.5 : t === Tile.Ford ? 1.5 : 0);
    for (const [dx, dz] of SIDES) {
      const j = i + dx + dz * width;
      if (x + dx < 0 || x + dx >= width || j < 0 || j >= n) continue;
      if (tiles[j] === Tile.Rock || tiles[j] === Tile.Water || tiles[j] === Tile.River) cost[i] += 0.8;
    }
  }
  const beside = (i: number) => {
    for (const [dx, dz] of AROUND) {
      const [x, z] = [(i % width) + dx, Math.floor(i / width) + dz];
      if (x >= 0 && z >= 0 && x < width && z < height && cost[z * width + x] > 0 && tiles[z * width + x] !== Tile.Ore) return z * width + x;
    }
    return -1;
  };
  const main: number[] = spawns.map((s) => s.y * width + s.x);
  const minor: number[] = [];
  for (const c of field.crossings) main.push(Math.floor(c.z) * width + Math.floor(c.x));
  for (const v of homes.villages) {
    const door = v.map(beside).find((i) => i >= 0);
    if (door !== undefined) minor.push(door);
  }
  for (let i = 0, last = -99; i < n; i++) {
    if (tiles[i] !== Tile.Ore || i - last < 40) continue;
    const edge = beside(i);
    if (edge >= 0) minor.push(edge);
    last = i;
  }

  const roads: Road[] = [];
  /** Where the road through a tile really runs once its corners are eased. */
  const on = new Map<number, Point>();
  // As exact as the keys of the heap: rounded, half the tiles would look outdated there and never be left again.
  const best = new Float64Array(n);
  const from = new Int32Array(n);
  const heap = new Heap();
  const centre = (i: number): Point => ({ x: (i % width) + 0.5, z: Math.floor(i / width) + 0.5 });
  for (const [places, isMain] of [[main, true], [minor, false]] as const) {
    const left = new Set(places.filter((i) => cost[i] > 0 && !on.has(i)));
    while (left.size) {
      best.fill(Infinity);
      heap.clear();
      for (const i of on.keys()) {
        best[i] = 0;
        from[i] = -1;
        heap.push(i, 0);
      }
      let reached = -1;
      while (heap.size) {
        const at = heap.top();
        const i = heap.pop();
        if (at > best[i]) continue;
        if (left.has(i)) {
          reached = i;
          break;
        }
        const [x, z] = [i % width, Math.floor(i / width)];
        for (let k = 0; k < AROUND.length; k++) {
          const [dx, dz] = AROUND[k];
          const [cx, cz] = [x + dx, z + dz];
          const j = cz * width + cx;
          if (cx < 0 || cz < 0 || cx >= width || cz >= height || !cost[j]) continue;
          if (k > 3 && (!cost[z * width + cx] || !cost[cz * width + x])) continue;
          const to = at + cost[j] * (k > 3 ? 1.414 : 1);
          if (to >= best[j]) continue;
          best[j] = to;
          from[j] = i;
          heap.push(j, to);
        }
      }
      if (reached < 0) {
        // Another island, or the first place of all: a new network starts here.
        const first = left.values().next().value!;
        left.delete(first);
        on.set(first, centre(first));
        continue;
      }
      left.delete(reached);
      const way: number[] = [];
      for (let i = reached; i >= 0; i = from[i]) way.push(i);
      let points = way.map((i) => on.get(i) ?? centre(i));
      for (let pass = 0; pass < 4; pass++)
        points = points.map((p, k) => (k === 0 || k === points.length - 1 ? p : { x: (points[k - 1].x + 2 * p.x + points[k + 1].x) / 4, z: (points[k - 1].z + 2 * p.z + points[k + 1].z) / 4 }));
      way.forEach((i, k) => {
        if (!on.has(i)) on.set(i, points[k]);
        left.delete(i);
      });
      if (points.length > 1) roads.push({ line: points, main: isMain && !abroad[reached] });
    }
  }
  return roads;
}

function stampRoad(field: Heightfield, use: Uint8Array, { line, main }: Road): void {
  const reach = (main ? HALF_ROAD.main : HALF_ROAD.minor) * ROAD_REACH;
  for (const { x, z } of along(line, 0.08)) stamp(field, use, x, z, reach, 1);
}

/** Wear the ground round a point as a road does, up to `most` (1 = a road's middle). */
function stamp(field: Heightfield, use: Uint8Array, x: number, z: number, reach: number, most: number): void {
  const { nx, nz, shore, ford, quarry } = field;
  const [i0, i1] = [Math.max(0, Math.ceil((x - reach + PAD) * NODES_PER_TILE)), Math.min(nx - 1, Math.floor((x + reach + PAD) * NODES_PER_TILE))];
  const [j0, j1] = [Math.max(0, Math.ceil((z - reach + PAD) * NODES_PER_TILE)), Math.min(nz - 1, Math.floor((z + reach + PAD) * NODES_PER_TILE))];
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const p = j * nx + i;
      if ((shore[p] < 0.03 && ford[p] < 0.15) || quarry[p] > 0.6) continue;
      const near = 255 * Math.min(most, 1 - Math.hypot(field.nodeX(i) - x, field.nodeX(j) - z) / reach);
      if (near > use[p * 4]) use[p * 4] = near;
    }
}

/** Points at even steps along a line, with corners rounded. */
export function* along(line: readonly Point[], step: number): Generator<Point & { heading: number }> {
  let left = 0;
  for (let k = 0; k + 1 < line.length; k++) {
    const [a, b, c, d] = [line[Math.max(0, k - 1)], line[k], line[k + 1], line[Math.min(line.length - 1, k + 2)]];
    const length = Math.hypot(c.x - b.x, c.z - b.z);
    if (length < 1e-4) continue;
    for (; left < length; left += step) {
      const t = left / length;
      const spline = (p: number, q: number, r: number, s: number) => q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
      yield { x: spline(a.x, b.x, c.x, d.x), z: spline(a.z, b.z, c.z, d.z), heading: Math.atan2(c.z - b.z, c.x - b.x) };
    }
    left -= length;
  }
}

/** Tiles from a point to the edge of a field, positive inside. */
export function insideField(f: Field, x: number, z: number): number {
  const [dx, dz] = [x - f.x, z - f.z];
  if (f.round) return f.long - Math.hypot(dx, dz);
  const [c, s] = [Math.cos(f.angle), Math.sin(f.angle)];
  return Math.min(f.long - Math.abs(dx * c + dz * s), f.wide - Math.abs(dz * c - dx * s));
}

/** Points along the edge of a field, `out` tiles outside it, with the direction of the edge there. */
export function* edges(f: Field, step: number, out: number): Generator<Point & { heading: number }> {
  if (f.round) {
    const r = f.long + out;
    for (let a = 0; a < Math.PI * 2; a += step / r) yield { x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r, heading: a + Math.PI / 2 };
    return;
  }
  const [c, s] = [Math.cos(f.angle), Math.sin(f.angle)];
  const [l, w] = [f.long + out, f.wide + out];
  const at = (a: number, b: number, turn: number) => ({ x: f.x + c * a - s * b, z: f.z + s * a + c * b, heading: f.angle + turn });
  for (let a = -l + step / 2; a < l; a += step) for (const side of [-w, w]) yield at(a, side, 0);
  for (let b = -w + step / 2; b < w; b += step) for (const side of [-l, l]) yield at(side, b, Math.PI / 2);
}

function layFields(field: Heightfield, homes: Homes, living: Living, snow: (node: number) => number, abroad: Uint8Array, use: Uint8Array, seed: number): Field[] {
  const { nx, shore } = field;
  const { width, height, tiles, spawns } = field.grid;
  const rnd = randomFrom(seed + 607);
  const normal = new Vector3();
  const out: Field[] = [];
  const free = (f: Field): boolean => {
    const reach = Math.hypot(f.long, f.wide);
    for (let z = f.z - reach; z <= f.z + reach; z += 0.3)
      for (let x = f.x - reach; x <= f.x + reach; x += 0.3) {
        if (insideField(f, x, z) < -0.1) continue;
        const [tx, tz] = [Math.floor(x), Math.floor(z)];
        if (tx < 0 || tz < 0 || tx >= width || tz >= height || tiles[tz * width + tx] !== Tile.Grass || homes.built[tz * width + tx]) return false;
        const p = Math.round((z + PAD) * NODES_PER_TILE) * nx + Math.round((x + PAD) * NODES_PER_TILE);
        if (shore[p] < 0.7 || use[p * 4] > 90 || use[p * 4 + 1] > 0 || snow(p) > 120) return false;
        if (field.normalAt(x, z, normal).y < 0.95) return false;
        if (spawns.some((s) => Math.hypot(s.x + 0.5 - x, s.y + 0.5 - z) < BASE)) return false;
      }
    return true;
  };
  const crops = CROPS.flatMap((c, k) => Array.from({ length: living.crops[c] ?? 0 }, () => k));
  const farm = (x: number, z: number, groups: number) => {
    const angle = (0.5 + 0.5 * noise2(x * 0.03, z * 0.03, seed + 62)) * Math.PI;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const [length, breadth] = living.field;
    const gap = 0.17;
    for (let v = -groups; v <= groups; v++)
      for (let u = -groups; u <= groups; u++) {
        if (rnd() < 0.18) continue;
        const [a, b] = [(u + 0.5 * (v & 1)) * (length + gap * 2), v * (breadth + gap * 2)];
        const whole: Field = {
          x: x + c * a - s * b,
          z: z + s * a + c * b,
          angle: rnd() < 0.8 || living.circles ? angle : angle + Math.PI / 2,
          long: length / 2,
          wide: breadth / 2,
          round: living.circles && rnd() < 0.7,
          crop: crops[Math.floor(rnd() * crops.length)],
        };
        const f = whole.angle === angle ? whole : { ...whole, long: whole.wide, wide: whole.long };
        // Where a whole field has no room, half of one may, or a smaller one.
        const parts = f.round ? [f, { ...f, long: f.long * 0.68, wide: f.wide * 0.68 }] : [f, ...[-1, 1].map((k) => ({ ...f, long: f.long / 2 - gap / 2, x: f.x + (Math.cos(f.angle) * k * f.long) / 2, z: f.z + (Math.sin(f.angle) * k * f.long) / 2 })), { ...f, long: f.long * 0.6, wide: f.wide * 0.6 }];
        for (const part of parts) {
          if (!free(part)) continue;
          out.push(part);
          stampField(field, use, part);
          if (part === f || f.round) break;
        }
      }
  };
  for (const v of homes.villages) farm((v[0] % width) + 0.5, Math.floor(v[0] / width) + 0.5, 1);
  let open = 0;
  for (let i = 0; i < tiles.length; i++) if (tiles[i] === Tile.Grass) open++;
  for (let k = Math.round((open / 1000) * living.farms), tries = k * 40; k > 0 && tries > 0; tries--) {
    const [x, z] = [rnd() * width, rnd() * height];
    const i = Math.floor(z) * width + Math.floor(x);
    if (tiles[i] !== Tile.Grass || (abroad[i] && rnd() < 0.5) || fbm(x * 0.05, z * 0.05, 2, seed + 63) < -0.12) continue;
    farm(x, z, 1);
    k--;
  }
  return out;
}

function stampField(field: Heightfield, use: Uint8Array, f: Field): void {
  const { nx, nz } = field;
  const reach = Math.hypot(f.long, f.wide) + 0.5;
  const at = (v: number, most: number) => Math.min(most, Math.max(0, Math.round((v + PAD) * NODES_PER_TILE)));
  const angle = ((f.angle % Math.PI) + Math.PI) % Math.PI;
  for (let j = at(f.z - reach, nz - 1); j <= at(f.z + reach, nz - 1); j++)
    for (let i = at(f.x - reach, nx - 1); i <= at(f.x + reach, nx - 1); i++) {
      const inside = insideField(f, field.nodeX(i), field.nodeX(j));
      const q = (j * nx + i) * 4;
      // Its kind reaches past its edge, so that blending between nodes never mixes two crops inside a field.
      if (inside < -0.3 || use[q + 1] > 0) continue;
      use[q + 1] = Math.max(0, Math.min(255, Math.round((inside + 0.08) * 200)));
      use[q + 2] = f.crop * 32 + 16;
      use[q + 3] = Math.round((angle / Math.PI) * 255);
    }
}

/** Least cost first. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }
  top(): number {
    return this.keys[0];
  }
  clear(): void {
    this.items.length = this.keys.length = 0;
  }
  push(item: number, key: number): void {
    const { items, keys } = this;
    let k = items.length;
    for (; k > 0; ) {
      const up = (k - 1) >> 1;
      if (keys[up] <= key) break;
      items[k] = items[up];
      keys[k] = keys[up];
      k = up;
    }
    items[k] = item;
    keys[k] = key;
  }
  pop(): number {
    const { items, keys } = this;
    const out = items[0];
    const item = items.pop()!;
    const key = keys.pop()!;
    const n = items.length;
    if (!n) return out;
    let k = 0;
    for (;;) {
      let down = k * 2 + 1;
      if (down >= n) break;
      if (down + 1 < n && keys[down + 1] < keys[down]) down++;
      if (keys[down] >= key) break;
      items[k] = items[down];
      keys[k] = keys[down];
      k = down;
    }
    items[k] = item;
    keys[k] = key;
    return out;
  }
}
