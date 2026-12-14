'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import MatchCard from '@/app/components/MatchCard';
import { useJoinListed } from '@/app/components/useJoinListed';

/** The first open briefings as cards, plus "All matches". */
export default function OpenMatchesStrip() {
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join } = useJoinListed();
  const open = list.matches.filter((m) => m.humans < m.maxPlayers);
  return (
    <section aria-labelledby="open-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 id="open-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
          Open briefings
        </h2>
        <Link href="/matches" className="inline-flex items-center pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
          All matches →
        </Link>
      </div>
      {list.status === 'offline' ? (
        <p className="rounded-sm border border-dashed border-[var(--line)] px-3 py-3 text-sm text-[var(--text-muted)]">
          {/* Same wording as the PLAY button: only a known-down relay turns PLAY into a skirmish. */}
          {relay.status === 'closed' ? 'Uplink offline. PLAY starts a skirmish vs AI.' : 'HQ is not answering yet. Still trying…'}
        </p>
      ) : open.length === 0 ? (
        <p className="rounded-sm border border-dashed border-[var(--line)] px-3 py-3 text-sm text-[var(--text-muted)]">
          {list.status === 'loading' ? 'Scanning for briefings…' : 'No open briefings yet. PLAY starts one.'}
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {open.slice(0, 4).map((m) => (
            <MatchCard key={m.listingId} match={m} myPing={relay.pingMs} busy={busy === m.listingId} onJoin={() => void join(m.listingId)} />
          ))}
        </div>
      )}
    </section>
  );
}
