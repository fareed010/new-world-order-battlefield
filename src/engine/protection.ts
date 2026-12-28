/**
 * Active protection (UnitDefinition.guards): the one place that says what is stopped, what that costs and when it is back.
 * Whoever flies something at a unit (a rocket, a drone) passes what it is to Simulation.damage, which asks here.
 */

import type { Incoming, Protection } from '@/config/units';
import type { Entity } from './types';

export interface GuardState {
  /** Charges left at the last hit. */
  left: number;
  /** The tick on which all are back, unless it is hit again before. */
  fullAt: number;
}
interface Guarded {
  guard?: GuardState;
}

/** Charges it has at this tick. Whoever shows them must see the unit. */
export const chargesLeft = ({ guard }: Readonly<Guarded>, p: Protection, tick: number): number => (!guard || tick >= guard.fullAt ? p.charges : guard.left);

/** Ticks until all charges are back; 0 = they are there. */
export const refillLeft = ({ guard }: Readonly<Guarded>, p: Protection, tick: number): number => (guard && chargesLeft({ guard }, p, tick) < p.charges ? guard.fullAt - tick : 0);

/** A unit is hit; `incoming` = by something it may stop. True = stopped, for one charge. Every hit puts off the return of the charges. */
export function meetHit(e: Guarded, p: Protection | undefined, incoming: Incoming | null, tick: number): boolean {
  if (!p) return false;
  const left = chargesLeft(e, p, tick);
  const stops = left > 0 && incoming !== null && p.against.includes(incoming);
  e.guard = { left: stops ? left - 1 : left, fullAt: tick + p.refillTicks };
  return stops;
}

/** The last shot of `shooter` went to this target and was stopped there. For picture, sound and words. */
export const wasStopped = (shooter: Readonly<Pick<Entity, 'lastShotStopped' | 'lastFireTargetId'>> | undefined, targetId: number | null): boolean => shooter?.lastShotStopped === true && shooter.lastFireTargetId === targetId;
