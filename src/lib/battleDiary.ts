/**
 * A battle against bots outlives a reload of its page, a crash and a phone that closes the tab in the background: what the player
 * ordered is kept in sessionStorage, and the page plays it again up to the same moment (SkirmishHost.BattleDiary). Framework-free.
 */
import type { BattleDiary } from '@/engine';
import { SIM_CONTENT_HASH } from '@/shared/contentHash';

const PREFIX = 'rts:orders:';
/** For a page that ends without a word. */
const EVERY_MS = 20_000;
/** Letters. The browser gives a site about five million for everything, and a battle that long would take minutes to play again. */
const MOST = 2_500_000;

interface Kept extends BattleDiary {
  /** Another version of the rules would lead to another battle. */
  rules: string;
}

const key = (matchId: string) => PREFIX + matchId;

/** The game was updated since this battle was kept: its orders lead nowhere now, and it starts again. */
export function diaryOutdated(matchId: string): boolean {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key(matchId)) ?? 'null') as Kept | null;
    return !!kept && kept.rules !== SIM_CONTENT_HASH;
  } catch {
    return false;
  }
}

export function loadDiary(matchId: string): BattleDiary | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key(matchId)) ?? 'null') as Kept | null;
    if (kept?.rules !== SIM_CONTENT_HASH || !Number.isInteger(kept.through) || !Array.isArray(kept.orders)) return null;
    return { through: kept.through, orders: kept.orders };
  } catch {
    return null;
  }
}

export function clearDiary(matchId: string): void {
  try {
    sessionStorage.removeItem(key(matchId));
  } catch {
    /* storage unavailable */
  }
}

function save(matchId: string, diary: BattleDiary): void {
  if (diary.through < 0) return;
  try {
    const text = JSON.stringify({ rules: SIM_CONTENT_HASH, ...diary } satisfies Kept);
    if (text.length > MOST) return clearDiary(matchId);
    sessionStorage.setItem(key(matchId), text);
  } catch {
    // No room: half a diary would lead somewhere else.
    clearDiary(matchId);
  }
}

/** Keeps the diary until the returned function is called. `playing` = the battle has not ended. */
export function keepDiary(matchId: string, diary: BattleDiary, playing: () => boolean): () => void {
  const note = () => void (playing() && save(matchId, diary));
  const hidden = () => void (document.hidden && note());
  const timer = setInterval(note, EVERY_MS);
  window.addEventListener('pagehide', note);
  document.addEventListener('visibilitychange', hidden);
  return () => {
    clearInterval(timer);
    window.removeEventListener('pagehide', note);
    document.removeEventListener('visibilitychange', hidden);
  };
}
