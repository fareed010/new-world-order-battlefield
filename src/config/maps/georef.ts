/**
 * Where each country map lies on the real Earth: map tiles <-> longitude / latitude.
 *
 * Every map is a Mercator projection centred on the longitude `lon0`, with `scale` tiles per radian and
 * the point (lon0, equator) at tile (originX, originY). The numbers are the fit
 * scripts/generateCountryMap.ts made from the country's border;
 * `npx tsx scripts/buildMapGeo.ts --georef` prints them and `--check` compares them with the border.
 *
 * The world map is the exception: nobody's border, so its numbers are chosen, and it has lenses.
 * The maps of World Crisis span several countries: their numbers are chosen too (docs/theatre-design.md, section 6).
 *
 * For rendering only: the simulation works in tiles and must not read these floats.
 */
import type { EarthMapId } from './catalog';

export interface MapGeoref {
  /** Central longitude in degrees. */
  readonly lon0: number;
  /** Tiles per radian of longitude. */
  readonly scale: number;
  readonly originX: number;
  readonly originY: number;
  /** Places drawn larger than life, for homelands too small to hold a base. They do not overlap. */
  readonly lenses?: readonly MapLens[];
}

/** A round stretch of the map magnified `zoom` times at its middle, easing to nothing at its rim. */
export interface MapLens {
  /** Centre and radius in tiles. */
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly zoom: number;
}

export const GEOREF: Readonly<Record<EarthMapId, MapGeoref>> = Object.freeze({
  aus: { lon0: 134.29206442565436, scale: 170.05077183773227, originX: 66.64957559436701, originY: -24.059156098607644 },
  jpn: { lon0: 137.8833822853826, scale: 619.0730043791136, originX: 79.58080444689072, originY: 503.0665445969955 },
  deu: { lon0: 10.365251034172255, scale: 564.6742332604595, originX: 63.280028230495674, originY: 654.1099242489017 },
  usa: { lon0: -98.82047165141228, scale: 119.11190086750486, originX: 57.82295237891197, originY: 150.18322046511628 },
  gbr: { lon0: -2.4116902139777925, scale: 462.45950716975295, originX: 62.23018892348703, originY: 591.6742366378467 },
  bra: { lon0: -53.220173710180525, scale: 167.10262446178848, originX: 67.45187219025547, originY: 19.354269420739477 },
  rus: { lon0: 95.53301829042897, scale: 53.45555062303522, originX: 67.61188800474717, originY: 160.7414679528967 },
  chn: { lon0: 103.3736944583035, scale: 112.44937697300824, originX: 62.418238187625434, originY: 144.6564959452422 },
  irn: { lon0: 54.44081007201617, scale: 356.5795777650433, originX: 68.83486223497289, originY: 279.8173229128063 },
  // The whole Earth, cut down the Atlantic at 30 W so that Asia and America meet at the Bering Strait.
  world: {
    lon0: 150,
    scale: 112 / Math.PI,
    originX: 112,
    originY: 84,
    lenses: [
      { x: 17.4, y: 43.8, radius: 16.8, zoom: 3.5 },
      { x: 52.0, y: 62.0, radius: 11, zoom: 1.5 },
    ],
  },
  // 43 to 65 E, 22.5 to 37.4 N: 9.8 km a tile in the middle.
  gulf: { lon0: 54, scale: 583.3752095877473, originX: 112, originY: 411.1 },
});

const RAD = Math.PI / 180;
/** Mean Earth radius in metres. */
export const EARTH_RADIUS_M = 6_371_008.8;

/** How far from a lens's centre the plain projection has what is drawn at distance `r`. */
const throughLens = (l: MapLens, r: number) => r * (1 / l.zoom + (1 - 1 / l.zoom) * (r / l.radius) ** 2);

/** Moves tile coordinates from the drawn map to the plain Mercator projection. */
export function unmagnify(mapId: EarthMapId, x: number, y: number): [number, number] {
  for (const l of GEOREF[mapId].lenses ?? []) {
    const r = Math.hypot(x - l.x, y - l.y);
    if (r >= l.radius || r === 0) continue;
    const k = throughLens(l, r) / r;
    return [l.x + (x - l.x) * k, l.y + (y - l.y) * k];
  }
  return [x, y];
}

/** The inverse of unmagnify. */
export function magnify(mapId: EarthMapId, x: number, y: number): [number, number] {
  for (const l of GEOREF[mapId].lenses ?? []) {
    const to = Math.hypot(x - l.x, y - l.y);
    if (to >= l.radius || to === 0) continue;
    let [low, high] = [to, Math.min(l.radius, to * l.zoom)];
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (throughLens(l, mid) < to) low = mid;
      else high = mid;
    }
    return [l.x + ((x - l.x) * low) / to, l.y + ((y - l.y) * low) / to];
  }
  return [x, y];
}

const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180;

/** [longitude, latitude] in degrees at tile coordinates; (0, 0) is the north-west corner, tile centres are at .5. */
export function tileToLonLat(mapId: EarthMapId, x: number, y: number): [number, number] {
  const g = GEOREF[mapId];
  const [px, py] = unmagnify(mapId, x, y);
  const lon = g.lon0 + (px - g.originX) / g.scale / RAD;
  const lat = (2 * Math.atan(Math.exp((g.originY - py) / g.scale)) - Math.PI / 2) / RAD;
  return [wrapLon(lon), lat];
}

/** Tile coordinates of a longitude / latitude in degrees; points outside the map give values outside the grid. */
export function lonLatToTile(mapId: EarthMapId, lon: number, lat: number): [number, number] {
  const g = GEOREF[mapId];
  const x = g.originX + g.scale * wrapLon(lon - g.lon0) * RAD;
  const y = g.originY - g.scale * Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
  return magnify(mapId, x, y);
}

/** Ground metres covered by one tile at row y. Mercator stretches with latitude, so it varies from north to south. */
export function metresPerTile(mapId: EarthMapId, y: number): number {
  const g = GEOREF[mapId];
  // 1 / cosh is the cosine of the latitude this far up a Mercator map.
  return EARTH_RADIUS_M / Math.cosh((g.originY - y) / g.scale) / g.scale;
}
