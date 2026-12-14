/**
 * Generate a playable tile map from a real country's borders.
 *
 *   npm run map:generate -- AUS
 *   npm run map:generate -- JPN --players 6 --size 128 --resolution 10m
 *   npm run map:generate -- USA --mainland
 *   npm run map:generate -- IRN --players 6 --balanced-ore --name Iran
 *
 * Pipeline:
 *   1. Look up the ISO alpha-3 code -> ISO numeric id (world-atlas keys countries by numeric id).
 *   2. Load the country's TopoJSON from world-atlas and convert it to GeoJSON.
 *   3. Fit a Mercator projection (rotated to the country's centroid, so countries crossing the
 *      antimeridian such as Russia or Fiji stay in one piece) into the grid, leaving a water margin.
 *   4. Rasterize: a tile is LAND if its center, projected back to lon/lat, is inside the borders.
 *   5. Remove specks: drop tiny islands, fill tiny lakes.
 *   6. Pick spawns in the largest landmass (so every base is reachable by ground), spread out by
 *      farthest-point sampling and kept away from the coast.
 *   7. Place one ore field near each spawn and a few contested neutral fields.
 *   8. Terrain features derived from the projected borders:
 *      - Beaches: land tiles touching the real coastline (sea derived from the GeoJSON outline).
 *      - Natural border rivers: rivers along the boundaries between player territories, where
 *        a territory is the land closest (by walking distance over the country's real shape)
 *        to a spawn. Shallow fords are cut at intervals so rivers become choke points.
 *      - Mountain choke points: ridges grown through the interior (far from the coast, bases,
 *        ore and rivers), each with a pass in the middle.
 *      - Connectivity repair: if a river or ridge cuts any base or ore field off by ground, the
 *        blocking tile is opened (river -> ford, mountain -> pass) until everything connects.
 *   9. Validate (format + ground connectivity) and write src/config/maps/<iso3>.json.
 *
 * Output is fully deterministic for the same arguments (seeded PRNG, index tie-breaks).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { geoArea, geoCentroid, geoContains, geoMercator } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson';
import countries from 'i18n-iso-countries';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { MAP_TILE_CHARS, type MapDefinition, type MapOreField, type MapSpawn } from '../src/config/maps/types';
import { validateMapDefinition } from '../src/config/maps/validate';
import { canonicalJson, fnv1a32 } from '../src/shared/contentHash';

const require = createRequire(import.meta.url);
countries.registerLocale(require('i18n-iso-countries/langs/en.json'));

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

interface Options {
  iso3: string;
  size: number;
  players: number;
  neutralOre: number;
  resolution: '10m' | '50m' | '110m';
  mainland: boolean;
  rivers: boolean;
  mountains: boolean;
  beaches: boolean;
  /** Which shape the projection is fitted to. 'auto' = whole country, falling back to the largest island. */
  fit: 'auto' | 'all' | 'largest';
  /** Scale each base's own ore amount per tile so every spawn starts with the same total ore. */
  balancedOre: boolean;
  /** Display name written to the map (default: the ISO English short name). */
  name: string | null;
  out: string | null;
}

function usage(msg?: string): never {
  if (msg) console.error(`error: ${msg}\n`);
  console.error(
    'usage: tsx scripts/generateCountryMap.ts <ISO3> [--players 4] [--size 128] [--neutral-ore N]\n' +
      '                                       [--resolution 10m|50m|110m] [--mainland] [--fit auto|all|largest]\n' +
      '                                       [--no-rivers] [--no-mountains] [--no-beaches] [--balanced-ore] [--name Text] [--out file.json]\n\n' +
      '  --mainland  keep only the largest landmass (drop all other islands)\n' +
      '  --fit       zoom the projection to the whole country (all) or its largest landmass (largest);\n' +
      '              auto tries all, then largest if the bases do not fit\n' +
      '  --balanced-ore  scale each base ore field\'s amount per tile so every spawn starts with equal ore',
  );
  process.exit(1);
}

