/** The rules of World Crisis in numbers: seats, money and the clock (docs/theatre-design.md). All integers, times in ticks. */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, SERVICE_CHAIRS } from './chairs';
import type { AIDifficultyId } from '@/shared/types';
import type { AimId, AskId, SideSpec, WillCause } from './types';

/** A running match can be joined until this tick (14 minutes): later there is too little left to play. */
export const JOIN_UNTIL_TICK = 16_800;
/** People in one room. */
export const CRISIS_MAX_PLAYERS = 16;

export const INCOME_TICKS = 100;
export const HOMELAND_INCOME = 150;
/** The longer the war, the more of its economy works for it: what the homeland gives from each tick on. */
export const WAR_ECONOMY: readonly { from: number; credits: number }[] = Object.freeze([
  { from: 20_400, credits: 240 },
  { from: 14_400, credits: 190 },
  { from: 0, credits: HOMELAND_INCOME },
]);
/**
 * Interceptors and repairs have a line of their own beside the purses: so much each payday, up to `most`. When it is empty the Defence
 * purse pays, but never below `purseKeeps`: its Minister can always decide on something.
 */
export const UPKEEP = Object.freeze({ income: 70, start: 1_000, most: 2_000, purseKeeps: 700 });
export const PACT_INCOME = 20;
export const SUPPLY_INCOME = 30;
/** A purse holds no more than this; what it would get beyond stays in the treasury. */
export const PURSE_MAX = 12_000;
/** SET_BUDGET.shares at the start, in the order of SERVICE_CHAIRS. */
export const DEFAULT_SHARES: readonly number[] = Object.freeze([16, 9, 13, 20, 6, 6]);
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
export const TIME_LIMIT_MARGIN = 50;

/** What a loss takes from the will of who suffers it. Units: their cost / divisor, structures: / baseDivisor, at least 1, unless listed. */
export const WILL = Object.freeze({
  divisor: 150,
  baseDivisor: 130,
  byType: Object.freeze({ command_centre: 50, fleet_anchorage: 110, carrier: 180, sam_point: 1, sam_medium: 2, sam_long: 4 }) as Readonly<Record<string, number>>,
  /** A base lent by a neighbour is not the own soil: this share of its worth. */
  lentPct: 40,
  /** Each tenth of its strength that a carrier loses: everybody sees it burn. */
  carrierTenth: 10,
  aircraft: 10,
  raidHelo: 7,
  crewLost: 15,
  crewHome: 25,
  /** A base sabotaged at home, or wherever it stands: nobody feels safe. */
  sabotaged: 12,
  grantLost: 4,
  /** Every neighbour that opens its bases to the enemy takes this from a side, every `hostedTicks`, and `garrisoned` where his troops stand guard: the world takes sides. */
  hosted: 1,
  garrisoned: 3,
  hostedTicks: 1_000,
  aimTaken: 113,
  aimReached: 100,
  /** What the enemy's losses in the field and in the air give back, percent. */
  gainPct: 30,
});
export const aimTakenOf = (side: Pick<SideSpec, 'aimTaken'>): number => side.aimTaken ?? WILL.aimTaken;
/** Troops beside an own or a lent base clear and patch it for nothing: with `units` of them within the distance it wins back so much of its strength every so often. */
export const TROOPS_MEND = Object.freeze({ units: 2, withinTiles: 6, permille: 40, everyTicks: 100 });
/** Losses that lift the other side's will. */
export const WILL_GAIN_CAUSES: readonly WillCause[] = Object.freeze(['forces', 'bases']);
/** War weariness: from `from` on this much every WEARINESS_TICKS. */
export const WEARINESS_TICKS = 200;
export const WEARINESS: readonly { from: number; will: number }[] = Object.freeze([
  { from: 25_200, will: 8 },
  { from: 20_400, will: 5 },
  { from: 14_400, will: 2 },
]);
/** Below this a side is told that its will is nearly gone. */
export const LOW_WILL = 300;

