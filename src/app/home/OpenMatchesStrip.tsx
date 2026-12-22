'use client';

import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import MatchCard from '@/app/components/MatchCard';
import { useJoinListed } from '@/app/components/useJoinListed';

/** Cards shown on Home; the rest are behind "All matches". */
export const HOME_MATCH_CARDS = 2;

/** Rooms you can join right now, under the two buttons. Nothing while there are none. */
export default function OpenMatchesStrip() {
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join, mine } = useJoinListed();
  const open = list.matches.filter((m) => m.humans < m.maxPlayers);
  if (list.status === 'offline' || open.length === 0) return null;
  return (
    <section aria-labelledby="open-title" className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h2 id="open-title" className="text-[13px] font-semibold text-[var(--text-muted)]">
          Open rooms
        </h2>
        <Link href="/matches" className="inline-flex items-center text-[13px] text-[var(--accent)] underline-offset-4 hover:underline pointer-coarse:min-h-10">
          All matches
        </Link>
      </div>
      <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {open.slice(0, HOME_MATCH_CARDS).map((m) => (
          <MatchCard compact key={m.listingId} match={m} myPing={relay.pingMs} busy={busy === m.listingId} mine={mine(m.listingId)} onJoin={() => void join(m.listingId)} />
        ))}
      </div>
    </section>
  );
}
