/**
 * Homepage "Daily operation" and "Campaign of five" (backlog M5.3, the lower half of the home hero).
 * Pure functions, no React: the same UTC day gives every player the same operation.
 *
 *   operation:  you play one of the five superpowers against an AI rival from another starting bloc
 *               (any other superpower when the blocs leave none), on a random map, at a difficulty
 *               that rotates Medium / Normal / Hard. Codenames are neutral weather and terrain words.
 *   completed:  a local history win, that UTC day, as that nation, with the rival among the opponents.
 *   campaign:   which superpowers this device has won a match with (local history only).
 */
import { getCountry, isPlayableCountryId } from '@/config/countries';
import { blocOf } from '@/config/blocs';
import { HOME_NATION_ORDER } from '@/config/countryFacts';
import type { CountryId } from '@/shared/types';

export const DAY_MS = 86_400_000;

/** The playable superpowers in homepage order. */
export const SUPERPOWERS: readonly CountryId[] = HOME_NATION_ORDER.filter(isPlayableCountryId);

const CODENAMES = [
  'Iron Dawn',
  'Northern Gale',
  'Silent Harbour',
  'Granite Shield',
  'Copper Horizon',
  'Midnight Relay',
  'Frost Line',
  'Steel Meridian',
  'Amber Watch',
  'Long Valley',
  'High Plateau',
  'Open Water',
  'Quiet Thunder',
  'Desert Compass',
] as const;

export type OperationDifficulty = 'medium' | 'normal' | 'hard';
const DIFFICULTIES: readonly OperationDifficulty[] = ['medium', 'normal', 'hard'];

export interface DailyOperation {
  /** Days since 1970-01-01 UTC. */
  day: number;
  codename: string;
  countryId: CountryId;
  rivalId: CountryId;
  difficulty: OperationDifficulty;
}

export function utcDay(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

/** The operation for a UTC day number. */
export function dailyOperation(day: number): DailyOperation {
  const n = SUPERPOWERS.length;
  const d = ((day % 9999) + 9999) % 9999; // non-negative, whatever the clock says
  const countryId = SUPERPOWERS[d % n];
  const mine = blocOf(countryId);
  const others = SUPERPOWERS.filter((id) => id !== countryId);
  const rivals = others.filter((id) => mine === null || blocOf(id) !== mine);
  const pool = rivals.length > 0 ? rivals : others;
  return {
    day,
    codename: CODENAMES[d % CODENAMES.length],
    countryId,
    rivalId: pool[Math.floor(d / n) % pool.length],
    difficulty: DIFFICULTIES[d % DIFFICULTIES.length],
  };
}

interface WinLike {
  at: number;
  countryId: CountryId;
  result: string;
  opponents: ReadonlyArray<{ countryId: CountryId }>;
}

/** True when the local history holds the operation's win (same UTC day, nation and rival). */
export function operationCompleted(op: DailyOperation, history: readonly WinLike[]): boolean {
  return history.some(
    (e) => e.result === 'win' && e.countryId === op.countryId && utcDay(e.at) === op.day && e.opponents.some((o) => o.countryId === op.rivalId),
  );
}

/** The superpowers this device has won with, in homepage order. */
export function campaignWins(history: readonly WinLike[]): CountryId[] {
  const won = new Set(history.filter((e) => e.result === 'win').map((e) => e.countryId));
  return SUPERPOWERS.filter((id) => won.has(id));
}

/** One line for the briefing: the operation as a sentence. */
export function operationLine(op: DailyOperation): string {
  return `Lead ${getCountry(op.countryId).name} against an AI ${getCountry(op.rivalId).name}.`;
}
