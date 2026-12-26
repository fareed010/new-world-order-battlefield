/**
 * Generate the map of a World Crisis theatre: a real stretch of the Earth with several countries on it.
 *
 *   npx tsx scripts/generateTheatreMap.ts [--theatre=gulf] [--cache=<dir>] [--draft: print it, write nothing]
 *
 * Where a tile lies on Earth comes from GEOREF, so tiles, baked pictures and globe agree. Coastlines, borders, lakes and
 * rivers are Natural Earth 1:10m, mountains come from the elevation tiles scripts/buildMapGeo.ts bakes into height.png.
 * Then: small islands that matter are drawn large enough to stand on, the theatre's sites get clear ground, armies get
 * roads through the mountains, and every country becomes one piece of ground.
 *
 * Output is the same for the same input. Afterwards: npx tsx scripts/buildMapGeo.ts --only=gulf
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { LineString, MultiLineString, MultiPolygon, Polygon } from 'geojson';
import { getMapCatalogEntry, type TheatreMapId } from '../src/config/maps/catalog';
import { lonLatToTile, tileToLonLat } from '../src/config/maps/georef';
import { MAP_TILE_CHARS as C, PASSABLE_MAP_TILES, type MapDefinition } from '../src/config/maps/types';
import { GULF } from '../src/config/theatre/gulf';
import type { TheatreDefinition } from '../src/config/theatre/types';
import { isAfloat, siteTiles, validateTheatre } from '../src/config/theatre/validate';
import { ZONE_HOME, ZONE_NONE } from '../src/config/theatre/zones';
import { canonicalJson, fnv1a32 } from '../src/shared/contentHash';
import { N4, N8, TILE_SAMPLES, area, atlasShapes, elevation, naturalEarth, tileGrid, walk, type Shape } from './earthTiles';

interface Recipe {
  theatre: TheatreDefinition;
  mapId: TheatreMapId;
  iso3: string;
  /** Country names in Natural Earth, by zone character; countries that are not here are nobody's ground. */
  countries: Readonly<Record<string, string>>;
  /** Land drawn larger than life: columns and rows of tiles, `x`, `y` = the first. All of them are islands. */
  islands: readonly { name: string; zone: string; x: number; y: number; w: number; h: number }[];
  /** Tiles kept open as sea, so that ships pass: x, y, w, h. */
  channels: readonly (readonly [number, number, number, number])[];
  rivers: readonly string[];
  /** Ways an army goes, as site ids; three tiles wide through mountains, with a ford over every river. */
  roads: readonly (readonly string[])[];
}

const RECIPES: Readonly<Record<TheatreMapId, Recipe>> = {
  gulf: {
    theatre: GULF,
    mapId: 'gulf',
    iso3: 'GLF',
    countries: { r: 'Iran', k: 'Kuwait', b: 'Bahrain', q: 'Qatar', e: 'United Arab Emirates', s: 'Saudi Arabia', o: 'Oman', i: 'Iraq', p: 'Pakistan', a: 'Afghanistan', t: 'Turkmenistan' },
    islands: [
      { name: 'Kharg', zone: 'r', x: 74, y: 99, w: 3, h: 3 },
      { name: 'Kish', zone: 'r', x: 110, y: 129, w: 3, h: 3 },
      { name: 'Larak', zone: 'r', x: 135, y: 126, w: 3, h: 3 },
      { name: 'Sirri', zone: 'r', x: 116, y: 136, w: 3, h: 3 },
      { name: 'Lavan', zone: 'r', x: 104, y: 126, w: 3, h: 3 },
      { name: 'Bahrain', zone: 'b', x: 75, y: 133, w: 5, h: 6 },
    ],
    channels: [],
    rivers: ['Tigris', 'Euphrates', 'Shatt al Arab', 'Helmand', 'Harirud', 'Atrek'],
    roads: [
      ['air_hamadan', 'army_tehran', 'mis_semnan'],
      ['air_tehran', 'cc_tehran', 'army_tehran', 'cc_isfahan', 'air_shiraz', 'rad_bushehr'],
      ['air_hamadan', 'mis_khorram', 'air_dezful', 'army_ahvaz', 'oil_abadan'],
      ['rad_ilam', 'mis_khorram'],
      ['rad_ilam', 'air_dezful'],
      ['army_ahvaz', 'rad_bushehr', 'oil_asaluyeh', 'army_bandar'],
      ['mis_khorram', 'cc_isfahan', 'cc_kerman', 'mis_kerman', 'air_bandar'],
      ['air_shiraz', 'mis_kerman'],
      ['army_bandar', 'post_jask', 'air_chabahar'],
      ['cc_kerman', 'air_chabahar'],
      ['air_chabahar', 'pak_air'],
      ['rad_ilam', 'irq_air'],
      ['oil_abadan', 'irq_army', 'irq_air'],
      ['irq_army', 'kwt_air', 'sau_air', 'are_air', 'omn_air'],
      ['afg_air', 'cc_kerman'],
      ['tkm_air', 'mis_semnan'],
      ['afg_air', 'tkm_air'],
    ],
  },
};

