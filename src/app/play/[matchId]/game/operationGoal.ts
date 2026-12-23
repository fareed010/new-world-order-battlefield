/** How an operation's goal reads during the battle and on the results card. Pure. */
import type { ObjectiveStatus } from '@/engine/objective';
import { TICK_RATE_HZ } from '@/shared/types';

const clock = (ticks: number) => {
  const s = Math.ceil(ticks / TICK_RATE_HZ);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The line under the goal: what is left, and what stands in the way. */
export function goalProgress({ goal, ticks, count }: ObjectiveStatus): string {
  if (goal.kind === 'survive') return `${clock(goal.ticks - ticks)} to go`;
  if (goal.kind === 'destroy') return `${count} still standing`;
  const left = `${clock(goal.ticks - ticks)} to go`;
  if (count >= goal.count) return `Held: ${left}`;
  return `${goal.count > 1 ? `${count} of ${goal.count} held` : 'Not held'}, ${left}`;
}

/** 0..1, or null for a goal without a clock. */
export const goalShare = ({ goal, ticks }: ObjectiveStatus): number | null => (goal.kind === 'destroy' ? null : Math.min(1, ticks / goal.ticks));

/** Why the battle was won. */
export function goalWonText({ goal }: ObjectiveStatus): string {
  if (goal.kind === 'survive') return `You held out for ${goal.ticks / TICK_RATE_HZ / 60} minutes.`;
  if (goal.kind === 'destroy') return 'No rival Construction Yard is left.';
  return `You held your ground for ${goal.ticks / TICK_RATE_HZ / 60} minutes.`;
}
