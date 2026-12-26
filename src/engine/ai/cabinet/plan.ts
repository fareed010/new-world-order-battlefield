/** What the bots of one side agree on. It is part of the bot's digest, because it decides what comes next. */
import { AIM_IDS, type AimId } from '@/config/theatre';
import type { EntityId } from '@/shared/types';
import { hashInt } from '../../math';

export interface CabinetPlan {
  aim: AimId | null;
  /** The enemy the last attack went to, and when. */
  targetId: EntityId | null;
  tick: number;
  /** The Navy's own last attack, when it did not follow the Air Forces'. */
  navyTick: number;
}

export const newPlan = (): CabinetPlan => ({ aim: null, targetId: null, tick: -1, navyTick: -1 });

export function hashPlan(h: number, p: CabinetPlan): number {
  for (const n of [p.aim === null ? -1 : AIM_IDS.indexOf(p.aim), p.targetId ?? -1, p.tick, p.navyTick]) h = hashInt(h, n);
  return h;
}
