/**
 * The way out of an empty treasury: a building that brings income back costs more than the bank holds and
 * nothing comes in. First stop spending (the queue), then sell, and when even that is too little, attack.
 */

import { SELL_REFUND_PCT } from '@/engine/constants';

export type WayOut = 'cancel' | 'sell' | 'attack';

const money = (n: number) => `$${Math.floor(Math.max(0, n)).toLocaleString('en-US')}`;

interface Building {
  id: string;
  name: string;
  cost: number;
  owned: number;
  /** What each of them brings now, the most first (HudStructureButton). */
  refunds?: readonly number[];
}
/** What goes only when nothing else is left, in this order: what trains the army, spare power, and a refinery that no harvester comes to. */
const LATE = ['barracks', 'war_factory', 'power_plant', 'refinery'];
/** Of these the last one standing stays: who sold both had money and no way to turn it into an army. */
const PRODUCERS = ['war_factory', 'barracks'];

/** What the best of them brings. */
export const refundOf = (b: Pick<Building, 'cost' | 'refunds'>) => b.refunds?.[0] ?? Math.floor((b.cost * SELL_REFUND_PCT) / 100);

/** How many of each building can be spared. Never the Construction Yard: without it nothing can be built. `keep`: one of each of these stays. */
function spare(buildings: readonly Building[], keep: readonly string[]): { b: Building; count: number }[] {
  const standing = PRODUCERS.filter((id) => buildings.some((b) => b.id === id && b.owned > 0));
  const stays = new Set([...keep, 'power_plant', ...(keep.some((id) => standing.includes(id)) ? [] : standing.slice(0, 1))]);
  return buildings.flatMap((b) => {
    const count = b.id === 'construction_yard' ? 0 : b.owned - (stays.has(b.id) ? 1 : 0);
    return count > 0 ? [{ b, count }] : [];
  });
}

/** What selling everything that can be spared would bring. */
export function raisable(buildings: readonly Building[], keep: readonly string[] = []): number {
  return spare(buildings, keep).reduce((n, { b, count }) => n + (b.refunds ? b.refunds.slice(0, count).reduce((a, r) => a + r, 0) : refundOf(b) * count), 0);
}

/** The one to sell for `missing` more credits: the cheapest that pays for it alone, else the dearest; what an army or a base lives on goes last. */
export function toSell(buildings: readonly Building[], missing: number, keep: readonly string[] = []): Building | null {
  const all = spare(buildings, keep).map(({ b }) => b).filter((b) => refundOf(b) > 0);
  const rest = all.filter((b) => !LATE.includes(b.id)).sort((a, b) => a.cost - b.cost);
  if (rest.length) return rest.find((b) => refundOf(b) >= missing) ?? rest[rest.length - 1];
  return LATE.flatMap((id) => all.find((b) => b.id === id) ?? [])[0] ?? null;
}

export function wayOut(need: number, credits: number, queued: number, raise: number): WayOut {
  if (queued > 0) return 'cancel';
  return credits + raise >= need ? 'sell' : 'attack';
}

/** The order's line and its explanation. `what`: 'an Ore Refinery'. */
export function wayOutText(way: WayOut, what: string, need: number, credits: number, queued: number, sell: string | null = null): { text: string; why: string } {
  const text = `No income and only ${money(credits)}: ${what} costs ${money(need)}`;
  if (way === 'cancel') return { text, why: `${queued} ${queued === 1 ? 'unit' : 'units'} in your queues would spend what is left. Cancel them first: the one being built is refunded.` };
  if (way === 'sell') return { text, why: `Selling pays half a building's price${sell ? `, and you need the ${sell} least now` : ''}. Stop as soon as you have ${money(need)}.` };
  return { text: `No income, and selling would not pay for ${what}`, why: 'Send everything you have while it still stands: take the enemy Construction Yard before the enemy takes yours. Or give up and start again.' };
}
