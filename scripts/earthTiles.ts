/**
 * What the map generators share: public-domain sources of the Earth's shape, and a grid of tiles to draw them on.
 * Used by generateWorldMap.ts and generateTheatreMap.ts. Sources and licences: docs/loops/credits.md.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { Feature, FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import sharp from 'sharp';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { MAP_TILE_CHARS as C, PASSABLE_MAP_TILES, type MapTileChar } from '../src/config/maps/types';

const require = createRequire(import.meta.url);
const CACHE = process.argv.find((a) => a.startsWith('--cache='))?.slice(8) ?? path.join(os.tmpdir(), 'multiplayer-geo-cache');
/** Natural Earth release the rivers and lakes are taken from. */
const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';

export type LonLat = readonly [number, number];
export type Shape = Feature<Polygon | MultiPolygon, { name?: string }>;

async function fetched(url: string, file: string): Promise<Buffer> {
  const full = path.join(CACHE, file);
  if (existsSync(full)) return readFileSync(full);
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const body = Buffer.from(await res.arrayBuffer());
  mkdirSync(path.dirname(full), { recursive: true });
  writeFileSync(full, body);
  return body;
}

export const naturalEarth = async <G extends Polygon | MultiPolygon | LineString | MultiLineString>(name: string) =>
  JSON.parse((await fetched(`${NATURAL_EARTH}/${name}.geojson`, `ne/${name}.geojson`)).toString('utf8')) as FeatureCollection<G, { name?: string | null; scalerank: number }>;

/** Shapes of the `world-atlas` package (Natural Earth): 'land-50m', 'countries-10m' and so on. */
export function atlasShapes(file: string): Shape[] {
  const topology = JSON.parse(readFileSync(require.resolve(`world-atlas/${file}.json`), 'utf8')) as Topology<Record<string, GeometryCollection>>;
  return (feature(topology, topology.objects[file.split('-')[0]]) as FeatureCollection<Polygon | MultiPolygon, { name?: string }>).features;
}

