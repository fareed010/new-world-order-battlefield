/** How an operation's goal reads during the battle and on the results card. Pure. */
import type { ObjectiveStatus } from '@/engine/objective';
import { BASE_STRUCTURES } from '@/config/structures';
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

/** The last field order in an operation whose goal is not an attack on the rivals; null where attacking them is the goal. */
export function goalOrder(status: ObjectiveStatus | null): { text: string; why: string } | null {
  if (!status || status.goal.kind === 'destroy') return null;
  const { goal, count } = status;
  if (goal.kind === 'survive') return { text: `Keep your army home and hold out: ${goalProgress(status)}`, why: 'Your army and turrets are stronger together. Defeating every rival wins sooner.' };
  const { name } = BASE_STRUCTURES[goal.structureId as keyof typeof BASE_STRUCTURES];
  const sites = goal.count > 1 ? `${goal.count} ${name}s` : `the ${name}`;
  if (count >= goal.count) return { text: `Guard ${sites}: ${clock(goal.ticks - status.ticks)} to go`, why: 'The clock stops while an enemy unit stands beside one. Keep tanks there.' };
  return { text: `Take and hold ${sites}`, why: 'Press Send army in the operation panel. Defeating every rival wins too.' };
}

/** What the attack order says wins, in an operation won by destroying one kind of building. */
export const goalWinText = (status: ObjectiveStatus | null): string | undefined =>
  status?.goal.kind !== 'destroy' ? undefined : status.count === 1 ? 'Destroy the Construction Yard to win.' : 'Destroy every rival Construction Yard to win.';

/** 0..1, or null for a goal without a clock. */
export const goalShare = ({ goal, ticks }: ObjectiveStatus): number | null => (goal.kind === 'destroy' ? null : Math.min(1, ticks / goal.ticks));

/** Why the battle was won. */
export function goalWonText({ goal }: ObjectiveStatus): string {
  if (goal.kind === 'survive') return `You held out for ${goal.ticks / TICK_RATE_HZ / 60} minutes.`;
  if (goal.kind === 'destroy') return 'No rival Construction Yard is left.';
  return `You held your ground for ${goal.ticks / TICK_RATE_HZ / 60} minutes.`;
}