function parseArgs(argv: string[]): Options {
  const opts: Options = {
    iso3: '',
    size: 128,
    players: 4,
    neutralOre: -1,
    resolution: '50m',
    mainland: false,
    rivers: true,
    mountains: true,
    beaches: true,
    fit: 'auto',
    balancedOre: false,
    name: null,
    out: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] ?? usage(`${a} needs a value`);
    const int = (v: string) => (/^\d+$/.test(v) ? Number(v) : usage(`${a} expects an integer`));
    switch (a) {
      case '--players': opts.players = int(next()); break;
      case '--size': opts.size = int(next()); break;
      case '--neutral-ore': opts.neutralOre = int(next()); break;
      case '--resolution': {
        const r = next();
        if (r !== '10m' && r !== '50m' && r !== '110m') usage('--resolution must be 10m, 50m or 110m');
        opts.resolution = r;
        break;
      }
      case '--mainland': opts.mainland = true; break;
      case '--no-rivers': opts.rivers = false; break;
      case '--no-mountains': opts.mountains = false; break;
      case '--no-beaches': opts.beaches = false; break;
      case '--balanced-ore': opts.balancedOre = true; break;
      case '--name': opts.name = next(); break;
      case '--fit': {
        const f = next();
        if (f !== 'auto' && f !== 'all' && f !== 'largest') usage('--fit must be auto, all or largest');
        opts.fit = f;
        break;
      }
      case '--out': opts.out = next(); break;
      case '-h':
      case '--help': usage();
      default:
        if (a.startsWith('-')) usage(`unknown flag ${a}`);
        if (opts.iso3) usage(`unexpected argument ${a}`);
        opts.iso3 = a.toUpperCase();
    }
  }
  if (!/^[A-Z]{3}$/.test(opts.iso3)) usage('first argument must be an ISO 3166-1 alpha-3 code, e.g. AUS');
  if (opts.players < 2 || opts.players > 8) usage('--players must be 2..8');
  if (opts.size < 32 || opts.size > 512) usage('--size must be 32..512');
  if (opts.neutralOre < 0) opts.neutralOre = Math.max(2, Math.ceil(opts.players / 2));
  return opts;
}

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

type CountryFeature = Feature<Polygon | MultiPolygon, { name?: string }>;

function loadCountry(isoNumeric: string, resolution: Options['resolution']): CountryFeature {
  const file = require.resolve(`world-atlas/countries-${resolution}.json`);
  const topology = JSON.parse(readFileSync(file, 'utf8')) as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  const fc = feature(topology, topology.objects.countries) as FeatureCollection<Geometry, { name: string }>;
  const match = fc.features.find((f) => String(f.id) === isoNumeric);
  if (!match) {
    throw new Error(
      `ISO numeric ${isoNumeric} not found in world-atlas countries-${resolution} (very small territories are only in 10m; try --resolution 10m)`,
    );
  }
  if (match.geometry.type !== 'Polygon' && match.geometry.type !== 'MultiPolygon') {
    throw new Error(`Unexpected geometry type ${match.geometry.type}`);
  }
  return match as CountryFeature;
}

/** Keep only the polygon with the largest spherical area (drops overseas territories / islands). */
function mainlandOnly(f: CountryFeature): CountryFeature {
  if (f.geometry.type !== 'MultiPolygon') return f;
  let best: Polygon | null = null;
  let bestArea = -1;
  for (const coords of f.geometry.coordinates) {
    const poly: Polygon = { type: 'Polygon', coordinates: coords };
    const a = geoArea(poly);
    if (a > bestArea) {
      bestArea = a;
      best = poly;
    }
  }
  return { ...f, geometry: best! };
}

/**
 * Drop remote specks (e.g. Macquarie Island for AUS) whose area is below `minRatio` of the
 * country's total. They would vanish in rasterization anyway, but would still stretch the
 * projection extent and shrink the playable landmass.
 */
function withoutSpecks(f: CountryFeature, minRatio: number): CountryFeature {
  if (f.geometry.type !== 'MultiPolygon') return f;
  const polys = f.geometry.coordinates.map((c) => ({ c, a: geoArea({ type: 'Polygon', coordinates: c }) }));
  const total = polys.reduce((n, p) => n + p.a, 0);
  const kept = polys.filter((p) => p.a >= total * minRatio).map((p) => p.c);
  return { ...f, geometry: { type: 'MultiPolygon', coordinates: kept } };
}

// ---------------------------------------------------------------------------
// Grid helpers
// ---------------------------------------------------------------------------

const enum T {
  Water = 0,
  Land = 1,
  Ore = 2,
  Beach = 3,
  River = 4,
  Ford = 5,
  Mountain = 6,
}

const isPassable = (v: number) => v === T.Land || v === T.Ore || v === T.Beach || v === T.Ford;

