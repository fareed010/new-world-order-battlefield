/**
 * The way out of an empty treasury: a building that brings income back costs more than the bank holds and
 * nothing comes in. First stop spending (the queue), then sell, and when even that is too little, attack.
 */

import { SELL_REFUND_PCT } from '@/engine/constants';

export type WayOut = 'cancel' | 'sell' | 'attack';

const money = (n: number) => `$${Math.floor(Math.max(0, n)).toLocaleString('en-US')}`;

/** What selling every other building would bring; the Construction Yard stays, or nothing could be built. */
export function raisable(buildings: ReadonlyArray<{ id: string; cost: number; owned: number }>, keep: readonly string[] = []): number {
  return buildings.reduce((n, b) => (b.id === 'construction_yard' || keep.includes(b.id) ? n : n + Math.floor((b.cost * SELL_REFUND_PCT) / 100) * b.owned), 0);
}

export function wayOut(need: number, credits: number, queued: number, raise: number): WayOut {
  if (queued > 0) return 'cancel';
  return credits + raise >= need ? 'sell' : 'attack';
}

/** The order's line and its explanation. `what`: 'an Ore Refinery'. */
export function wayOutText(way: WayOut, what: string, need: number, credits: number, queued: number): { text: string; why: string } {
  const text = `No income and only ${money(credits)}: ${what} costs ${money(need)}`;
  if (way === 'cancel') return { text, why: `${queued} ${queued === 1 ? 'unit' : 'units'} in your queues would spend what is left. Cancel them first: the one being built is refunded.` };
  if (way === 'sell') return { text, why: `Selling pays half a building's price. Sell what you can spare, such as the Tech Center, the Radar Dome or a Barracks, until you have ${money(need)}.` };
  return { text: `No income, and selling would not pay for ${what}`, why: 'Send everything you have while it still stands: take the enemy Construction Yard before the enemy takes yours. Or give up and start again.' };
}
