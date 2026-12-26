/**
 * Bake real Earth data for every country map and for the globe.
 *
 *   npx tsx scripts/buildMapGeo.ts                       bake everything
 *   npx tsx scripts/buildMapGeo.ts --only=irn,gbr        bake some maps ('earth' = the globe textures)
 *   npx tsx scripts/buildMapGeo.ts --around              bake only the surroundings (after the globe)
 *   npx tsx scripts/buildMapGeo.ts --cache=<dir>         where downloads are kept (default: system temp)
 *   npx tsx scripts/buildMapGeo.ts --georef              print the GEOREF table for src/config/maps/georef.ts
 *   npx tsx scripts/buildMapGeo.ts --check               verify projection and baked files; no network
 *
 * Per map, public/geo/maps/<id>/ (all three cover the map grid exactly, row 0 = north):
 *   height.png   512 x 512, metres = R * 256 + G + B / 256 - 32768, sea floor included
 *   albedo.webp  2048 x 2048 sRGB: graded satellite land, depth-tinted sea. Blue Marble gives the colour,
 *                Sentinel-2 the detail on the smaller countries. Neighbouring countries keep their real
 *                imagery even though their tiles are water in the game.
 *   around.webp  1536 x 1536, the country round the map: three maps wide and high with this one in the middle,
 *                cut from the globe's day.webp
 *   around.png   384 x 384, its elevation, encoded as height.png; below 0 exactly where the globe has sea
 *   meta.json    id, size, corner coordinates (nw, ne, se, sw as [lon, lat]), height range, attribution
 * Globe, public/geo/earth/ (equirectangular, left edge = 180 W, row 0 = north):
 *   day.webp 8192 x 4096, day-4k.webp, night.webp, clouds.webp (white = cloud), ocean.webp (white = water),
 *   normal.webp (tangent space: +X east, +Y north) at 4096 x 2048; each again as <name>-1k.webp, 1024 x 512
 *
 * Sources and licences: docs/loops/credits.md. The maps are Mercator, like the source tiles, so
 * resampling is an axis-aligned scale and shift.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { geoArea, geoCentroid, geoContains, geoMercator } from 'd3-geo';
import type { Feature, FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
import sharp, { type Sharp } from 'sharp';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import { EARTH_MAP_IDS, THEATRE_MAP_IDS, WORLD_MAP_ID, getMapDefinition, type EarthMapId } from '../src/config/maps';
import { GEOREF, lonLatToTile, magnify, metresPerTile, tileToLonLat, unmagnify } from '../src/config/maps/georef';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAPS_DIR = path.join(ROOT, 'public/geo/maps');
const EARTH_DIR = path.join(ROOT, 'public/geo/earth');
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const CACHE = flag('cache') ?? path.join(os.tmpdir(), 'multiplayer-geo-cache');

const HEIGHT_PX = 512;
/** Small copy, source, webp quality. */
const SMALL_EARTH = [
  ['day', 'day-4k.webp', 62],
  ['night', 'night.webp', 55],
  ['clouds', 'clouds.webp', 45],
  ['normal', 'normal.webp', 60],
  ['ocean', 'ocean.webp', 50],
] as const;
const ALBEDO_PX = 2048;
/** The surroundings reach this many map sizes across, and hold this many pixels. */
const AROUND_SPAN = 3;
const AROUND_PX = 1536;
const AROUND_HEIGHT_PX = 384;
const MAX_AROUND_BYTES = 260_000;
const MAX_ALBEDO_BYTES = 900_000;
const MAX_EARTH_BYTES = 6_000_000;
const MIN_AGREEMENT = 0.97;
const MAX_REQUESTS = 8;
/**
 * Up to zoom 6 the elevation tiles are only ETOPO1 and GMTED2010, both public domain. From zoom 7 other
 * licences join in, and the Caspian sea floor is missing in blocks.
 */
const MAX_ELEVATION_ZOOM = 6;
/** Web Mercator tiles stop at this latitude. */
const MERCATOR_MAX_LAT = 85.0511;

const attribution = (sentinelYear: number | null) => [
  ...(sentinelYear === null ? [] : [`Imagery: Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${sentinelYear}), CC BY 4.0, colour graded`]),
  'Land colour and sea: NASA Blue Marble Next Generation (public domain)',
  'Elevation: Terrain Tiles by Mapzen on AWS; GMTED2010 courtesy of the U.S. Geological Survey, ETOPO1 by U.S. National Oceanic and Atmospheric Administration',
  'Coastlines: Natural Earth',
];

type CountryShape = Feature<Polygon | MultiPolygon>;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------
// Projection: the same fit scripts/generateCountryMap.ts made
// ---------------------------------------------------------------------------

const polygons = (f: CountryShape) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
const areaOf = (coordinates: Position[][]) => geoArea({ type: 'Polygon', coordinates });

function loadShapes(file: string, object: string): CountryShape[] {
  const topology = JSON.parse(readFileSync(require.resolve(`world-atlas/${file}`), 'utf8')) as Topology<Record<string, GeometryCollection>>;
  return (feature(topology, topology.objects[object]) as FeatureCollection<Polygon | MultiPolygon>).features;
}

function largest(f: CountryShape): CountryShape {
  const best = polygons(f).reduce((a, b) => (areaOf(b) > areaOf(a) ? b : a));
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: best } };
}

/** The country shape and d3 projection a map's `source` describes. */
function sourceProjection(id: EarthMapId) {
  const map = getMapDefinition(id);
  // Maps of more than one country have no border to fit; their coastlines have to agree instead.
  if (id === WORLD_MAP_ID || (THEATRE_MAP_IDS as readonly string[]).includes(id)) return { country: null, georef: GEOREF[id] };
  const file = map.source.dataset.replace(/^world-atlas /, '') + '.json';
  const raw = loadShapes(file, 'countries').find((f) => String(f.id) === map.source.isoNumeric);
  if (!raw) throw new Error(`${id}: country ${map.source.isoNumeric} is not in ${file}`);
  let country = raw;
  if (map.source.mainlandOnly) country = largest(raw);
  else if (raw.geometry.type === 'MultiPolygon') {
    const total = polygons(raw).reduce((n, p) => n + areaOf(p), 0);
    country = { ...raw, geometry: { type: 'MultiPolygon', coordinates: polygons(raw).filter((p) => areaOf(p) >= total * 0.0005) } };
  }
  const margin = Number(/(\d+)-tile margin/.exec(map.source.projection)?.[1]);
  const fitShape = map.source.projection.includes('largest landmass') ? largest(country) : country;
  const lon0 = geoCentroid(fitShape)[0];
  const stated = Number(/rotated to (-?[\d.]+)/.exec(map.source.projection)?.[1]);
  if (!(Math.abs(stated - lon0) < 0.006)) throw new Error(`${id}: centroid ${lon0} does not match the stated ${stated}`);
  const projection = geoMercator()
    .rotate([-lon0, 0])
    .fitExtent([[margin, margin], [map.width - margin, map.height - margin]], fitShape);
  const [originX, originY] = projection.translate();
  return { country, georef: { lon0, scale: projection.scale(), originX, originY } };
}