class Grid {
  readonly cells: Uint8Array;
  constructor(readonly w: number, readonly h: number) {
    this.cells = new Uint8Array(w * h);
  }
  idx(x: number, y: number) {
    return y * this.w + x;
  }
  inBounds(x: number, y: number) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x: number, y: number) {
    return this.inBounds(x, y) ? this.cells[this.idx(x, y)] : T.Water;
  }
  set(x: number, y: number, v: T) {
    this.cells[this.idx(x, y)] = v;
  }
}

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

/** 4-connected components of cells matching `pred`. Returns component id per cell (-1 = none) and sizes. */
function components(g: Grid, pred: (v: number) => boolean) {
  const comp = new Int32Array(g.w * g.h).fill(-1);
  const sizes: number[] = [];
  const touchesEdge: boolean[] = [];
  const queue = new Int32Array(g.w * g.h);
  for (let start = 0; start < comp.length; start++) {
    if (comp[start] !== -1 || !pred(g.cells[start])) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    let size = 0;
    let edge = false;
    queue[tail++] = start;
    comp[start] = id;
    while (head < tail) {
      const i = queue[head++];
      size++;
      const x = i % g.w;
      const y = (i - x) / g.w;
      if (x === 0 || y === 0 || x === g.w - 1 || y === g.h - 1) edge = true;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!g.inBounds(nx, ny)) continue;
        const j = g.idx(nx, ny);
        if (comp[j] === -1 && pred(g.cells[j])) {
          comp[j] = id;
          queue[tail++] = j;
        }
      }
    }
    sizes.push(size);
    touchesEdge.push(edge);
  }
  return { comp, sizes, touchesEdge };
}

/** Chebyshev distance (in tiles) from every cell to the nearest water cell or map edge. */
function distanceToWater(g: Grid): Int32Array {
  const dist = new Int32Array(g.w * g.h).fill(-1);
  const queue = new Int32Array(g.w * g.h);
  let head = 0;
  let tail = 0;
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const i = g.idx(x, y);
      const edge = x === 0 || y === 0 || x === g.w - 1 || y === g.h - 1;
      if (g.cells[i] === T.Water) {
        dist[i] = 0;
        queue[tail++] = i;
      } else if (edge) {
        dist[i] = 1;
        queue[tail++] = i;
      }
    }
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % g.w;
    const y = (i - x) / g.w;
    for (const [dx, dy] of N8) {
      const nx = x + dx;
      const ny = y + dy;
      if (!g.inBounds(nx, ny)) continue;
      const j = g.idx(nx, ny);
      if (dist[j] === -1) {
        dist[j] = dist[i] + 1;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

const sq = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;

/** Mulberry32 — deterministic shapes for ore fields. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const MARGIN = 4; // water tiles around the fitted country
const MIN_ISLAND_TILES = 8;
const MIN_POLYGON_AREA_RATIO = 0.0005; // 0.05 % of the country's area
const MAX_LAKE_TILES = 6;
const BASE_RADIUS = 5; // tiles kept free of ore around each spawn
const PLAYER_ORE_AMOUNT = 500;
const NEUTRAL_ORE_AMOUNT = 1000;

class LandTooSmallError extends Error {}

// ---------------------------------------------------------------------------
// Terrain features
// ---------------------------------------------------------------------------

const FORD_SPACING = 12; // river tiles per ford (at least one ford per river)
const RIDGE_MIN_LEN = 16;
const RIDGE_MAX_LEN = 28;
const D8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/** 4-connected ground reachability from tile index `start`. */
function reachable(g: Grid, start: number): Uint8Array {
  const seen = new Uint8Array(g.w * g.h);
  if (!isPassable(g.cells[start])) return seen;
  const queue = new Int32Array(g.w * g.h);
  let head = 0;
  let tail = 0;
  queue[tail++] = start;
  seen[start] = 1;
  while (head < tail) {
    const i = queue[head++];
    const x = i % g.w;
    const y = (i - x) / g.w;
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!g.inBounds(nx, ny)) continue;
      const j = g.idx(nx, ny);
      if (!seen[j] && isPassable(g.cells[j])) {
        seen[j] = 1;
        queue[tail++] = j;
      }
    }
  }
  return seen;
}

