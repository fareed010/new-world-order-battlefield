/**
 * Service-record entry for a match (docs/player-flows.md 5, D14), built from the MatchConfig the
 * play page already has. Written to localStorage only; nothing leaves the device.
 */
import type { AIDifficultyId, MatchConfig, PlayerId } from '@/shared/types';
import { nationOfSeat } from '@/shared/types';
import type { HistoryEntry, MatchResult } from '@/lib/history';

export function buildHistoryEntry(
  config: MatchConfig,
  seatId: PlayerId,
  /** allyIds: nations allied with mine at the end (recorded as allies, not opponents). */
  /**
   * aiDifficulty: an AI nation's difficulty when the config does not carry it (skirmish: the setup
   * rows); online AI nations use their `aiDifficulty` (default 'normal', as LocalAIDriver).
   */
  /** operationDay: the Daily operation's UTC day when the match was launched as it. */
  opts: { skirmish: boolean; result: MatchResult; durationS: number; allyIds?: readonly PlayerId[]; aiDifficulty?: (nationId: PlayerId) => AIDifficultyId | undefined; operationDay?: number },
): HistoryEntry | null {
  const nationId = nationOfSeat(config, seatId);
  const mine = config.players.find((p) => p.id === nationId);
  if (!mine) return null;
  const isAi = (id: PlayerId, control?: 'human' | 'ai') => (opts.skirmish ? id !== nationId : control === 'ai');
  const seatNames = (nation: PlayerId) => (config.seats ?? []).filter((s) => s.nationId === nation && s.kind === 'human').map((s) => s.name);
  const allyIds = new Set(opts.allyIds ?? []);
  const nation = (p: MatchConfig['players'][number]) => {
    const ai = isAi(p.id, p.control);
    const names = ai ? [] : seatNames(p.id);
    if (!ai) return { name: names[0] ?? p.name, countryId: p.countryId, ai };
    const difficulty = opts.aiDifficulty?.(p.id) ?? (opts.skirmish ? undefined : p.aiDifficulty ?? 'normal');
    return { name: 'AI', countryId: p.countryId, ai, ...(difficulty ? { difficulty } : {}) };
  };
  const allies = config.players.filter((p) => p.id !== nationId && allyIds.has(p.id)).map(nation);
  return {
    id: config.matchId,
    at: Date.now(),
    mode: opts.skirmish ? 'skirmish' : 'online',
    mapId: config.mapId,
    countryId: mine.countryId,
    result: opts.result,
    durationS: opts.durationS,
    opponents: config.players.filter((p) => p.id !== nationId && !allyIds.has(p.id)).map(nation),
    ...(allies.length ? { allies } : {}),
    squad: opts.skirmish ? [] : seatNames(nationId).filter((n) => n !== config.seats?.find((s) => s.id === seatId)?.name),
    ...(opts.operationDay !== undefined ? { operationDay: opts.operationDay } : {}),
  };
}

/** Other humans in an online match (for Recent contacts and the results roster). */
export function matchHumans(config: MatchConfig, seatId: PlayerId): Array<{ name: string; countryId: MatchConfig['players'][number]['countryId'] }> {
  const country = new Map(config.players.map((p) => [p.id, p.countryId] as const));
  if (config.seats?.length) {
    return config.seats
      .filter((s) => s.kind === 'human' && s.id !== seatId)
      .map((s) => ({ name: s.name, countryId: country.get(s.nationId)! }))
      .filter((h) => !!h.countryId);
  }
  return config.players.filter((p) => p.id !== seatId && p.control !== 'ai').map((p) => ({ name: p.name, countryId: p.countryId }));
}
