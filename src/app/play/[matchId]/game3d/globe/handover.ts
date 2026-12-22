/**
 * The way from the battlefield to the globe, as a function of camera altitude alone.
 *
 * 1. Dissolve: a satellite picture lying flat exactly on the map closes in over the battlefield from its
 *    surroundings. Both show the same ground in the same place, so nothing moves.
 * 2. Bend: once the picture hides the battlefield, the flat sheet curls into the sphere it is a part of.
 */

import { MathUtils } from 'three';
import type { Place } from './place';

/** Altitudes the hand-over runs between, in map sizes. */
const FROM = 1.3;
const TO = 4;
/** The world map is far larger than its own globe: it curls up from this many Earth radii, so the globe is large when whole. */
const FROM_RADII = 1.75;
/** The sphere is whole before all of it is in view (in Earth radii). */
const TO_RADII = 2;
/** Share of the blend spent dissolving; the rest bends. */
export const DISSOLVED = 0.4;

export interface AltitudeRange {
  readonly from: number;
  readonly to: number;
}

export function handoverRange(place: Place): AltitudeRange {
  const size = Math.max(place.width, place.height);
  const from = Math.min(size * FROM, place.radius * FROM_RADII);
  return { from, to: Math.max(from * 1.6, Math.min(size * TO, place.radius * TO_RADII)) };
}

/** The height from which all of the Earth is in a picture this wide for its height, closed into a sphere: where a match opens. */
export function wholeEarthDistance(radius: number, blendOf: (altitude: number) => number, aspect: number): number {
  // The full disc, with a little space round it, seen at the command camera's field of view.
  let distance = radius * 2.05 * Math.max(1, 1 / aspect);
  // The world map is wider than its own globe: go on until it has closed into a sphere.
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

export function stagesAt(blend: number, out: Stages): Stages {
  const { smoothstep } = MathUtils;
  out.cover = MathUtils.clamp(blend / DISSOLVED, 0, 1);
  out.bend = smoothstep(blend, DISSOLVED, 1);
  out.space = smoothstep(blend, DISSOLVED, DISSOLVED + 0.2);
  out.clouds = smoothstep(blend, DISSOLVED + 0.1, 0.95);
  return out;
}
