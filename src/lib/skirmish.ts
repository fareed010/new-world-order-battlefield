/**
 * Single-player skirmish sessions: a MatchConfig plus the AI seats, kept in sessionStorage so
 * /play/[matchId] can start the match locally (no relay server involved).
 */

import type { AIDifficulty, SkirmishBot } from '@/engine';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { TICK_RATE_HZ, type CountryId, type MatchConfig, type PlayerId } from '@/shared/types';

export const SKIRMISH_PREFIX = 'skirmish-';
const STORAGE_PREFIX = 'rts:skirmish:';
/** Local play has no network latency to hide. */
const SKIRMISH_INPUT_DELAY_TICKS = 1;
export const HUMAN_PLAYER_ID: PlayerId = 'human';

export interface SkirmishOpponent {
  /** 'random' picks a country at start. */
  countryId: CountryId | 'random';
  difficulty: AIDifficulty;
}

export interface SkirmishSetup {
  playerName: string;
  countryId: CountryId;
  mapId: string;
  opponents: SkirmishOpponent[];
}

export interface SkirmishSession {
  config: MatchConfig;
  playerId: PlayerId;
  bots: SkirmishBot[];
  /** The setup this session was built from (for a rematch with the same settings). */
  setup?: SkirmishSetup;
}

export function isSkirmishMatchId(matchId: string): boolean {
  return matchId.startsWith(SKIRMISH_PREFIX);
}

function randomU32(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] >>> 0;
}

/** Build a skirmish session (seats clamped to the map's spawn count) and store it. */
export function createSkirmish(setup: SkirmishSetup): SkirmishSession {
  const seats = Math.max(1, getMapCatalogEntry(setup.mapId).maxPlayers - 1);
  const opponents = setup.opponents.slice(0, seats);
  const matchId = `${SKIRMISH_PREFIX}${randomU32().toString(36)}`;
  const players: MatchConfig['players'] = [
    { id: HUMAN_PLAYER_ID, name: setup.playerName.trim() || 'Commander', slot: 0, countryId: setup.countryId },
  ];
  const bots: SkirmishBot[] = [];
  opponents.forEach((o, i) => {
    const id = `ai-${i + 1}`;
    // 'random' never mirrors a nation already in the match (the player's own included) while others are free.
    const taken = new Set(players.map((p) => p.countryId));
    const free = PLAYABLE_COUNTRY_IDS.filter((c) => !taken.has(c));
    const pool = free.length ? free : PLAYABLE_COUNTRY_IDS;
    const countryId = o.countryId === 'random' ? pool[randomU32() % pool.length] : o.countryId;
    players.push({ id, name: `AI ${i + 1} (${o.difficulty})`, slot: i + 1, countryId });
    bots.push({ playerId: id, difficulty: o.difficulty });
  });
  const session: SkirmishSession = {
    playerId: HUMAN_PLAYER_ID,
    bots,
    setup: { ...setup, opponents },
    config: {
      matchId,
      matchSeed: randomU32(),
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: SKIRMISH_INPUT_DELAY_TICKS,
      mapId: setup.mapId,
      players,
    },
  };
  try {
    sessionStorage.setItem(STORAGE_PREFIX + matchId, JSON.stringify(session));
  } catch {
    /* storage unavailable: the play page will report it */
  }
  return session;
}

export function loadSkirmish(matchId: string): SkirmishSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + matchId);
    if (!raw) return null;
    const s = JSON.parse(raw) as SkirmishSession;
    return s?.config?.matchId === matchId && Array.isArray(s.bots) ? s : null;
  } catch {
    return null;
  }
}

/**
 * Forget a skirmish session (Leave / Back to HQ / Change setup): a reload or browser Back to its URL
 * then shows "Skirmish ended" instead of restarting the battle.
 */
export function clearSkirmish(matchId: string): void {
  try {
    sessionStorage.removeItem(STORAGE_PREFIX + matchId);
  } catch {
    /* storage unavailable */
  }
}
