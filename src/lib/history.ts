/**
 * Local match history (docs/player-flows.md section 5, D14): a 100-entry ring buffer in
 * `rts.history.v1`, written once per matchId by the play page. Never sent anywhere.
 */
import { isCountryId, isPlayableCountryId } from '@/config/countries';
import { THEATRE_MAP_IDS } from '@/config/maps/catalog';
import { AI_DIFFICULTY_IDS, isAIDifficultyId, type AIDifficultyId, type CountryId } from '@/shared/types';
import { isObject, localStore, validTime } from './localStore';

export const HISTORY_KEY = 'rts.history.v1';
export const HISTORY_MAX = 100;
/** Players with fewer finished operations than this get newcomer help (opening checklist, Easy AI on Deploy vs AI). */
export const NEWCOMER_MATCHES = 5;

/**
 * The AI difficulty a player faces by default, skirmish and online "Deploy vs AI" alike (one curve,
 * polish loop 23): Easy until the first win (playtest 8: a first loss must not make it harder),
 * then Medium while still a newcomer (the step from Easy to Normal was a cliff), then Normal. Two losses in a row step back one level.
 * Newest-first entries; abandoned operations do not count.
 * Polish loop 61: never more than one step above the hardest AI the player has beaten (a Recruit win
 * opens Regular, a Regular win opens Seasoned). Older entries without a recorded difficulty count as Recruit.
 */
export function defaultVsAiDifficulty(entries: readonly HistoryEntry[]): 'easy' | 'medium' | 'normal' {
  const finished = finishedBattles(entries);
  // Playtest 8: a newcomer's first loss raised the default (and the Daily Operation) from Easy to
  // Medium. Losing never makes it harder: Easy until the first win.
  if (!finished.some((e) => e.result === 'win')) return 'easy';
  let level = finished.length < NEWCOMER_MATCHES ? 1 : 2;
  if (finished.length >= 2 && finished[0].result === 'loss' && finished[1].result === 'loss') level--;
  level = Math.min(level, hardestBeatenLevel(finished) + 1);
  return (['easy', 'medium', 'normal'] as const)[Math.max(0, level)];
}

/** Index in AI_DIFFICULTY_IDS of the hardest AI opponent in a won match (0 = Recruit; also for records without a difficulty). */
function hardestBeatenLevel(finished: readonly HistoryEntry[]): number {
  let best = 0;
  for (const e of finished) {
    if (e.result !== 'win') continue;
    for (const o of e.opponents) if (o.ai) best = Math.max(best, AI_DIFFICULTY_IDS.indexOf(o.difficulty ?? 'easy'));
  }
  return best;
}

/** Default skirmish AI difficulty for a device with no saved skirmish setup (see defaultVsAiDifficulty). */
export function defaultSkirmishDifficulty(entries: readonly HistoryEntry[]): 'easy' | 'medium' | 'normal' {
  return defaultVsAiDifficulty(entries);
}

/**
 * The finished (not abandoned) battles that teach how to fight one. World Crisis has no base to build and orders of its own,
 * so whoever has played only that is still a newcomer here.
 */
function finishedBattles(entries: readonly HistoryEntry[]): HistoryEntry[] {
  return entries.filter((e) => e.result !== 'abandoned' && !(THEATRE_MAP_IDS as readonly string[]).includes(e.mapId));
}

/** How many battles were finished, without those of World Crisis (finishedBattles). */
export function finishedCount(entries: readonly HistoryEntry[]): number {
  return finishedBattles(entries).length;
}

export type MatchResult = 'win' | 'loss' | 'draw' | 'abandoned';

export interface HistoryEntry {
  /** The match id (skirmish-… or a room code). */
  id: string;
  /** Date.now() at the end. */
  at: number;
  mode: 'skirmish' | 'online';
  mapId: string;
  countryId: CountryId;
  result: MatchResult;
  durationS: number;
  /** `difficulty`: an AI opponent's difficulty (absent in older records and for humans). */
  opponents: Array<{ name: string; countryId: CountryId; ai: boolean; difficulty?: AIDifficultyId }>;
  /** Allied nations at the end (other nations on my side; partner AIs included). Absent in older records. */
  allies?: Array<{ name: string; countryId: CountryId; ai: boolean }>;
  /** Other humans on my side / in my match (online). */
  squad: string[];
  /**
   * The UTC day of the Daily operation this match was launched as (polish loop 64: one won after
   * 00:00 UTC never counted, since `at` is the end time). Absent for other matches and older records.
   */
  operationDay?: number;
}