const wanted = process.argv.find((a) => a.startsWith('--theatre='))?.slice(10) ?? 'gulf';
const recipe = (RECIPES as Readonly<Record<string, Recipe | undefined>>)[wanted];
if (!recipe) throw new Error(`no theatre '${wanted}': use ${Object.keys(RECIPES).join(', ')}`);
const { theatre, mapId } = recipe;
const { width: W, height: H, name } = getMapCatalogEntry(mapId);
const { grid, inside, get, all, disc, groups, way, print, tally } = tileGrid(W, H);
/** Whose ground each tile is, borders included: a zone character, or ZONE_NONE for sea and the countries that play no part. */
const owner: string[][] = Array.from({ length: H }, () => new Array<string>(W).fill(ZONE_NONE));
/** The same with a letter for every country, so that no road or region leaks over the border of a country that plays no part. */
const country: number[][] = Array.from({ length: H }, () => new Array<number>(W).fill(-1));

const bySite = new Map(theatre.sites.map((s) => [s.id, s]));
const groundOfSites = theatre.sites.filter((s) => !isAfloat(s)).flatMap(siteTiles);
const landSiteWithin = (x: number, y: number, r: number) => groundOfSites.some(([u, v]) => Math.abs(u - x) <= r && Math.abs(v - y) <= r);
/** Where the sides' ground units start; those at sea are left alone by everything that asks. */
const camps = theatre.sides.flatMap((s) => s.units);
const keepsOpen = (x: number, y: number) => landSiteWithin(x, y, CLEAR) || camps.some((u) => Math.abs(u.x - x) <= 2 && Math.abs(u.y - y) <= 2);

/** How far from a site mountains and rivers keep: room for the base and what is built round it. */
const CLEAR = 3;
/**
 * A tile is a mountain where the ground within it rises and falls this much (standard deviation in metres) and it stands
 * this far above the country round it: the crests of the ranges. Valleys and high plateaus stay open, as they do for the
 * towns and roads of Iran. Every mountain tile is rock that the browser carves (game3d/terrain/rock.ts), so there are few.
 */
const CREST = { spread: 110, above: 200, around: 5 };
const SMALLEST_RANGE = 10;
/** Open ground shut in by mountains fills up when it is smaller than this. */
const SMALLEST_VALLEY = 40;
const FORD_EVERY = 8;

