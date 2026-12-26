/** The rules of World Crisis in numbers: seats, money and the clock (docs/theatre-design.md). All integers, times in ticks. */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, SERVICE_CHAIRS } from './chairs';
import type { AIDifficultyId } from '@/shared/types';
import type { AskId } from './types';

/** A running match can be joined until this tick (14 minutes): later there is too little left to play. */
export const JOIN_UNTIL_TICK = 16_800;
/** People in one room. */
export const CRISIS_MAX_PLAYERS = 16;

export const INCOME_TICKS = 100;
export const HOMELAND_INCOME = 150;
export const PACT_INCOME = 20;
export const SUPPLY_INCOME = 30;
/** A purse holds no more than this; what it would get beyond stays in the treasury. */
export const PURSE_MAX = 12_000;
/** SET_BUDGET.shares at the start, in the order of SERVICE_CHAIRS. */
export const DEFAULT_SHARES: readonly number[] = Object.freeze([20, 12, 17, 26, 8, 7]);
/** Money at the start by chair index; the Finance Minister's entry is the treasury. */
export const START_PURSES: readonly number[] = Object.freeze([0, 3_500, 1_500, 1_000, 1_000, 1_000, 1_500, 1_000]);
export const GRANT_MIN = 100;
export const GRANT_MAX = 5_000;

/** A request to a chair stays open this long; a new one to the same chair replaces it. */
export const REQUEST_TICKS = 1_200;
/** What a 'money' request brings from the treasury, once per chair in MONEY_ASK_TICKS. */
export const MONEY_ASK_CREDITS = 600;
export const MONEY_ASK_TICKS = 1_200;

/** Production speed in percent under SET_PRIORITY. */
export const PRIORITY_PCT = Object.freeze({ first: 140, others: 90, none: 100 });
/** Units a side may have, those aboard included. */
export const MAX_UNITS_PER_SIDE = 60;
/** Structures a side may have bought at a time. */
export const MAX_BOUGHT_STRUCTURES = 24;
/** The free tiles allowed between a new structure and an own finished one. */
export const BUILD_GAP_TILES = 10;
/** Under this share of its hp a base is down: it neither produces nor exports. */
export const DOWN_HP_PCT = 40;

export const WILL_START = 1_000;
/** 25 minutes: the side with more will wins. */
export const TIME_LIMIT_TICKS = 30_000;
/** A smaller difference is a draw. */
export const TIME_LIMIT_MARGIN = 40;

/** SET_BUDGET.shares: six integers 0..100 that sum to at most 100. */
export function validShares(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length === SERVICE_CHAIRS.length &&
    v.every((n) => Number.isInteger(n) && n >= 0 && n <= 100) &&
    (v as number[]).reduce((a, b) => a + b, 0) <= 100
  );
}

/** What a unit weighs in the fight for a sea lane. A lane is closed to a side while the enemy weighs at least LANE_CLOSE_WEIGHT there and more than it. */
export const LANE_WEIGHTS: Readonly<Record<string, number>> = Object.freeze({ carrier: 3, destroyer: 3, submarine: 2, missile_boat: 1 });
export const LANE_CLOSE_WEIGHT = 3;

/** Who can be asked for what (ASK_CHAIR). */
export const ASK_CHAIRS: Readonly<Record<AskId, number>> = Object.freeze({
  strike: CHAIR_AIR | CHAIR_NAVY,
  cover: CHAIR_AIR | CHAIR_NAVY | CHAIR_DEFENCE,
  scout: CHAIR_INTEL,
  land: CHAIR_GROUND,
  hold: CHAIR_GROUND | CHAIR_NAVY,
  raid: CHAIR_SPECIAL,
  money: CHAIR_FINANCE,
  court: CHAIR_PRESIDENT | CHAIR_FINANCE | CHAIR_INTEL,
});
/** Ticks between two thoughts of a bot's chair, by level. */
export const BOT_INTERVAL_TICKS: Readonly<Record<AIDifficultyId, number>> = Object.freeze({ easy: 80, medium: 60, normal: 40, hard: 30 });
