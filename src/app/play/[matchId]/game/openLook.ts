/** Which way a player who takes a seat looks first: where he is wanted, or as near to that as buildings and rock let him see. */

import { Terrain, type SimState } from '@/engine';

/** Tiles that should be open before the unit, and behind it, where the camera stands. */
const AHEAD = 5;
const BEHIND = 1.75;
/** The middle of the view counts as wide as this, in radians each way. */
const WIDE = 0.2;
const STEP = Math.PI / 12;
/** What a full turn away from the wish costs, against a view that is quite closed. */
const TURNED = 0.9;

type Ground = Pick<SimState, 'width' | 'height' | 'tiles' | 'structureGrid'>;

/** Tiles from a point along a direction to the first building or rock, at most `most`. */
function open({ width, height, tiles, structureGrid }: Ground, x: number, z: number, yaw: number, most: number): number {
  const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
  const own = Math.floor(z) * width + Math.floor(x);
  for (let d = 0.25; d < most; d += 0.25) {
    const [tx, tz] = [Math.floor(x + c * d), Math.floor(z + s * d)];
    if (tx < 0 || tz < 0 || tx >= width || tz >= height) return most;
    const i = tz * width + tx;
    if (i !== own && (structureGrid[i] !== 0 || tiles[i] === Terrain.Rock)) return d;
  }
  return most;
}

/** The yaw nearest to `wish` with a clear view; `far` = tiles to what lies that way, which may itself be a building. */
export function openLook(ground: Ground, x: number, z: number, wish: number, far = Infinity): number {
  const ahead = Math.max(1, Math.min(AHEAD, far - 2));
  let best = wish;
  let most = -Infinity;
  for (let k = 0; k <= 24; k++) {
    const off = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * STEP;
    const yaw = wish + off;
    const before = Math.min(open(ground, x, z, yaw - WIDE, ahead), open(ground, x, z, yaw, ahead), open(ground, x, z, yaw + WIDE, ahead)) / ahead;
    const worth = before + 0.5 * (open(ground, x, z, yaw + Math.PI, BEHIND) / BEHIND) - (TURNED * Math.abs(off)) / Math.PI;
    if (worth <= most) continue;
    most = worth;
    best = yaw;
  }
  return Math.atan2(Math.sin(best), Math.cos(best));
}
