'use client';

import { useEffect, useState } from 'react';

/**
 * The printed label of the select-army key. It is bound by physical position (KeyQ) as well as by
 * the printed Q, so on AZERTY the key left of Z (printed A) selects the army; the HUD names it by
 * what the player's keyboard shows (polish loop 39). Falls back to 'Q' where the Keyboard API is
 * missing (Firefox, Safari).
 */
let cached: string | null = null;
let pending: Promise<string> | null = null;

interface LayoutNavigator {
  keyboard?: { getLayoutMap?: () => Promise<{ get(code: string): string | undefined }> };
}

function loadArmyKey(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  pending ??= (async () => {
    try {
      const nav = (typeof navigator === 'undefined' ? undefined : navigator) as LayoutNavigator | undefined;
      const map = await nav?.keyboard?.getLayoutMap?.();
      const printed = map?.get('KeyQ');
      cached = printed && /^\p{L}$/u.test(printed) ? printed.toUpperCase() : 'Q';
    } catch {
      cached = 'Q';
    }
    return cached;
  })();
  return pending;
}

export function useArmyKey(): string {
  const [label, setLabel] = useState(cached ?? 'Q');
  useEffect(() => {
    let live = true;
    void loadArmyKey().then((k) => {
      if (live) setLabel(k);
    });
    return () => {
      live = false;
    };
  }, []);
  return label;
}
