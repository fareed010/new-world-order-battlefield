/** How an operation's goal reads during the battle and on the results card. Pure. */
import type { Simulation } from '@/engine';
import type { ObjectiveStatus } from '@/engine/objective';
import { SUBTILES_PER_TILE, type Entity } from '@/engine/types';
import type { CampaignOperation } from '@/config/campaign';
import { BASE_STRUCTURES } from '@/config/structures';
import { starTask } from '@/lib/campaign';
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

/** The star's line, for as long as it can still be earned. */
export function starLeft(op: CampaignOperation, tick: number): string | null {
  const left = op.starMinutes * 60 * TICK_RATE_HZ - tick;
  return left > 0 ? starTask(op, clock(left)) : null;
}

export interface GoalOrder {
  text: string;
  why: string;
  /** What follows once the army is large enough, where the goal asks to go somewhere. */
  then?: string;
}

/** The last field order in an operation whose goal is not an attack on the rivals; null where attacking them is the goal. */
export function goalOrder(status: ObjectiveStatus | null): GoalOrder | null {
  if (!status || status.goal.kind === 'destroy') return null;
  const { goal, count } = status;
  if (goal.kind === 'survive') return { text: `Keep your army home and hold out: ${goalProgress(status)}`, why: 'Your army and turrets are stronger together. Defeating every rival wins sooner.' };
  const { name } = BASE_STRUCTURES[goal.structureId as keyof typeof BASE_STRUCTURES];
  const sites = goal.count > 1 ? `${goal.count} ${name}s` : `the ${name}`;
  if (count >= goal.count) return { text: `Guard ${sites}: ${clock(goal.ticks - status.ticks)} to go`, why: 'The clock stops while an enemy unit stands beside one. Keep tanks there.' };
  return { text: `Take and hold ${sites}`, why: 'Press Send army in the operation panel. Defeating every rival wins too.', then: `take ${sites}` };
}

/** Where the goal is to hold buildings, the one to take next: the nearest to the nation's start that no friend holds; null while enough are held. */
export function nextGoalSite(sim: Simulation, nationId: string): Readonly<Entity> | null {
  const status = sim.objectiveStatus;
  const me = sim.findPlayer(nationId);
  if (status?.goal.kind !== 'hold' || status.count >= status.goal.count || !me) return null;
  const { structureId } = status.goal;
  const away = (e: Readonly<Entity>) => Math.hypot(e.x / SUBTILES_PER_TILE - me.spawn.x, e.y / SUBTILES_PER_TILE - me.spawn.y);
  return sim.state.entities.filter((e) => e.typeId === structureId && e.hp > 0 && !sim.isAllied(e.ownerId, me.id)).sort((a, b) => away(a) - away(b))[0] ?? null;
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
