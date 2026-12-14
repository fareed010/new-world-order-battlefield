/**
 * Build public/geo/globe.json, the homepage globe's geometry (src/app/home/Globe.tsx).
 *
 *   npm run globe:build            write public/geo/globe.json
 *   npm run globe:build -- --check exit 1 if the file on disk differs from a fresh build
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
 * Fully deterministic: same inputs, byte-identical output.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { MultiLineString, MultiPolygon, Polygon, Position } from 'geojson';
import countries from 'i18n-iso-countries';
import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { COUNTRIES } from '../src/config/countries';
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

/** Land rings shorter than this (after rounding) are dropped. */
const MIN_LAND_RING = 6;

const r1 = (v: number) => Math.round(v * 10) / 10;

/** Round to 0.1 degree and drop consecutive duplicates. */
function simplify(pts: readonly Position[]): Ring {
  const out: Ring = [];
  for (const p of pts) {
    const q: [number, number] = [r1(p[0]), r1(p[1])];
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
  const borders = border.coordinates.map(simplify).filter((l) => l.length >= 2);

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

function main() {
  const json = JSON.stringify(buildGlobe());
  if (process.argv.includes('--check')) {
    const onDisk = readFileSync(OUT, 'utf8').trim();
    if (onDisk !== json) {
      console.error('public/geo/globe.json is stale: run npm run globe:build');
      process.exit(1);
    }
    console.log('globe.json up to date');
    return;
  }
  writeFileSync(OUT, json + '\n');
  const g = JSON.parse(json) as GlobeJson;
  console.log(
    `wrote ${path.relative(process.cwd(), OUT)}: ${g.land.length} land rings, ${g.lakes.length} lakes, ${g.borders.length} borders, countries ${Object.keys(g.countries).join(' ')}`,
  );
}

if (process.argv[1] && /buildGlobe\.ts$/.test(process.argv[1])) main();
