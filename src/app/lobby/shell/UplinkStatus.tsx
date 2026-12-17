'use client';

import type { RelayStatus } from '@/lib/relayClient';

/**
 * Link to the relay for the lobby / invite header: the same square dot, wording and tones as the hub
 * nav's UplinkPill ("UPLINK 42 MS" / "LINKING" / "OFFLINE"), so every header reads alike (playtest 9:
 * a round green glyph here looked like a different app). Unlike UplinkPill it is driven by props and
 * never dials the relay itself: the lobby owns its own connection and reconnect flow.
 */
export default function UplinkStatus({ status, pingMs }: { status: RelayStatus; pingMs: number | null }) {
  const ping = status === 'open' && pingMs !== null ? pingMs : null;
  const s =
    status === 'open'
      ? { dot: 'bg-[var(--ok)]', word: 'Uplink', state: 'Uplink connected', tone: 'text-[var(--text-muted)]' }
      : status === 'connecting' || status === 'idle' // idle: the socket has not been asked yet; not an outage
        ? { dot: 'bg-[var(--warn)] bf-pulse', word: 'Linking', state: 'Linking', tone: 'text-[var(--warn)]' }
        : { dot: 'bg-[var(--err)]', word: 'Offline', state: 'Offline', tone: 'text-[var(--err)]' };
  const offline = status !== 'open' && status !== 'connecting' && status !== 'idle';
  const latency = ping !== null ? `Relay latency ${ping} ms` : offline ? 'Relay offline' : undefined;
  return (
    <span title={latency} className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap font-mono text-[11px] uppercase tracking-[0.12em] ${s.tone}`}>
      <span aria-hidden className={`h-2 w-2 shrink-0 ${s.dot}`} />
      {/* Narrow phones: an outage keeps its word; healthy states may go dot-only. */}
      <span aria-hidden className={`tabular-nums ${offline ? '' : 'max-[419px]:hidden'}`}>
        {s.word}
        {ping !== null ? ` ${ping} ms` : ''}
      </span>
      {/* Announced only when the state word changes, never on a ping update. */}
      <span role="status" className="sr-only">
        {s.state}
      </span>
      {latency && <span className="sr-only">{latency}</span>}
    </span>
  );
}
