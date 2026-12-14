'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { getRelay, relayStore } from '@/lib/relayClient';

/**
 * Relay link status for the hub nav: "Uplink 42 ms" / "Linking" / "Offline". Mounting it warms the
 * relay socket so PLAY is one round trip away.
 */
export default function UplinkPill({ dotOnly = false }: { dotOnly?: boolean }) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  useEffect(() => {
    const r = getRelay();
    if (r.getSnapshot().status === 'idle') void r.connect();
  }, []);
  const s =
    snap.status === 'open'
      ? { dot: 'bg-[var(--ok)]', word: snap.pingMs !== null ? `Uplink ${snap.pingMs} ms` : 'Uplink', tone: 'text-[var(--text-muted)]' }
      : snap.status === 'closed'
        ? { dot: 'bg-[var(--err)]', word: 'Offline', tone: 'text-[var(--err)]' }
        : { dot: 'bg-[var(--warn)] bf-pulse', word: 'Linking', tone: 'text-[var(--warn)]' };
  return (
    <span role="status" className={`flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] ${s.tone}`}>
      <span aria-hidden className={`h-2 w-2 ${s.dot}`} />
      <span className={dotOnly ? 'sr-only' : 'tabular-nums'}>{s.word}</span>
    </span>
  );
}
