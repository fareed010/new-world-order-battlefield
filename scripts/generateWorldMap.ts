/**
 * Generate the world map: the whole Earth as one battlefield.
 *
 *   npx tsx scripts/generateWorldMap.ts [--cache=<dir>] [--draft: print it before it is connected]
 *
 * Where a tile lies on Earth comes from GEOREF.world, so the tiles, the baked textures and the globe agree.
 * Coastlines, lakes and rivers are Natural Earth, mountains come from the elevation tiles that
 * scripts/buildMapGeo.ts bakes into height.png. Then, in this order: homelands are cleared, straits get
 * fords, ore goes where the Earth has it, and passes and fords open until everything connects by ground.
 *
 * Output is the same for the same input. Afterwards: npx tsx scripts/buildMapGeo.ts --only=world
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import type { FeatureCollection, LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import sharp from 'sharp';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { lonLatToTile, tileToLonLat } from '../src/config/maps/georef';
import { MAP_TILE_CHARS as C, PASSABLE_MAP_TILES, type MapDefinition, type MapOreField, type MapSpawn, type MapTileChar } from '../src/config/maps/types';
import { analyzeMapFairness, reachableFrom, validateMapDefinition } from '../src/config/maps/validate';
import type { CountryId } from '../src/shared/types';
import { canonicalJson, fnv1a32 } from '../src/shared/contentHash';

const require = createRequire(import.meta.url);
const CACHE = process.argv.find((a) => a.startsWith('--cache='))?.slice(8) ?? path.join(os.tmpdir(), 'multiplayer-geo-cache');
const W = 224;
const H = 128;
/** Natural Earth release the rivers and lakes are taken from. */
const NATURAL_EARTH = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson';

type LonLat = readonly [number, number];

/** Slot order. Homes stay with their nation; the last three are for whoever has no homeland here. */
const SPAWNS: readonly { at: LonLat; home?: CountryId }[] = [
  { at: [-97, 39], home: 'usa' },
  { at: [111, 32], home: 'china' },
  { at: [-1.5, 52.8], home: 'united_kingdom' },
  { at: [66, 59.5], home: 'russia' },
  { at: [54, 32.5], home: 'iran' },
  { at: [-49, -13], home: 'brazil' },
  { at: [134, -24], home: 'australia' },
  { at: [22, -14] },
];
const BASE_RADIUS = 5;

/** Straits an army can cross, as the line it wades along. */
const CROSSINGS: readonly { name: string; line: readonly LonLat[]; land?: true }[] = [
  { name: 'Bering Strait', line: [[-162, 65.2], [-168, 65.8], [-173, 66]] },
  { name: 'English Channel', line: [[0.6, 51.4], [2.4, 50.2]] },
  { name: 'Gibraltar', line: [[-5.4, 37], [-5.4, 34.8]] },
  { name: 'Bosporus', line: [[27, 41.6], [31, 40.6]] },
  { name: 'Suez', line: [[31.5, 30.2], [35.5, 30.4]], land: true },
  { name: 'Bab-el-Mandeb', line: [[42.2, 11.6], [44.4, 13.8]] },
  { name: 'Strait of Hormuz', line: [[56.2, 25], [57, 27.6]] },
  { name: 'Panama', line: [[-85, 12], [-83.4, 9.2], [-80, 8.6], [-76.5, 7.6]] },
  { name: 'Strait of Malacca', line: [[99.4, 14.5], [99.2, 9], [102.4, 3.6], [102, 0.4]] },
  { name: 'Sunda Strait', line: [[104.8, -4.6], [107, -6.8]] },
  { name: 'Timor Sea', line: [[111, -7.5], [116.5, -8.6], [120, -8.8], [124.5, -9.2], [131.5, -13.5]] },
  { name: 'Torres Strait', line: [[142.5, -8], [142.7, -12.5]] },
  { name: 'Korea Strait', line: [[127.6, 36], [131, 32.8]] },
  { name: 'Tartary Strait', line: [[139.8, 52.4], [143, 51], [143.2, 47.6]] },
  { name: 'La Perouse Strait', line: [[142.6, 47], [142.6, 43.6]] },
  { name: 'Tsugaru Strait', line: [[141.4, 43], [140.6, 38]] },
  { name: 'Danish Straits', line: [[9.6, 54.6], [12, 55.6], [14.4, 57]] },
  { name: 'North Channel', line: [[-7, 54.6], [-3.6, 55.4]] },
];

