/** What of a battle has come over the line so far, and how long nothing has. */
import { loadingShare } from './share';

/** A longer gap between two frames is a hidden tab or a sleeping machine, where nothing was missing. */
const MOST_FRAME_MS = 1000;

export class Arrivals {
  /** Bytes over the line; what the browser had already counts as nothing. */
  bytes = 0;
  /** How long nothing has come, in time that was watched. */
  quietMs = 0;
  /** All the time that was watched. */
  waitedMs = 0;
  private lastMs: number | null = null;
  private readonly files: PerformanceObserver | null = null;

  constructor() {
    if (typeof PerformanceObserver === 'undefined' || typeof location === 'undefined') return;
    this.files = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceResourceTiming[]) if (e.name.startsWith(location.origin)) this.came(e.transferSize);
    });
    this.files.observe({ type: 'resource' });
  }

  came(bytes = 0): void {
    this.bytes += bytes;
    this.quietMs = 0;
  }

  /** Call regularly while waiting. */
  watch(nowMs: number): void {
    if (this.lastMs !== null) {
      const ms = Math.min(MOST_FRAME_MS, Math.max(0, nowMs - this.lastMs));
      this.quietMs += ms;
      this.waitedMs += ms;
    }
    this.lastMs = nowMs;
  }

  stop(): void {
    this.files?.disconnect();
  }
}

/** So long nothing may come before what is missing is given up. */
export const PATIENCE_MS = 45_000;

/** `work`, unless the line goes silent for `patienceMs`: then it fails, and does not hang for ever. */
export async function whileArriving<T>(work: Promise<T>, patienceMs = PATIENCE_MS): Promise<T> {
  const arrivals = new Arrivals();
  let timer: ReturnType<typeof setInterval> | undefined;
  const silence = new Promise<never>((_, fail) => {
    timer = setInterval(() => {
      arrivals.watch(performance.now());
      if (arrivals.quietMs >= patienceMs) fail(new Error('its files stopped arriving'));
    }, Math.min(500, patienceMs / 4));
  });
  try {
    return await Promise.race([work, silence]);
  } finally {
    clearInterval(timer);
    arrivals.stop();
  }
}

/** Until then the loading screen says what it always says: sooner when much is still to come. */
const SLOW_MS = 8000;
const SOON_MS = 2500;
const MUCH_BYTES = 1_000_000;
const SILENT_MS = 10_000;

/** In one piece: on a phone the line breaks before it. */
const mb = (bytes: number) => (bytes / 1e6).toFixed(1);

/** What a slow loading screen says; null while it is not slow. `line`: what this battle brings over it, where that is known. */
export function loadingWords(line: { came: number; total: number } | null, quietMs: number, waitedMs: number): string | null {
  const left = line ? line.total - line.came : 0;
  if (waitedMs < (left > MUCH_BYTES ? SOON_MS : SLOW_MS)) return null;
  // With everything here, the rest is building.
  const count = line && left >= 1e5 ? `, ${mb(line.came)}\u00a0of\u00a0${mb(line.total)}\u00a0MB` : '';
  return quietMs >= SILENT_MS ? `Waiting for your connection${count}` : `Loading the battlefield${count}`;
}

/** Tells `say` every second what is happening. Returns the way to end it. */
export function tellArrivals(say: (words: string) => void): () => void {
  const arrivals = new Arrivals();
  const tell = () => {
    arrivals.watch(performance.now());
    const words = loadingWords(loadingShare.brought(), arrivals.quietMs, loadingShare.waitedMs());
    if (words) say(words);
  };
  // One screen follows another while a battle loads: each goes on where the last one was.
  tell();
  const timer = setInterval(tell, 1000);
  return () => {
    clearInterval(timer);
    arrivals.stop();
  };
}
