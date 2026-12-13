/**
 * Generate a playable tile map from a real country's borders.
 *
 *   npm run map:generate -- AUS
 *   npm run map:generate -- JPN --players 6 --size 128 --resolution 10m
 *   npm run map:generate -- USA --mainland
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
 *   8. Validate and write src/config/maps/<iso3>.json.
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
  /** Which shape the projection is fitted to. 'auto' = whole country, falling back to the largest island. */
  fit: 'auto' | 'all' | 'largest';
  out: string | null;
}

function usage(msg?: string): never {
  if (msg) console.error(`error: ${msg}\n`);
  console.error(
    'usage: tsx scripts/generateCountryMap.ts <ISO3> [--players 4] [--size 128] [--neutral-ore N]\n' +
      '                                       [--resolution 10m|50m|110m] [--mainland] [--fit auto|all|largest]\n' +
      '                                       [--out file.json]\n\n' +
      '  --mainland  keep only the largest landmass (drop all other islands)\n' +
      '  --fit       zoom the projection to the whole country (all) or its largest landmass (largest);\n' +
      '              auto tries all, then largest if the bases do not fit',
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
    fit: 'auto',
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
}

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

function generate(opts: Options, fit: 'all' | 'largest'): MapDefinition {
  const isoNumeric = countries.alpha3ToNumeric(opts.iso3);
  if (!isoNumeric) usage(`unknown ISO alpha-3 code ${opts.iso3}`);
  const name = countries.getName(opts.iso3, 'en') ?? opts.iso3;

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

  // 8. serialize
  const ch = [MAP_TILE_CHARS.WATER, MAP_TILE_CHARS.LAND, MAP_TILE_CHARS.ORE];
  const rows: string[] = [];
  for (let y = 0; y < size; y++) {
    let row = '';
    for (let x = 0; x < size; x++) row += ch[g.get(x, y)];
    rows.push(row);
  }

  return {
    formatVersion: 1,
    id: opts.iso3.toLowerCase(),
    name,
    width: size,
    height: size,
    rows,
    spawns,
    oreFields,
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
  const glyph: Record<string, string> = { W: '·', L: '█', O: '▒' };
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

  const count = (c: string) => map.rows.reduce((n, r) => n + r.split(c).length - 1, 0);
  console.log(preview(map));
  console.log(
    `\n${map.name} (${map.source.iso3}/${map.source.isoNumeric}) -> ${path.relative(process.cwd(), out)}\n` +
      `  ${map.width}x${map.height}: land ${count('L')}, ore ${count('O')}, water ${count('W')}\n` +
      `  spawns: ${map.spawns.map((s) => `#${s.slot}(${s.x},${s.y})`).join(' ')}\n` +
      `  ore fields: ${map.oreFields.length} (${map.oreFields.filter((o) => o.nearSlot === null).length} neutral)`,
  );
}

try {
  main();
} catch (err) {
  console.error(`error: ${(err as Error).message}`);
  process.exit(1);
}
