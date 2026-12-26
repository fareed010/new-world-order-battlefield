/** Neighbours in World Crisis (docs/theatre-design.md, section 12): what they grant, and what changes how they stand. Integers, times in ticks. */
import type { GrantLevel } from './types';

/** Standing is held within -STANDING_MAX..STANDING_MAX. */
export const STANDING_MAX = 100;

/** The standing each level of a grant needs, by level. */
export const GRANT_NEEDS: Readonly<Record<GrantLevel, number>> = Object.freeze({ 0: -STANDING_MAX, 1: 25, 2: 45, 3: 65 });
/** A grant holds until standing falls this far below what it needs; then it ends after GRANT_NOTICE_TICKS, unless the standing recovers. */
export const GRANT_SLACK = 15;
export const GRANT_NOTICE_TICKS = 1_200;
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