async function drawLand(): Promise<void> {
  const onLand = area(atlasShapes('land-10m'));
  const inLake = area((await naturalEarth<Polygon | MultiPolygon>('ne_10m_lakes')).features.filter((f) => f.properties.scalerank <= 4) as Shape[]);
  const states = atlasShapes('countries-10m').map((shape) => ({ zone: Object.entries(recipe!.countries).find(([, n]) => n === shape.properties.name)?.[0] ?? ZONE_NONE, holds: area([shape]) }));
  for (const [zone, n] of Object.entries(recipe!.countries)) if (!states.some((s) => s.zone === zone)) throw new Error(`Natural Earth has no country called ${n}`);
  all((x, y) => {
    const at = TILE_SAMPLES.map(([u, v]) => tileToLonLat(mapId, x + u, y + v)).filter((p) => onLand(...p) && !inLake(...p));
    if (at.length < 3) return;
    grid[y][x] = C.LAND;
    const votes = states.map((s, i) => [i, at.filter((p) => s.holds(...p)).length] as const).sort((a, b) => b[1] - a[1])[0];
    if (votes[1] === 0) return;
    country[y][x] = votes[0];
    owner[y][x] = states[votes[0]].zone;
  });
  for (const g of groups((t) => t !== C.WATER)) if (g.length < 3) for (const [x, y] of g) [grid[y][x], owner[y][x], country[y][x]] = [C.WATER, ZONE_NONE, -1];
  for (const isle of recipe!.islands) {
    const of = states.findIndex((s) => s.zone === isle.zone);
    for (let y = isle.y - 1; y <= isle.y + isle.h; y++) {
      for (let x = isle.x - 1; x <= isle.x + isle.w; x++) {
        const rim = x < isle.x || y < isle.y || x === isle.x + isle.w || y === isle.y + isle.h;
        if (rim && get(x, y) !== C.WATER) console.log(`${isle.name}: ${x},${y} is opened to keep it an island`);
        [grid[y][x], owner[y][x], country[y][x]] = rim ? [C.WATER, ZONE_NONE, -1] : [C.LAND, isle.zone, of];
      }
    }
  }
  for (const [x0, y0, w, h] of recipe!.channels) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) [grid[y][x], owner[y][x], country[y][x]] = [C.WATER, ZONE_NONE, -1];
  for (const g of groups((t) => t === C.WATER)) {
    if (g.length >= 3) continue;
    for (const [x, y] of g) {
      const [dx, dy] = N4.find(([a, b]) => get(x + a, y + b) !== C.WATER)!;
      [grid[y][x], owner[y][x], country[y][x]] = [C.LAND, owner[y + dy][x + dx], country[y + dy][x + dx]];
    }
  }
}

async function drawMountains(): Promise<void> {
  const metresAt = await elevation(6, tileToLonLat(mapId, 0, 0), tileToLonLat(mapId, W, H));
  const N = 6;
  const mean = new Float32Array(W * H);
  const spread = new Float32Array(W * H);
  all((x, y) => {
    const hs = Array.from({ length: N * N }, (_, i) => metresAt(...tileToLonLat(mapId, x + ((i % N) + 0.5) / N, y + (Math.floor(i / N) + 0.5) / N)));
    const m = (mean[y * W + x] = hs.reduce((a, b) => a + b) / hs.length);
    spread[y * W + x] = Math.sqrt(hs.reduce((a, b) => a + (b - m) ** 2, 0) / hs.length);
  });
  all((x, y) => {
    if (get(x, y) !== C.LAND || spread[y * W + x] < CREST.spread || keepsOpen(x, y)) return;
    let [sum, n] = [0, 0];
    disc(x, y, CREST.around, (u, v) => {
      sum += Math.max(0, mean[v * W + u]);
      n++;
    });
    if (mean[y * W + x] > sum / n + CREST.above) grid[y][x] = C.MOUNTAIN;
  });
  // Ranges, not a scatter of single rocks.
  const around = (x: number, y: number) => N8.filter(([dx, dy]) => get(x + dx, y + dy) === C.MOUNTAIN).length;
  const open: [number, number][] = [];
  const shut: [number, number][] = [];
  all((x, y) => {
    if (get(x, y) === C.MOUNTAIN && around(x, y) < 3) open.push([x, y]);
    if (get(x, y) === C.LAND && around(x, y) > 5 && !keepsOpen(x, y)) shut.push([x, y]);
  });
  for (const [x, y] of open) grid[y][x] = C.LAND;
  for (const [x, y] of shut) grid[y][x] = C.MOUNTAIN;
}

