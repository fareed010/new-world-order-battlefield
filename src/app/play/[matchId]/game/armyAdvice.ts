/** What Field orders ask a player to train next: an army of several kinds, not one cheap unit over and over. Pure. */

import type { WarheadId } from '@/config/units';

/** What a unit is for in an attack. */
export type ArmyRole = 'lead' | 'tank' | 'rocket' | 'siege' | 'foot';
export type ArmyMix = Readonly<Record<ArmyRole, number>>;
export const NO_ARMY: ArmyMix = { lead: 0, tank: 0, rocket: 0, siege: 0, foot: 0 };

/**
 * Shares of the money in a balanced army: tanks hold the line, rockets answer armour and aircraft, artillery outranges defences,
 * and a nation with a unit of its own strength (config/leadUnits.ts) leads with that. For the same money sent at a Regular base
 * tanks and rockets came through where the same army with a fifth of it in artillery died to the last unit, so artillery
 * is asked for in numbers only against a base full of defences.
 */
const SHARES: ArmyMix = { lead: 45, tank: 66, rocket: 22, siege: 6, foot: 6 };
const SIEGE_AT_DEFENCES = 22;
/** From this many known defences on. */
const MANY_DEFENCES = 4;
/** From this share of the heads in an army on, soldiers are enough. */
const FOOT_ENOUGH = 0.6;
/** The first tanks come before anything else: money in tanks from which the others are asked for. */
const TANKS_FIRST = 2000;

export function enoughFoot(units: number, infantry: number): boolean {
  return units > 0 && infantry >= units * FOOT_ENOUGH;
}

export function armyRole(warhead: WarheadId | string | null, infantry: boolean, lead = false): ArmyRole {
  if (lead) return 'lead';
  if (warhead === 'he_shell') return 'siege';
  if (infantry) return warhead === 'ap_rocket' ? 'rocket' : 'foot';
  return 'tank';
}

/** Money in each role. */
export function armyMix(units: Iterable<{ cost: number; warhead: string | null; infantry: boolean; lead?: boolean }>): ArmyMix {
  const mix = { ...NO_ARMY };
  for (const u of units) mix[armyRole(u.warhead, u.infantry, u.lead)] += u.cost;
  return mix;
}

export interface TrainOption {
  id: string;
  cost: number;
  warhead: string | null;
  infantry: boolean;
  /** The nation's lead unit. */
  lead?: boolean;
  /** It can be queued now. */
  available: boolean;
}

/**
 * The unit an army of this mix (with what is queued) lacks most, among those that can be queued now. Null while only
 * soldiers can be paid for though a factory stands: the money is saved for a tank. `rich`: the dearest tank, not the cheapest.
 * `footEnough` (enoughFoot): no more soldiers, but the nation's lead unit may be one.
 */
export function nextToTrain<T extends TrainOption>(options: readonly T[], mix: ArmyMix, { rich, factory, defences = 0, footEnough = false, leadShare = SHARES.lead }: { rich: boolean; factory: boolean; defences?: number; footEnough?: boolean; leadShare?: number }): T | null {
  const of = (role: ArmyRole) => options.filter((o) => o.available && armyRole(o.warhead, o.infantry, o.lead) === role);
  const cheapest = (list: readonly T[]) => list.reduce<T | null>((a, b) => (!a || b.cost < a.cost ? b : a), null);
  // A buggy is no tank: only a cannon holds the line, where one is to be had.
  const guns = of('tank').filter((o) => o.warhead === 'cannon');
  const line = guns.length ? guns : factory ? [] : of('tank');
  const tank = rich ? line.reduce<T | null>((a, b) => (!a || b.cost > a.cost ? b : a), null) : cheapest(line);
  const pick: Record<ArmyRole, T | null> = { lead: cheapest(of('lead')), tank, rocket: cheapest(of('rocket')), siege: cheapest(of('siege')), foot: cheapest(of('foot')) };
  if (!factory) return pick.rocket && mix.rocket < mix.foot * 2 ? pick.rocket : (pick.foot ?? pick.rocket);
  if (mix.tank + mix.lead < TANKS_FIRST) return tank ?? pick.lead;
  if (footEnough) {
    pick.rocket = null;
    pick.foot = null;
    if (!tank) return null;
  }
  const shares: ArmyMix = { ...SHARES, lead: leadShare, siege: defences >= MANY_DEFENCES ? SIEGE_AT_DEFENCES : SHARES.siege };
  let best: ArmyRole | null = null;
  for (const role of Object.keys(shares) as ArmyRole[]) if (pick[role] && (!best || mix[role] * shares[best] < mix[best] * shares[role])) best = role;
  // Without the money for a tank, soldiers alone do not make the army stronger.
  if (best && !tank && best !== 'siege' && best !== 'lead' && mix.tank * (100 - SHARES.tank) < (mix.foot + mix.rocket + mix.siege) * SHARES.tank) return null;
  return best && pick[best];
}

export interface PlanOption extends TrainOption {
  name: string;
  /** What one adds to an attack (unitStrength). */
  strength: number;
}

/** More units than this are not counted out: the plan says 'many more'. */
const PLAN_MOST = 40;

/**
 * The units still to train for `missing` strength, picked one after another as Train would offer them. Empty when
 * nothing can be trained. `units`, `infantry`: heads in the army and its queues.
 */
export function armyPlan(options: readonly PlanOption[], mix: ArmyMix, missing: number, { units, infantry, ...how }: { rich: boolean; factory: boolean; defences?: number; leadShare?: number; units: number; infantry: number }): PlanOption[] {
  const plan: PlanOption[] = [];
  const at = { ...mix };
  for (let left = missing; left > 1e-9 && plan.length < PLAN_MOST; ) {
    const next = nextToTrain(options, at, { ...how, footEnough: enoughFoot(units, infantry) });
    if (!next || next.strength <= 0) break;
    plan.push(next);
    at[armyRole(next.warhead, next.infantry, next.lead)] += next.cost;
    units++;
    if (next.infantry) infantry++;
    left -= next.strength;
  }
  return plan;
}

/** 'about 6 more Light Tanks', or 'about 9 more units' where the plan is mixed. `plural`: hudText.pluralUnit. */
export function planText(plan: readonly PlanOption[], plural: (name: string, n: number) => string): string {
  const n = plan.length;
  const kinds = new Set(plan.map((p) => p.id));
  const what = kinds.size === 1 ? plural(plan[0].name, n) : 'units';
  return n >= PLAN_MOST ? `many more ${what}` : n === 1 ? `1 more ${what}` : `about ${n} more ${what}`;
}
