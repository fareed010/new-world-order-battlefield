/**
 * Build public/geo/globe.json, the homepage globe's geometry (src/app/home/Globe.tsx), and
 * public/geo/nations.json, the nations' borders in finer detail for the 3D Earth (game3d/globe).
 *
 *   npm run globe:build            write both files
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
  const borders = border.coordinates.map((l) => simplify(l)).filter((l) => l.length >= 2);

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
    outlines[facts.iso3] = polygons(geom)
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
    out[iso3] = parts
      .flatMap((f) => polygons(f.geometry as Polygon | MultiPolygon))
      .map((poly) => simplify(poly[0], 50))
      .filter((r) => {
        const lats = r.map((p) => p[1]);
        return r.length >= 4 && Math.max(...lats) - Math.min(...lats) >= 0.15;
      });
  }
  return out;
}

function main() {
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
    console.log('globe.json and nations.json up to date');
    return;
  }
  writeFileSync(OUT, json + '\n');
  writeFileSync(NATIONS_OUT, nations + '\n');
  console.log(`wrote ${path.relative(process.cwd(), NATIONS_OUT)}: ${nations.length} bytes`);
  const g = JSON.parse(json) as GlobeJson;
  console.log(
    `wrote ${path.relative(process.cwd(), OUT)}: ${g.land.length} land rings, ${g.lakes.length} lakes, ${g.borders.length} borders, countries ${Object.keys(g.countries).join(' ')}`,
  );
}

if (process.argv[1] && /buildGlobe\.ts$/.test(process.argv[1])) main();
