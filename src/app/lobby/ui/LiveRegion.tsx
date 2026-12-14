'use client';

import { useSyncExternalStore } from 'react';

/** Screen-reader announcements: announce(msg) from anywhere; <LiveRegion/> renders the two regions. */
let polite = '';
let assertive = '';
let seq = 0;
const listeners = new Set<() => void>();
let snapshot = { polite, assertive, seq };

export function announce(msg: string, level: 'polite' | 'assertive' = 'polite') {
  // Re-announce identical text by toggling a trailing no-break space.
  seq++;
  const text = msg + (seq % 2 ? ' ' : '');
  if (level === 'polite') polite = text;
  else assertive = text;
  snapshot = { polite, assertive, seq };
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const empty = { polite: '', assertive: '', seq: 0 };

export default function LiveRegion() {
  const s = useSyncExternalStore(subscribe, () => snapshot, () => empty);
  return (
    <>
      <div aria-live="polite" role="status" className="sr-only">
        {s.polite}
      </div>
      <div aria-live="assertive" role="alert" className="sr-only">
        {s.assertive}
      </div>
    </>
  );
}