/** Share of tiles whose land / water state matches the border drawn through georef.ts, shifted by (dx, dy). */
function agreement(id: EarthMapId, inside: Uint8Array, dx = 0, dy = 0): number {
  const { rows, width, height } = getMapDefinition(id);
  let same = 0;
  let n = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = x + dx;
      const sy = y + dy;
      if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
      n++;
      if ((rows[y][x] !== 'W') === (inside[sy * width + sx] === 1)) same++;
    }
  }
  return same / n;
}

// ---------------------------------------------------------------------------
// Downloads
// ---------------------------------------------------------------------------

let active = 0;
const waiting: Array<() => void> = [];
let fetched = 0;

async function download(url: string, file: string): Promise<Buffer> {
  const full = path.join(CACHE, file);
  if (existsSync(full)) return readFileSync(full);
  if (active >= MAX_REQUESTS) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(90_000), headers: { 'user-agent': 'map-texture-baker/1.0' } });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = Buffer.from(await res.arrayBuffer());
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(`${full}.part`, body);
        renameSync(`${full}.part`, full);
        fetched++;
        return body;
      } catch (err) {
        if (attempt === 4) throw new Error(`${url}: ${(err as Error).message}`);
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
      }
    }
  } finally {
    active--;
    waiting.shift()?.();
  }
}

interface TileSource {
  name: string;
  url: (z: number, x: number, y: number) => string;
  ext: string;
}
const imagerySource = (name: string, layer: string): TileSource => ({
  name,
  url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/${layer}/default/g/${z}/${y}/${x}.jpg`,
  ext: 'jpg',
});
/** Both editions are CC BY 4.0 (later ones are not). 2017 has no cloud streaks but only covers Europe. */
const IMAGERY_2016 = imagerySource('s2cloudless-2016', 's2cloudless_3857');
const IMAGERY_2017 = imagerySource('s2cloudless-2017', 's2cloudless-2017_3857');
const kmPerAlbedoPixel = (id: EarthMapId) => {
  const { width, height } = getMapDefinition(id);
  return (metresPerTile(id, height / 2) * width) / ALBEDO_PX / 1000;
};
/** Blue Marble has 1.85 km pixels; only maps finer than that gain from Sentinel-2. */
const usesSentinel = (id: EarthMapId) => kmPerAlbedoPixel(id) < 1.3;
const imageryYear = (id: EarthMapId) => (id === 'gbr' || id === 'deu' ? 2017 : 2016);
const ELEVATION: TileSource = {
  name: 'terrarium',
  url: (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`,
  ext: 'png',
};

/** A window of the Web Mercator world at one zoom, in world pixels. */
interface Mosaic {
  x0: number;
  y0: number;
  w: number;
  h: number;
  rgb: Uint8Array;
}

async function mosaic(src: TileSource, z: number, west: number, north: number, east: number, south: number): Promise<Mosaic> {
  const n = 2 ** z;
  const tx0 = Math.floor(west / 256) - 1;
  const tx1 = Math.floor(east / 256) + 1;
  const ty0 = Math.max(0, Math.floor(north / 256) - 1);
  const ty1 = Math.min(n - 1, Math.floor(south / 256) + 1);
  const w = (tx1 - tx0 + 1) * 256;
  const h = (ty1 - ty0 + 1) * 256;
  const rgb = new Uint8Array(w * h * 3);
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const wx = ((tx % n) + n) % n;
      jobs.push(
        download(src.url(z, wx, ty), `${src.name}/${z}/${wx}/${ty}.${src.ext}`).then(async (body) => {
          const { data, info } = await sharp(body).removeAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true });
          if (info.width !== 256 || info.height !== 256 || info.channels !== 3) throw new Error(`${src.name} ${z}/${wx}/${ty}: unexpected tile`);
          for (let y = 0; y < 256; y++) {
            rgb.set(data.subarray(y * 768, y * 768 + 768), (((ty - ty0) * 256 + y) * w + (tx - tx0) * 256) * 3);
          }
        }),
      );
    }
  }
  await Promise.all(jobs);
  return { x0: tx0 * 256, y0: ty0 * 256, w, h, rgb };
}

const metresAt = (rgb: Uint8Array, i: number) => rgb[i] * 256 + rgb[i + 1] + rgb[i + 2] / 256 - 32768;

/** Bilinear read at world pixel coordinates (pixel centres at .5) into `out`. */
function sampleRgb(m: Mosaic, wx: number, wy: number, out: Float64Array): void {
  const fx = Math.min(Math.max(wx - m.x0 - 0.5, 0), m.w - 1.001);
  const fy = Math.min(Math.max(wy - m.y0 - 0.5, 0), m.h - 1.001);
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const u = fx - x;
  const v = fy - y;
  const i = (y * m.w + x) * 3;
  const j = i + m.w * 3;
  for (let c = 0; c < 3; c++) {
    out[c] = mix(mix(m.rgb[i + c], m.rgb[i + 3 + c], u), mix(m.rgb[j + c], m.rgb[j + 3 + c], u), v);
  }
}
function sampleMetres(m: Mosaic, wx: number, wy: number): number {
  const fx = Math.min(Math.max(wx - m.x0 - 0.5, 0), m.w - 1.001);
  const fy = Math.min(Math.max(wy - m.y0 - 0.5, 0), m.h - 1.001);
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const i = (y * m.w + x) * 3;
  const j = i + m.w * 3;
  return mix(mix(metresAt(m.rgb, i), metresAt(m.rgb, i + 3), fx - x), mix(metresAt(m.rgb, j), metresAt(m.rgb, j + 3), fx - x), fy - y);
}