function addTerrainFeatures(
  g: Grid,
  spawns: MapSpawn[],
  oreFields: MapOreField[],
  rand: () => number,
  opts: Options,
): MapDefinition['features'] {
  const size = g.w;
  const N = g.w * g.h;
  const nearSpawn = (x: number, y: number, r: number) => spawns.some((s) => sq(x, y, s.x, s.y) <= r * r);
  const nearKind = (x: number, y: number, kind: T, r: number) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (g.get(x + dx, y + dy) === kind) return true;
    return false;
  };

  // Beaches: land touching the sea (8-neighbourhood), straight from the projected coastline.
  if (opts.beaches) {
    const coast: number[] = [];
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        if (g.get(x, y) !== T.Land || nearSpawn(x, y, BASE_RADIUS)) continue;
        if (N8.some(([dx, dy]) => g.inBounds(x + dx, y + dy) && g.get(x + dx, y + dy) === T.Water)) coast.push(g.idx(x, y));
      }
    }
    for (const i of coast) g.cells[i] = T.Beach;
  }

  // Natural border rivers between territories (multi-source BFS over passable land from the spawns).
  let fords = 0;
  if (opts.rivers && spawns.length > 1) {
    const owner = new Int16Array(N).fill(-1);
    const queue = new Int32Array(N);
    let head = 0;
    let tail = 0;
    for (const s of spawns) {
      const i = g.idx(s.x, s.y);
      owner[i] = s.slot;
      queue[tail++] = i;
    }
    while (head < tail) {
      const i = queue[head++];
      const x = i % size;
      const y = (i - x) / size;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!g.inBounds(nx, ny)) continue;
        const j = g.idx(nx, ny);
        if (owner[j] === -1 && isPassable(g.cells[j])) {
          owner[j] = owner[i];
          queue[tail++] = j;
        }
      }
    }
    // One-tile-wide river: mark the tile on the higher-slot side of each territory boundary.
    const river: number[] = [];
    for (let y = 0; y < g.h; y++) {
      for (let x = 0; x < g.w; x++) {
        const i = g.idx(x, y);
        const v = g.cells[i];
        if (owner[i] < 0 || (v !== T.Land && v !== T.Beach)) continue;
        if (nearSpawn(x, y, BASE_RADIUS + 3) || nearKind(x, y, T.Ore, 1)) continue;
        const border = N4.some(([dx, dy]) => {
          if (!g.inBounds(x + dx, y + dy)) return false;
          const o = owner[g.idx(x + dx, y + dy)];
          return o >= 0 && o < owner[i];
        });
        if (border) river.push(i);
      }
    }
    for (const i of river) g.cells[i] = T.River;

    // Fords: per 8-connected river segment, farthest-point sampled crossings, ~1 per FORD_SPACING tiles.
    const seg = new Int32Array(N).fill(-1);
    const segments: number[][] = [];
    for (const start of river) {
      if (seg[start] !== -1) continue;
      const tiles: number[] = [];
      const stack = [start];
      seg[start] = segments.length;
      while (stack.length) {
        const i = stack.pop()!;
        tiles.push(i);
        const x = i % size;
        const y = (i - x) / size;
        for (const [dx, dy] of N8) {
          if (!g.inBounds(x + dx, y + dy)) continue;
          const j = g.idx(x + dx, y + dy);
          if (seg[j] === -1 && g.cells[j] === T.River) {
            seg[j] = segments.length;
            stack.push(j);
          }
        }
      }
      tiles.sort((a, b) => a - b);
      segments.push(tiles);
    }
    for (const tiles of segments) {
      const want = Math.max(1, Math.floor(tiles.length / FORD_SPACING));
      let cx = 0;
      let cy = 0;
      for (const i of tiles) {
        cx += i % size;
        cy += Math.floor(i / size);
      }
      cx /= tiles.length;
      cy /= tiles.length;
      const picked: number[] = [];
      for (let k = 0; k < want; k++) {
        let best = -1;
        let bestScore = -1;
        for (const i of tiles) {
          const x = i % size;
          const y = Math.floor(i / size);
          // First ford near the segment's middle; later ones as far as possible from earlier fords.
          const score = picked.length
            ? Math.min(...picked.map((p) => sq(x, y, p % size, Math.floor(p / size))))
            : 1e9 - sq(x, y, cx, cy);
          if (score > bestScore) [best, bestScore] = [i, score];
        }
        if (best === -1) break;
        picked.push(best);
      }
      for (const p of picked) {
        // Ford = picked tile + its river neighbours (a crossing ~3 tiles wide).
        const x = p % size;
        const y = Math.floor(p / size);
        g.cells[p] = T.Ford;
        for (const [dx, dy] of N8) if (g.get(x + dx, y + dy) === T.River) g.set(x + dx, y + dy, T.Ford);
        fords++;
      }
    }
  }

  // Mountain ridges with a pass in the middle of each.
  let passes = 0;
  if (opts.mountains) {
    const coastDist = distanceToWater(g);
    const eligible = (x: number, y: number) =>
      g.inBounds(x, y) &&
      g.get(x, y) === T.Land &&
      coastDist[g.idx(x, y)] >= 3 &&
      !nearSpawn(x, y, BASE_RADIUS + 4) &&
      !nearKind(x, y, T.Ore, 2) &&
      !nearKind(x, y, T.River, 1) &&
      !nearKind(x, y, T.Ford, 2);
    const ridgeCount = Math.max(2, spawns.length + 1);
    const ridgeCentres: Array<{ x: number; y: number }> = [];
    for (let r = 0; r < ridgeCount; r++) {
      // Seed: eligible interior tile farthest from bases and earlier ridges.
      let best = -1;
      let bestScore = -1;
      for (let i = 0; i < N; i++) {
        const x = i % size;
        const y = Math.floor(i / size);
        if (!eligible(x, y) || coastDist[i] < 4) continue;
        let m = Infinity;
        for (const s of spawns) m = Math.min(m, sq(x, y, s.x, s.y));
        for (const c of ridgeCentres) m = Math.min(m, sq(x, y, c.x, c.y));
        if (m > bestScore) [best, bestScore] = [i, m];
      }
      if (best === -1 || bestScore < 10 * 10) break;
      const sx = best % size;
      const sy = Math.floor(best / size);
      ridgeCentres.push({ x: sx, y: sy });

      // Grow both ways from the seed with a meandering heading.
      const path: Array<{ x: number; y: number }> = [{ x: sx, y: sy }];
      const len = RIDGE_MIN_LEN + Math.floor(rand() * (RIDGE_MAX_LEN - RIDGE_MIN_LEN + 1));
      const heading = Math.floor(rand() * 8);
      for (const dir0 of [heading, (heading + 4) % 8]) {
        let dir = dir0;
        let x = sx;
        let y = sy;
        for (let k = 0; k < Math.floor(len / 2); k++) {
          const turn = rand();
          if (turn < 0.2) dir = (dir + 7) % 8;
          else if (turn < 0.4) dir = (dir + 1) % 8;
          // Steer around obstacles (rivers, ore, bases): try straight, then gentle, then sharper turns,
          // never doubling back towards the seed.
          let moved = false;
          for (const t of [0, 1, 7, 2, 6]) {
            const d = (dir + t) % 8;
            const nx = x + D8[d][0];
            const ny = y + D8[d][1];
            if (!eligible(nx, ny) || path.some((p) => p.x === nx && p.y === ny)) continue;
            if (sq(nx, ny, sx, sy) <= sq(x, y, sx, sy)) continue;
            dir = d;
            x = nx;
            y = ny;
            moved = true;
            break;
          }
          if (!moved) break;
          if (dir0 === heading) path.push({ x, y });
          else path.unshift({ x, y });
        }
      }
      if (path.length < 5) continue;
      // Pass: keep a 3-tile gap around the middle of the ridge open (the choke point).
      const mid = Math.floor(path.length / 2);
      path.forEach((p, k) => {
        if (Math.abs(k - mid) <= 1) return;
        g.set(p.x, p.y, T.Mountain);
        // Thicken to 2 tiles in places so ridges read as ranges, not walls of single rocks.
        if (rand() < 0.5) {
          const [dx, dy] = D8[(Math.floor(rand() * 4) * 2) % 8];
          if (eligible(p.x + dx, p.y + dy)) {
            g.set(p.x + dx, p.y + dy, T.Mountain);
          }
        }
      });
      passes++;
    }
  }

  // Connectivity repair: open river/mountain tiles until every base and ore field is reachable from base 0.
  const targets = [...spawns.map((s) => g.idx(s.x, s.y)), ...oreFields.map((o) => g.idx(o.x, o.y))];
  for (let guard = 0; guard < 500; guard++) {
    const reach = reachable(g, targets[0]);
    const missing = targets.find((t) => !reach[t]);
    if (missing === undefined) break;
    const other = reachable(g, missing);
    // Lowest-index blocking tile that touches both the reached region and the cut-off one.
    let opened = -1;
    for (let i = 0; i < N && opened === -1; i++) {
      const v = g.cells[i];
      if (v !== T.River && v !== T.Mountain) continue;
      const x = i % size;
      const y = (i - x) / size;
      let a = false;
      let b = false;
      for (const [dx, dy] of N4) {
        if (!g.inBounds(x + dx, y + dy)) continue;
        const j = g.idx(x + dx, y + dy);
        if (reach[j]) a = true;
        if (other[j]) b = true;
      }
      if (a && b) opened = i;
    }
    if (opened === -1) {
      // Barrier thicker than one tile: open the blocking tile next to the reached region that is
      // closest to the cut-off target, and try again.
      const tx = missing % size;
      const ty = Math.floor(missing / size);
      let bestD = Infinity;
      for (let i = 0; i < N; i++) {
        const v = g.cells[i];
        if (v !== T.River && v !== T.Mountain) continue;
        const x = i % size;
        const y = (i - x) / size;
        if (!N4.some(([dx, dy]) => g.inBounds(x + dx, y + dy) && reach[g.idx(x + dx, y + dy)])) continue;
        const d = sq(x, y, tx, ty);
        if (d < bestD) [bestD, opened] = [d, i];
      }
    }
    if (opened === -1) break; // nothing left to open; validation will report it
    if (g.cells[opened] === T.River) {
      g.cells[opened] = T.Ford;
      fords++;
    } else {
      g.cells[opened] = T.Land;
      passes++;
    }
  }

  const count = (v: T) => g.cells.reduce((n, c) => n + (c === v ? 1 : 0), 0);
  return {
    beachTiles: count(T.Beach),
    riverTiles: count(T.River),
    fords,
    mountainTiles: count(T.Mountain),
    passes,
  };
}

