/**
 * Build public/geo/globe.json, the homepage globe's geometry (src/app/home/Globe.tsx), and for the 3D
 * Earth (game3d/globe) public/geo/nations.json, the nations' borders in finer detail, and names.json.
 *
 *   npm run globe:build            write the files
 *   npm run globe:build -- --check exit 1 if a file on disk differs from a fresh build
 *
 * Source: Natural Earth 1:110m via world-atlas (land-110m, countries-110m). Coordinates are rounded
 * to 0.1 degree and consecutive duplicates dropped, which keeps the file near 120 kB.
 *
 * Output:
 *   land      outer rings of every landmass (rings under 6 points after rounding are dropped)
 *   lakes     the holes in the land (the Caspian Sea at 110m)
 *   borders   shared country borders (topojson mesh, a !== b)
 *   countries outline rings per ISO alpha-3, for every country in src/config/countries.ts
 *             (superpowers and partners alike), in COUNTRY_IDS order
 *   capitals  [lon, lat] per ISO alpha-3, copied from COUNTRY_FACTS.capitalLonLat
 *
 * nations.json: outline rings per ISO alpha-3 of the same countries, Natural Earth 1:50m rounded to
 * 0.02 degree. Rings under 0.15 degree across are dropped.
 *
 * names.json: [name, lon, lat, degrees across] of every country the globe can write a name on, largest
 * first. The place is the middle of its largest landmass, as far as can be from any border. Members and
 * observers of the United Nations, and Greenland; ground whose status is disputed carries no name.
 *
 * Crimea lies inside Russia in Natural Earth, which draws who holds the ground. Most states and the UN General Assembly
 * (resolution 68/262) hold it to be Ukraine: it is cut out of Russia's outline, with the line across its neck, and so has
 * no nation's colour here, like the rest of Ukraine.
 *
 * Fully deterministic: same inputs, byte-identical output.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { MultiLineString, MultiPolygon, Polygon, Position } from 'geojson';
import countries from 'i18n-iso-countries';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { COUNTRIES, COUNTRY_IDS } from '../src/config/countries';
import { COUNTRY_FACTS } from '../src/config/countryFacts';

const require = createRequire(import.meta.url);
countries.registerLocale(require('i18n-iso-countries/langs/en.json'));

type Ring = Array<[number, number]>;
export interface GlobeJson {
  land: Ring[];
  lakes: Ring[];
  borders: Ring[];
  countries: Record<string, Ring[]>;
  capitals: Record<string, [number, number]>;
}

const OUT = path.join(process.cwd(), 'public/geo/globe.json');
const NAMES_OUT = path.join(process.cwd(), 'public/geo/names.json');
const NATIONS_OUT = path.join(process.cwd(), 'public/geo/nations.json');

/** Land rings shorter than this (after rounding) are dropped. */
const MIN_LAND_RING = 6;

/** Round to 1 / `perDegree` degrees and drop consecutive duplicates. */
function simplify(pts: readonly Position[], perDegree = 10): Ring {
  const round = (v: number) => Math.round(Math.round(v * perDegree) * (100 / perDegree)) / 100;
  const out: Ring = [];
  for (const p of pts) {
    const q: [number, number] = [round(p[0]), round(p[1])];
    const last = out[out.length - 1];
    if (last && last[0] === q[0] && last[1] === q[1]) continue;
    out.push(q);
  }
  return out;
}

function polygons(geom: Polygon | MultiPolygon): Position[][][] {
  return geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
}

/** Simferopol: whatever outline holds it is Crimea's. */
const CRIMEA: Position = [34.1, 44.95];
/** West, south, east, north of the peninsula and its neck. */
const CRIMEA_BOX = [32.4, 44.3, 36.7, 46.3] as const;

export function holds(ring: readonly Position[], [x, y]: Position): boolean {
  let within = false;
  for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
    const [[ax, ay], [bx, by]] = [ring[a], ring[b]];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
  }
  return within;
}

/** A nation's landmasses without Crimea. It has to be an outline of its own: a source that joins it to the mainland stops the build. */
function withoutCrimea(polys: Position[][][]): Position[][][] {
  return polys.filter(([ring]) => {
    if (!holds(ring, CRIMEA)) return true;
    if (!inCrimeaBox(ring)) throw new Error('buildGlobe: Crimea is part of a larger outline in this source: cut it along its neck');
    return false;
  });
}

