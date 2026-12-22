/** A shot on its way: how long it flies, and how near it comes to somebody it was not meant for. In tiles and seconds. */

import type { WarheadId } from '@/config/units';

export { SOUND_SPEED } from '@/app/audio/space';

/** Flight of a shot over `reach` tiles, as fx/ draws it. */
export function flightS(warhead: WarheadId, reach: number): number {
  switch (warhead) {
    case 'small_arms':
      return reach / 42;
    case 'cannon':
      return reach / 34;
    case 'ap_rocket':
      return 0.14 + reach * 0.05;
    case 'he_shell':
      return 0.34 + reach * 0.045;
  }
}

/** Between the order that calls down a strike and the blow: beams aim, bombs fall. The damage itself is at once. */
export const STRIKE_WARNING_S = 0.4;

export interface Pass {
  /** Nearest point of the path, its distance, and the share of the way flown by then. */
  x: number;
  z: number;
  miss: number;
  along: number;
}

/** How the path from (ax, az) to (bx, bz) passes (x, z), written to `out`. */
export function passing(ax: number, az: number, bx: number, bz: number, x: number, z: number, out: Pass): Pass {
  const [dx, dz] = [bx - ax, bz - az];
  out.along = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / Math.max(1e-4, dx * dx + dz * dz)));
  out.x = ax + dx * out.along;
  out.z = az + dz * out.along;
  out.miss = Math.hypot(out.x - x, out.z - z);
  return out;
}

/** Tiles off its path at which a shot is felt by whoever it passes, and from the place a shell bursts. */
const FELT = { path: 1.1, burst: 2.4 } as const;

/** 0..1: how close a shot meant for somebody else came. Bullets and rockets as they pass, shells where they burst. */
export function closeness(warhead: WarheadId, damage: number, p: Readonly<Pass>, burst: number): number {
  const past = p.along > 0.12 && warhead !== 'he_shell' ? 1 - p.miss / FELT.path : 0;
  const near = warhead === 'small_arms' ? 0 : 1 - burst / FELT.burst;
  return Math.max(0, past, near) * Math.min(1, 0.35 + damage / 120);
}