function generate(opts: Options, fit: 'all' | 'largest'): MapDefinition {
  const isoNumeric = countries.alpha3ToNumeric(opts.iso3);
  if (!isoNumeric) usage(`unknown ISO alpha-3 code ${opts.iso3}`);
  const name = opts.name ?? countries.getName(opts.iso3, 'en') ?? opts.iso3;

  let country = loadCountry(isoNumeric, opts.resolution);
  country = opts.mainland ? mainlandOnly(country) : withoutSpecks(country, MIN_POLYGON_AREA_RATIO);

  const size = opts.size;
  const fitShape = fit === 'largest' ? mainlandOnly(country) : country;
  const [cLon] = geoCentroid(fitShape);
  const projection = geoMercator()
    .rotate([-cLon, 0])
    .fitExtent(
      [
        [MARGIN, MARGIN],
        [size - MARGIN, size - MARGIN],
      ],
      fitShape,
    );

  // 4. rasterize at tile centers
  const g = new Grid(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const lonLat = projection.invert?.([x + 0.5, y + 0.5]);
      if (lonLat && geoContains(country, lonLat)) g.set(x, y, T.Land);
    }
  }

  // 5. clean specks
  {
    const land = components(g, (v) => v !== T.Water);
    for (let i = 0; i < g.cells.length; i++) {
      if (land.comp[i] !== -1 && land.sizes[land.comp[i]] < MIN_ISLAND_TILES) g.cells[i] = T.Water;
    }
    const water = components(g, (v) => v === T.Water);
    for (let i = 0; i < g.cells.length; i++) {
      const c = water.comp[i];
      if (c !== -1 && !water.touchesEdge[c] && water.sizes[c] <= MAX_LAKE_TILES) g.cells[i] = T.Land;
    }
  }

  const land = components(g, (v) => v !== T.Water);
  if (land.sizes.length === 0) throw new Error(`${name} produced no land at ${size}x${size}; try a larger --size or --resolution 10m`);
  let main = 0;
  for (let c = 1; c < land.sizes.length; c++) if (land.sizes[c] > land.sizes[main]) main = c;
  const dist = distanceToWater(g);

  let cx = 0;
  let cy = 0;
  for (let i = 0; i < g.cells.length; i++) {
    if (land.comp[i] === main) {
      cx += i % size;
      cy += Math.floor(i / size);
    }
  }
  cx = Math.round(cx / land.sizes[main]);
  cy = Math.round(cy / land.sizes[main]);

  // 6. spawns: farthest-point sampling over coast-clear tiles of the main landmass
  let spawnsXY: Array<{ x: number; y: number }> = [];
  let clearance = BASE_RADIUS;
  for (; clearance >= 2; clearance--) {
    const eligible: number[] = [];
    for (let i = 0; i < g.cells.length; i++) if (land.comp[i] === main && dist[i] > clearance) eligible.push(i);
    if (eligible.length < opts.players) continue;

    const picked: Array<{ x: number; y: number }> = [];
    // first: farthest from the landmass centroid
    let best = -1;
    let bestScore = -1;
    for (const i of eligible) {
      const s = sq(i % size, Math.floor(i / size), cx, cy);
      if (s > bestScore) [best, bestScore] = [i, s];
    }
    picked.push({ x: best % size, y: Math.floor(best / size) });
    while (picked.length < opts.players) {
      best = -1;
      bestScore = -1;
      for (const i of eligible) {
        const x = i % size;
        const y = Math.floor(i / size);
        let m = Infinity;
        for (const p of picked) m = Math.min(m, sq(x, y, p.x, p.y));
        if (m > bestScore) [best, bestScore] = [i, m];
      }
      picked.push({ x: best % size, y: Math.floor(best / size) });
    }
    // Require bases not to overlap.
    const minSep = Math.min(...picked.flatMap((a, i) => picked.slice(i + 1).map((b) => sq(a.x, a.y, b.x, b.y))));
    if (minSep >= (BASE_RADIUS * 3) ** 2) {
      spawnsXY = picked;
      break;
    }
  }
  if (spawnsXY.length !== opts.players) {
    throw new LandTooSmallError(
      `${name}: main landmass (${land.sizes[main]} tiles) is too small for ${opts.players} separated bases; try fewer --players or a larger --size`,
    );
  }
  if (clearance < BASE_RADIUS) console.warn(`warning: reduced coast clearance to ${clearance} tiles to fit ${opts.players} bases`);

  const spawns: MapSpawn[] = spawnsXY.map((p, slot) => ({ slot, ...p }));
  const inBase = (x: number, y: number) => spawns.some((s) => sq(x, y, s.x, s.y) <= BASE_RADIUS ** 2);

  // 7. ore
  const rand = mulberry32(Number(isoNumeric) * 2654435761 + size * 97 + opts.players);
  const oreFields: MapOreField[] = [];

  const paintField = (x0: number, y0: number, radius: number, amountPerTile: number, nearSlot: number | null) => {
    let tiles = 0;
    const r2 = radius * radius;
    for (let y = y0 - radius; y <= y0 + radius; y++) {
      for (let x = x0 - radius; x <= x0 + radius; x++) {
        if (!g.inBounds(x, y) || g.get(x, y) !== T.Land || inBase(x, y)) continue;
        const d = sq(x, y, x0, y0);
        if (d > r2) continue;
        // ragged edge: outer ring kept with 60% chance, center always kept
        if (d > (radius - 1) ** 2 && rand() < 0.4 && !(x === x0 && y === y0)) continue;
        g.set(x, y, T.Ore);
        tiles++;
      }
    }
    oreFields.push({ x: x0, y: y0, tiles, amountPerTile, nearSlot });
  };

  for (const s of spawns) {
    // Closest-to-ideal-distance land tile 7..10 tiles out, biased toward the landmass center.
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < g.cells.length; i++) {
      if (land.comp[i] !== main || g.cells[i] !== T.Land || dist[i] < 2) continue;
      const x = i % size;
      const y = Math.floor(i / size);
      const d = sq(x, y, s.x, s.y);
      if (d < 7 * 7 || d > 10 * 10) continue;
      if (spawns.some((o) => o !== s && sq(x, y, o.x, o.y) < 12 * 12)) continue;
      const score = Math.abs(d - 64) * 4 + sq(x, y, cx, cy) / 8;
      if (score < bestScore) [best, bestScore] = [i, score];
    }
    if (best === -1) {
      console.warn(`warning: no room for an ore field near spawn ${s.slot}`);
      continue;
    }
    paintField(best % size, Math.floor(best / size), 3, PLAYER_ORE_AMOUNT, s.slot);
  }

  for (let n = 0; n < opts.neutralOre; n++) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < g.cells.length; i++) {
      if (land.comp[i] !== main || g.cells[i] !== T.Land || dist[i] < 3) continue;
      const x = i % size;
      const y = Math.floor(i / size);
      let m = Infinity;
      for (const s of spawns) m = Math.min(m, sq(x, y, s.x, s.y));
      if (m < 14 * 14) continue;
      for (const o of oreFields) m = Math.min(m, sq(x, y, o.x, o.y));
      if (m > bestScore) [best, bestScore] = [i, m];
    }
    if (best === -1) {
      console.warn(`warning: placed only ${n} of ${opts.neutralOre} neutral ore fields`);
      break;
    }
    paintField(best % size, Math.floor(best / size), 4, NEUTRAL_ORE_AMOUNT, null);
  }

  // Fair starts: the ragged field edges leave bases with different tile counts; scale the amount
  // per tile (in steps of the engine's ore divisor, 10) so every base's own ore totals the same.
  if (opts.balancedOre) {
    const own = oreFields.filter((o) => o.nearSlot !== null && o.tiles > 0);
    const target = Math.max(0, ...own.map((o) => o.tiles * o.amountPerTile));
    for (const o of own) o.amountPerTile = Math.round(target / o.tiles / 10) * 10;
  }

  // 8. terrain features
  const features = addTerrainFeatures(g, spawns, oreFields, rand, opts);

  // 9. serialize
  const ch = [
    MAP_TILE_CHARS.WATER,
    MAP_TILE_CHARS.LAND,
    MAP_TILE_CHARS.ORE,
    MAP_TILE_CHARS.BEACH,
    MAP_TILE_CHARS.RIVER,
    MAP_TILE_CHARS.FORD,
    MAP_TILE_CHARS.MOUNTAIN,
  ];
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let row = '';
    for (let x = 0; x < size; x++) row += ch[g.get(x, y)];
    rows.push(row);
  }

  return {
    formatVersion: 2,
    id: opts.iso3.toLowerCase(),
    name,
    width: size,
    height: size,
    rows,
    spawns,
    oreFields,
    features,
    source: {
      iso3: opts.iso3,
      isoNumeric,
      dataset: `world-atlas countries-${opts.resolution}`,
      projection: `mercator rotated to ${cLon.toFixed(2)}°, fitted to ${fit === 'largest' ? 'largest landmass' : 'whole country'} with ${MARGIN}-tile margin`,
      mainlandOnly: opts.mainland,
    },
  };
}

