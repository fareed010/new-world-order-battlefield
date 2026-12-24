/**
 * Bigger fights (globe loop 109, SIM_VERSION 93; MatchConfig.bigFights): every number behind larger armies that hold a
 * line, and behind a tank a player can keep alive by playing well. Pure integer data; percentages: 100 = unchanged.
 * Both sides of every fight have all of it. `npm run fights` shows what a change here does.
 */

import type { UnitStatModifier } from './countries';
import type { UnitCategory } from './units';

const ARMY: readonly UnitCategory[] = ['infantry', 'vehicle', 'aircraft'];

/** Every nation's armed land and air units: more of them for the same money and time, and each lasts longer. */
export const ARMY_MODIFIERS: readonly UnitStatModifier[] = [
  { label: 'Bigger fights: armies cost 25% less', scope: { categories: ARMY }, stat: 'cost', pct: 75 },
  { label: 'Bigger fights: armies train 30% faster', scope: { categories: ARMY }, stat: 'buildTimeTicks', pct: 70 },
  { label: 'Bigger fights: army HP +25%', scope: { categories: ARMY }, stat: 'hp', pct: 125 },
];

export const BIG_FIGHTS = {
  /** Armed structures' damage, so that a defence holds as long against these units as before. */
  defenceDamagePct: 125,
  /** Damage by the side of a vehicle that a shot fired straight meets, whoever fires it; a driver's own bonus replaces it where larger. */
  frontDamagePct: 80,
  flankDamagePct: 100,
  rearDamagePct: 140,
  /**
   * Choosing whom to shoot at: beside the distance, every one of its own side beyond `shareFree` already aiming at a target
   * makes it look this much farther away (subtiles), as do smoke and carrying no weapon.
   */
  shareFree: 2,
  shareStep: 224,
  smokeStep: 1024,
  unarmedStep: 512,
  /** A gun that fires in an arc sees a moving driven unit this much farther away (subtiles). */
  movingStep: 1024,
  /** So many go after somebody who shoots at them from out of their reach; the rest stay in the fight they are in. */
  answerMost: 4,
  /** A vehicle on its own orders backs away from an armed enemy nearer than this share of its reach, front to him. */
  standOffPct: 60,
  /** More room between units that stand and fire, and how far they step for it: a line, not a clump. */
  standRoomPct: 135,
  standSearchTiles: 5,
  /**
   * A heavy shell aimed at a unit somebody drives is this long in the air (SimState.incoming). It is aimed so far ahead on the
   * unit's present course, percent of the way it makes by then: it misses whoever turns or brakes, not whoever just drives on. */
  shellTicks: 28,
  shellLeadPct: 85,
  /** Field repair: a unit that was not hit, did not fire and kept its driver for quietTicks mends by itself. */
  repair: { quietTicks: 160, everyTicks: 10, permille: 10 },
} as const;
