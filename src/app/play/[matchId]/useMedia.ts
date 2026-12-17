'use client';

import { useSyncExternalStore } from 'react';

interface MediaStore {
  subscribe: (cb: () => void) => () => void;
  getSnapshot: () => boolean;
}

/**
 * One store per query, made once: a subscribe function made per render made React unsubscribe and
 * resubscribe every HUD tick in every tile that reads a query (polish loop 61).
 */
const stores = new Map<string, MediaStore>();

function mediaStore(query: string): MediaStore {
  let store = stores.get(query);
  if (!store) {
    let list: MediaQueryList | null = null;
    const get = () => (list ??= window.matchMedia(query));
    store = {
      subscribe: (cb) => {
        const m = get();
        m.addEventListener('change', cb);
        return () => m.removeEventListener('change', cb);
      },
      getSnapshot: () => get().matches,
    };
    stores.set(query, store);
  }
  return store;
}

const serverSnapshot = () => false;

/** A CSS media query as a boolean (false during SSR / before hydration). UI layout only. */
export function useMedia(query: string): boolean {
  const store = mediaStore(query);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, serverSnapshot);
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
