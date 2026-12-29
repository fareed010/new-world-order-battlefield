/**
 * What a drone's camera does: how high it flies, how far the horizon is up the picture, how it leans and what it widens by.
 * The numbers are those of the trial in docs/loops/263-native-weapons-and-fpv.md ("What the trial showed").
 */

import { MathUtils } from 'three';

/** Tiles over the ground, seconds it looks ahead for roofs, room over a roof, and the least it ever has over anything. */
export const SKIM = { height: 0.45, ahead: 1.2, over: 0.28, least: 0.1, step: 0.3, wide: 0.14 } as const;
/** How fast it takes a new height (per second): up, up when a roof is near, and down. It starts and stops gently. */
const RISE = { up: 4.2, most: 13, down: 2.6, inTime: 3.4 } as const;
/** Degrees across, more with the boost, and never more from top to bottom. */
export const LENS = { across: 95, boost: 8, tall: 75 } as const;
/** The horizon stands this share of half the picture over its middle: at the lower edge of the upper third. */
const HORIZON = 0.33;
export const BANK = MathUtils.degToRad(25);
/** A full turn of the drone (4/256 of a circle a tick), radians per second: that leans it all the way. */
const FULL_TURN = (4 * 20 * Math.PI) / 128;

/** The height of a drone over what is under it and before it. `top` = the highest solid thing at a place. */
export class Skim {
  y = 0;
  private speed = 0;
  private fresh = true;

  /** The next flight begins at its own height. */
  forget(): void {
    this.fresh = true;
  }

  update(dt: number, x: number, z: number, nose: number, look: number, tilesPerS: number, ground: (x: number, z: number) => number, top: (x: number, z: number) => number): number {
    const here = ground(x, z);
    let goal = here + SKIM.height;
    let soon: number = SKIM.ahead;
    const v = Math.max(1, tilesPerS);
    const turn = Math.atan2(Math.sin(look - nose), Math.cos(look - nose));
    // It is on its way from where the nose points to where the look does: anything between may come under it.
    for (let d = 0; d <= v * SKIM.ahead; d += SKIM.step) {
      for (let k = 0; k <= 1; k += 0.5) {
        const yaw = nose + turn * k;
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        for (let a = -1; a <= 1; a++) {
          const [ax, az] = [x + c * d - s * a * SKIM.wide, z + s * d + c * a * SKIM.wide];
          const need = Math.max(top(ax, az) + SKIM.over, ground(ax, az) + SKIM.height * 0.8);
          goal = Math.max(goal, need);
          if (need > this.y + 0.02) soon = Math.min(soon, d / v);
        }
      }
    }
    if (this.fresh) {
      this.fresh = false;
      this.speed = 0;
      this.y = goal;
      return this.y;
    }
    // A spring without overshoot, stiffer the sooner the roof comes.
    const w = goal > this.y ? MathUtils.clamp(RISE.inTime / Math.max(0.05, soon), RISE.up, RISE.most) : RISE.down;
    const off = this.y - goal;
    const pull = (this.speed + w * off) * dt;
    const keep = Math.exp(-w * dt);
    this.speed = (this.speed - w * pull) * keep;
    this.y = goal + (off + pull) * keep;
    const least = Math.max(top(x, z), here) + SKIM.least;
    if (this.y < least) {
      this.y = least;
      this.speed = Math.max(0, this.speed);
    }
    return this.y;
  }
}

/** Field of view from top to bottom, degrees, for so many degrees across on a picture of this shape. */
export function lensFor(aspect: number, widened: number): number {
  const across = MathUtils.degToRad(LENS.across + widened);
  return Math.min(LENS.tall, MathUtils.radToDeg(2 * Math.atan(Math.tan(across / 2) / aspect)));
}

/** How far down the camera looks for the horizon to stand in the upper third (radians, negative). */
export const tiltFor = (fov: number): number => -Math.atan(Math.tan(MathUtils.degToRad(fov) / 2) * HORIZON);

export const bankFor = (turn: number): number => MathUtils.clamp(turn / FULL_TURN, -1, 1) * BANK;
