/** Where life goes on in each type's yard: rounds of the crew and forklifts, and the way new units come out. In model space. */

import { afloat, type StructureTypeId } from './kinds';
import { PAD } from './props';

type P2 = readonly [number, number];

export interface Route {
  readonly who: 'worker' | 'forklift';
  /** From a doorway and back to one. Whoever walks it is indoors between rounds. */
  readonly path: readonly P2[];
  /** The point of the path they stop at. Forklifts set down or fetch a load ahead of it, then go home in reverse. */
  readonly stop: number;
}

export const ROUTES: Readonly<Partial<Record<StructureTypeId, readonly Route[]>>> = {
  construction_yard: [
    { who: 'forklift', path: [[0.2, -0.5], [0.24, -0.26], [0.36, -0.1], [0.9, 0.24], [0.9, 1.12], [0.9, 0.3], [0.36, -0.06], [0.24, -0.26], [0.2, -0.5]], stop: 4 },
    { who: 'worker', path: [[-0.6, -0.42], [-0.6, -0.02], [-1.0, 0.02], [-1.0, 0.34], [-0.55, 0.3], [-0.55, -0.42]], stop: 3 },
    { who: 'worker', path: [[1.14, -0.7], [0.85, -0.42], [0.85, 0.3], [0.9, 0.38], [0.85, 0.1], [0.85, -0.38], [1.14, -0.7]], stop: 3 },
  ],
  war_factory: [
    { who: 'forklift', path: [[-0.3, -0.12], [-0.45, 0.22], [-0.74, 0.5], [-0.88, 0.8], [-0.88, 1.14], [-0.88, 0.8], [-0.72, 0.5], [-0.45, 0.2], [-0.3, -0.12]], stop: 4 },
    { who: 'worker', path: [[-0.3, 0.1], [-0.5, 0.3], [-0.52, 0.8], [-0.3, 1.1], [-0.3, 0.86], [-0.52, 0.7], [-0.5, 0.3], [-0.3, 0.1]], stop: 3 },
    { who: 'worker', path: [[1.1, 0.12], [0.93, 0.3], [0.9, 0.9], [1.02, 1.12], [0.86, 0.9], [0.9, 0.3], [1.1, 0.12]], stop: 3 },
  ],
  power_plant: [{ who: 'worker', path: [[0.56, 0.75], [0.56, 0.88], [0.12, 0.88], [0.52, 0.91], [0.56, 0.75]], stop: 2 }],
  barracks: [
    { who: 'worker', path: [[-0.68, 0.38], [-0.68, 0.55], [-0.2, 0.72], [0.2, 0.6], [0.56, 0.48], [0.56, 0.36], [0.2, 0.55], [-0.2, 0.7], [-0.6, 0.6], [-0.68, 0.38]], stop: 5 },
    { who: 'worker', path: [[-0.06, -0.31], [-0.15, -0.18], [-0.21, 0.08], [-0.17, 0.36], [0.05, 0.42], [-0.18, 0.36], [-0.21, 0.08], [-0.06, -0.31]], stop: 4 },
  ],
  refinery: [
    { who: 'worker', path: [[-0.72, -0.14], [-0.8, 0.06], [-1.3, 0.12], [-1.32, 0.62], [-1.2, 0.74], [-1.32, 0.6], [-1.3, 0.12], [-0.8, 0.06], [-0.72, -0.14]], stop: 4 },
    { who: 'worker', path: [[-0.72, -0.14], [-0.8, 0.06], [-1.3, 0.12], [-1.32, 0.64], [-0.5, 0.76], [0.06, 0.6], [0.16, 0.3], [0.0, 0.62], [-0.5, 0.8], [-1.32, 0.66], [-1.3, 0.12], [-0.8, 0.06], [-0.72, -0.14]], stop: 6 },
  ],
  airfield: [
    { who: 'forklift', path: [[-0.52, -0.48], [-0.4, -0.12], [-0.42, 0.66], [-0.42, 0.0], [-0.62, -0.48]], stop: 2 },
    { who: 'worker', path: [[-0.4, -0.45], [-0.26, -0.16], [0.02, 0.06], [0.1, 0.16], [-0.1, 0.04], [-0.3, -0.16], [-0.44, -0.45]], stop: 3 },
    { who: 'worker', path: [[1.3, -0.32], [1.2, -0.12], [0.72, -0.02], [0.44, 0.2], [0.72, 0.02], [1.24, -0.12], [1.3, -0.32]], stop: 3 },
  ],
  naval_yard: [{ who: 'worker', path: [[-1.1, -0.06], [-1.15, 0.16], [-1.39, 0.4], [-1.39, 1.05], [-1.0, 1.16], [-0.84, 1.1], [-1.0, 1.12], [-1.39, 1.05], [-1.39, 0.4], [-1.15, 0.16], [-1.1, -0.06]], stop: 5 }],
  missile_emplacement: [
    { who: 'worker', path: [[0.74, -0.58], [0.93, -0.5], [0.94, 0.1], [0.94, 0.46], [0.94, 0.1], [0.93, -0.5], [0.74, -0.58]], stop: 3 },
    { who: 'worker', path: [[-0.55, 0.74], [-0.46, 0.92], [0.0, 0.94], [0.42, 0.92], [0.0, 0.94], [-0.46, 0.92], [-0.55, 0.74]], stop: 3 },
  ],
  superweapon_site: [
    { who: 'worker', path: [[-0.38, 1.24], [-0.56, 1.18], [-0.78, 1.32], [-0.56, 1.18], [-0.38, 1.24]], stop: 2 },
    { who: 'worker', path: [[0.38, 1.2], [0.52, 1.18], [0.8, 1.2], [0.52, 1.18], [0.38, 1.2]], stop: 2 },
    // Along the coolant plant, from pylon to pylon.
    { who: 'worker', path: [[-1.12, 0.96], [-1.1, 0.7], [-1.1, 0.3], [-1.1, -0.3], [-1.1, -0.7], [-1.12, -0.96]], stop: 2 },
    { who: 'worker', path: [[1.12, -0.96], [1.1, -0.7], [1.1, -0.3], [1.1, 0.3], [1.1, 0.7], [1.12, 0.96]], stop: 2 },
  ],
  tech_center: [{ who: 'worker', path: [[-0.28, 0.8], [-0.24, 0.9], [0.24, 0.9], [0.34, 0.62], [0.12, 0.6], [-0.06, 0.9], [-0.28, 0.8]], stop: 3 }],
};

