'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { getRelay, relayStore } from '@/lib/relayClient';

/**
 * Relay link status for the hub nav: "Uplink 42 ms" / "Linking" / "Offline". Mounting it warms the
 * relay socket so PLAY is one round trip away.
 *
 * Accessibility: only the connection state is a live region (announced when it changes). The ping
 * number changes every couple of seconds, so it is visible text only (aria-hidden), with a non-live
 * sr-only copy and a tooltip ("Relay latency 42 ms") to read it on demand.
 */
export default function UplinkPill({ dotOnly = false, labelFrom }: { dotOnly?: boolean; labelFrom?: 'xl' }) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  useEffect(() => {
    const r = getRelay();
    // A hub screen always wants a live uplink: also redial a link that closed earlier (e.g. 'Connection
    // lost' in a match, then Back to HQ), or PLAY would read offline and start a skirmish meanwhile.
    // During an outage the uplink keeper's backoff does the redialling (no extra failed dial per page).
    const st = r.getSnapshot().status;
    if (st === 'idle' || (st === 'closed' && !r.uplinkBackingOff())) void r.connect();
    // And keep redialling while the relay is down, so the header recovers within seconds of it coming back.
    return r.keepUplink();
  }, []);
  const ping = snap.status === 'open' && snap.pingMs !== null ? snap.pingMs : null;
  const s =
    snap.status === 'open'
      ? { dot: 'bg-[var(--ok)]', word: 'Uplink', state: 'Uplink connected', tone: 'text-[var(--text-muted)]' }
      : snap.status === 'closed'
        ? { dot: 'bg-[var(--err)]', word: 'Offline', state: 'Offline', tone: 'text-[var(--err)]' }
        : { dot: 'bg-[var(--warn)] bf-pulse', word: 'Linking', state: 'Linking', tone: 'text-[var(--warn)]' };
  const offline = snap.status === 'closed';
  const latency = ping !== null ? `Relay latency ${ping} ms` : snap.status === 'closed' ? 'Relay offline' : undefined;
  return (
    <span
      title={latency}
      className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.12em] ${s.tone}`}
    >
      {/* Phones offline: the word alone (no square), so the strip still fits at 375 px. */}
      {!(dotOnly && offline) && <span aria-hidden className={`h-2 w-2 shrink-0 ${s.dot}`} />}
      {/* An outage always shows its word, even on phones / narrow headers: a bare red square reads
          like a recording dot (playtest 6). Healthy states may stay dot-only. */}
      {offline ? (
        <span aria-hidden className={dotOnly ? 'text-[10px] tracking-[0.04em]' : ''}>
          {s.word}
        </span>
      ) : (
        !dotOnly && (
          <span aria-hidden className={`tabular-nums ${labelFrom === 'xl' ? 'hidden xl:inline' : ''}`}>
            {s.word}
            {ping !== null ? ` ${ping} ms` : ''}
          </span>
        )
      )}
      {/* Announced only when the state word changes, never on a ping update. */}
      <span role="status" className="sr-only">
        {s.state}
      </span>
      {/* Not live: read on demand (browse mode), never announced as it changes. */}
      {latency && <span className="sr-only">{latency}</span>}
    </span>
  );
}
