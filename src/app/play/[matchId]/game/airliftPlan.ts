/** What the Airlift can do for a player on a unit right now, for its key, its button and its words alike. Pure TypeScript. */

import { airliftRefusal, canFly, frontOf, landingSpot, type Entity, type Simulation } from '@/engine';
import { airliftUnit, onOwnLand } from '@/engine/airlift';
import { AIRLIFT } from '@/config/supportPowers';
import { TICK_RATE_HZ, type EntityId, type PlayerId, type TilePos } from '@/shared/types';

export type AirliftPlan =
  | { ok: true; unitId: EntityId; spot: TilePos }
  /** `why` answers a key press; `note` stands beside the button; `wait` = whole seconds until it is charged. */
  | { ok: false; why: string; note: string; wait: number };

export function hasAirlift(sim: Simulation, nation: PlayerId): boolean {
  return !!sim.findPlayer(nation)?.techTree.supportPowers.some((p) => p.kind === 'airlift');
}

/**
 * The flight of `unitId` (null = whichever unit goes) to `near`, or to the front without one. `seat` is the player
 * who asks.
 */
export function planAirlift(sim: Simulation, nation: PlayerId, seat: PlayerId, unitId: EntityId | null, near: TilePos | null): AirliftPlan {
  const no = (note: string, why: string, wait = 0): AirliftPlan => ({ ok: false, why, note, wait });
  const me = sim.findPlayer(nation);
  if (!me) return no('not here', 'No Airlift');
  if (!sim.isPowerReady(nation, AIRLIFT.id)) {
    const left = me.powerCooldowns[me.techTree.supportPowers.findIndex((p) => p.id === AIRLIFT.id)] ?? 0;
    const wait = Math.ceil((left * (me.lowPower ? 2 : 1)) / (sim.config.tickRateHz || TICK_RATE_HZ));
    const yard = sim.state.entities.some((e) => e.ownerId === nation && e.kind === 'structure' && e.complete && e.typeId === AIRLIFT.requiresStructure);
    return yard ? no('charging', `Airlift: ready in ${wait} s`, wait) : no('needs a Construction Yard', 'The Airlift needs a Construction Yard');
  }
  if (me.credits < AIRLIFT.cost) return no(`needs $${AIRLIFT.cost}`, `The Airlift costs ${AIRLIFT.cost} credits`);
  const unit = unitId === null ? null : sim.getEntity(unitId);
  if (unitId !== null) {
    if (!unit || !canBeLifted(sim, unit)) return no('land units only', 'Only an armed land unit can fly');
    if (!onOwnLand(sim, me, unit)) return no('from your own land', 'The Airlift picks units up on your own land: drive back there first');
    if (sim.tick - unit.lastHitTick < AIRLIFT.quietTicks) return no('not under fire', 'The Airlift cannot land under fire: break off first');
  }
  const to = near ?? frontOf(sim, nation);
  if (!to) return no('no front yet', 'No front to fly to yet: drive there, or press Esc, then Y, and pick a place');
  const spot = landingSpot(sim, nation, to);
  if (!spot) return no('no safe landing', 'No safe place to land near the front');
  if (unit && !canFly(sim, unit, spot)) return no('already near', `The front is less than ${AIRLIFT.minTiles} tiles away: drive there`);
  const why = airliftRefusal(sim, nation, seat, spot);
  if (why) return no('nobody can fly', why);
  return { ok: true, unitId: unitId ?? airliftUnit(sim, nation, seat, spot)!.id, spot };
}

/** A kind of unit the Airlift takes at all: armed, and it goes by land. */
export function canBeLifted(sim: Simulation, e: Entity): boolean {
  return e.hp > 0 && e.transportId === null && e.layer !== 'air' && !e.naval && !!sim.getUnitDef(e)?.weapon;
}
