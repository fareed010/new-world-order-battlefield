/**
 * How aircraft pass the time. The simulation holds them still in the air; here a jet flies rounds over its place and
 * attack runs at its target, and a helicopter drifts on its station and weaves while it fires. Only the picture moves,
 * and never farther from the simulated place than REACH, which sizeOf() in index.ts counts as part of the aircraft:
 * a click or a shot at what is drawn meets what is simulated.
 */

import { MathUtils } from 'three';

const { clamp, lerp } = MathUtils;
const TAU = Math.PI * 2;

export type Flyer = 'helicopter' | 'jet';
export const flyerOf = (motion: string): Flyer | null => (motion === 'helicopter' || motion === 'jet' ? motion : null);

/** Farthest a flight pattern carries an aircraft off its station, and its station off the simulated place, in tiles. */
export const PATTERN: Readonly<Record<Flyer, number>> = { helicopter: 0.2, jet: 0.62 };
export const STATION: Readonly<Record<Flyer, number>> = { helicopter: 0.42, jet: 0.12 };
export const REACH = (f: Flyer): number => PATTERN[f] + STATION[f];

/** Aircraft too near each other to pass at one height fly at these, in tiles off the usual one. */
export const LAYERS = [0, 0.23, 0.46, -0.22] as const;

/** Radians per second of a jet's waiting round, and of a helicopter's drift. */
const WAIT_PACE: Readonly<Record<Flyer, number>> = { helicopter: 0.55, jet: 1.75 };
/** An attack run, as shares of PATTERN along and across the way to the target. */
const RUN = { long: 1, wide: 0.72 } as const;
/** How much longer a jet spends on its way in than on the break away, as a share of the round. */
const LINGER = 0.7;
/** Radians past either end of the way in at which it shoots: the nose needs that long to come round. */
const LATE = 0.25;
/** Seconds between shots a pattern can keep time with; without a second shot to go by, the first number is used. */
const BEAT = { usual: 1.5, least: 0.7, most: 3 } as const;

export class Flight {
  /** Off the station, in tiles, and the way it moves there (tiles per second). */
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  /** 0 = flying where the simulation takes it, 1 = wholly on its pattern. */
  weight = 0;
  /** 0..1: nose down on the way in. */
  dive = 0;
  /** True in the frame a jet breaks off a run. */
  breaking = false;

  /** Where in the round: a run comes in from 0 to half a turn and breaks away over the other half. */
  private phase: number;
  private attack = 0;
  private beat: number = BEAT.usual;
  private since = 100;
  private bearing: number | null = null;

  constructor(
    private readonly kind: Flyer,
    seed: number,
  ) {
    this.phase = seed * TAU;
  }

  /** Somebody steers it from here on. */
  rest(): void {
    this.x = this.z = this.vx = this.vz = this.weight = this.dive = 0;
    this.breaking = false;
  }

  /** `holds`: the simulation keeps it in one place. `target`: bearing of what it fights, null when it fights nothing. */
  update(dt: number, holds: boolean, target: number | null, fired: boolean): void {
    const { kind } = this;
    const [wasX, wasZ] = [this.x, this.z];
    this.since += dt;
    if (fired) {
      if (this.since < BEAT.most * 1.3) this.beat = clamp(this.since, BEAT.least, BEAT.most);
      this.since = 0;
    }
    if (target !== null) this.bearing = target;
    this.weight += ((holds ? 1 : 0) - this.weight) * (1 - Math.exp(-(holds ? 1.6 : 3.2) * dt));
    this.attack += ((target !== null ? 1 : 0) - this.attack) * (1 - Math.exp(-2.2 * dt));
    const fights = this.attack;

    const before = this.phase;
    // Shots fall on the two ends of the way in, nose on the target: the round keeps time with the gun.
    this.phase += lerp(WAIT_PACE[kind], Math.PI / this.beat, fights) * dt;
    if (fired && target !== null) {
      const off = Math.round((this.phase - LATE) / Math.PI) * Math.PI + LATE - this.phase;
      this.phase += off * 0.35;
    }
    this.breaking = kind === 'jet' && fights > 0.6 && Math.floor(this.phase / Math.PI) !== Math.floor(before / Math.PI) && Math.sin(this.phase) < 0;

    const size = PATTERN[kind] * this.weight;
    const round = this.phase + (kind === 'jet' ? LINGER * fights * Math.cos(this.phase) : 0);
    const [cos, sin] = [Math.cos(round), Math.sin(round)];
    const face = this.bearing ?? 0;
    const [c, s] = [Math.cos(face), Math.sin(face)];
    // Waiting: a circle. Fighting: jets run in along the bearing, helicopters weave across it.
    const along = -cos * (kind === 'jet' ? RUN.long : lerp(1, 0.35, fights));
    const across = sin * (kind === 'jet' ? lerp(1, RUN.wide, fights) : 1);
    this.x = (along * c - across * s) * size;
    this.z = (along * s + across * c) * size;
    this.vx = dt > 0 ? (this.x - wasX) / dt : 0;
    this.vz = dt > 0 ? (this.z - wasZ) / dt : 0;
    const steep = kind === 'jet' ? Math.max(0, Math.sin(this.phase)) : this.since < 1.6 ? 1 : 0;
    this.dive += (steep * fights - this.dive) * (1 - Math.exp(-4 * dt));
  }

  /** Way the nose points on the pattern, in radians; null when the aircraft should look where it otherwise would. */
  nose(target: number | null): number | null {
    if (this.weight < 0.35) return null;
    if (this.kind === 'helicopter') return target;
    const course = Math.atan2(this.vz, this.vx);
    if (target === null) return course;
    // On the way in it lines up; on the break it follows its turn.
    const d = Math.atan2(Math.sin(target - course), Math.cos(target - course));
    return course + d * this.attack * clamp(Math.sin(this.phase) * 1.5 + 1, 0, 0.9);
  }
}
