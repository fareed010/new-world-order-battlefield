/**
 * The eight chairs of a side in World Crisis (docs/theatre-design.md, section 3). Pure data without imports, so that the
 * role tables in src/shared/roles.ts, the relay and the lobby can all read it.
 */

export const CHAIR_PRESIDENT = 1;
export const CHAIR_DEFENCE = 2;
export const CHAIR_FINANCE = 4;
export const CHAIR_GROUND = 8;
export const CHAIR_NAVY = 16;
export const CHAIR_AIR = 32;
export const CHAIR_SPECIAL = 64;
export const CHAIR_INTEL = 128;
export const ALL_CHAIRS = 255;

/** Bits ascending: a chair's place here is its chair index (purses, bot programs). */
export const CHAIR_ORDER: readonly number[] = Object.freeze([
  CHAIR_PRESIDENT,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_NAVY,
  CHAIR_AIR,
  CHAIR_SPECIAL,
  CHAIR_INTEL,
]);

export const CHAIR_KEYS = ['president', 'defence', 'finance', 'ground', 'navy', 'air', 'special', 'intel'] as const;
export type ChairKey = (typeof CHAIR_KEYS)[number];

export const CHAIR_TITLES: Readonly<Record<number, string>> = Object.freeze({
  [CHAIR_PRESIDENT]: 'President',
  [CHAIR_DEFENCE]: 'Defence Minister',
  [CHAIR_FINANCE]: 'Finance Minister',
  [CHAIR_GROUND]: 'Ground Forces',
  [CHAIR_NAVY]: 'Navy',
  [CHAIR_AIR]: 'Air and Missile Forces',
  [CHAIR_SPECIAL]: 'Special Forces',
  [CHAIR_INTEL]: 'Intelligence',
});

/** The same in one word, as the talk and the tabs show it. */
export const CHAIR_SHORT: Readonly<Record<number, string>> = { 1: 'President', 2: 'Defence', 4: 'Finance', 8: 'Ground', 16: 'Navy', 32: 'Air', 64: 'Special', 128: 'Intel' };

/** Which chair a person who asked for none is given: the first of these that is free. */
export const CHAIR_OFFER: readonly number[] = Object.freeze([
  CHAIR_AIR,
  CHAIR_NAVY,
  CHAIR_DEFENCE,
  CHAIR_INTEL,
  CHAIR_GROUND,
  CHAIR_FINANCE,
  CHAIR_SPECIAL,
  CHAIR_PRESIDENT,
]);

/** The six services that get a share of the income, in the order of SET_BUDGET.shares. */
export const SERVICE_CHAIRS: readonly number[] = Object.freeze([CHAIR_DEFENCE, CHAIR_GROUND, CHAIR_NAVY, CHAIR_AIR, CHAIR_SPECIAL, CHAIR_INTEL]);

/** The Finance Minister's place in every list by chair index: his money is the treasury, PlayerState.credits. */
export const TREASURY_INDEX = 2;

/** People one side can seat, and the seats in its config with the bot's. */
export const PEOPLE_PER_SIDE = 8;
export const SEATS_PER_SIDE = PEOPLE_PER_SIDE + 1;
/** The bot seat's join order: behind every person's. */
export const BOT_SEAT_ORDER = 99;

/** 0..7 for one chair bit, -1 for anything else. */
export function chairIndex(chair: number): number {
  return CHAIR_ORDER.indexOf(chair);
}

/** The first chair of CHAIR_OFFER within `mask`, or 0. */
export function firstOffered(mask: number): number {
  return CHAIR_OFFER.find((c) => (mask & c) !== 0) ?? 0;
}

/**
 * Who holds which chair at the start: claims stand (an earlier person keeps a contested chair), a person without one gets
 * the first free chair of CHAIR_OFFER, in join order, and the bot holds the rest.
 */
export function cabinetRoles(claims: readonly number[]): { people: number[]; bot: number } {
  let free = ALL_CHAIRS;
  const people = claims.map((c) => {
    const own = c & free;
    free &= ~own;
    return own;
  });
  for (let i = 0; i < people.length; i++) {
    if (people[i] !== 0) continue;
    people[i] = firstOffered(free);
    free &= ~people[i];
  }
  return { people, bot: free };
}