function preview(map: MapDefinition): string {
  const glyph: Record<string, string> = { W: '·', L: '█', O: '▒', B: '░', R: '~', F: '=', M: '▲' };
  const lines = map.rows.map((r) => [...r].map((c) => glyph[c]));
  // Spawns are drawn on the even row the halved preview actually shows.
  for (const s of map.spawns) lines[s.y - (s.y % 2)][s.x] = String(s.slot);
  // Halve vertically so the terminal preview keeps roughly square proportions.
  return lines.filter((_, y) => y % 2 === 0).map((l) => l.join('')).join('\n');
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  let map: MapDefinition;
  try {
    map = generate(opts, opts.fit === 'largest' ? 'largest' : 'all');
  } catch (err) {
    if (!(err instanceof LandTooSmallError) || opts.fit !== 'auto') throw err;
    console.warn(`note: ${err.message}\n      retrying with the projection fitted to the largest landmass`);
    map = generate(opts, 'largest');
  }
  const problems = validateMapDefinition(map);
  if (problems.length) throw new Error(`generated map is invalid:\n  ${problems.join('\n  ')}`);

  const out = opts.out ?? path.join(process.cwd(), 'src', 'config', 'maps', `${map.id}.json`);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(map, null, 2) + '\n');
  // Keep the map's content digest (part of SIM_CONTENT_HASH) in step with the data just written.
  if (!opts.out) {
    const catalog = path.join(process.cwd(), 'src', 'config', 'maps', 'catalog.ts');
    const digest = fnv1a32(canonicalJson(JSON.parse(JSON.stringify(map))));
    const src = readFileSync(catalog, 'utf8');
    const entry = new RegExp(`^(\\s*${map.id}: ')[0-9a-f]{8}(',)$`, 'm');
    if (entry.test(src)) writeFileSync(catalog, src.replace(entry, `$1${digest}$2`));
    else console.warn(`note: add ${map.id}: '${digest}' to MAP_CONTENT_DIGESTS in ${path.relative(process.cwd(), catalog)}`);
  }

  const count = (c: string) => map.rows.reduce((n, r) => n + r.split(c).length - 1, 0);
  console.log(preview(map));
  console.log(
    `\n${map.name} (${map.source.iso3}/${map.source.isoNumeric}) -> ${path.relative(process.cwd(), out)}\n` +
      `  ${map.width}x${map.height}: land ${count('L')}, ore ${count('O')}, water ${count('W')}\n` +
      `  spawns: ${map.spawns.map((s) => `#${s.slot}(${s.x},${s.y})`).join(' ')}\n` +
      `  ore fields: ${map.oreFields.length} (${map.oreFields.filter((o) => o.nearSlot === null).length} neutral)\n` +
      `  features: beach ${map.features.beachTiles}, river ${map.features.riverTiles} (${map.features.fords} fords), ` +
      `mountain ${map.features.mountainTiles} (${map.features.passes} passes)`,
  );
}

try {
  main();
} catch (err) {
  console.error(`error: ${(err as Error).message}`);
  process.exit(1);
}
