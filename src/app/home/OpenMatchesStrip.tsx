'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import MatchCard from '@/app/components/MatchCard';
import { useJoinListed } from '@/app/components/useJoinListed';

/**
 * Cards shown on Home; the rest are behind "All matches". The box below the heading keeps one height
 * through loading, offline, empty and listed (polish loop 53: up to four 280 px cards arriving after
 * hydration pushed the nation picks and Daily operation down by about 1100 px on a phone).
 */
export const HOME_MATCH_CARDS = 2;
/** Two 64 px compact rows and a gap below sm; one row of two cards from sm. */
const LIST_BOX = 'min-h-[136px] sm:min-h-16';

/** The first open briefings as compact rows, plus "All matches". */
export default function OpenMatchesStrip() {
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join, mine } = useJoinListed();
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
        // A known-down relay is one line (playtest 11: a 136 px dashed box, mostly empty); while HQ may
        // still answer the box keeps the list's height, so the cards arriving do not move the page.
        <p className={`${relay.status === 'closed' ? '' : LIST_BOX} rounded-sm border border-dashed border-[var(--line)] px-3 py-3 text-sm text-[var(--text-muted)]`}>
          {/* Same wording as the PLAY button: only a known-down relay turns PLAY into a skirmish. */}
          {relay.status === 'closed' ? 'Uplink offline. PLAY starts a skirmish vs AI.' : 'HQ is not answering yet. Still trying…'}
        </p>
      ) : open.length === 0 ? (
        <p className={`${LIST_BOX} rounded-sm border border-dashed border-[var(--line)] px-3 py-3 text-sm text-[var(--text-muted)]`}>
          {list.status === 'loading' ? 'Scanning for briefings…' : 'No open briefings yet. PLAY starts one.'}
        </p>
      ) : (
        <div className={`${LIST_BOX} grid grid-cols-1 content-start gap-2 sm:grid-cols-2`}>
          {open.slice(0, HOME_MATCH_CARDS).map((m) => (
            <MatchCard compact key={m.listingId} match={m} myPing={relay.pingMs} busy={busy === m.listingId} mine={mine(m.listingId)} onJoin={() => void join(m.listingId)} />
          ))}
        </div>
      )}
    </section>
  );
}
