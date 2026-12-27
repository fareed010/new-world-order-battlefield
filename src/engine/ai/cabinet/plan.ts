/** What the bots of one side agree on. It is part of the bot's digest, because it decides what comes next. */
import { AIM_IDS, type AimId, type TheatreDefinition } from '@/config/theatre';
import type { EntityId } from '@/shared/types';
import { hashInt } from '../../math';
import type { Mulberry32 } from '../../prng';

export interface CabinetPlan {
  aim: AimId | null;
  /** The enemy the last attack went to, and when. */
  targetId: EntityId | null;
  tick: number;
  /** The Navy's own last attack, when it did not follow the Air Forces'. */
  navyTick: number;
  /** Munitions sent so far, by targetKey (strike.ts): nobody sends everything to one place for a whole war. */
  readonly sent: Map<number, number>;
  /** The next great strike, on a carrier or what is worth as much, is due at this tick; -1 = none is planned. */
  huntAt: number;
  /** That strike is on its way to `targetId`. */
  hunting: boolean;
  /** The neighbour of the other camp this side tries to win over in this match, by its index, or -1. */
  readonly wooed: number;
  /** Where raids failed, and when: the news only go back a short while. */
  burnt: readonly { readonly x: number; readonly y: number; readonly tick: number }[];
  /** From this tick on the fleet sails for the strait: some admirals go early, some let the enemy come first. */
  readonly sails: number;
  /** This President gives in when the war is lost; another lets it run to its end. */
  readonly yields: boolean;
}

/** A plan without a past, for whoever only wants advice. */
export const newPlan = (): CabinetPlan => ({ aim: null, targetId: null, tick: -1, navyTick: -1, sent: new Map(), huntAt: -1, hunting: false, wooed: -1, burnt: [], sails: 0, yields: false });

const FIRST_HUNT_TICK = 3_600;
const HUNT_SPREAD = 2_400;
/** Two states this near to each other in goodwill may still change camps. */
const SWING = 16;
const YIELDS_PCT = 55;
/** Time in a lane counts from minute three: at the earliest the fleet is there well before, at the latest when it begins. */
const SAILS = Object.freeze({ from: 900, spread: 2_100 });

export function plannedBy(rng: Mulberry32, def: TheatreDefinition): CabinetPlan {
  const swing = def.states.flatMap((s, i) => (Math.abs(s.standing[0] - s.standing[1]) <= SWING ? [i] : []));
  return { ...newPlan(), huntAt: FIRST_HUNT_TICK + rng.nextInt(HUNT_SPREAD), wooed: swing.length ? swing[rng.nextInt(swing.length)] : -1, yields: rng.nextInt(100) < YIELDS_PCT, sails: SAILS.from + rng.nextInt(SAILS.spread) };
}

export function hashPlan(h: number, p: CabinetPlan): number {
  for (const n of [p.aim === null ? -1 : AIM_IDS.indexOf(p.aim), p.targetId ?? -1, p.tick, p.navyTick, p.huntAt, p.hunting ? 1 : 0, p.wooed, p.sails, p.yields ? 1 : 0, p.sent.size, p.burnt.length]) h = hashInt(h, n);
  for (const b of p.burnt) h = hashInt(hashInt(hashInt(h, b.x), b.y), b.tick);
  for (const [id, n] of p.sent) h = hashInt(hashInt(h, id), n);
  return h;
}