const RESULTS: readonly MatchResult[] = ['win', 'loss', 'draw', 'abandoned'];
const str = (v: unknown, max = 64) => (typeof v === 'string' ? v.slice(0, max) : null);

function validEntry(raw: unknown): HistoryEntry | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  const mapId = str(raw.mapId);
  if (!id || mapId === null || typeof raw.countryId !== 'string' || !isPlayableCountryId(raw.countryId)) return null;
  if (!RESULTS.includes(raw.result as MatchResult) || (raw.mode !== 'skirmish' && raw.mode !== 'online')) return null;
  // Any defined country: partner AI nations (Australia, ...) are not playable but do take part.
  const nations = (list: unknown) =>
    Array.isArray(list)
      ? list
          .filter(isObject)
          .filter((o) => typeof o.countryId === 'string' && isCountryId(o.countryId))
          .map((o) => ({
            name: str(o.name, 24) ?? '',
            countryId: o.countryId as CountryId,
            ai: o.ai === true,
            ...(o.ai === true && isAIDifficultyId(o.difficulty) ? { difficulty: o.difficulty } : {}),
          }))
          .slice(0, 8)
      : [];
  const opponents = nations(raw.opponents);
  const allies = nations(raw.allies);
  return {
    id,
    at: validTime(raw.at),
    mode: raw.mode,
    mapId,
    countryId: raw.countryId,
    result: raw.result as MatchResult,
    durationS: Math.round(validTime(raw.durationS)),
    opponents,
    ...(allies.length ? { allies } : {}),
    squad: Array.isArray(raw.squad) ? raw.squad.map((s) => str(s, 24)).filter((s): s is string => !!s).slice(0, 8) : [],
    ...(Number.isSafeInteger(raw.operationDay) && (raw.operationDay as number) >= 0 ? { operationDay: raw.operationDay as number } : {}),
  };
}

export const historyStore = localStore<HistoryEntry[]>(HISTORY_KEY, () => [], (raw) =>
  Array.isArray(raw) ? raw.slice(0, 500).map(validEntry).filter((e, i, all): e is HistoryEntry => e !== null && all.findIndex((x) => x?.id === e.id) === i).slice(0, HISTORY_MAX) : null,
);

/** Newest first. */
export const loadHistory = (): HistoryEntry[] => historyStore.get();
export const subscribeHistory = historyStore.subscribe;
export const getServerHistory = (): HistoryEntry[] => historyStore.initial;
export const clearHistory = () => historyStore.set([]);

/** Add an entry; a matchId already recorded is ignored (the play page may re-mount). Returns whether it was added. */
export function record(entry: HistoryEntry): boolean {
  const e = validEntry(entry);
  if (!e) return false;
  const all = historyStore.get();
  if (all.some((x) => x.id === e.id)) return false;
  historyStore.set([e, ...all].slice(0, HISTORY_MAX));
  return true;
}

/** Replace an `abandoned` record with the real outcome (a reload after pagehide). */
export function upgradeAbandoned(entry: HistoryEntry): void {
  const all = historyStore.get();
  const i = all.findIndex((x) => x.id === entry.id);
  if (i < 0) return void record(entry);
  if (all[i].result !== 'abandoned' || entry.result === 'abandoned') return;
  const next = [...all];
  next[i] = { ...all[i], ...entry };
  historyStore.set(next);
}

/**
 * `all` without the match's 'abandoned' entry (null when there is none to drop). A battle the server
 * dropped (relay restart: REJOIN_FAILED gone) is nobody's fault, so it is no forfeit (polish loop 58:
 * every redeploy handed each player in a live match a loss). A real result is kept.
 */
