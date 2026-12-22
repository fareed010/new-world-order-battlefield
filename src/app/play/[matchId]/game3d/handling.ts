/**
 * How each kind of unit carries its weight: how it gathers speed and swings round (game/pilot.ts), and what
 * its rider's camera makes of that (camera/feel.ts). Only the picture: the simulation knows none of it.
 */

import type { UnitMotion } from './contract';

export interface Handling {
  /** Seconds to gather speed. Braking is immediate, as it is in the simulation. */
  gather: number;
  /** Seconds the hull takes to swing onto its course, and the fastest it swings (radians per second). */
  swing: number;
  swingMax: number;
  /** Seconds the third-person camera trails behind. */
  trail: number;
  /** Degrees the picture widens at full speed. */
  rush: number;
  /** Shiver of the engine in milliradians, standing and at full speed, and its rate in Hz. */
  idle: number;
  drone: number;
  hum: number;
  /** Steps: rise of the eye in tiles, and tiles covered by one step. 0 = rolls, floats or flies. */
  bob: number;
  step: number;
  /** Share of the hull's lean the camera takes, from inside and from behind. */
  leanFirst: number;
  leanThird: number;
  /** Share of the hull's quick nods (braking, recoil, waves) felt from inside. */
  nod: number;
  /** How hard bumps, shots and hits are felt. */
  jolt: number;
}

export const HANDLING: Readonly<Record<UnitMotion, Handling>> = {
  foot: { gather: 0.06, swing: 0.07, swingMax: 14, trail: 0.09, rush: 3, idle: 0, drone: 0, hum: 0, bob: 0.011, step: 0.42, leanFirst: 0.3, leanThird: 0, nod: 0, jolt: 1.15 },
  walker: { gather: 0.2, swing: 0.22, swingMax: 4, trail: 0.17, rush: 3, idle: 0.3, drone: 0.7, hum: 9, bob: 0.03, step: 0.8, leanFirst: 0.6, leanThird: 0.15, nod: 0.6, jolt: 0.8 },
  wheeled: { gather: 0.13, swing: 0.15, swingMax: 6, trail: 0.11, rush: 7, idle: 0.35, drone: 1.6, hum: 17, bob: 0, step: 1, leanFirst: 0.6, leanThird: 0.3, nod: 0.65, jolt: 1.1 },
  tracked: { gather: 0.22, swing: 0.24, swingMax: 3.6, trail: 0.17, rush: 6, idle: 0.7, drone: 2.6, hum: 12, bob: 0, step: 1, leanFirst: 0.55, leanThird: 0.2, nod: 0.6, jolt: 0.85 },
  helicopter: { gather: 0.36, swing: 0.32, swingMax: 3.2, trail: 0.22, rush: 8, idle: 1.1, drone: 1.6, hum: 21, bob: 0, step: 1, leanFirst: 0.85, leanThird: 0.42, nod: 0.5, jolt: 0.75 },
  jet: { gather: 0.3, swing: 0.36, swingMax: 2.8, trail: 0.22, rush: 13, idle: 0.6, drone: 1.8, hum: 26, bob: 0, step: 1, leanFirst: 0.95, leanThird: 0.55, nod: 0.5, jolt: 0.7 },
  ship: { gather: 0.5, swing: 0.5, swingMax: 1.7, trail: 0.36, rush: 5, idle: 0.3, drone: 0.7, hum: 7, bob: 0, step: 1, leanFirst: 0.95, leanThird: 0.35, nod: 0.9, jolt: 0.5 },
  hover: { gather: 0.42, swing: 0.42, swingMax: 2.2, trail: 0.32, rush: 7, idle: 0.9, drone: 1.5, hum: 15, bob: 0, step: 1, leanFirst: 0.9, leanThird: 0.35, nod: 0.8, jolt: 0.6 },
};