const RIVERS = new Set([
  'Mississippi', 'Missouri', 'Ohio', 'Colorado', 'Mackenzie', 'Yukon', 'Amazonas', 'Solimões', 'Paraná', 'Orinoco', 'São Francisco',
  'Nile', 'Bahr el Jebel', 'Congo', 'Lualaba', 'Niger', 'Zambezi', 'Danube', 'Donau', 'Volga', 'Ob', 'Irtysh', 'Yenisey', 'Lena', 'Amur',
  'Chang Jiang', 'Yangtze', 'Huang', 'Ganges', 'Indus', 'Mekong', 'Euphrates', 'Darling', 'Murray', 'Dnieper',
]);
const FORD_EVERY = 7;

/** Contested ore, where the Earth has oil, gas or metals. Those too close to a base are left out. */
const DEPOSITS: readonly LonLat[] = [
  [-112, 57], [-148, 66], [-103, 23], [-66, 7], [-70, -24], [-66, -39], [6, 9], [1, 29], [27, 28], [27, -29], [38, 3],
  [88, 66], [118, 62], [152, 64], [84, 46], [78, 22], [103, 47], [102, 16], [118, -23], [145, -23], [25, 48], [-75, 50], [128, 45],
];
const HOME_ORE_AMOUNT = 500;
const DEPOSIT_AMOUNT = 1000;

/** A tile is a mountain above this height (metres), or where the ground within it is this rugged. */
const HIGH = { metres: 1500, spread: 520 };

