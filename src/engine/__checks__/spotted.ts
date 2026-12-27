import type { PlayerId } from '@/shared/types';
import type { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S } from '../types';

/**
 * The nation has this target in sight at this moment, as if a scout stood by: for checks that put an attacker down far from
 * what it is to attack (ATTACK needs a target that was seen, SIM_VERSION 111). Gives the id back, for the command.
 */
export function spotted(sim: Simulation, playerId: PlayerId, targetId: number): number {
  const t = sim.getEntity(targetId);
  if (t) sim.getVisibility(playerId)[Math.floor(t.y / S) * sim.state.width + Math.floor(t.x / S)] = 2;
  return targetId;
}
