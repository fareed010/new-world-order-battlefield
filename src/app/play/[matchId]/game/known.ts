/**
 * The units and buildings this player may know of. `sim.state.entities` holds everybody's, also what the fog hides: whatever is
 * shown, said, aimed at or advised must come from one of these two. ESLint counts the raw reads that are left and lets no new
 * one in (`frontline/known-entities`, tools/eslintRules.mjs).
 */
import type { Entity, Simulation } from '@/engine';
import type { PlayerId } from '@/shared/types';
import { isEntityVisibleTo } from './renderer';

type Known = Readonly<Entity>;

/** The nation's own, wrecks of this tick and riders in a transport included. */
export const ownEntities = (sim: Simulation, nationId: PlayerId): Entity[] => sim.state.entities.filter((e) => e.ownerId === nationId);

/** The same match for a bot's program that advises a person, with these own units on an errand: it sends others. The program itself asks only for what the side knows. */
export function withBusy(sim: Simulation, busy: ReadonlySet<number>): Simulation {
  if (!busy.size) return sim;
  const entities = sim.state.entities.map((e) => (busy.has(e.id) && e.order === 'idle' ? { ...e, order: 'move' as const } : e));
  return Object.create(sim, { state: { value: { ...sim.state, entities } } }) as Simulation;
}

/** What the nation sees now, its own included. `vis`: `sim.getVisibility(nationId)`, or what the view shows. */
export const seenEntities = (sim: Simulation, vis: Uint8Array, nationId: PlayerId): Known[] => sim.state.entities.filter((e) => isEntityVisibleTo(sim, vis, nationId, e));
