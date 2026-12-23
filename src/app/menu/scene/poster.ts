/**
 * What a nation's picture behind the main menu is made of (posters.ts has the five). Everything is placed in the picture's
 * own frame: [ahead, right] in tiles from `origin`, looking along `yaw`, so a whole composition turns to the light as one.
 */

import type { WeatherKind } from '@/app/play/[matchId]/game3d/sky/weather';
import type { CountryMapId } from '@/config/maps/catalog';
import type { Look } from './grade';
import type { BaseStructureId } from '@/config/structures';

/** Tiles ahead and to the right of the origin. */
export type Spot = readonly [ahead: number, right: number];

export interface Actor {
  type: string;
  at: Spot;
  /** Degrees clockwise from the direction the picture looks in. */
  turn: number;
  /** Where it drives, one place after the other and from the last back to the first, at `speed` tiles a second. */
  route?: readonly Spot[];
  speed?: number;
  /** Only in the wide picture: above a tall one stands the logo. */
  wide?: true;
  /** Where its gun points, instead of straight ahead. */
  aims?: Spot;
}

export interface Building {
  type: BaseStructureId;
  /** Its middle; it stands on whole tiles and never turns. */
  at: Spot;
  /** Health, 0..1: below a half it smokes, below a quarter it burns. */
  health?: number;
}

export interface Shot {
  /** Heights are above the ground at the origin. */
  eye: readonly [ahead: number, right: number, up: number];
  look: readonly [ahead: number, right: number, up: number];
  /** Vertical, in degrees, at the shape of the still. */
  fov: number;
}

export interface Poster {
  map: CountryMapId;
  origin: readonly [x: number, z: number];
  /** Degrees; 0 looks east and it grows clockwise, 90 looks south. */
  yaw: number;
  /** Local hour the light stands at. */
  hour: number;
  weather: WeatherKind;
  /** Snow on the ground, 0..1. */
  snow?: number;
  /** What drifts before the lens. */
  air: 'dust' | 'snow';
  look: Look;
  /** A lamp beside the camera, as on a film set: strength, colour, and where it stands. */
  key: { power: number; color: string; at: readonly [ahead: number, right: number, up: number] };
  actors: readonly Actor[];
  buildings: readonly Building[];
  /** Flags with the nation's mark, `high` tiles tall. */
  flags: readonly { at: Spot; high: number }[];
  /** Guns beyond the horizon: from and to, in degrees to the right of the picture's middle. */
  flashes: readonly [from: number, to: number];
  wide: Shot;
  tall: Shot;
}

/** Shapes of the two stills, width by height; the wide one is composed for every screen at least SQUARISH wide. */
export const STILL_SIZE = { wide: [1920, 1080], tall: [780, 1688] } as const;
export type StillShape = keyof typeof STILL_SIZE;
const SQUARISH = 0.85;

export const shapeFor = (aspect: number): StillShape => (aspect < SQUARISH ? 'tall' : 'wide');

/** Vertical field of view that shows what `object-fit: cover` leaves of the still on a screen of this shape. */
export function coverFov(shot: Shot, shape: StillShape, aspect: number): number {
  const [w, h] = STILL_SIZE[shape];
  if (aspect <= w / h) return shot.fov;
  return (Math.atan((Math.tan((shot.fov * Math.PI) / 360) * (w / h)) / aspect) * 360) / Math.PI;
}

/** Who and what is in the picture of this shape: the sky of a tall one is the logo's, without aircraft or flags. */
export const composed = (poster: Poster, shape: StillShape): Poster =>
  shape === 'wide' ? poster : { ...poster, actors: poster.actors.filter((a) => !a.wide), flags: [] };