/** Rocks too small to be a range, also those a road has cut off, are open ground. */
function dropRocks(): void {
  for (const g of groups((t) => t === C.MOUNTAIN)) if (g.length < SMALLEST_RANGE) for (const [x, y] of g) grid[y][x] = C.LAND;
}

async function drawRivers(): Promise<number> {
  const lines = (await naturalEarth<LineString | MultiLineString>('ne_10m_rivers_lake_centerlines')).features.filter((f) => f.geometry && recipe!.rivers.includes(f.properties.name ?? ''));
  let fords = 0;
  for (const f of lines) {
    for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const at = line.map(([lon, lat]) => lonLatToTile(mapId, lon, lat));
      const drawn: [number, number][] = [];
      for (let i = 1; i < at.length; i++) {
        for (const [x, y] of walk(at[i - 1][0], at[i - 1][1], at[i][0], at[i][1])) {
          if (!inside(x, y) || get(x, y) === C.WATER || get(x, y) === C.RIVER || get(x, y) === C.FORD || landSiteWithin(x, y, 1)) continue;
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

/** A ford leads out onto open ground on both banks, not into a crag. */
function openBanks(): void {
  all((x, y) => {
    if (get(x, y) !== C.FORD) return;
    disc(x, y, 2, (u, v) => {
      if (get(u, v) === C.MOUNTAIN) grid[v][u] = C.LAND;
    });
  });
}

/** Opens a tile for armies: a pass through a mountain, a ford over a river. */
function open(x: number, y: number): boolean {
  const t = get(x, y);
  if (t !== C.MOUNTAIN && t !== C.RIVER) return false;
  grid[y][x] = t === C.RIVER ? C.FORD : C.LAND;
  return true;
}

function openWay(tiles: readonly [number, number][]): number {
  let opened = 0;
  for (const [x, y] of tiles) {
    if (open(x, y)) opened++;
    // Three wide, so that columns can pass each other; the river itself stays a choke point.
    for (const [dx, dy] of N8) if (get(x + dx, y + dy) === C.MOUNTAIN) open(x + dx, y + dy);
  }
  return opened;
}

const gate = (id: string) => {
  const s = bySite.get(id);
  if (!s) throw new Error(`the roads name a site '${id}' that does not exist`);
  return { x: s.x, y: s.y };
};

function drawRoads(): number {
  let passes = 0;
  for (const stops of recipe!.roads) {
    for (let i = 1; i < stops.length; i++) {
      const [a, b] = [gate(stops[i - 1]), gate(stops[i])];
      const { path: road } = way(a, (x, y) => x === b.x && y === b.y, 1, 5);
      if (!road) throw new Error(`no way by land from ${stops[i - 1]} to ${stops[i]}`);
      passes += openWay(road) > 0 ? 1 : 0;
    }
  }
  return passes;
}

/** Every landmass of a country becomes one piece of ground: small shut-in valleys fill up, larger ones get a pass. */
function joinCountries(): number {
  let passes = 0;
  const masses: [number, number][][] = [];
  for (const id of new Set(country.flat())) if (id !== -1) masses.push(...groups((t, x, y) => t !== C.WATER && country[y][x] === id));
  for (const mass of masses) {
    const own = new Set(mass.map(([x, y]) => y * W + x));
    const parts = groups((t, x, y) => PASSABLE_MAP_TILES.has(t) && own.has(y * W + x)).sort((a, b) => b.length - a.length);
    const main = new Set((parts[0] ?? []).map(([x, y]) => y * W + x));
    for (const part of parts.slice(1)) {
      const kept = part.some(([x, y]) => landSiteWithin(x, y, 0) || camps.some((u) => u.x === x && u.y === y));
      if (part.length < SMALLEST_VALLEY && !kept) {
        for (const [x, y] of part) grid[y][x] = C.MOUNTAIN;
        continue;
      }
      const { path: pass } = way({ x: part[0][0], y: part[0][1] }, (x, y) => main.has(y * W + x), 0.05, 30, (x, y) => own.has(y * W + x));
      if (!pass) throw new Error(`${part[0]} cannot be joined to the rest of its country`);
      openWay(pass);
      passes++;
      for (const [x, y] of [...part, ...pass]) main.add(y * W + x);
    }
  }
  return passes;
}

function drawBeaches(): void {
  const beach: [number, number][] = [];
  const island = (x: number, y: number) => recipe!.islands.some((i) => x >= i.x && y >= i.y && x < i.x + i.w && y < i.y + i.h);
  all((x, y) => {
    if (get(x, y) !== C.LAND || island(x, y) || landSiteWithin(x, y, CLEAR)) return;
    if (N4.some(([dx, dy]) => inside(x + dx, y + dy) && get(x + dx, y + dy) === C.WATER)) beach.push([x, y]);
  });
  for (const [x, y] of beach) grid[y][x] = C.BEACH;
}

/** The zone rows: whose ground a tile is, with a strip of nobody's along every border. */
function zoneRows(): string[] {
  return grid.map((row, y) =>
    row.map((t, x) => (t === C.WATER || N8.some(([dx, dy]) => inside(x + dx, y + dy) && country[y + dy][x + dx] !== -1 && country[y + dy][x + dx] !== country[y][x]) ? ZONE_NONE : owner[y][x])).join(''),
  );
}

function picture(): void {
  const marks = new Map<number, string>();
  for (const s of theatre.sites) for (const [x, y] of siteTiles(s)) marks.set(y * W + x, s.typeId.startsWith('sam') ? 'd' : s.typeId[0].toUpperCase());
  print((x, y) => marks.get(y * W + x) ?? null);
}

async function main(): Promise<void> {
  await drawLand();
  await drawMountains();
  const fords = await drawRivers();
  const roads = drawRoads();
  const passes = roads + joinCountries();
  openBanks();
  dropRocks();
  drawBeaches();
  picture();

  const sides = theatre.sides.map((s, slot) => ({ slot, x: s.home.x, y: s.home.y, home: s.countryId }));
  const map: MapDefinition = {
    formatVersion: 2,
    id: mapId,
    name,
    width: W,
    height: H,
    rows: grid.map((r) => r.join('')),
    zones: zoneRows(),
    spawns: sides,
    oreFields: [],
    features: { beachTiles: tally(C.BEACH), riverTiles: tally(C.RIVER), fords, mountainTiles: tally(C.MOUNTAIN), passes },
    source: { iso3: recipe!.iso3, isoNumeric: '000', dataset: 'Natural Earth 1:10m (world-atlas, v5.1.2)', projection: `mercator, GEOREF.${mapId} in src/config/maps/georef.ts`, mainlandOnly: false },
  };
  const zones = Object.fromEntries([...ZONE_HOME, ...theatre.states.map((s) => s.mapChar)].map((c) => [c, map.zones!.reduce((n, r) => n + r.split(c).length - 1, 0)]));
  const land = W * H - tally(C.WATER);
  console.log(map.features, `land ${land}, of it mountains ${((100 * tally(C.MOUNTAIN)) / land).toFixed(1)}%`, zones);
  const problems = validateTheatre(theatre, map);
  if (process.argv.includes('--draft')) return console.log(problems.join('\n') || 'no problems');
  if (problems.length) throw new Error(`the theatre does not fit its map:\n  ${problems.join('\n  ')}`);

  const dir = path.join(process.cwd(), 'src/config/maps');
  writeFileSync(path.join(dir, `${mapId}.json`), JSON.stringify(map, null, 2) + '\n');
  const digest = fnv1a32(canonicalJson(JSON.parse(JSON.stringify(map))));
  const catalog = path.join(dir, 'catalog.ts');
  const source = readFileSync(catalog, 'utf8');
  const entry = new RegExp(`^( {2}${mapId}: ')[0-9a-f]{8}(',)$`, 'm');
  if (!entry.test(source)) throw new Error(`add ${mapId}: '${digest}' to MAP_CONTENT_DIGESTS`);
  writeFileSync(catalog, source.replace(entry, `$1${digest}$2`));
  console.log(`${mapId}.json written, digest ${digest}`);
}

main().catch((err: Error) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
