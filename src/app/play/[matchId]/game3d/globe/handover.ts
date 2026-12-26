/**
 * The way from the battlefield to the globe, as a function of camera altitude alone.
 *
 * 1. Dissolve: a satellite picture lying flat exactly on the map closes in over the battlefield from its
 *    surroundings. Both show the same ground in the same place, so nothing moves.
 * 2. Bend: once the picture hides the battlefield, the flat sheet curls into the sphere it is a part of. The
 *    world map first shows all of its flat sheet.
 */

import { MathUtils } from 'three';
import { spansEarth, type Place } from './place';

/** Altitudes the hand-over runs between, in map sizes. */
const FROM = 1.3;
const TO = 4;
/** The same at most for a country, in Earth radii: Russia's map is large against its globe. */
const COUNTRY = { from: 1.75, to: 2 } as const;
/** A theatre of World Crisis is run from above as much as on the ground: its picture closes in early, so that all of it is seen as one map. */
const THEATRE_FROM = 0.5;
/** The world map, unrolled, is far wider than its own globe. In Earth radii: where its picture closes in, from where all of it is seen flat, and where it is a sphere. */
const WORLD = { from: 1.75, unrolled: 3.65, to: 4.8 } as const;
/** From this many radii over the ground the full disc fills the height of the picture, with a little space round it. */
const FILLS = 1.85;
/** Blend at which the view has turned from the battlefield's north-west to the north. */
const NORTH_AT = 0.8;
/** Share of the blend spent dissolving; the rest bends. */
export const DISSOLVED = 0.4;

export interface AltitudeRange {
  readonly from: number;
  readonly to: number;
  /** Blend at which the flat sheet begins to bend. */
  readonly bends: number;
  /**
   * How many times larger than its map the sphere is drawn. A large map is only seen whole from so far away that
   * its true globe would be small: the Earth grows as it curls up, as if the camera came nearer.
   */
  readonly swell: number;
  /** Blend at which north is up. */
  readonly northAt: number;
}

export function handoverRange(place: Place, theatre = false): AltitudeRange {
  const size = Math.max(place.width, place.height);
  const { radius } = place;
  if (spansEarth(place)) {
    const { from, unrolled, to } = WORLD;
    return { from: from * radius, to: to * radius, bends: Math.log(unrolled / from) / Math.log(to / from), swell: to / FILLS, northAt: NORTH_AT };
  }
  const from = Math.min(size * (theatre ? THEATRE_FROM : FROM), radius * COUNTRY.from);
  const to = Math.max(from * 1.6, Math.min(size * TO, radius * COUNTRY.to));
  return { from, to, bends: DISSOLVED, swell: Math.max(1, to / (FILLS * radius)), northAt: theatre ? DISSOLVED : NORTH_AT };
}

/** Just past the dissolve: the picture is all there and still flat. */
const THEATRE_BLEND = DISSOLVED + 0.02;

/** The height from which a whole theatre fits the part of the view that no panel covers (`free`, CSS pixels). */
export function theatreDistance(range: AltitudeRange, place: Place, free: { readonly w: number; readonly h: number }, viewH: number, fovY: number): number {
  const least = range.from * (range.to / range.from) ** THEATRE_BLEND;
  const pxPerTile = Math.min(free.w / place.width, free.h / place.height);
  return Math.max(least, viewH / (2 * Math.tan(fovY / 2) * pxPerTile));
}

/** The height from which all of the Earth is in a picture this wide for its height, closed into a sphere: where a match opens. */
export function wholeEarthDistance(radius: number, blendOf: (altitude: number) => number, aspect: number): number {
  let distance = radius * FILLS * Math.max(1, 1 / aspect);
  for (let i = 0; i < 40 && blendOf(distance) < 1; i++) distance *= 1.05;
  return distance;
}

/** 0 at battlefield height, 1 where only the sphere shows. Even in log altitude, as zooming is. */
export function blendAt(range: AltitudeRange, altitude: number): number {
  if (altitude <= range.from) return 0;
  return Math.min(1, Math.log(altitude / range.from) / Math.log(range.to / range.from));
}

export interface Stages {
  /** How much of the battlefield the satellite picture hides. */
  cover: number;
  /** 0 flat, 1 sphere. */
  bend: number;
  /** How far the sky has given way to space. */
  space: number;
  clouds: number;
}

/** The Earth's size against the map's at a bend. */
export const swellAt = (range: AltitudeRange, bend: number): number => range.swell ** bend;

export function stagesAt({ bends }: Pick<AltitudeRange, 'bends'>, blend: number, out: Stages): Stages {
  const { smoothstep } = MathUtils;
  out.cover = MathUtils.clamp(blend / DISSOLVED, 0, 1);
  out.bend = smoothstep(blend, bends, 1);
  out.space = smoothstep(blend, DISSOLVED, DISSOLVED + 0.2);
  out.clouds = smoothstep(blend, bends + (1 - bends) / 6, 0.95);
  return out;
}
