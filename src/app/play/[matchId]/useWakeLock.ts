'use client';

import { useEffect } from 'react';

/** The screen stays on while `on`. The browser lets go of it when the page is hidden, so it is asked for again when the page is back. */
export function useWakeLock(on: boolean): void {
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    let over = false;
    const ask = async () => {
      if (over || asking || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      asking = true;
      // Refused when the battery is low: the screen then goes dark as it always did.
      lock = await navigator.wakeLock.request('screen').catch(() => null);
      asking = false;
      if (over) void lock?.release();
    };
    void ask();
    document.addEventListener('visibilitychange', ask);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', ask);
      void lock?.release();
    };
  }, [on]);
}
