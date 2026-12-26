/** Where a flight is in the air: on the ground of the map as the simulation has it, and how high, which is for the eye alone. */

import type { FlightKind } from '@/config/theatre';
import { SUBTILES_PER_TILE } from '@/engine';
import type { CrisisFlight } from './crisis';

/** Tiles over the ground on the way. Ballistic and hypersonic missiles climb and fall in an arc instead. */
const CRUISE: Readonly<Record<FlightKind, number>> = { drone: 1.5, cruise: 1.5, ballistic: 0, hypersonic: 0, recon_drone: 5, strike_jet: 6, fighter: 6, raid_helo: 2.2 };
/** Tiles over which it climbs from its launcher, and comes down at the end. */
const CLIMB: Readonly<Record<FlightKind, number>> = { drone: 3, cruise: 2.5, ballistic: 1, hypersonic: 1, recon_drone: 9, strike_jet: 8, fighter: 8, raid_helo: 2.5 };
const DIVE: Readonly<Record<FlightKind, number>> = { drone: 3.2, cruise: 2.4, ballistic: 1, hypersonic: 1, recon_drone: 9, strike_jet: 9, fighter: 9, raid_helo: 2.5 };
/** How high a bomber still is over its target. */
const BOMBS_FROM = 3;
/** Radius of the circle a patrol flies, and the ticks until it is on it. */
const CIRCLE: Readonly<Record<FlightKind, number>> = { drone: 3, cruise: 3, ballistic: 3, hypersonic: 3, recon_drone: 4, strike_jet: 5, fighter: 5, raid_helo: 1.4 };
const ONTO_CIRCLE = 60;
/** Subtiles a tick, for the circle; as the rules have it for the way. */
const SPEED: Readonly<Record<FlightKind, number>> = { drone: 34, cruise: 72, ballistic: 128, hypersonic: 200, recon_drone: 44, strike_jet: 88, fighter: 104, raid_helo: 52 };

/** Spent where it strikes; the others come home. */
export const spent = (kind: FlightKind): boolean => kind === 'drone' || kind === 'cruise' || kind === 'ballistic' || kind === 'hypersonic';
export const arcs = (kind: FlightKind): boolean => kind === 'ballistic' || kind === 'hypersonic';

/** Height of the arc over a leg of `far` tiles; 0 = it flies level. */
export function arcOf(kind: FlightKind, far: number): number {
  if (kind === 'ballistic') return Math.min(26, 4 + far * 0.24);
  return kind === 'hypersonic' ? Math.min(12, 3 + far * 0.09) : 0;
}

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** Whether this leg ends at the target, and not at a turning point on the way there. */
export const lastLeg = (f: CrisisFlight): boolean => Math.abs(f.x1 / SUBTILES_PER_TILE - f.target.x - 0.5) < 2.6 && Math.abs(f.y1 / SUBTILES_PER_TILE - f.target.y - 0.5) < 2.6;

/** Whether a flight that is gone at `tick` has struck, and was not shot down or lost from sight on its way. */
export const struck = (f: CrisisFlight, tick: number): boolean => spent(f.kind) && f.phase === 'out' && lastLeg(f) && f.legEnd <= tick + 1;

export interface FlightPoint {
  x: number;
  z: number;
  /** Tiles over the ground, or over the line from launcher to target where it flies an arc. */
  high: number;
  yaw: number;
  /** Share of the leg behind it. */
  k: number;
}
export const newPoint = (): FlightPoint => ({ x: 0, z: 0, high: 0, yaw: 0, k: 0 });

/** The middle of a flight at `tick`, which may lie between two ticks. `flown`: tiles from its launcher, Infinity where that is not known. */
export function flightAt(f: CrisisFlight, tick: number, flown: number, out: FlightPoint): FlightPoint {
  const [ax, az, bx, bz] = [f.x0 / SUBTILES_PER_TILE, f.y0 / SUBTILES_PER_TILE, f.x1 / SUBTILES_PER_TILE, f.y1 / SUBTILES_PER_TILE];
  const far = Math.hypot(bx - ax, bz - az);
  const k = f.phase === 'ready' ? 0 : f.legEnd > f.legStart ? Math.min(1, Math.max(0, (tick - f.legStart) / (f.legEnd - f.legStart))) : 1;
  out.k = k;
  out.x = ax + (bx - ax) * k;
  out.z = az + (bz - az) * k;
  if (far > 0.01) out.yaw = Math.atan2(bz - az, bx - ax);
  const arc = arcOf(f.kind, far);
  if (arc > 0) {
    out.high = arc * 4 * k * (1 - k);
    return out;
  }
  const top = CRUISE[f.kind];
  if (f.phase === 'loiter') {
    const since = Math.max(0, tick - f.legEnd);
    const r = CIRCLE[f.kind] * smooth(since / ONTO_CIRCLE);
    const a = (since * SPEED[f.kind]) / SUBTILES_PER_TILE / CIRCLE[f.kind];
    out.x = bx + Math.cos(a) * r;
    out.z = bz + Math.sin(a) * r;
    out.yaw = a + Math.PI / 2;
    out.high = top;
    return out;
  }
  const left = far * (1 - k);
  const rise = smooth(flown / CLIMB[f.kind]);
  if (f.phase === 'back') out.high = top * smooth(left / DIVE[f.kind]) * smooth(0.35 + (far * k) / CLIMB[f.kind]);
  else if (!lastLeg(f)) out.high = top * rise;
  else if (f.kind === 'strike_jet') out.high = rise * (BOMBS_FROM + (top - BOMBS_FROM) * smooth(left / DIVE.strike_jet));
  else if (spent(f.kind) || f.kind === 'raid_helo') out.high = top * rise * smooth(left / DIVE[f.kind]);
  else out.high = top * rise;
  return out;
}