/** A lost crew waits this long to be found, and this many lost aircraft in a hundred leave one. */
export const CREW_TICKS = 2_400;
export const CREW_CHANCE_PCT = 35;

export interface AimSpec {
  name: string;
  /** What to do, in one sentence. */
  text: string;
  /** Ticks it must be fulfilled in all; 0 = it is counted another way. */
  ticks: number;
}
export const AIMS: Readonly<Record<AimId, AimSpec>> = Object.freeze({
  strait: { name: 'Hold the strait', text: 'Keep the enemy out of the narrow sea lane for four minutes in all.', ticks: 4_800 },
  disarm: { name: 'Disarm', text: 'Destroy most of the bases, ships and launchers the enemy strikes with.', ticks: 0 },
  blockade: { name: 'Blockade', text: "Stop a third of the enemy's trade for four minutes in all.", ticks: 4_800 },
  coalition: { name: 'Coalition', text: 'Have enough neighbours open their bases to you for four minutes in all.', ticks: 4_800 },
  foothold: { name: 'Foothold', text: 'Hold a sea post on the enemy coast for two minutes in all.', ticks: 2_400 },
  expel: { name: 'Expel', text: 'Leave the enemy with the bases of three neighbours at most for three minutes in all.', ticks: 3_600 },
});
/** Time counts towards an aim from here on: before it, whoever starts nearer would only have to stand still. */
export const AIM_COUNT_FROM_TICK = 3_600;
/** Without a choice by then the first aim of the list is taken. */
export const AIM_CHOICE_TICKS = 1_200;
export const AIM_CHANGE_TICKS = 1_800;
/** An aim that has not come nearer for this long is stuck. */
export const AIM_STUCK_TICKS = 1_800;
/** Aims are looked at on ticks divisible by this. */
export const AIM_STEP_TICKS = 20;
/** From this progress on both sides know it. */
export const AIM_KNOWN_PCT = 50;
/** 'disarm': this share of what the enemy began with. */
export const DISARM_PCT = 36;
export const STRIKE_TYPES: readonly string[] = Object.freeze(['air_base', 'missile_garrison', 'fleet_anchorage', 'carrier', 'destroyer', 'ballistic_launcher', 'cruise_launcher', 'drone_launcher']);
/** 'blockade': exports and pacts bring less than this share of what they would if nothing stood in their way. */
export const BLOCKADE_PCT = 70;
export const COALITION_STATES = 3;
export const coalitionOf = (side: Pick<SideSpec, 'coalition'>): number => side.coalition ?? COALITION_STATES;
/** 'expel': the enemy has the bases of no more neighbours than this. */
export const EXPEL_STATES = 3;

export const PEACE = Object.freeze({
  fromTick: 6_000,
  openTicks: 900,
  betweenTicks: 2_400,
  /** A truce is open while the wills are no further apart. */
  truceWithin: 300,
  /** Only a side with less will than this can accept that it lost. */
  demandUnder: 300,
});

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
/** What a fleet is made of, beside its carrier. */
export const isWarship = (typeId: string): boolean => typeId !== 'carrier' && typeId in LANE_WEIGHTS;
/** Each own minefield in it. */
export const MINEFIELD_LANE_WEIGHT = 1;
/** Mines and troops on the shore close a lane, but only ships hold it: time counts for whoever has ships of `own` weight there, while the enemy has none of `enemy` weight. A single boat stops the clock. */
export const LANE_HOLD = Object.freeze({ own: 2, enemy: 1 });
/** Ground troops on the shore, no further than `beyondTiles` from the lane: every `units` of them weigh 1, up to `most`. They tip a lane, but cannot close it alone. */
export const SHORE = Object.freeze({ beyondTiles: 4, units: 2, most: 2 });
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
/** The largest part of what is loaded that one attack of a bot uses, percent, by level. */
export const BOT_ATTACK_PCT: Readonly<Record<AIDifficultyId, number>> = Object.freeze({ easy: 40, medium: 60, normal: 80, hard: 100 });
