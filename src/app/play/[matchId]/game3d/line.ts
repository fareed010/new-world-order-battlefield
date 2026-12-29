/**
 * Whether this line is too slow for the full-size pictures. One answer for the whole page: a menu that fetched small pictures is followed
 * by a battle that draws them. Safari and Firefox say nothing about the line, so the page's own first files are timed.
 */

/**
 * Below this many Mbit/s the small pictures come. The Earth of the loading screen is seen for seconds and comes beside the battle, so it
 * gives way sooner. Its limit is under what TELLING_BYTES in one stretch measure: more would call fast lines slow.
 */
const NEEDS_MBIT = { ground: 5, loadingEarth: 12 } as const;
type Pictures = keyof typeof NEEDS_MBIT;
/** A browser that names a speed never names more than this, however fast the line. */
const MOST_TOLD_MBIT = 10;
/** The best stretch of this length counts: a fast line far away starts slowly too. */
const STRETCH_MS = 250;
/** Fewer bytes than this tell nothing: the rest was in the browser's store. */
const TELLING_BYTES = 400_000;
const STORE_KEY = 'rts.line';
const REMEMBER_MS = 7 * 24 * 3600 * 1000;

export interface Arrival {
  /** When its first and its last byte came. */
  readonly startMs: number;
  readonly endMs: number;
  readonly bytes: number;
}

/** Mbit/s of the best stretch in which these files came; null when they are too few to say. */
export function lineSpeed(files: readonly Arrival[]): number | null {
  if (files.reduce((sum, f) => sum + f.bytes, 0) < TELLING_BYTES) return null;
  let most = 0;
  for (const { endMs: to } of files) {
    const from = to - STRETCH_MS;
    let bytes = 0;
    for (const f of files) {
      if (f.endMs <= from || f.startMs > to) continue;
      const took = f.endMs - f.startMs;
      bytes += took > 0 ? (f.bytes * (Math.min(f.endMs, to) - Math.max(f.startMs, from))) / took : f.bytes;
    }
    most = Math.max(most, bytes);
  }
  return (most * 8) / (STRETCH_MS * 1000);
}

function measured(): number | null {
  const files = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
  return lineSpeed(files.filter((f) => f.transferSize > 0).map((f) => ({ startMs: f.responseStart, endMs: f.responseEnd, bytes: f.transferSize })));
}

/** What the last visit measured: a player who comes back has most files, and too few come to measure again. */
function remembered(): number | null {
  try {
    const { mbit, at } = JSON.parse(localStorage.getItem(STORE_KEY) ?? '{}') as { mbit?: unknown; at?: unknown };
    return typeof mbit === 'number' && typeof at === 'number' && Date.now() - at < REMEMBER_MS ? mbit : null;
  } catch {
    return null;
  }
}

function remember(mbit: number): void {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ mbit: Math.round(mbit * 10) / 10, at: Date.now() }));
  } catch {
    // Nothing is stored here: the next visit measures for itself.
  }
}

export const tooSlowFor = (pictures: Pictures, mbit: number): boolean => mbit < NEEDS_MBIT[pictures];

let known: number | null = null;
function speedHere(downlink = Infinity): number {
  const now = measured();
  if (now !== null) remember(now);
  return now ?? remembered() ?? (downlink >= MOST_TOLD_MBIT ? Infinity : downlink);
}

/** Half-size pictures: on phones, for whoever asks to save data, and on a slow line. */
export function smallPictures(pictures: Pictures = 'ground'): boolean {
  if (window.matchMedia('(pointer: coarse)').matches) return true;
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean; downlink?: number } };
  return connection?.saveData === true || tooSlowFor(pictures, (known ??= speedHere(connection?.downlink)));
}
