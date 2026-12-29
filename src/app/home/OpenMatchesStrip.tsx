'use client';

import { useSyncExternalStore } from 'react';
import { FIND_PLAYERS } from '@/config/playNames';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import MatchCard from '@/app/components/MatchCard';
import { useJoinListed } from '@/app/components/useJoinListed';

/** Cards shown in the multiplayer panel; the rest are on /matches. */
const CARDS = 4;

/** Rooms you can join right now. */
export default function OpenMatchesStrip() {
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join, mine } = useJoinListed();
  const open = list.matches.filter((m) => m.humans < m.maxPlayers);
  return (
    <section aria-labelledby="open-title" className="flex flex-col gap-2">
      <h2 id="open-title" className="menu-label">
        Open rooms
      </h2>
      {open.length === 0 && <p className="menu-empty">{list.status === 'offline' ? 'No link to the game server. Trying again…' : `Nobody is waiting. Press ${FIND_PLAYERS} to open a room for others to join.`}</p>}
      {open.slice(0, CARDS).map((m) => (
        <MatchCard key={m.listingId} match={m} myPing={relay.pingMs} busy={busy === m.listingId} mine={mine(m.listingId)} onJoin={() => void join(m.listingId)} />
      ))}
    </section>
  );
}
