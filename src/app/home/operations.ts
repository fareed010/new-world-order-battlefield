/**
 * Homepage "Daily operation" and "Campaign of five" (backlog M5.3, the lower half of the home hero).
 * Pure functions, no React: the same UTC day gives every player the same operation.
 *
 *   operation:  you play one of the five superpowers against an AI rival from another starting bloc
 *               (any other superpower when the blocs leave none), on the player nation's own theatre
 *               map (playtest 5: every op was on the 64x64 Procedural Theatre), at a difficulty
 *               that rotates Medium / Normal / Hard, capped by the player's own record (playtest 5:
 *               a first-ever one-click op was Hard): a first match is Easy, a newcomer's at most
 *               Medium (the defaultVsAiDifficulty curve). Codenames are neutral weather and terrain words.
 *   completed:  a local history win, that UTC day, as that nation, one on one against the rival (no
 *               allies or other opponents) on the operation's map.
 *   campaign:   which superpowers this device has won a match with (local history only).
 */
import { getCountry, isPlayableCountryId } from '@/config/countries';
import { blocOf } from '@/config/blocs';
import { HOME_NATION_ORDER } from '@/config/countryFacts';
import { defaultVsAiDifficulty, type HistoryEntry } from '@/lib/history';
import { RANDOM_MAP_ID, getMapCatalogEntry, isMapId, type MapId } from '@/config/maps/catalog';
import type { CountryId } from '@/shared/types';
import { skirmishSetupQuery } from '@/lib/skirmish';
import { campaignLine, campaignProgress } from '@/lib/campaign';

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

export type OperationDifficulty = 'easy' | 'medium' | 'normal' | 'hard';
const DIFFICULTIES: readonly OperationDifficulty[] = ['medium', 'normal', 'hard'];
const LEVEL: Record<OperationDifficulty, number> = { easy: 0, medium: 1, normal: 2, hard: 3 };

export interface DailyOperation {
  /** Days since 1970-01-01 UTC. */
  day: number;
  codename: string;
  countryId: CountryId;
  rivalId: CountryId;
  difficulty: OperationDifficulty;
  /** The battlefield: the player nation's own theatre (procedural only for a nation without one). */
  mapId: MapId;
}

/** Each superpower's own theatre map (catalog ids). */
const THEATRE_OF: Readonly<Record<string, string>> = {
  usa: 'usa',
  united_kingdom: 'gbr',
  russia: 'rus',
  china: 'chn',
  iran: 'irn',
};

/** The theatre map an operation for `countryId` is fought on. */
export function operationMapId(countryId: CountryId): MapId {
  const id = THEATRE_OF[countryId];
  return isMapId(id) ? id : RANDOM_MAP_ID;
}

/** Display name of an operation's battlefield. */
export function operationMapName(op: DailyOperation): string {
  return getMapCatalogEntry(op.mapId).name;
}

export function utcDay(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

/**
 * The operation for a UTC day number. With the player's history (newest first) the day's difficulty
 * is capped by their record: Easy until a first win, at most Medium for a newcomer (no cap once
 * defaultVsAiDifficulty reaches Normal, so experienced players still meet Hard days).
 */
export function dailyOperation(day: number, history?: readonly HistoryEntry[]): DailyOperation {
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
    difficulty: capDifficulty(DIFFICULTIES[d % DIFFICULTIES.length], history),
    mapId: operationMapId(countryId),
  };
}

function capDifficulty(day: OperationDifficulty, history: readonly HistoryEntry[] | undefined): OperationDifficulty {
  if (!history) return day;
  const cap = defaultVsAiDifficulty(history);
  if (cap === 'normal') return day;
  return LEVEL[day] > LEVEL[cap] ? cap : day;
}

interface WinLike {
  at: number;
  countryId: CountryId;
  result: string;
  opponents: ReadonlyArray<{ countryId: CountryId }>;
  /** Absent in hand-built records (tests); history entries always carry it. */
  mapId?: string;
  allies?: ReadonlyArray<{ countryId: CountryId }>;
  /** The Daily operation's day it was launched as (a win past 00:00 UTC still counts for that day). */
  operationDay?: number;
}

/** True when the local history holds the operation's win (same UTC day, nation and rival). */
export function operationCompleted(op: DailyOperation, history: readonly WinLike[]): boolean {
  // The operation as briefed (playtest 6: any same-day win with the rival among the opponents counted,
  // even a 2v1 with a partner on another map): one on one against the rival, on the operation's map.
  return history.some(
    (e) =>
      e.result === 'win' &&
      e.countryId === op.countryId &&
      (e.operationDay ?? utcDay(e.at)) === op.day &&
      e.opponents.length === 1 &&
      e.opponents[0].countryId === op.rivalId &&
      (e.allies?.length ?? 0) === 0 &&
      (e.mapId === undefined || e.mapId === op.mapId),
  );
}

/** The superpowers this device has won with, in homepage order. */
export function campaignWins(history: readonly WinLike[]): CountryId[] {
  const won = new Set(history.filter((e) => e.result === 'win').map((e) => e.countryId));
  return SUPERPOWERS.filter((id) => won.has(id));
}

/**
 * The results card's lines for the match `matchId` just recorded in `history` (polish loop 63: winning
 * the Daily operation or lighting a Campaign diamond only showed back at HQ). `operation`: the Daily
 * operation the match was launched as, if any (a loss then says it failed). The operation line appears
 * only the first time it is completed that day; the campaign line only for a newly lit diamond.
 */
export function operationResultLines(
  history: readonly HistoryEntry[],
  matchId: string,
  operation?: { codename: string; day?: number; campaignId?: string },
): { operation: string | null; campaign: string | null } {
  const entry = history.find((e) => e.id === matchId && e.result !== 'abandoned');
  if (!entry) return { operation: null, campaign: null };
  if (operation?.campaignId) {
    const won = entry.result === 'win';
    return { operation: `Operation ${operation.codename} ${won ? 'complete' : 'failed'}.`, campaign: won ? campaignLine(operation.campaignId, entry.durationS, campaignProgress.get()) : null };
  }
  const before = history.filter((e) => e.id !== matchId);
  const op = dailyOperation(operation?.day ?? utcDay(entry.at));
  let opLine: string | null = null;
  // Won earlier that day, it stays won: another battle of it has nothing to report.
  if (operationCompleted(op, before)) opLine = null;
  else if (entry.result === 'win' && operationCompleted(op, [entry])) opLine = `Operation ${op.codename} complete.`;
  else if (operation && entry.result !== 'win') opLine = `Operation ${op.codename} failed.`;
  let campaign: string | null = null;
  if (entry.result === 'win') {
    const wonBefore = campaignWins(before);
    const wonNow = campaignWins(history);
    const lit = wonNow.find((id) => !wonBefore.includes(id));
    if (lit) campaign = `First win as ${getCountry(lit).name} (${wonNow.length}/${SUPERPOWERS.length}).`;
  }
  return { operation: opLine, campaign };
}

/** The /skirmish query that opens the setup screen on the operation itself (its Customise link). */
export function operationSetupQuery(op: DailyOperation): string {
  return skirmishSetupQuery({ countryId: op.countryId, mapId: op.mapId, opponents: [{ countryId: op.rivalId, difficulty: op.difficulty }], mode: 'ffa' });
}

/** One line for the briefing: the operation as a sentence. */
export function operationLine(op: DailyOperation): string {
  return `Lead ${getCountry(op.countryId).name} against an AI ${getCountry(op.rivalId).name} on the ${operationMapName(op)} map.`;
}