export function withoutAbandoned(all: readonly HistoryEntry[], id: string): HistoryEntry[] | null {
  const i = all.findIndex((x) => x.id === id);
  if (i < 0 || all[i].result !== 'abandoned') return null;
  return [...all.slice(0, i), ...all.slice(i + 1)];
}

/** Drop the match's 'abandoned' entry (withoutAbandoned): the server no longer runs the battle. */
export function voidAbandoned(id: string): void {
  const next = withoutAbandoned(historyStore.get(), id);
  if (next) historyStore.set(next);
}

export interface ServiceStats {
  matches: number;
  wins: number;
  losses: number;
  /** 0..1: wins / matches (draws count as matches, so this always agrees with the Matches and Wins shown beside it); 0 with no matches. */
  winRate: number;
  favouriteNation: CountryId | null;
  currentStreak: number;
  bestStreak: number;
}

/** A skirmish abandoned after this many seconds of play is a forfeit (playtest 9). */
export const SKIRMISH_FORFEIT_AFTER_S = 180;

/**
 * An abandoned skirmish left early is practice the player walked away from (a misclick, a rematch
 * left after seconds): it stays in Recent operations but never counts as a match, a loss or a streak
 * break. One left after SKIRMISH_FORFEIT_AFTER_S is a forfeit (playtest 9: quitting a lost Seasoned
 * game at 14:31 kept a 100% win rate and the streak), like an abandoned online match: a loss.
 */
export function countsForStats(e: HistoryEntry): boolean {
  return !(e.mode === 'skirmish' && e.result === 'abandoned' && e.durationS < SKIRMISH_FORFEIT_AFTER_S);
}

/**
 * The Recent operations result label (playtest 10: a skirmish left at 1:30 and one left at 20:00 both
 * read 'ABANDONED', though only the second counts as a loss). `tone`: 'loss' when it counts against
 * the record, 'dim' when it does not count.
 */
export function historyResultLabel(e: HistoryEntry): { label: string; tone: 'win' | 'loss' | 'draw' | 'dim' } {
  if (e.result === 'win') return { label: e.allies?.length ? 'Allied win' : 'Win', tone: 'win' };
  if (e.result === 'loss') return { label: 'Loss', tone: 'loss' };
  if (e.result === 'draw') return { label: 'Draw', tone: 'draw' };
  return countsForStats(e) ? { label: 'Forfeit', tone: 'loss' } : { label: 'Left early', tone: 'dim' };
}

/** Stats over newest-first entries. Streaks count consecutive wins (counted abandoned matches break them; draws too). */
export function deriveStats(all: readonly HistoryEntry[]): ServiceStats {
  const entries = all.filter(countsForStats);
  const wins = entries.filter((e) => e.result === 'win').length;
  const losses = entries.filter((e) => e.result === 'loss' || e.result === 'abandoned').length;
  const counts = new Map<CountryId, { n: number; newest: number }>();
  entries.forEach((e, i) => {
    const c = counts.get(e.countryId);
    counts.set(e.countryId, { n: (c?.n ?? 0) + 1, newest: Math.min(c?.newest ?? i, i) });
  });
  let favouriteNation: CountryId | null = null;
  let best = { n: 0, newest: Infinity };
  for (const [id, c] of counts) {
    if (c.n > best.n || (c.n === best.n && c.newest < best.newest)) {
      best = c;
      favouriteNation = id;
    }
  }
  let currentStreak = 0;
  for (const e of entries) {
    if (e.result !== 'win') break;
    currentStreak++;
  }
  let bestStreak = 0;
  let run = 0;
  for (const e of entries) {
    run = e.result === 'win' ? run + 1 : 0;
    bestStreak = Math.max(bestStreak, run);
  }
  return {
    matches: entries.length,
    wins,
    losses,
    winRate: entries.length === 0 ? 0 : wins / entries.length,
    favouriteNation,
    currentStreak,
    bestStreak,
  };
}

/** Unique human names from online matches (opponents and squad), most recent first. */
export function recentPlayers(entries: readonly HistoryEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    for (const n of [...e.squad, ...e.opponents.filter((o) => !o.ai).map((o) => o.name)]) {
      if (n && !out.includes(n)) out.push(n);
    }
  }
  return out;
}