// ---------------------------------------------------------------------------
// Maps
// ---------------------------------------------------------------------------

/** Map tile coordinates -> Web Mercator world pixels at zoom z: world = origin + tile * step. */
function worldWindow(id: EarthMapId, z: number) {
  const g = GEOREF[id];
  const world = 256 * 2 ** z;
  const step = world / (2 * Math.PI * g.scale);
  return { step, x0: (g.lon0 / 360 + 0.5) * world - g.originX * step, y0: world / 2 - g.originY * step };
}

/** Smallest zoom with at least one source pixel per output pixel. */
function zoomFor(id: EarthMapId, px: number): number {
  const perTile = px / getMapDefinition(id).width;
  let z = 0;
  while (worldWindow(id, z).step < perTile) z++;
  return z;
}

function mosaicFor(id: EarthMapId, src: TileSource, z: number): Promise<Mosaic> {
  const { width, height } = getMapDefinition(id);
  const { step, x0, y0 } = worldWindow(id, z);
  return mosaic(src, z, x0, y0, x0 + width * step, y0 + height * step);
}

/** Antialiased land coverage (0..255) from rings already in pixel space. */
async function rasterise(paths: string[], w: number, h: number): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#000"/><path fill="#fff" fill-rule="evenodd" d="${paths.join('')}"/></svg>`;
  return sharp(Buffer.from(svg), { unlimited: true }).extractChannel(0).raw().toBuffer();
}

/**
 * Natural Earth land rings with longitudes that run on instead of jumping at 180 degrees. A ring that
 * goes all the way round (Antarctica) is closed over its pole.
 */
function landRings(): [number, number][][] {
  return loadShapes('land-10m.json', 'land').flatMap((f) =>
    polygons(f).flatMap((rings) =>
      rings.map((ring) => {
        const pts: [number, number][] = [];
        let prev = ring[0][0];
        let lon = prev;
        for (const [raw, lat] of ring) {
          lon += ((((raw - prev + 180) % 360) + 360) % 360) - 180;
          prev = raw;
          pts.push([lon, lat]);
        }
        if (Math.abs(lon - pts[0][0]) > 180) {
          const pole = ring[0][1] < 0 ? -90 : 90;
          pts.push([lon, pole], [pts[0][0], pole]);
        }
        return pts;
      }),
    ),
  );
}