function inCrimeaBox(line: readonly Position[]): boolean {
  const [west, south, east, north] = CRIMEA_BOX;
  return line.every(([x, y]) => x >= west && x <= east && y >= south && y <= north);
}

function loadTopo(name: string): Topology {
  return JSON.parse(readFileSync(require.resolve(`world-atlas/${name}`), 'utf8')) as Topology;
}

export function buildGlobe(): GlobeJson {
  const landTopo = loadTopo('land-110m.json');
  const landFc = feature(landTopo, landTopo.objects.land as GeometryCollection);
  const land: Ring[] = [];
  const lakes: Ring[] = [];
  for (const f of landFc.features) {
    for (const poly of polygons(f.geometry as Polygon | MultiPolygon)) {
      poly.forEach((ring, i) => {
        const r = simplify(ring);
        if (i === 0) {
          // Specks (under 6 points after rounding) are invisible at globe scale.
          if (r.length >= MIN_LAND_RING) land.push(r);
        } else if (r.length >= 4) {
          // Holes come back clockwise; reversed so they wind like the land they cut.
          lakes.push(r.reverse());
        }
      });
    }
  }

  const ctry = loadTopo('countries-110m.json');
  const ctryObj = ctry.objects.countries as GeometryCollection;
  const border = mesh(ctry, ctryObj, (a, b) => a !== b) as MultiLineString;
  const borders = border.coordinates.map((l) => simplify(l)).filter((l) => l.length >= 2 && !inCrimeaBox(l));

  const byNumeric = new Map<string, Polygon | MultiPolygon>();
  for (const f of feature(ctry, ctryObj).features) {
    if (f.id !== undefined && f.geometry) byNumeric.set(String(f.id), f.geometry as Polygon | MultiPolygon);
  }

  const outlines: Record<string, Ring[]> = {};
  const capitals: Record<string, [number, number]> = {};
  // Declaration order of COUNTRIES (stable; matches the file's historical key order).
  for (const id of Object.keys(COUNTRIES) as Array<keyof typeof COUNTRY_FACTS>) {
    const facts = COUNTRY_FACTS[id];
    const numeric = countries.alpha3ToNumeric(facts.iso3);
    const geom = numeric ? byNumeric.get(numeric) : undefined;
    if (!geom) throw new Error(`buildGlobe: ${facts.iso3} (${id}) not found in world-atlas countries-110m`);
    outlines[facts.iso3] = withoutCrimea(polygons(geom))
      .map((poly) => simplify(poly[0]))
      .filter((r) => r.length >= 4);
    if (outlines[facts.iso3].length === 0) throw new Error(`buildGlobe: ${facts.iso3} has no outline after rounding`);
    capitals[facts.iso3] = [facts.capitalLonLat[0], facts.capitalLonLat[1]];
  }

  return { land, lakes, borders, countries: outlines, capitals };
}

export function buildNations(): Record<string, Ring[]> {
  const topo = loadTopo('countries-50m.json');
  // Outlying territories can carry their country's number (the Ashmore reefs are 036, as is Australia).
  const shapes = Map.groupBy(feature(topo, topo.objects.countries as GeometryCollection).features, (f) => String(f.id));
  const out: Record<string, Ring[]> = {};
  for (const id of COUNTRY_IDS) {
    const { iso3 } = COUNTRY_FACTS[id];
    const parts = shapes.get(countries.alpha3ToNumeric(iso3) ?? '');
    if (!parts) throw new Error(`buildGlobe: ${iso3} (${id}) not found in world-atlas countries-50m`);
    out[iso3] = withoutCrimea(parts.flatMap((f) => polygons(f.geometry as Polygon | MultiPolygon)))
      .map((poly) => simplify(poly[0], 50))
      .filter((r) => {
        const lats = r.map((p) => p[1]);
        return r.length >= 4 && Math.max(...lats) - Math.min(...lats) >= 0.15;
      });
  }
  return out;
}

/** No name: disputed ground, dependencies, and Antarctica. */
const UNNAMED: ReadonlySet<string> = new Set(['732', '238', '158', '260', '630', '540', '010']);
const FULL_NAMES: Readonly<Record<string, string>> = {
  '840': 'United States',
  '180': 'DR Congo',
  '140': 'Central African Republic',
  '214': 'Dominican Republic',
  '226': 'Equatorial Guinea',
  '090': 'Solomon Islands',
  '748': 'Eswatini',
  '070': 'Bosnia and Herzegovina',
  '807': 'North Macedonia',
  '728': 'South Sudan',
  '792': 'Türkiye',
};

