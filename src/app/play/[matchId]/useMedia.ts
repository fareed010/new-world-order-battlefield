'use client';

import { useSyncExternalStore } from 'react';

/** A CSS media query as a boolean (false during SSR / before hydration). UI layout only. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const noSubscribe = () => () => {};

/** macOS / iOS (Ctrl + click there is a secondary click, so shortcuts name ⌘). False during SSR. */
export function useIsMac(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => {
      const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
      return /mac|iphone|ipad|ipod/i.test(nav.userAgentData?.platform || nav.platform || '');
    },
    () => false,
  );
}
