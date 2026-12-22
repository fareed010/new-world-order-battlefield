/**
 * Where the battlefield lies on the Earth, and how the two frames relate.
 *
 * Local frame: the world space of the battlefield, moved so its origin is the map centre. +X east, +Y up,
 * +Z south; the Earth's centre is `radius` below. Geographic frame: +Y the north pole, +X longitude 0,
 * -Z longitude 90 east.
 */

import { Matrix3, Vector3 } from 'three';

const D = Math.PI / 180;

export type LonLat = readonly [lon: number, lat: number];
/** Tile position on a map to degrees. */
export type TileToLonLat = (x: number, y: number) => LonLat;

export interface Place {
  /** Longitude and latitude of the map centre, in radians. */
  readonly lon: number;
  readonly lat: number;
  /** Earth radius in tiles, true to the map's scale at its centre. */
  readonly radius: number;
  /** Tiles per radian of longitude in the map's Mercator projection. */
  readonly tilesPerRadian: number;
  readonly width: number;
  readonly height: number;
}

/** A generated field belongs to no country; it is fought over on the Kazakh steppe, at a country map's scale. */
const NOWHERE = { lon: 67 * D, lat: 48 * D, tilesPerRadian: 420 };

export function placeOf(width: number, height: number, toLonLat: TileToLonLat | null): Place {
  if (!toLonLat) {
    const { lon, lat, tilesPerRadian } = NOWHERE;
    return { lon, lat, tilesPerRadian, radius: tilesPerRadian / Math.cos(lat), width, height };
  }
  const [lon, lat] = toLonLat(width / 2, height / 2);
  // The projection is a north-up Mercator, so a stretch of columns gives its scale everywhere.
  const step = width / 8;
  const [east] = toLonLat(width / 2 + step, height / 2);
  const turn = (((east - lon) % 360) + 360) % 360;
  const tilesPerRadian = step / (turn * D);
  return { lon: lon * D, lat: lat * D, tilesPerRadian, radius: tilesPerRadian / Math.cos(lat * D), width, height };
}

/** The map goes all the way round. */
export const spansEarth = (place: Place): boolean => place.width > place.tilesPerRadian * Math.PI * 1.9;

/** Unit vector of a place in the geographic frame (degrees). */
export function geoDirection(lon: number, lat: number, out: Vector3): Vector3 {
  const c = Math.cos(lat * D);
  return out.set(c * Math.cos(lon * D), Math.sin(lat * D), -c * Math.sin(lon * D));
}

/** Degrees of a geographic direction. */
export function lonLatOf(geo: Readonly<Vector3>): [number, number] {
  return [Math.atan2(-geo.z, geo.x) / D, Math.asin(Math.max(-1, Math.min(1, geo.y))) / D];
}

/** Rotation from the local frame of a point (radians) to the geographic frame. Its transpose goes back. */
export function localToGeo(lon: number, lat: number): Matrix3 {
  const [cl, sl, cp, sp] = [Math.cos(lon), Math.sin(lon), Math.cos(lat), Math.sin(lat)];
  // Columns: east, up, south.
  // prettier-ignore
  return new Matrix3().set(
    -sl, cp * cl, sp * cl,
    0, sp, -cp,
    -cl, -cp * sl, -sp * sl,
  );
}

const LIGHT_LATITUDE = 36 * D;
const LIGHT_DECLINATION = 12 * D;

/**
 * Sun direction in the local frame at a local hour. The sky module points env.sunDirection at the moon by
 * night, when the Earth from space still needs the sun; by day the two agree.
 */
export function sunAtHour(hour: number, out: Vector3): Vector3 {
  const h = (hour - 12) * 15 * D;
  const flat = Math.cos(LIGHT_DECLINATION) * Math.cos(h);
  return out.set(
    -Math.cos(LIGHT_DECLINATION) * Math.sin(h),
    Math.sin(LIGHT_LATITUDE) * Math.sin(LIGHT_DECLINATION) + Math.cos(LIGHT_LATITUDE) * flat,
    Math.sin(LIGHT_LATITUDE) * flat - Math.cos(LIGHT_LATITUDE) * Math.sin(LIGHT_DECLINATION),
  );
}
