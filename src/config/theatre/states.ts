/** Neighbours in World Crisis (docs/theatre-design.md, section 12): what they grant, and what changes how they stand. Integers, times in ticks. */
import { CHAIR_FINANCE, CHAIR_PRESIDENT } from './chairs';
import type { DealId, GrantLevel, StateSpec } from './types';

/** Standing is held within -STANDING_MAX..STANDING_MAX. */
export const STANDING_MAX = 100;

/** The standing each level of a grant needs, by level. */
export const GRANT_NEEDS: Readonly<Record<GrantLevel, number>> = Object.freeze({ 0: -STANDING_MAX, 1: 25, 2: 45, 3: 65 });
/** What a level needs in this state: a wary one opens its sky like any other, but not its bases. */
export const grantNeeds = (spec: Pick<StateSpec, 'wary'>, level: GrantLevel): number => GRANT_NEEDS[level] + (level >= 2 ? (spec.wary ?? 0) : 0);
/** A grant holds until standing falls this far below what it needs; then it ends after GRANT_NOTICE_TICKS, unless the standing recovers. */
export const GRANT_SLACK = 15;
export const GRANT_NOTICE_TICKS = 1_200;
/** Whatever happens, bases stay open this long after a state opened them, notice included; a state that may change camps keeps to it for `swing`. */
export const GRANT_KEPT_TICKS = Object.freeze({ firm: 6_000, swing: 3_600 });
/** What an ally that is no swing state holds against its guest counts for this much, percent. */
export const FIRM_FAULT_PCT = 50;
/** A state whose bases are all destroyed has built them again after this long. */
export const REBUILD_TICKS = 3_600;
/** Ground troops of a guest: with `units` of them in a state it feels safe. It bears `slack` more before it asks him to leave, and does not blame him for strikes on his bases there. */
export const GARRISON = Object.freeze({ units: 2, slack: 15 });

/** One envoy of a side travels at a time. Each further one to the same state brings `less` less, but at least `least`. */
export const ENVOY = Object.freeze({ ticks: 600, gain: 12, less: 3, least: 3 });
/** The President warns a state against the enemy, one state each `everyTicks`. */
export const WARN = Object.freeze({ everyTicks: 1_200, enemy: 8, own: 4 });

/** SEND_AID.tier. One gift to a state each AID_EVERY_TICKS, from the treasury. */
export const AID_TIERS: readonly { cost: number; standing: number }[] = Object.freeze([
  { cost: 500, standing: 5 },
  { cost: 1_000, standing: 9 },
  { cost: 2_000, standing: 15 },
]);
export const AID_EVERY_TICKS = 1_200;

/** A pact is signed at `needs` and torn up when standing falls below 0. While it runs it lifts standing up to `upTo`. */
export const PACT = Object.freeze({ needs: 10, most: 6, everyTicks: 600, gain: 1, upTo: 60 });

/** What a side's acts cost it with the state they happen in, and with every other state. */
export const OFFENCE = Object.freeze({
  /** An impact on a state's own ground or base, aimed at nobody who fights. */
  struck: Object.freeze({ here: 25, elsewhere: 6 }),
  /** A strike on the enemy where a state has let him in; `userPct`: the enemy, who brought the war there, loses this share of it. */
  guestStruck: Object.freeze({ here: 4, userPct: 50 }),
  /** A flight group through its airspace without leave. */
  overflown: Object.freeze({ here: 3 }),
  /** The two above together cost no more with one state in a minute. */
  mostAMinute: 12,
  /** Ground units on its soil without a base grant. */
  trespass: Object.freeze({ here: 3, elsewhere: 1, everyTicks: 100 }),
  /** Own mines in the lane it lives by. */
  mined: Object.freeze({ here: 2, everyTicks: 600 }),
});
/** Standing moves one towards where it began this often. */
export const DRIFT_TICKS = 1_200;
/** Own units this near a base of a state at supply level are repaired. */
export const SUPPLY_REPAIR_TILES = 6;

export interface DealSpec {
  /** Who answers. */
  chair: number;
  /** Which states come with it: hosts of the side, its trade partners, wary ones, or whoever does not host. */
  from: 'host' | 'partner' | 'wary' | 'other' | 'quarrel';
  /** Credits of the treasury at once, and later. */
  now: number;
  later: number;
  laterTicks: number;
  /** Standing after a yes, and when nobody answers in time. */
  yes: number;
  no: number;
  /** Will a yes gives. */
  will: number;
}
/** A neighbour's question. It is accepted with ACCEPT_DEAL; not to answer is an answer too. */
export const DEALS: Readonly<Record<DealId, DealSpec>> = Object.freeze({
  upkeep: { chair: CHAIR_PRESIDENT, from: 'host', now: -400, later: 0, laterTicks: 0, yes: 6, no: -4, will: 0 },
  distance: { chair: CHAIR_PRESIDENT, from: 'other', now: 500, later: 0, laterTicks: 0, yes: -6, no: 0, will: 0 },
  mediate: { chair: CHAIR_PRESIDENT, from: 'wary', now: -300, later: 0, laterTicks: 0, yes: 3, no: 0, will: 8 },
  quarrel: { chair: CHAIR_PRESIDENT, from: 'quarrel', now: -500, later: 0, laterTicks: 0, yes: 22, no: 0, will: 0 },
  loan: { chair: CHAIR_FINANCE, from: 'partner', now: 1_000, later: -1_150, laterTicks: 1_800, yes: 0, no: 0, will: 0 },
  supplies: { chair: CHAIR_FINANCE, from: 'partner', now: -400, later: 600, laterTicks: 1_200, yes: 2, no: 0, will: 0 },
});
/**
 * In each match one firm friend of each side falls out with it, at a tick of the seed: over the rent of a base, or over oil. Its goodwill
 * falls by `friend` and to `friendMost` at least, so that it closes its bases unless it is won back; the other side starts from `otherLeast`; `home` stays for good, and the first President to answer it with DEALS.quarrel within `openTicks` has it.
 */
export const QUARREL = Object.freeze({ from: 4_800, spread: 8_400, friend: 30, friendMost: 0, other: 20, otherLeast: 30, home: 30, openTicks: 1_200 });
/** A side hears a new question to each of the two chairs this often, and may answer it for `openTicks`. */
export const DEAL_TIMES = Object.freeze({ everyTicks: 500, openTicks: 400, fromTick: 300 });
/** Who cannot pay a debt when it is due loses this much standing and the pact with the lender; what is missing is taken from his income, at most this share of it, percent, until it is paid. */
export const DEFAULT_COST = 8;
export const DEBT_PCT = 50;