/** SVG paths for the land in a w x h image, repeated every `turn` pixels of longitude. */
function landPaths(project: (lon: number, lat: number) => [number, number], turn: number, w: number, h: number): string[] {
  const out: string[] = [];
  for (const ring of landRings()) {
    const pts = ring.map(([lon, lat]) => project(lon, lat));
    let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of pts) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    if (maxY < 0 || minY > h) continue;
    for (let copy = -2; copy <= 2; copy++) {
      const s = copy * turn;
      if (maxX + s < 0 || minX + s > w) continue;
      out.push(`M${pts.map(([x, y]) => `${(x + s).toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`);
    }
  }
  return out;
}

/** Land coverage of a map at px x px. */
function mapLand(id: EarthMapId, px: number): Promise<Uint8Array> {
  const g = GEOREF[id];
  const { width, height } = getMapDefinition(id);
  const project = (lon: number, lat: number): [number, number] => {
    const phi = (Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, lat)) * Math.PI) / 180;
    // A lens applies to the turn of the Earth that is on the map, wherever this ring began to count.
    const turn = 360 * Math.round((lon - g.lon0) / 360);
    const [x, y] = magnify(id, g.originX + (g.scale * (lon - turn - g.lon0) * Math.PI) / 180, g.originY - g.scale * Math.log(Math.tan(Math.PI / 4 + phi / 2)));
    return [((x + (g.scale * turn * Math.PI) / 180) * px) / width, (y * px) / height];
  };
  return rasterise(landPaths(project, (2 * Math.PI * g.scale * px) / width, px, px), px, px);
}

/** Separable box blur, three passes (close to a Gaussian), edges clamped. */
function blurFloat(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
  const k = 1 / (2 * r + 1);
  let a = Float32Array.from(src);
  let b = new Float32Array(src.length);
  const line = (n: number, start: number, stride: number) => {
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += a[start + Math.min(n - 1, Math.max(0, i)) * stride];
    for (let i = 0; i < n; i++) {
      b[start + i * stride] = sum * k;
      sum += a[start + Math.min(n - 1, i + r + 1) * stride] - a[start + Math.max(0, i - r) * stride];
    }
  };
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) line(w, y * w, 1);
    [a, b] = [b, a];
    for (let x = 0; x < w; x++) line(h, x, w);
    [a, b] = [b, a];
  }
  return a;
}

/** Local mean colour of the pixels `weight` selects; pixels far from any selected one fade to 0 coverage. */
function maskedMean(rgb: Float32Array, weight: Float32Array, n: number, sigma: number): { rgb: Float32Array; cover: Float32Array } {
  const cover = blurFloat(weight, n, n, sigma);
  const out = new Float32Array(rgb.length);
  const plane = new Float32Array(n * n);
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < plane.length; i++) plane[i] = rgb[i * 3 + c] * weight[i];
    const mean = blurFloat(plane, n, n, sigma);
    for (let i = 0; i < plane.length; i++) out[i * 3 + c] = mean[i] / Math.max(cover[i], 1e-4);
  }
  return { rgb: out, cover };
}

/** Blue Marble at full size (21600 x 10800 RGB), decoded once per run. */
let blueMarbleRaw: Promise<Buffer> | null = null;
const BM_W = 21600;
const BM_H = 10800;
const blueMarble = () =>
  (blueMarbleRaw ??= download(BLUE_MARBLE, 'nasa/world.topo.bathy.200407.3x21600x10800.jpg').then((body) =>
    sharp(body, { limitInputPixels: false }).removeAlpha().raw().toBuffer(),
  ));

function sampleBlueMarble(raw: Buffer, lon: number, lat: number, out: Float32Array, at: number): void {
  const fx = ((lon + 180) / 360) * BM_W - 0.5 + BM_W;
  const fy = Math.min(Math.max(((90 - lat) / 180) * BM_H - 0.5, 0), BM_H - 1.001);
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const x0 = (x % BM_W) * 3;
  const x1 = ((x + 1) % BM_W) * 3;
  const i = y * BM_W * 3;
  const j = i + BM_W * 3;
  for (let c = 0; c < 3; c++) {
    out[at + c] = mix(mix(raw[i + x0 + c], raw[i + x1 + c], fx - x), mix(raw[j + x0 + c], raw[j + x1 + c], fx - x), fy - y);
  }
}

/** How much a Blue Marble colour is its flat sea blue, and how much it is the near-black of a lake. */
const isSea = (r: number, g: number, b: number) => smooth(6, 22, b - Math.max(r, g)) * (1 - smooth(120, 170, g));
const isLake = (r: number, g: number, b: number) => 1 - smooth(8, 16, Math.max(r, g, b));
const LAKE = [22, 54, 78];

/** Daylight exposure for Blue Marble colours: opens the dark forests, keeps deserts and ice below white. */
function gradeLand(r: number, g: number, b: number, out: Float64Array): void {
  const l = Math.max(0.3 * r + 0.59 * g + 0.11 * b, 1) / 255;
  const target = 0.95 * Math.pow(Math.min(l, 1), 0.7);
  const k = target / l;
  const m = 255 * target;
  // Dense greens are oversaturated once lifted; bare ground is not.
  const sat = mix(0.92, 0.76, smooth(0, 0.35, (g - Math.max(r, b)) / Math.max(g, 1)));
  out[0] = m + (r * k * 1.02 - m) * sat;
  out[1] = m + (g * k - m) * sat;
  out[2] = m + (b * k * 0.98 - m) * sat;
}

/** Ground colour of islands too small for Blue Marble. */
const ISLAND = [52, 62, 34];
const SHALLOW = [52, 116, 128];
const SHALLOW_TINT = 0.5;

/** Blue Marble's flat blue sea, moved towards a natural ocean blue; keeps its depth tint. */
function gradeSea(r: number, g: number, b: number, out: Float64Array): void {
  out[0] = r * 0.7 + b * 0.06 + 5;
  out[1] = g * 0.76 + b * 0.1 + 14;
  out[2] = b * 0.66 + 27;
}

/** Highest quality that fits `maxBytes`. */
async function webpUnder(img: Sharp, maxBytes: number, startQuality: number): Promise<{ body: Buffer; quality: number }> {
  for (let quality = startQuality; quality >= 30; quality -= 4) {
    const body = await img.clone().webp({ quality, effort: 5, smartSubsample: true }).toBuffer();
    if (body.length <= maxBytes) return { body, quality };
  }
  throw new Error(`cannot fit an image into ${maxBytes} bytes`);
}

async function bakeMap(id: EarthMapId): Promise<void> {
  const { width, height } = getMapDefinition(id);
  const dir = path.join(MAPS_DIR, id);
  mkdirSync(dir, { recursive: true });

  // Elevation, averaged over each output pixel.
  const ez = Math.min(zoomFor(id, HEIGHT_PX * 2), MAX_ELEVATION_ZOOM);
  const elevation = await mosaicFor(id, ELEVATION, ez);
  const ew = worldWindow(id, ez);
  const png = new Uint8Array(HEIGHT_PX * HEIGHT_PX * 3);
  const metres = new Float32Array(HEIGHT_PX * HEIGHT_PX);
  let minM = Infinity;
  let maxM = -Infinity;
  const SUB = 4;
  for (let y = 0; y < HEIGHT_PX; y++) {
    for (let x = 0; x < HEIGHT_PX; x++) {
      let sum = 0;
      for (let s = 0; s < SUB * SUB; s++) {
        const [tx, ty] = unmagnify(id, ((x + ((s % SUB) + 0.5) / SUB) / HEIGHT_PX) * width, ((y + (Math.floor(s / SUB) + 0.5) / SUB) / HEIGHT_PX) * height);
        sum += sampleMetres(elevation, ew.x0 + tx * ew.step, ew.y0 + ty * ew.step);
      }
      const m = Math.round((sum / (SUB * SUB)) * 2) / 2; // half metres keep the PNG small
      const i = y * HEIGHT_PX + x;
      metres[i] = m;
      minM = Math.min(minM, m);
      maxM = Math.max(maxM, m);
      const v = m + 32768;
      png[i * 3] = Math.floor(v / 256);
      png[i * 3 + 1] = Math.floor(v) % 256;
      png[i * 3 + 2] = (v % 1) * 256;
    }
  }
  await sharp(png, { raw: { width: HEIGHT_PX, height: HEIGHT_PX, channels: 3 } }).png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(path.join(dir, 'height.png'));

  // Albedo. Blue Marble gives the colour at the scale of a few tens of kilometres, so every map matches the
  // globe. Where the map is finer than Blue Marble, Sentinel-2 adds the detail; on the large countries it
  // would add nothing but the streaks and clouds left between satellite passes.
  const N = ALBEDO_PX;
  const detailed = usesSentinel(id);
  const kmPerPixel = kmPerAlbedoPixel(id);
  const iz = zoomFor(id, N);
  const [imagery, marble, land] = await Promise.all([
    detailed ? mosaicFor(id, imageryYear(id) === 2017 ? IMAGERY_2017 : IMAGERY_2016, iz) : null,
    blueMarble(),
    mapLand(id, N),
  ]);
  const iw = worldWindow(id, iz);
  const inland = blurFloat(Float32Array.from(land, (v) => v / 255), N, N, 4);
  const bm = new Float32Array(N * N * 3);
  const bmLand = new Float32Array(N * N);
  const bmSea = new Float32Array(N * N);
  const sat = new Float32Array(detailed ? N * N * 3 : 0);
  const satLand = new Float32Array(detailed ? N * N : 0);
  const cloud = new Float32Array(detailed ? N * N : 0);
  const water = new Float32Array(N * N);
  const q = new Float64Array(3);
  const one = new Float32Array(3);
  const lum = (a: ArrayLike<number>, i: number) => 0.3 * a[i] + 0.59 * a[i + 1] + 0.11 * a[i + 2];
  const bmSub = Math.max(1, Math.round(kmPerPixel / 1.85) + 1);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const j = i * 3;
      for (let s = 0; s < bmSub * bmSub; s++) {
        const [lon, lat] = tileToLonLat(id, ((x + ((s % bmSub) + 0.5) / bmSub) / N) * width, ((y + (Math.floor(s / bmSub) + 0.5) / bmSub) / N) * height);
        sampleBlueMarble(marble, lon, lat, one, 0);
        for (let c = 0; c < 3; c++) bm[j + c] += one[c] / (bmSub * bmSub);
      }
      const blue = isSea(bm[j], bm[j + 1], bm[j + 2]);
      const lake = isLake(bm[j], bm[j + 1], bm[j + 2]);
      bmLand[i] = (land[i] / 255) * (1 - blue) * (1 - lake);
      bmSea[i] = blue;
      water[i] = Math.max(blue, lake);
      if (!imagery) continue;
      for (let s = 0; s < 4; s++) {
        const tx = ((x + (s % 2) / 2 + 0.25) / N) * width;
        const ty = ((y + (s >> 1) / 2 + 0.25) / N) * height;
        sampleRgb(imagery, iw.x0 + tx * iw.step, iw.y0 + ty * iw.step, q);
        for (let c = 0; c < 3; c++) sat[j + c] += q[c] / 4;
      }
      // Open water is dark and bluer than it is green; vegetation is greener than it is blue.
      const [r, g, b] = [sat[j], sat[j + 1], sat[j + 2]];
      water[i] = smooth(1, 9, b - g) * smooth(2, 14, b - r) * (1 - smooth(60, 100, lum(sat, j)));
      // Clouds left in the mosaic are far brighter than Blue Marble says the ground is.
      const ground = 1.6 * lum(bm, j) + 25;
      cloud[i] = bmLand[i] * smooth(ground, ground + 25, lum(sat, j));
    }
  }
  // The sea floor data is coarse, so its tint varies slowly.
  const depthRaw = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [tx, ty] = unmagnify(id, ((x + 0.5) / N) * width, ((y + 0.5) / N) * height);
      const m = sampleMetres(elevation, ew.x0 + tx * ew.step, ew.y0 + ty * ew.step);
      depthRaw[y * N + x] = Math.min(400, Math.max(0, -m));
    }
  }
  const seaDepth = blurFloat(depthRaw, N, N, 7);
  const wide = Math.max(3, 14 / kmPerPixel);
  const bmMean = maskedMean(bm, bmLand, N, wide);
  const cloudy = detailed ? blurFloat(cloud, N, N, 3) : cloud;
  for (let i = 0; i < satLand.length; i++) satLand[i] = bmLand[i] * (1 - water[i]) * (1 - smooth(0.05, 0.3, cloudy[i]));
  const satMean = detailed ? maskedMean(sat, satLand, N, wide) : null;
  const seaMean = maskedMean(bm, bmSea, N, Math.max(3, 10 / kmPerPixel));
  const seaFar = maskedMean(bm, bmSea, N, 60);
  const rgb = new Uint8Array(N * N * 3);
  const p = new Float64Array(3);
  for (let i = 0; i < N * N; i++) {
    const j = i * 3;
    const base = bmMean.cover[i] > 0.02 ? bmMean.rgb : null;
    const ownGround = base ? mix(1, 0, bmSea[i]) : 0;
    // Coastal pixels Blue Marble calls sea take the mean ground colour; islands it lacks get a plain one.
    const px = [0, 1, 2].map((c) => mix(base ? base[j + c] : ISLAND[c], bm[j + c], ownGround));
    if (satMean) {
      const clear = (1 - smooth(0.05, 0.3, cloudy[i])) * smooth(0.02, 0.15, satMean.cover[i]) * (base ? 1 : 0);
      const mean = lum(satMean.rgb, j);
      const gain = Math.min(1.7, Math.max(0.55, lum(bmMean.rgb, j) / Math.max(mean, 1)));
      for (let c = 0; c < 3; c++) px[c] = Math.max(0, mix(px[c], bmMean.rgb[j + c] + (sat[j + c] - satMean.rgb[j + c]) * gain, clear));
    }
    gradeLand(px[0], px[1], px[2], p);
    const near = smooth(0.02, 0.2, seaMean.cover[i]);
    gradeSea(...([0, 1, 2].map((c) => mix(seaFar.rgb[j + c], seaMean.rgb[j + c], near)) as [number, number, number]), q);
    if (seaFar.cover[i] < 0.002) [q[0], q[1], q[2]] = LAKE; // lakes far from any sea
    else {
      const shallow = SHALLOW_TINT * (1 - smooth(0, 50, seaDepth[i]));
      for (let c = 0; c < 3; c++) q[c] = mix(q[c], SHALLOW[c], shallow);
    }
    // Off the coast the coastline decides, inland the colour does, and between them both have a say.
    const coast = 1 - land[i] / 255;
    const wet = Math.max(1 - smooth(0.02, 0.25, inland[i]), water[i] * smooth(0.5, 0.9, inland[i]), coast * (1 - smooth(0.25, 0.6, inland[i])));
    for (let c = 0; c < 3; c++) rgb[j + c] = Math.min(255, Math.max(0, mix(p[c], q[c], wet)));
  }
  const img = sharp(rgb, { raw: { width: N, height: N, channels: 3 } });
  const { body, quality } = await webpUnder(img, MAX_ALBEDO_BYTES, 86);
  writeFileSync(path.join(dir, 'albedo.webp'), body);

  const corner = (x: number, y: number) => tileToLonLat(id, x, y).map((v) => Math.round(v * 1e6) / 1e6);
  const meta = {
    id,
    width,
    height,
    corners: { nw: corner(0, 0), ne: corner(width, 0), se: corner(width, height), sw: corner(0, height) },
    minM,
    maxM,
    attribution: attribution(detailed ? imageryYear(id) : null),
  };
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  console.log(`${id}: ${kmPerPixel.toFixed(2)} km per pixel, ${detailed ? `Sentinel-2 ${imageryYear(id)} z${iz}` : 'Blue Marble only'}, elevation z${ez}, ${minM}..${maxM} m, albedo ${(body.length / 1024).toFixed(0)} kB q${quality}`);
}

interface EarthPicture {
  day: Buffer;
  ocean: Buffer;
  dayW: number;
  dayH: number;
  oceanW: number;
  oceanH: number;
}

async function earthPicture(): Promise<EarthPicture> {
  const read = (file: string, channels: 1 | 3) => {
    const img = sharp(path.join(EARTH_DIR, file), { limitInputPixels: false }).removeAlpha();
    return (channels === 1 ? img.extractChannel(0) : img).raw().toBuffer({ resolveWithObject: true });
  };
  const [day, ocean] = await Promise.all([read('day.webp', 3), read('ocean.webp', 1)]);
  return { day: day.data, ocean: ocean.data, dayW: day.info.width, dayH: day.info.height, oceanW: ocean.info.width, oceanH: ocean.info.height };
}

/** Bilinear read of an equirectangular picture that starts at 180 W. */
function sampleEarth(data: Buffer, w: number, h: number, channels: number, lon: number, lat: number, out: number[]): void {
  const fx = ((((lon + 180) / 360) % 1) + 1) % 1 * w - 0.5;
  const fy = Math.min(h - 1.001, Math.max(0, ((90 - lat) / 180) * h - 0.5));
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  const [u, v] = [fx - x, fy - y];
  const at = (a: number, b: number, c: number) => data[(b * w + ((a + w) % w)) * channels + c];
  for (let c = 0; c < channels; c++) out[c] = mix(mix(at(x, y, c), at(x + 1, y, c), u), mix(at(x, y + 1, c), at(x + 1, y + 1, c), u), v);
}

/** What lies beyond the edge of a map, so that the world does not end there. */
async function bakeAround(id: EarthMapId, earth: EarthPicture): Promise<void> {
  const { width, height } = getMapDefinition(id);
  const dir = path.join(MAPS_DIR, id);
  const margin = (AROUND_SPAN - 1) / 2;
  const lonLat = (px: number, py: number, n: number) => tileToLonLat(id, ((px / n) * AROUND_SPAN - margin) * width, ((py / n) * AROUND_SPAN - margin) * height);
  const N = AROUND_PX;
  const rgb = new Float32Array(N * N * 3);
  const q = [0, 0, 0];
  const wet = [0];
  // The map's own picture is graded a little apart from the globe's: bring land to land and sea to sea.
  const own = await sharp(path.join(dir, 'albedo.webp')).removeAlpha().resize(N / AROUND_SPAN, N / AROUND_SPAN, { fit: 'fill' }).raw().toBuffer();
  const sums = [0, 1].map(() => ({ own: [0, 0, 0], globe: [0, 0, 0], n: 0 }));
  const sea = new Float32Array(N * N);
  const inner = N / AROUND_SPAN;
  const start = inner * margin;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [lon, lat] = lonLat(x + 0.5, y + 0.5, N);
      sampleEarth(earth.day, earth.dayW, earth.dayH, 3, lon, lat, q);
      sampleEarth(earth.ocean, earth.oceanW, earth.oceanH, 1, lon, lat, wet);
      const i = y * N + x;
      sea[i] = wet[0] / 255;
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = q[c];
      const [ix, iy] = [x - start, y - start];
      // Only the outer part of the map tells what its surroundings should look like.
      if (ix < 0 || iy < 0 || ix >= inner || iy >= inner || Math.min(ix, iy, inner - 1 - ix, inner - 1 - iy) > inner * 0.22 || (sea[i] > 0.1 && sea[i] < 0.9)) continue;
      const s = sums[sea[i] > 0.5 ? 1 : 0];
      s.n++;
      for (let c = 0; c < 3; c++) {
        s.own[c] += own[(iy * inner + ix) * 3 + c];
        s.globe[c] += q[c];
      }
    }
  }
  const gain = sums.map((s) => [0, 1, 2].map((c) => (s.n > 500 ? Math.min(1.8, Math.max(0.5, s.own[c] / Math.max(1, s.globe[c]))) : 1)));
  const out = new Uint8Array(N * N * 3);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.min(255, rgb[i * 3 + c] * mix(gain[0][c], gain[1][c], smooth(0.3, 0.7, sea[i])));
  const { body } = await webpUnder(sharp(out, { raw: { width: N, height: N, channels: 3 } }), MAX_AROUND_BYTES, 84);
  writeFileSync(path.join(dir, 'around.webp'), body);

  const M = AROUND_HEIGHT_PX;
  let z = 0;
  while (worldWindow(id, z).step < M / AROUND_SPAN / width) z++;
  z = Math.min(z, MAX_ELEVATION_ZOOM);
  const { step, x0, y0 } = worldWindow(id, z);
  const elevation = await mosaic(ELEVATION, z, x0 - margin * width * step, y0 - margin * height * step, x0 + (1 + margin) * width * step, y0 + (1 + margin) * height * step);
  const png = new Uint8Array(M * M * 3);
  for (let y = 0; y < M; y++) {
    for (let x = 0; x < M; x++) {
      const m = sampleMetres(elevation, x0 + (((x + 0.5) / M) * AROUND_SPAN - margin) * width * step, y0 + (((y + 0.5) / M) * AROUND_SPAN - margin) * height * step);
      const [lon, lat] = lonLat(x + 0.5, y + 0.5, M);
      sampleEarth(earth.ocean, earth.oceanW, earth.oceanH, 1, lon, lat, wet);
      const v = Math.round((wet[0] > 127 ? Math.min(-10, m) : Math.max(3, m)) / 4) * 4 + 32768;
      png.set([Math.floor(v / 256), v % 256, 0], (y * M + x) * 3);
    }
  }
  await sharp(png, { raw: { width: M, height: M, channels: 3 } }).png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(path.join(dir, 'around.png'));
  console.log(`${id}: surroundings ${(body.length / 1024).toFixed(0)} kB, elevation z${z} ${(statSync(path.join(dir, 'around.png')).size / 1024).toFixed(0)} kB`);
}

// ---------------------------------------------------------------------------
// Globe
// ---------------------------------------------------------------------------

const NASA = 'https://assets.science.nasa.gov/content/dam/science/esd/eo';
const BLUE_MARBLE = `${NASA}/images/bmng/bmng-topography-bathymetry/july/world.topo.bathy.200407.3x21600x10800.jpg`;
const BLACK_MARBLE = `${NASA}/images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg`;
const CLOUDS = `${NASA}/content-feature/bluemarble/images/cloud_combined_2048.jpg`;

/** Seeded lattice noise that wraps in x, in 0..1. */
function noise(x: number, y: number, period: number): number {
  const h = (ix: number, iy: number) => {
    let a = Math.imul(((ix % period) + period) % period, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(period, 69069);
    a = Math.imul(a ^ (a >>> 13), 1274126177);
    return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const u = smooth(0, 1, x - ix);
  const v = smooth(0, 1, y - iy);
  return mix(mix(h(ix, iy), h(ix + 1, iy), u), mix(h(ix, iy + 1), h(ix + 1, iy + 1), u), v);
}

async function bakeEarth(): Promise<void> {
  mkdirSync(EARTH_DIR, { recursive: true });
  const W = 4096;
  const H = 2048;
  const written: string[] = [];
  const save = async (name: string, img: Sharp, maxBytes: number, startQuality: number) => {
    const { body, quality } = await webpUnder(img, maxBytes, startQuality);
    writeFileSync(path.join(EARTH_DIR, name), body);
    written.push(`${name} ${(body.length / 1024).toFixed(0)} kB q${quality}`);
  };
  const big = { limitInputPixels: false } as const;

  const marble = await blueMarble();
  const day = await sharp(marble, { ...big, raw: { width: BM_W, height: BM_H, channels: 3 } }).resize(W * 2, H * 2, { fit: 'fill' }).raw().toBuffer();
  const small = await sharp(day, { ...big, raw: { width: W * 2, height: H * 2, channels: 3 } }).resize(W, H).raw().toBuffer();
  const grade = (raw: Buffer) => {
    const out = new Uint8Array(raw.length);
    const land = new Float64Array(3);
    const sea = new Float64Array(3);
    for (let i = 0; i < raw.length; i += 3) {
      gradeLand(raw[i], raw[i + 1], raw[i + 2], land);
      gradeSea(raw[i], raw[i + 1], raw[i + 2], sea);
      const water = isSea(raw[i], raw[i + 1], raw[i + 2]);
      const lake = isLake(raw[i], raw[i + 1], raw[i + 2]) * (1 - water);
      for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, Math.max(0, mix(mix(land[c], sea[c], water), LAKE[c], lake)));
    }
    return out;
  };
  await save('day.webp', sharp(grade(day), { ...big, raw: { width: W * 2, height: H * 2, channels: 3 } }), 2_900_000, 82);
  await save('day-4k.webp', sharp(grade(small), { raw: { width: W, height: H, channels: 3 } }), 700_000, 82);

  // City lights only: the moonlit land and sea of the source would glow in the dark.
  const night = await sharp(await download(BLACK_MARBLE, 'nasa/BlackMarble_2016_3km.jpg'), big).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const lights = new Uint8Array(W * H * 3);
  for (let i = 0; i < W * H * 3; i += 3) {
    const r = night[i];
    const g = night[i + 1];
    const b = night[i + 2];
    const warm = smooth(16, 70, 0.6 * r + 0.4 * g) * smooth(-24, 6, r - b);
    lights[i] = r * warm;
    lights[i + 1] = g * warm * 0.93;
    lights[i + 2] = b * warm * 0.82;
  }
  await save('night.webp', sharp(lights, { raw: { width: W, height: H, channels: 3 } }), 700_000, 84);

  // The clouds NASA still serves are 2048 wide; the finest octaves are procedural, only where cloud is.
  const cloud = await sharp(await download(CLOUDS, 'nasa/cloud_combined_2048.jpg')).resize(W, H, { fit: 'fill', kernel: 'lanczos3' }).extractChannel(0).raw().toBuffer();
  const clouds = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = cloud[y * W + x] / 255;
      const detail = noise(x / 8, y / 8, W / 8) * 0.55 + noise(x / 4, y / 4, W / 4) * 0.3 + noise(x / 2, y / 2, W / 2) * 0.15 - 0.5;
      clouds[y * W + x] = 255 * clamp01((c - 0.05) * 1.08 + detail * 0.5 * c * (1 - c) * 2);
    }
  }
  await save('clouds.webp', sharp(clouds, { raw: { width: W, height: H, channels: 1 } }), 800_000, 80);

  // Ocean mask: coastline data, plus the lakes, near-black in Blue Marble.
  const project = (lon: number, lat: number): [number, number] => [((lon + 180) / 360) * W, ((90 - lat) / 180) * H];
  const land = await rasterise(landPaths(project, W, W, H), W, H);
  const ocean = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const [r, g, b] = [small[i * 3], small[i * 3 + 1], small[i * 3 + 2]];
    const lake = isLake(r, g, b);
    ocean[i] = Math.max(255 - land[i], 255 * lake);
  }
  await save('ocean.webp', sharp(ocean, { raw: { width: W, height: H, channels: 1 } }), 300_000, 84);

  // Normals from the elevation tiles, sea surface flat.
  const z = 4;
  const world = 256 * 2 ** z;
  const m = await mosaic(ELEVATION, z, 256, 256, world - 257, world - 257);
  const elev = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const lat = Math.max(-MERCATOR_MAX_LAT, Math.min(MERCATOR_MAX_LAT, 90 - ((y + 0.5) / H) * 180));
    const wy = world / 2 - (Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI)) * world;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      elev[i] = Math.max(0, sampleMetres(m, ((x + 0.5) / W) * world, wy)) * (1 - ocean[i] / 255);
    }
  }
  const normal = new Uint8Array(W * H * 3);
  const RELIEF = 9; // exaggeration, so ranges read from orbit
  const metresPerPixel = 40_075_000 / W;
  for (let y = 0; y < H; y++) {
    const cos = Math.max(0.15, Math.cos(((90 - ((y + 0.5) / H) * 180) * Math.PI) / 180));
    const up = Math.max(0, y - 1) * W;
    const down = Math.min(H - 1, y + 1) * W;
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      const ex = ((elev[y * W + ((x + 1) % W)] - elev[y * W + ((x + W - 1) % W)]) * RELIEF) / (2 * metresPerPixel * cos);
      const ny = ((elev[up + x] - elev[down + x]) * RELIEF) / (2 * metresPerPixel);
      const l = Math.hypot(ex, ny, 1);
      normal[i * 3] = 127.5 - (127.5 * ex) / l;
      normal[i * 3 + 1] = 127.5 - (127.5 * ny) / l;
      normal[i * 3 + 2] = 127.5 + 127.5 / l;
    }
  }
  await save('normal.webp', sharp(normal, { raw: { width: W, height: H, channels: 3 } }), 900_000, 86);
  // What the home page shows until the full pictures are in.
  for (const [name, from, quality] of SMALL_EARTH) {
    await save(`${name}-1k.webp`, sharp(path.join(EARTH_DIR, from)).resize(1024, 512, { kernel: 'lanczos3' }), 90_000, quality);
  }
  console.log(`earth: ${written.join(', ')}`);
}

// ---------------------------------------------------------------------------
// Check
// ---------------------------------------------------------------------------

async function check(): Promise<void> {
  const problems: string[] = [];
  const expect = (ok: boolean, msg: string) => {
    if (!ok) problems.push(msg);
  };
  const image = async (file: string, w: number, h: number, maxBytes: number) => {
    if (!existsSync(file)) return expect(false, `${path.relative(ROOT, file)} is missing`);
    const info = await sharp(file, { limitInputPixels: false }).metadata();
    expect(info.width === w && info.height === h, `${path.relative(ROOT, file)} is ${info.width}x${info.height}, not ${w}x${h}`);
    expect(statSync(file).size <= maxBytes, `${path.relative(ROOT, file)} is over ${maxBytes} bytes`);
  };

  for (const id of EARTH_MAP_IDS) {
    const { width, height, rows } = getMapDefinition(id);
    const { country, georef } = sourceProjection(id);
    for (const key of ['lon0', 'scale', 'originX', 'originY'] as const) {
      expect(Math.abs(georef[key] - GEOREF[id][key]) < 1e-6, `${id}: GEOREF.${key} is ${GEOREF[id][key]}, the border fit gives ${georef[key]}`);
    }
    const inside = new Uint8Array(width * height);
    let roundTrip = 0;
    const coast = country ? null : await mapLand(id, 1024);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const lonLat = tileToLonLat(id, x + 0.5, y + 0.5);
        const back = lonLatToTile(id, lonLat[0], lonLat[1]);
        roundTrip = Math.max(roundTrip, Math.abs(back[0] - x - 0.5), Math.abs(back[1] - y - 0.5));
        const land = country ? geoContains(country, lonLat) : coast![Math.floor(((y + 0.5) / height) * 1024) * 1024 + Math.floor(((x + 0.5) / width) * 1024)] > 127;
        if (land) inside[y * width + x] = 1;
      }
    }
    expect(roundTrip < 1e-6, `${id}: tile -> lon/lat -> tile is off by ${roundTrip} tiles`);
    const here = agreement(id, inside);
    const shifted = Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => agreement(id, inside, dx, dy)));
    expect(here > MIN_AGREEMENT, `${id}: only ${(here * 100).toFixed(2)}% of tiles agree with the border`);
    expect(here > shifted, `${id}: the border fits better when shifted by a tile`);

    const dir = path.join(MAPS_DIR, id);
    await image(path.join(dir, 'albedo.webp'), ALBEDO_PX, ALBEDO_PX, MAX_ALBEDO_BYTES);
    await image(path.join(dir, 'height.png'), HEIGHT_PX, HEIGHT_PX, 700_000);
    await image(path.join(dir, 'around.webp'), AROUND_PX, AROUND_PX, MAX_AROUND_BYTES);
    await image(path.join(dir, 'around.png'), AROUND_HEIGHT_PX, AROUND_HEIGHT_PX, 220_000);
    let dry = 0;
    if (existsSync(path.join(dir, 'height.png')) && existsSync(path.join(dir, 'meta.json'))) {
      const px = await sharp(path.join(dir, 'height.png')).removeAlpha().raw().toBuffer();
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < px.length; i += 3) {
        const m = metresAt(px, i);
        min = Math.min(min, m);
        max = Math.max(max, m);
      }
      const meta = JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8')) as { id: string; width: number; height: number; minM: number; maxM: number; corners: { nw: number[] } };
      expect(meta.id === id && meta.width === width && meta.height === height && meta.minM === min && meta.maxM === max, `${id}: meta.json does not match the map or height.png`);
      const nw = tileToLonLat(id, 0, 0);
      expect(Math.hypot(meta.corners.nw[0] - nw[0], meta.corners.nw[1] - nw[1]) < 1e-5, `${id}: meta.json corners do not match georef.ts`);
      let landTiles = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (rows[y][x] === 'W') continue;
          landTiles++;
          const i = Math.floor(((y + 0.5) / height) * HEIGHT_PX) * HEIGHT_PX + Math.floor(((x + 0.5) / width) * HEIGHT_PX);
          if (metresAt(px, i * 3) > 0) dry++;
        }
      }
      dry /= landTiles;
      expect(dry > 0.93, `${id}: only ${(dry * 100).toFixed(1)}% of land tiles are above sea level`);
    } else expect(false, `${id}: height.png or meta.json is missing`);
    console.log(`${id}: border agreement ${(here * 100).toFixed(2)}% (best one-tile shift ${(shifted * 100).toFixed(2)}%), ${(dry * 100).toFixed(1)}% of land tiles above sea level`);
  }

  const files = ['day.webp', 'day-4k.webp', 'night.webp', 'clouds.webp', 'normal.webp', 'ocean.webp', ...SMALL_EARTH.map(([n]) => `${n}-1k.webp`)].map((f) => path.join(EARTH_DIR, f));
  for (const f of files) {
    const w = f.endsWith('-1k.webp') ? 1024 : f.endsWith('day.webp') ? 8192 : 4096;
    await image(f, w, w / 2, MAX_EARTH_BYTES);
  }
  const total = files.reduce((n, f) => n + (existsSync(f) ? statSync(f).size : 0), 0);
  expect(total < MAX_EARTH_BYTES, `globe textures total ${total} bytes`);
  console.log(`earth: ${(total / 1e6).toFixed(2)} MB`);
  if (problems.length) throw new Error(`${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  console.log('map geo check passed');
}

async function main(): Promise<void> {
  if (process.argv.includes('--georef')) {
    for (const id of EARTH_MAP_IDS) {
      const g = sourceProjection(id).georef;
      console.log(`  ${id}: { lon0: ${g.lon0}, scale: ${g.scale}, originX: ${g.originX}, originY: ${g.originY} },`);
    }
    return;
  }
  if (process.argv.includes('--check')) return check();
  const only = flag('only')?.split(',');
  const unknown = only?.filter((o) => o !== 'earth' && !EARTH_MAP_IDS.some((id) => id === o)) ?? [];
  if (unknown.length) throw new Error(`unknown target ${unknown.join(', ')}`);
  const wanted = EARTH_MAP_IDS.filter((id) => !only || only.includes(id));
  if (!process.argv.includes('--around')) {
    for (const id of wanted) await bakeMap(id);
    if (!only || only.includes('earth')) await bakeEarth();
  }
  const earth = await earthPicture();
  for (const id of wanted) await bakeAround(id, earth);
  console.log(`${fetched} files downloaded, cache in ${CACHE}`);
}

main().catch((err: Error) => {
  console.error(`error: ${err.message}`);
  process.exit(1);
});