const sq = (ax: number, ay: number, bx: number, by: number) => (ax - bx) ** 2 + (ay - by) ** 2;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const grid: MapTileChar[][] = Array.from({ length: H }, () => new Array<MapTileChar>(W).fill(C.WATER));
const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
const get = (x: number, y: number): MapTileChar => (inside(x, y) ? grid[y][x] : C.WATER);
const all = (f: (x: number, y: number) => void) => {
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) f(x, y);
};
const disc = (cx: number, cy: number, r: number, f: (x: number, y: number) => void) => {
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) if (inside(x, y) && sq(x, y, cx, cy) <= r * r + 1) f(x, y);
};
const count = (cx: number, cy: number, r: number, t: MapTileChar) => {
  let n = 0;
  disc(cx, cy, r, (x, y) => (n += get(x, y) === t ? 1 : 0));
  return n;
};
/** Tiles of a line, each sharing a side with the next. */
function walk(ax: number, ay: number, bx: number, by: number): [number, number][] {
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
const naturalEarth = async <G extends Polygon | MultiPolygon | LineString | MultiLineString>(name: string) =>
  JSON.parse((await fetched(`${NATURAL_EARTH}/${name}.geojson`, `ne/${name}.geojson`)).toString('utf8')) as FeatureCollection<G, { name?: string | null; scalerank: number }>;

/** Metres above the sea of the whole Earth, 2048 x 2048 in Web Mercator. */
async function elevation(): Promise<(lon: number, lat: number) => number> {
  const z = 3;
  const n = 2 ** z;
  const size = n * 256;
  const metres = new Float32Array(size * size);
  await Promise.all(
    Array.from({ length: n * n }, async (_, k) => {
      const [tx, ty] = [k % n, Math.floor(k / n)];
      const body = await fetched(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx}/${ty}.png`, `terrarium/${z}/${tx}/${ty}.png`);
      const px = await sharp(body).removeAlpha().raw().toBuffer();
      for (let i = 0; i < 65536; i++) metres[(ty * 256 + (i >> 8)) * size + tx * 256 + (i & 255)] = px[i * 3] * 256 + px[i * 3 + 1] + px[i * 3 + 2] / 256 - 32768;
    }),
  );
  return (lon, lat) => {
    const x = Math.floor(((((lon + 180) % 360) + 360) % 360) / 360 * size) % size;
    const y = Math.floor((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * size);
    return metres[Math.max(0, Math.min(size - 1, y)) * size + x];
  };
}

/** 4-connected groups of tiles that satisfy `is`. */
function groups(is: (t: MapTileChar) => boolean): [number, number][][] {
  const seen = new Set<number>();
  const out: [number, number][][] = [];
  all((x0, y0) => {
    if (seen.has(y0 * W + x0) || !is(get(x0, y0))) return;
    const group: [number, number][] = [[x0, y0]];
    seen.add(y0 * W + x0);
    for (let i = 0; i < group.length; i++) {
      for (const [dx, dy] of N4) {
        const [x, y] = [group[i][0] + dx, group[i][1] + dy];
        if (!inside(x, y) || seen.has(y * W + x) || !is(get(x, y))) continue;
        seen.add(y * W + x);
        group.push([x, y]);
      }
    }
    out.push(group);
  });
  return out;
}

/** Whether a place is inside any of the shapes: a flat even-odd test, with longitudes that run on past 180 degrees. */
function area(shapes: FeatureCollection<Polygon | MultiPolygon>['features']): (lon: number, lat: number) => boolean {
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

async function drawLand(): Promise<void> {
  const topology = JSON.parse(readFileSync(require.resolve('world-atlas/land-50m.json'), 'utf8')) as Topology<{ land: GeometryCollection }>;
  const onLand = area((feature(topology, topology.objects.land) as FeatureCollection<Polygon | MultiPolygon>).features);
  const inLake = area((await naturalEarth<Polygon | MultiPolygon>('ne_50m_lakes')).features.filter((f) => f.properties.scalerank <= 1));
  all((x, y) => {
    // Most of the tile decides, so narrow capes and channels come out as they are.
    let n = 0;
    for (const [u, v] of [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]]) {
      const at = tileToLonLat('world', x + u, y + v);
      if (at[1] > -58 && onLand(...at) && !inLake(...at)) n++;
    }
    if (n >= 3) grid[y][x] = C.LAND;
  });
  for (const g of groups((t) => t !== C.WATER)) if (g.length < 3) for (const [x, y] of g) grid[y][x] = C.WATER;
  for (const g of groups((t) => t === C.WATER)) if (g.length < 3) for (const [x, y] of g) grid[y][x] = C.LAND;
}

async function drawMountains(): Promise<void> {
  const metresAt = await elevation();
  const mark: [number, number][] = [];
  all((x, y) => {
    if (get(x, y) !== C.LAND) return;
    const hs: number[] = [];
    for (let v = 0.1; v < 1; v += 0.2) for (let u = 0.1; u < 1; u += 0.2) hs.push(metresAt(...tileToLonLat('world', x + u, y + v)));
    const mean = hs.reduce((a, b) => a + b) / hs.length;
    const spread = Math.sqrt(hs.reduce((a, b) => a + (b - mean) ** 2, 0) / hs.length);
    if (mean > HIGH.metres && spread > 330) mark.push([x, y]);
    else if (mean > 700 && spread > HIGH.spread) mark.push([x, y]);
  });
  for (const [x, y] of mark) grid[y][x] = C.MOUNTAIN;
  for (const g of groups((t) => t === C.MOUNTAIN)) if (g.length < 3) for (const [x, y] of g) grid[y][x] = C.LAND;
  // Valleys that lead nowhere fill up.
  for (const g of groups((t) => t === C.LAND)) if (g.length < 12 && g.some(([x, y]) => N4.some(([dx, dy]) => get(x + dx, y + dy) === C.MOUNTAIN))) for (const [x, y] of g) grid[y][x] = C.MOUNTAIN;
}

function placeSpawns(): MapSpawn[] {
  const island = new Map(groups((t) => t !== C.WATER).flatMap((g, k) => g.map(([x, y]) => [y * W + x, k] as const)));
  return SPAWNS.map(({ at, home }, slot) => {
    const [cx, cy] = lonLatToTile('world', ...at).map(Math.floor);
    let best = { x: cx, y: cy, score: -Infinity };
    disc(cx, cy, 3, (x, y) => {
      const shore = island.get(y * W + x);
      if (shore === undefined) return;
      let room = 0;
      disc(x, y, BASE_RADIUS, (u, v) => (room += island.get(v * W + u) === shore ? 1 : 0));
      const score = room - Math.sqrt(sq(x, y, cx, cy)) * 2;
      if (score > best.score) best = { x, y, score };
    });
    disc(best.x, best.y, BASE_RADIUS + 1, (x, y) => {
      if (get(x, y) !== C.WATER) grid[y][x] = C.LAND;
    });
    return { slot, x: best.x, y: best.y, ...(home && { home }) };
  });
}

/** Ragged disc of ore on open land. */
function drawOre(cx: number, cy: number, r: number, clear: (x: number, y: number) => boolean): number {
  let tiles = 0;
  disc(cx, cy, r, (x, y) => {
    const rim = sq(x, y, cx, cy) > (r - 1) ** 2;
    if (get(x, y) !== C.LAND || !clear(x, y) || (rim && (x * 7 + y * 13) % 5 < 2)) return;
    grid[y][x] = C.ORE;
    tiles++;
  });
  return tiles;
}

function placeOre(spawns: readonly MapSpawn[]): MapOreField[] {
  const fields: MapOreField[] = [];
  const clear = (x: number, y: number) => spawns.every((s) => sq(x, y, s.x, s.y) > BASE_RADIUS ** 2);
  for (const s of spawns) {
    // On the base's own side of the water: a nation's income must not hang on one ford.
    const map = { width: W, height: H, rows: grid.map((r) => r.join('').replaceAll(C.FORD, C.WATER)) } as MapDefinition;
    const ashore = reachableFrom(map, s.x, s.y);
    let best = { x: -1, y: -1, score: -Infinity };
    disc(s.x, s.y, 11, (x, y) => {
      const d = Math.sqrt(sq(x, y, s.x, s.y));
      if (d < 7 || get(x, y) !== C.LAND) return;
      if (count(x, y, 3, C.LAND) < 12 || !ashore[y * W + x]) return;
      const score = count(x, y, 3, C.LAND) - Math.abs(d - 8);
      if (score > best.score) best = { x, y, score };
    });
    if (best.x < 0) throw new Error(`no room for ore near spawn ${s.slot}`);
    fields.push({ x: best.x, y: best.y, tiles: drawOre(best.x, best.y, 3, clear), amountPerTile: HOME_ORE_AMOUNT, nearSlot: s.slot });
  }
  // Every base gets the same total.
  const most = Math.max(...fields.map((f) => f.tiles)) * HOME_ORE_AMOUNT;
  for (const f of fields) f.amountPerTile = Math.round(most / f.tiles / 10) * 10;

  for (const at of DEPOSITS) {
    const [cx, cy] = lonLatToTile('world', ...at).map(Math.floor);
    let best = { x: -1, y: -1, score: 6 };
    disc(cx, cy, 7, (x, y) => {
      if (get(x, y) !== C.LAND || spawns.some((s) => sq(x, y, s.x, s.y) < 20 ** 2) || fields.some((f) => sq(x, y, f.x, f.y) < 12 ** 2)) return;
      const score = count(x, y, 3, C.LAND) - Math.sqrt(sq(x, y, cx, cy));
      if (score > best.score) best = { x, y, score };
    });
    if (best.x < 0) {
      console.log(`deposit at ${at.join(', ')} left out: too near a base or no open ground`);
      continue;
    }
    fields.push({ x: best.x, y: best.y, tiles: drawOre(best.x, best.y, 3, clear), amountPerTile: DEPOSIT_AMOUNT, nearSlot: null });
  }
  return fields;
}

async function drawRivers(spawns: readonly MapSpawn[]): Promise<number> {
  const rivers = (await naturalEarth<LineString | MultiLineString>('ne_50m_rivers_lake_centerlines')).features.filter((f) => f.geometry && RIVERS.has(f.properties.name ?? ''));
  let fords = 0;
  for (const f of rivers) {
    for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const at = line.map(([lon, lat]) => lonLatToTile('world', lon, lat));
      const drawn: [number, number][] = [];
      for (let i = 1; i < at.length; i++) {
        if (Math.abs(at[i][0] - at[i - 1][0]) > 20) continue;
        for (const [x, y] of walk(at[i - 1][0], at[i - 1][1], at[i][0], at[i][1])) {
          if ((get(x, y) !== C.LAND && get(x, y) !== C.BEACH) || spawns.some((s) => sq(x, y, s.x, s.y) < 7 ** 2)) continue;
          if (N8.some(([dx, dy]) => get(x + dx, y + dy) === C.ORE)) continue;
          // Bends that double back would make lakes.
          if (N4.filter(([dx, dy]) => get(x + dx, y + dy) === C.RIVER).length > 1) continue;
          grid[y][x] = C.RIVER;
          drawn.push([x, y]);
        }
      }
      for (let i = Math.floor(FORD_EVERY / 2); i < drawn.length; i += FORD_EVERY) {
        for (const [x, y] of drawn.slice(i, i + 2)) grid[y][x] = C.FORD;
        fords++;
      }
    }
  }
  return fords;
}

function drawCrossings() {
  return CROSSINGS.map(({ name, line, land }) => {
    const wet: [number, number][] = [];
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [lonLatToTile('world', ...line[i - 1]), lonLatToTile('world', ...line[i])];
      for (const [x, y] of walk(a[0], a[1], b[0], b[1])) {
        // Two tiles wide across the way, so that columns can pass each other.
        const side: [number, number] = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? [x, y + 1] : [x + 1, y];
        for (const [u, v] of [[x, y] as [number, number], side]) {
          const t = get(u, v);
          if (t === C.WATER) {
            grid[v][u] = C.FORD;
            wet.push([u, v]);
          } else if (t === C.MOUNTAIN || t === C.RIVER) grid[v][u] = t === C.RIVER ? C.FORD : C.LAND;
        }
      }
    }
    if (!wet.length && !land) {
      // A strait narrower than a tile: open it from shore to shore, so that fleets pass too.
      const [cx, cy] = lonLatToTile('world', (line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2).map(Math.floor);
      for (const way of [-1, 1]) for (let x = way < 0 ? cx : cx + 1; Math.abs(x - cx) < 6 && get(x, cy) !== C.WATER; x += way) wet.push([x, cy]);
      for (const [x, y] of wet) grid[y][x] = C.FORD;
    }
    // A land bridge (Suez) is marked where its line runs.
    const mid = line[Math.floor(line.length / 2)];
    const [x, y] = wet.length ? wet[wet.length >> 1] : lonLatToTile('world', ...(line.length % 2 ? mid : ([(line[0][0] + mid[0]) / 2, (line[0][1] + mid[1]) / 2] as const))).map(Math.floor);
    console.log(`${name}: ${wet.length} tiles of ford at ${x},${y}`);
    return { name, x, y };
  });
}

/** Opens the cheapest way through mountains and rivers (never sea) until every target can be reached. */
function connect(targets: readonly { x: number; y: number; what: string }[]): number {
  let passes = 0;
  for (const t of targets.slice(1)) {
    const cost = new Float64Array(W * H).fill(Infinity);
    const from = new Int32Array(W * H).fill(-1);
    const open = [t.y * W + t.x];
    cost[open[0]] = 0;
    const goal = targets[0].y * W + targets[0].x;
    while (open.length) {
      let k = 0;
      for (let i = 1; i < open.length; i++) if (cost[open[i]] < cost[open[k]]) k = i;
      const i = open.splice(k, 1)[0];
      if (i === goal) break;
      const [x, y] = [i % W, Math.floor(i / W)];
      for (const [dx, dy] of N4) {
        const c = get(x + dx, y + dy);
        if (c === C.WATER) continue;
        const j = i + dy * W + dx;
        const d = cost[i] + (PASSABLE_MAP_TILES.has(c) ? 0.05 : 30);
        if (d >= cost[j]) continue;
        if (cost[j] === Infinity) open.push(j);
        cost[j] = d;
        from[j] = i;
      }
    }
    if (cost[goal] === Infinity) {
      print([], (x, y) => cost[y * W + x] < Infinity);
      throw new Error(`${t.what} is cut off by sea (what it reaches is #): it needs a crossing`);
    }
    for (let i = goal; i !== -1; i = from[i]) {
      const [x, y] = [i % W, Math.floor(i / W)];
      if (get(x, y) === C.MOUNTAIN) {
        grid[y][x] = C.LAND;
        for (const [dx, dy] of N4.slice(0, 3)) if (get(x + dx, y + dy) === C.MOUNTAIN) grid[y + dy][x + dx] = C.LAND;
        passes++;
      } else if (get(x, y) === C.RIVER) grid[y][x] = C.FORD;
    }
  }
  return passes;
}

function print(spawns: readonly MapSpawn[], marked: (x: number, y: number) => boolean = () => false): void {
  const glyph: Record<string, string> = { W: ' ', L: '.', O: '$', B: ',', R: '~', F: '=', M: '^' };
  const picture = grid.map((r, y) => r.map((c, x) => (marked(x, y) ? '#' : glyph[c])));
  for (const s of spawns) picture[s.y][s.x] = String(s.slot);
  console.log(picture.map((r) => r.join('')).join('\n'));
}

async function main(): Promise<void> {
  await drawLand();
  await drawMountains();
  const spawns = placeSpawns();
  const crossings = drawCrossings();
  if (process.argv.includes('--draft')) return print(spawns);
  const passes = connect(spawns.map((s) => ({ x: s.x, y: s.y, what: `spawn ${s.slot}` })));
  const oreFields = placeOre(spawns);
  const beach: [number, number][] = [];
  all((x, y) => {
    if (get(x, y) === C.LAND && spawns.every((s) => sq(x, y, s.x, s.y) > 7 ** 2) && N4.some(([dx, dy]) => inside(x + dx, y + dy) && get(x + dx, y + dy) === C.WATER)) beach.push([x, y]);
  });
  for (const [x, y] of beach) grid[y][x] = C.BEACH;
  const fords = await drawRivers(spawns);
  const more = connect([...spawns, ...oreFields].map((s) => ({ x: s.x, y: s.y, what: `${s.x},${s.y}` })));

  const rows = grid.map((r) => r.join(''));
  const tiles = (t: MapTileChar) => rows.reduce((n, r) => n + r.split(t).length - 1, 0);
  const map: MapDefinition = {
    formatVersion: 2,
    id: 'world',
    name: 'World War',
    width: W,
    height: H,
    rows,
    spawns,
    oreFields,
    crossings,
    features: { beachTiles: tiles(C.BEACH), riverTiles: tiles(C.RIVER), fords: fords + crossings.length, mountainTiles: tiles(C.MOUNTAIN), passes: passes + more },
    source: { iso3: 'WLD', isoNumeric: '000', dataset: 'world-atlas land-50m', projection: 'mercator, GEOREF.world in src/config/maps/georef.ts', mainlandOnly: false },
  };
  print(spawns);
  console.log(spawns, map.features, `land ${tiles(C.LAND)}, deposits ${oreFields.length - spawns.length}`);
  const fair = analyzeMapFairness(map);
  for (const f of fair.spawns) console.log(JSON.stringify(f));
  const problems = [...validateMapDefinition(map), ...fair.problems];
  if (problems.length) throw new Error(`the map is not playable:\n  ${problems.join('\n  ')}`);

  const dir = path.join(process.cwd(), 'src/config/maps');
  writeFileSync(path.join(dir, 'world.json'), JSON.stringify(map, null, 2) + '\n');
  const digest = fnv1a32(canonicalJson(JSON.parse(JSON.stringify(map))));
  const catalog = path.join(dir, 'catalog.ts');
  const source = readFileSync(catalog, 'utf8');
  if (!/^ {2}world: '[0-9a-f]{8}',$/m.test(source)) throw new Error(`add world: '${digest}' to MAP_CONTENT_DIGESTS`);
  writeFileSync(catalog, source.replace(/^( {2}world: ')[0-9a-f]{8}/m, `$1${digest}`));
  console.log(`world.json written, digest ${digest}`);
}

main().catch((err: Error) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