type GlobeName = [name: string, lon: number, lat: number, across: number];

/** The point of a ring farthest from its edge, and how far that is, in degrees of latitude. */
function middleOf(drawn: readonly Position[]): { lon: number; lat: number; reach: number; area: number } {
  // Longitudes run on past 180 degrees instead of jumping back.
  const ring = drawn.map(([lon, lat]) => [lon - 360 * Math.round((lon - drawn[0][0]) / 360), lat]);
  const lats = ring.map((p) => p[1]);
  const lons = ring.map((p) => p[0]);
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  const squeeze = Math.cos((((south + north) / 2) * Math.PI) / 180);
  let best = { lon: (west + east) / 2, lat: (south + north) / 2, reach: 0 };
  let inside = 0;
  const steps = 48;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const lon = west + ((i + 0.5) / steps) * (east - west);
      const lat = south + ((j + 0.5) / steps) * (north - south);
      let within = false;
      let near = Infinity;
      for (let a = 0, b = ring.length - 1; a < ring.length; b = a++) {
        const [ax, ay, bx, by] = [(ring[a][0] - lon) * squeeze, ring[a][1] - lat, (ring[b][0] - lon) * squeeze, ring[b][1] - lat];
        if (ay > 0 !== by > 0 && ((bx - ax) * -ay) / (by - ay) + ax > 0) within = !within;
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
        near = Math.min(near, Math.hypot(ax + dx * t, ay + dy * t));
      }
      if (!within) continue;
      inside++;
      if (near > best.reach) best = { lon, lat, reach: near };
    }
  }
  return { ...best, lon: best.lon - 360 * Math.round(best.lon / 360), area: (inside / steps ** 2) * (east - west) * squeeze * (north - south) };
}

export function buildNames(): GlobeName[] {
  const topo = loadTopo('countries-110m.json');
  const out: GlobeName[] = [];
  for (const f of feature(topo, topo.objects.countries as GeometryCollection).features) {
    const id = String(f.id);
    if (f.id === undefined || UNNAMED.has(id)) continue;
    const land = polygons(f.geometry as Polygon | MultiPolygon).map((poly) => middleOf(poly[0]));
    const main = land.reduce((a, b) => (b.area > a.area ? b : a));
    const round = (v: number) => Math.round(v * 10) / 10;
    out.push([FULL_NAMES[id] ?? String((f.properties as { name: string }).name), round(main.lon), round(main.lat), round(Math.sqrt(main.area))]);
  }
  return out.sort((a, b) => b[3] - a[3] || (a[0] < b[0] ? -1 : 1));
}

function main() {
  const names = JSON.stringify(buildNames());
  const json = JSON.stringify(buildGlobe());
  const nations = JSON.stringify(buildNations());
  if (process.argv.includes('--check')) {
    const onDisk = readFileSync(OUT, 'utf8').trim();
    if (onDisk !== json) {
      console.error('public/geo/globe.json is stale: run npm run globe:build');
      process.exit(1);
    }
    if (readFileSync(NATIONS_OUT, 'utf8').trim() !== nations) {
      console.error('public/geo/nations.json is stale: run npm run globe:build');
      process.exit(1);
    }
    if (readFileSync(NAMES_OUT, 'utf8').trim() !== names) {
      console.error('public/geo/names.json is stale: run npm run globe:build');
      process.exit(1);
    }
    console.log('globe.json, nations.json and names.json up to date');
    return;
  }
  writeFileSync(OUT, json + '\n');
  writeFileSync(NATIONS_OUT, nations + '\n');
  writeFileSync(NAMES_OUT, names + '\n');
  console.log(`wrote ${path.relative(process.cwd(), NATIONS_OUT)}: ${nations.length} bytes`);
  const g = JSON.parse(json) as GlobeJson;
  console.log(
    `wrote ${path.relative(process.cwd(), OUT)}: ${g.land.length} land rings, ${g.lakes.length} lakes, ${g.borders.length} borders, countries ${Object.keys(g.countries).join(' ')}`,
  );
}

if (process.argv[1] && /buildGlobe\.ts$/.test(process.argv[1])) main();
