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
