/**
 * The last seconds of a match in 3D: time slows while the camera circles the final explosion, then it rises until
 * the Earth is round and the winner's banner spreads over the country. Only the picture slows, never an online
 * match. The player can skip it at any time; the rise then goes on behind the results.
 */

import type { ViewState } from '../game3d/contract';

const ORBIT_MS = 3400;
export const CLIMB_MS = 3000;
const SPREAD_MS = 1500;
/** How long the whole of it holds the results back. */
export const FINALE_MS = ORBIT_MS + CLIMB_MS + SPREAD_MS + 700;

/** Speed of time while the explosion unfolds, and how it makes up for that when nobody can tell. */
const SLOW = 0.3;
const SLOW_MS = 2500;
const MAKE_UP = 1.7;
/** Radians the camera travels round the explosion, and where it does so from, in tiles. */
const SWEEP = 1.35;
const REACH = { from: 8.5, to: 6.6 } as const;
const RISE = { from: 4.6, to: 3.4 } as const;
/** The banner waits until the globe has closed. */
const ROUND = 0.96;

export function paceAt(ageMs: number, skipped: boolean): number {
  if (skipped) return 4;
  if (ageMs < SLOW_MS) return SLOW;
  if (ageMs < ORBIT_MS) return SLOW + ((1 - SLOW) * (ageMs - SLOW_MS)) / (ORBIT_MS - SLOW_MS);
  return MAKE_UP;
}

export class Finale {
  private lag = 0;
  private lastMs: number;
  private skipped = false;
  private climbing = false;
  private roundMs: number | null = null;
  private readonly orbit: NonNullable<ViewState['orbit']>;

  constructor(
    private readonly startMs: number,
    readonly spot: { readonly x: number; readonly y: number },
    /** Direction from the spot to the camera, radians. */
    private readonly yaw: number,
    readonly won: boolean,
    private readonly climb: () => void,
  ) {
    this.lastMs = startMs;
    this.orbit = { x: spot.x, z: spot.y, yaw, reach: REACH.from, rise: RISE.from };
  }

  /** The time to draw at `now`: behind it while the picture is slow. */
  tell(now: number): number {
    const dt = Math.max(0, Math.min(100, now - this.lastMs));
    this.lastMs = Math.max(this.lastMs, now);
    this.lag = Math.max(0, this.lag + dt * (1 - paceAt(now - this.startMs, this.skipped)));
    return now - this.lag;
  }

  /** The time to stamp on what happens at `now`. */
  at(now: number): number {
    return now - this.lag;
  }

  /** The battle still moves, and nothing is drawn over it. */
  playing(now: number): boolean {
    return !this.skipped && now - this.startMs < FINALE_MS;
  }

  skip(): void {
    this.skipped = true;
  }

  /** Before each picture. */
  step(now: number, view: ViewState): void {
    const age = now - this.startMs;
    if (age < ORBIT_MS && !this.skipped) {
      const t = age / ORBIT_MS;
      const { orbit } = this;
      orbit.yaw = this.yaw + SWEEP * t * (1.4 - 0.4 * t);
      orbit.reach = REACH.from + (REACH.to - REACH.from) * t;
      orbit.rise = RISE.from + (RISE.to - RISE.from) * t;
      view.orbit = orbit;
      return;
    }
    view.orbit = null;
    if (!this.climbing) {
      this.climbing = true;
      this.climb();
    }
    if (view.globeBlend >= ROUND) this.roundMs ??= now;
  }

  /** 0..1: how far the banner has spread. */
  spread(now: number): number {
    if (this.roundMs === null) return 0;
    const t = Math.min(1, (now - this.roundMs) / SPREAD_MS);
    return 1 - (1 - t) ** 3;
  }
}
