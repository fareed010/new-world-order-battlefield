'use client';

import type { RelayStatus } from '@/lib/relayClient';

/** Link to the relay: glyph + word (+ ping when linked). Same wording as the hub nav's UplinkPill ("UPLINK 42 MS"). */
export default function UplinkStatus({ status, pingMs }: { status: RelayStatus; pingMs: number | null }) {
  const s =
    status === 'open'
      ? { glyph: '●', word: 'UPLINK', cls: 'text-[var(--ok)]', pulse: false }
      : status === 'connecting' || status === 'idle' // idle: the socket has not been asked yet; not an outage
        ? { glyph: '◌', word: 'LINKING…', cls: 'text-[var(--warn)]', pulse: true }
        : { glyph: '⊘', word: 'OFFLINE', cls: 'text-[var(--err)]', pulse: false };
  return (
    <span role="status" className={`flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] ${s.cls}`}>
      <span aria-hidden className={s.pulse ? 'bf-pulse' : ''}>
        {s.glyph}
      </span>
      <span className="max-[419px]:sr-only">{s.word}</span>
      {status === 'open' && pingMs !== null && (
        <span className="tabular-nums text-[var(--text-muted)]">
          {pingMs} ms<span className="sr-only"> round trip</span>
        </span>
      )}
    </span>
  );
}