export interface Exit {
  /** Out of the building and onto open ground: the first point is where the unit stands before the doors open. */
  readonly path: readonly P2[];
  /** Opens the structure's doors, and waits for them. */
  readonly doors: boolean;
  /** Tiles per second. */
  readonly speed: number;
  /** Seconds a machine stands on its pad before it lifts off straight up; absent = it drives or walks out. */
  readonly liftOff?: number;
}

export const EXITS: Readonly<Partial<Record<StructureTypeId, Exit>>> = {
  war_factory: { path: [[0.25, -0.35], [0.25, 1.85]], doors: true, speed: 1.15 },
  barracks: { path: [[-0.68, 0.32], [-0.66, 0.6], [0.0, 0.76], [0.0, 1.25]], doors: false, speed: 0.75 },
  airfield: { path: [[0.16, 0.4]], doors: false, speed: 1.5, liftOff: 1.6 },
  naval_yard: { path: [[0.1, -0.05], [0.1, 1.9]], doors: false, speed: 0.8 },
  air_base: { path: [[1.0, -0.04]], doors: false, speed: 1.5, liftOff: 1.6 },
  naval_base: { path: [[0.3, -0.3], [0.3, 1.9]], doors: false, speed: 0.8 },
  fleet_anchorage: { path: [[0.2, -0.3], [0.2, 1.9]], doors: false, speed: 0.8 },
  army_base: { path: [[0.5, -0.2], [0.5, 1.35]], doors: true, speed: 1.15 },
  missile_garrison: { path: [[-0.66, 0.0], [-0.66, 1.35]], doors: true, speed: 1 },
  forward_base: { path: [[0.44, -0.45], [0.44, 1.35]], doors: false, speed: 1.15 },
};

/** Ways in for vehicles across the front (+Z) edge: centre and width of each ramp. */
export const RAMPS: Readonly<Partial<Record<StructureTypeId, readonly P2[]>>> = {
  construction_yard: [[-0.12, 0.8]],
  war_factory: [[-0.85, 0.9], [0.25, 0.9]],
  refinery: [[-0.92, 0.7]],
  barracks: [[0.0, 0.3]],
  tech_center: [[0.22, 0.5]],
  airfield: [[-0.35, 0.8]],
  command_centre: [[0.35, 0.6]],
  army_base: [[0.5, 0.9]],
  missile_garrison: [[-0.66, 0.7]],
  forward_base: [[0.44, 0.7]],
};

/** Height of the surface the yard's life stands on. */
export const deckOf = (type: StructureTypeId): number => (afloat(type) ? 0.18 : PAD);

/** Round the corners of a path: the mean of the points a little before, at and after `s`. */
const ROUND = 0.07;

/** A polyline measured by length. */
export class Track {
  readonly length: number;
  private readonly lengths: readonly number[];

  constructor(readonly path: readonly P2[]) {
    this.lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
    this.length = this.lengths.reduce((a, b) => a + b, 0);
  }

  /** How far along the path its point `i` lies. */
  distanceTo(i: number): number {
    let sum = 0;
    for (let k = 0; k < i; k++) sum += this.lengths[k];
    return sum;
  }

  private coordinate(axis: 0 | 1, s: number): number {
    let left = Math.max(0, Math.min(this.length, s));
    for (let i = 0; i < this.lengths.length; i++) {
      const l = this.lengths[i];
      if (left <= l && l > 0) return this.path[i][axis] + ((this.path[i + 1][axis] - this.path[i][axis]) * left) / l;
      left -= l;
    }
    return this.path[this.path.length - 1][axis];
  }

  x(s: number): number {
    return (this.coordinate(0, s - ROUND) + this.coordinate(0, s) + this.coordinate(0, s + ROUND)) / 3;
  }
  z(s: number): number {
    return (this.coordinate(1, s - ROUND) + this.coordinate(1, s) + this.coordinate(1, s + ROUND)) / 3;
  }
  /** Way a forklift's nose points on its round, there forwards and back in reverse. */
  forkYaw(s: number, stopAt: number): number {
    const straight = ROUND * 2;
    return s <= stopAt ? this.yaw(Math.min(s, stopAt - straight)) : this.yaw(Math.max(s, stopAt + straight)) + Math.PI;
  }
  yaw(s: number): number {
    return Math.atan2(this.z(s + 0.02) - this.z(s - 0.02), this.x(s + 0.02) - this.x(s - 0.02));
  }
}