/** Metres above the sea, from the elevation tiles of one Web Mercator zoom; only the tiles between two corners are fetched. */
export async function elevation(z: number, nw: LonLat = [-180, 85], se: LonLat = [180, -85]): Promise<(lon: number, lat: number) => number> {
  const n = 2 ** z;
  const size = n * 256;
  const column = (lon: number) => Math.floor((lon + 180) / 360 * size);
  const row = (lat: number) => Math.floor((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * size);
  const [x0, x1] = [nw[0], se[0]].map((lon) => Math.min(n - 1, column(lon) >> 8));
  const [y0, y1] = [nw[1], se[1]].map((lat) => Math.max(0, Math.min(n - 1, row(lat) >> 8)));
  const width = (x1 - x0 + 1) * 256;
  const height = (y1 - y0 + 1) * 256;
  const metres = new Float32Array(width * height);
  const jobs: Promise<void>[] = [];
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      jobs.push(
        fetched(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`, `terrarium/${z}/${tx}/${ty}.png`).then(async (body) => {
          const px = await sharp(body).removeAlpha().raw().toBuffer();
          for (let i = 0; i < 65536; i++) metres[((ty - y0) * 256 + (i >> 8)) * width + (tx - x0) * 256 + (i & 255)] = px[i * 3] * 256 + px[i * 3 + 1] + px[i * 3 + 2] / 256 - 32768;
        }),
      );
    }
  }
  await Promise.all(jobs);
  return (lon, lat) => {
    const x = column((((lon + 180) % 360) + 360) % 360 - 180) - x0 * 256;
    const y = row(lat) - y0 * 256;
    return metres[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];
  };
}

/** Whether a place is inside any of the shapes: a flat even-odd test, with longitudes that run on past 180 degrees. */
export function area(shapes: readonly Shape[]): (lon: number, lat: number) => boolean {
  const rings = shapes.flatMap(({ geometry: g }) => (g.type === 'Polygon' ? g.coordinates : g.coordinates.flat())).map((ring) => {
    const ys = ring.map((p) => p[1]);
    const xs = [ring[0][0]];
    for (let i = 1; i < ring.length; i++) xs.push(xs[i - 1] + ((((ring[i][0] - ring[i - 1][0] + 180) % 360) + 360) % 360) - 180);
    return { xs, ys, west: Math.min(...xs), east: Math.max(...xs), south: Math.min(...ys), north: Math.max(...ys) };
  });
  return (lon, lat) => {
    let odd = false;
    for (const { xs, ys, west, east, south, north } of rings) {
      if (lat < south || lat > north) continue;
      for (const x of [lon - 360, lon, lon + 360]) {
        if (x < west || x > east) continue;
        for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
          if (ys[i] > lat !== ys[j] > lat && x < ((xs[j] - xs[i]) * (lat - ys[i])) / (ys[j] - ys[i]) + xs[i]) odd = !odd;
        }
      }
    }
    return odd;
  };
}

/** Points of a tile that are looked at to decide what it is: most of the tile decides, so narrow capes and channels come out as they are. */
export const TILE_SAMPLES = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]] as const;

export const sq = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;
export const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** Tiles of a line, each sharing a side with the next. */
export function walk(ax: number, ay: number, bx: number, by: number): [number, number][] {
  const out: [number, number][] = [];
  const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) * 8));
  for (let i = 0; i <= steps; i++) {
    const [x, y] = [Math.floor(ax + ((bx - ax) * i) / steps), Math.floor(ay + ((by - ay) * i) / steps)];
    const last = out.at(-1);
    if (last && last[0] === x && last[1] === y) continue;
    if (last && last[0] !== x && last[1] !== y) out.push([last[0], y]);
    out.push([x, y]);
  }
  return out;
}

/** A W x H grid of sea, and the tools to draw on it. */
export function tileGrid(W: number, H: number) {
  const grid: MapTileChar[][] = Array.from({ length: H }, () => new Array<MapTileChar>(W).fill(C.WATER));
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const get = (x: number, y: number): MapTileChar => (inside(x, y) ? grid[y][x] : C.WATER);
  const all = (f: (x: number, y: number) => void) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y);
  };
  const disc = (cx: number, cy: number, r: number, f: (x: number, y: number) => void) => {
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inside(x, y) && sq(x, y, cx, cy) <= r * r + 1) f(x, y);
  };
  /** 4-connected groups of tiles that satisfy `is`. */
  const groups = (is: (t: MapTileChar, x: number, y: number) => boolean): [number, number][][] => {
    const seen = new Set<number>();
    const out: [number, number][][] = [];
    all((x0, y0) => {
      if (seen.has(y0 * W + x0) || !is(get(x0, y0), x0, y0)) return;
      const group: [number, number][] = [[x0, y0]];
      seen.add(y0 * W + x0);
      for (let i = 0; i < group.length; i++) {
        for (const [dx, dy] of N4) {
          const [x, y] = [group[i][0] + dx, group[i][1] + dy];
          if (!inside(x, y) || seen.has(y * W + x) || !is(get(x, y), x, y)) continue;
          seen.add(y * W + x);
          group.push([x, y]);
        }
      }
      out.push(group);
    });
    return out;
  };
  /**
   * The cheapest way from one tile to a goal, never over sea, or null with the tiles it did reach. Open ground costs
   * `open` a tile and anything that has to be opened (mountain, river) `closed`; `allowed` may rule tiles out.
   */
  const way = (from: { x: number; y: number }, isGoal: (x: number, y: number) => boolean, open: number, closed: number, allowed: (x: number, y: number) => boolean = () => true) => {
    const cost = new Float64Array(W * H).fill(Infinity);
    const before = new Int32Array(W * H).fill(-1);
    const front = [from.y * W + from.x];
    cost[front[0]] = 0;
    while (front.length) {
      let k = 0;
      for (let i = 1; i < front.length; i++) if (cost[front[i]] < cost[front[k]]) k = i;
      const i = front.splice(k, 1)[0];
      const [x, y] = [i % W, Math.floor(i / W)];
      if (isGoal(x, y)) {
        const path: [number, number][] = [];
        for (let j = i; j !== -1; j = before[j]) path.push([j % W, Math.floor(j / W)]);
        return { path, reached: (u: number, v: number) => cost[v * W + u] < Infinity };
      }
      for (const [dx, dy] of N4) {
        const c = get(x + dx, y + dy);
        if (c === C.WATER || !allowed(x + dx, y + dy)) continue;
        const j = i + dy * W + dx;
        const d = cost[i] + (PASSABLE_MAP_TILES.has(c) ? open : closed);
        if (d >= cost[j]) continue;
        if (cost[j] === Infinity) front.push(j);
        cost[j] = d;
        before[j] = i;
      }
    }
    return { path: null, reached: (u: number, v: number) => cost[v * W + u] < Infinity };
  };
  const print = (mark: (x: number, y: number) => string | null = () => null) => {
    const glyph: Record<string, string> = { W: ' ', L: '.', O: '$', B: ',', R: '~', F: '=', M: '^' };
    console.log(grid.map((r, y) => r.map((c, x) => mark(x, y) ?? glyph[c]).join('')).join('\n'));
  };
  const tally = (t: MapTileChar) => grid.reduce((n, r) => n + r.filter((c) => c === t).length, 0);
  return { grid, inside, get, all, disc, groups, way, print, tally };
}
