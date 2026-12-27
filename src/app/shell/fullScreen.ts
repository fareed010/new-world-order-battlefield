/** The whole screen for the page, where the browser gives it (an iPhone does not). Read with useSyncExternalStore. */
const can = (): boolean => typeof document !== 'undefined' && document.fullscreenEnabled === true;

/** Esc is a key of the battle. Chrome and Edge leave it to the page, and there it leaves the full screen when it is held. */
interface KeyboardLock {
  lock?: (keys: string[]) => Promise<void>;
}

export const fullScreen = {
  subscribe(fn: () => void): () => void {
    document.addEventListener('fullscreenchange', fn);
    return () => document.removeEventListener('fullscreenchange', fn);
  },
  /** Null where there is none. */
  get: (): boolean | null => (can() ? document.fullscreenElement !== null : null),
  initial: (): boolean | null => null,
  /** Only after a click or a key; a browser that refuses leaves everything as it was. */
  async set(on: boolean): Promise<void> {
    if (!can() || on === (document.fullscreenElement !== null)) return;
    try {
      if (!on) return await document.exitFullscreen();
      await document.documentElement.requestFullscreen();
      await (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard?.lock?.(['Escape']);
    } catch {
      /* refused */
    }
  },
};
