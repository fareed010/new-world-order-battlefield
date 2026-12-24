/** What Field orders ask a player to train next: an army of several kinds, not one cheap unit over and over. Pure. */

import type { WarheadId } from '@/config/units';

/** What a unit is for in an attack. */
export type ArmyRole = 'tank' | 'rocket' | 'siege' | 'foot';
export type ArmyMix = Readonly<Record<ArmyRole, number>>;
export const NO_ARMY: ArmyMix = { tank: 0, rocket: 0, siege: 0, foot: 0 };

/** Shares of the money in a balanced army: tanks hold the line, rockets answer armour and aircraft, artillery outranges defences. */
const SHARES: ArmyMix = { tank: 55, rocket: 18, siege: 20, foot: 7 };
/** The first tanks come before anything else: money in tanks from which the others are asked for. */
const TANKS_FIRST = 2000;

export function armyRole(warhead: WarheadId | string | null, infantry: boolean): ArmyRole {
  if (warhead === 'he_shell') return 'siege';
  if (infantry) return warhead === 'ap_rocket' ? 'rocket' : 'foot';
  return 'tank';
}

/** Money in each role. */
export function armyMix(units: Iterable<{ cost: number; warhead: string | null; infantry: boolean }>): ArmyMix {
  const mix = { ...NO_ARMY };
  for (const u of units) mix[armyRole(u.warhead, u.infantry)] += u.cost;
  return mix;
}

export interface TrainOption {
  id: string;
  cost: number;
  warhead: string | null;
  infantry: boolean;
  /** It can be queued now. */
  available: boolean;
}

/**
 * The unit an army of this mix (with what is queued) lacks most, among those that can be queued now. Null while only
 * soldiers can be paid for though a factory stands: the money is saved for a tank. `rich`: the dearest tank, not the cheapest.
 */
export function nextToTrain<T extends TrainOption>(options: readonly T[], mix: ArmyMix, { rich, factory }: { rich: boolean; factory: boolean }): T | null {
  const of = (role: ArmyRole) => options.filter((o) => o.available && armyRole(o.warhead, o.infantry) === role);
  const cheapest = (list: readonly T[]) => list.reduce<T | null>((a, b) => (!a || b.cost < a.cost ? b : a), null);
  // A buggy is no tank: only a cannon holds the line, where one is to be had.
  const guns = of('tank').filter((o) => o.warhead === 'cannon');
  const line = guns.length ? guns : factory ? [] : of('tank');
  const tank = rich ? line.reduce<T | null>((a, b) => (!a || b.cost > a.cost ? b : a), null) : cheapest(line);
  const pick: Record<ArmyRole, T | null> = { tank, rocket: cheapest(of('rocket')), siege: cheapest(of('siege')), foot: cheapest(of('foot')) };
  if (!factory) return pick.rocket && mix.rocket < mix.foot * 2 ? pick.rocket : (pick.foot ?? pick.rocket);
  if (mix.tank < TANKS_FIRST) return tank;
  let best: ArmyRole | null = null;
  for (const role of Object.keys(SHARES) as ArmyRole[]) if (pick[role] && (!best || mix[role] * SHARES[best] < mix[best] * SHARES[role])) best = role;
  // Without the money for a tank, soldiers alone do not make the army stronger.
  if (best && !tank && best !== 'siege' && mix.tank * (100 - SHARES.tank) < (mix.foot + mix.rocket + mix.siege) * SHARES.tank) return null;
  return best && pick[best];
}
