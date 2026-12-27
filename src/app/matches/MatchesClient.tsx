'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import { PLAY_VS_AI, createPrivateBriefing, playVsAiUrl } from '@/lib/quickPlay';
import MatchCard from '@/app/components/MatchCard';
import { useJoinListed } from '@/app/components/useJoinListed';
import { HomeLive, LiveBattles } from '@/app/home/HomeLive';
import ContinueCard from '@/app/home/ContinueCard';
import { Order } from '@/app/menu/controls';
import MatchFilters, { type Filters } from './MatchFilters';

/** /matches (docs/player-flows.md 6.3): the open rooms, then the battles being fought. */
export default function MatchesClient() {
  const router = useRouter();
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join, mine } = useJoinListed();
  // Polish loop 69: already waiting in a room, the empty state leads back to it (Create would ask to leave it).
  const holding = relay.lobby?.phase === 'waiting';
  const [filters, setFilters] = useState<Filters>({ mode: 'all', mapId: 'all', hasRoom: true });
  const [creating, setCreating] = useState(false);
  const shown = list.matches.filter(
    (m) =>
      (filters.mode === 'all' || (filters.mode === 'ffa') === (m.diplomacy === 'off')) &&
      (filters.mapId === 'all' || m.mapId === filters.mapId) &&
      (!filters.hasRoom || m.humans < m.maxPlayers),
  );
  const create = async () => {
    setCreating(true);
    // A listed room: commanders find it here; Invite is one press away in the room.
    const code = await createPrivateBriefing({ listed: true }, (url) => router.push(url), { invite: false });
    setCreating(false);
    if (code) router.push('/lobby');
  };

  return (
    <>
      <ContinueCard rematch={false} />
      <section aria-labelledby="open-rooms" className="flex flex-col gap-2">
        <h2 id="open-rooms" className="menu-label">
          Open rooms
        </h2>
        {list.matches.length > 0 && <MatchFilters value={filters} onChange={setFilters} />}
        <p aria-live="polite" className={shown.length > 0 ? 'sr-only' : 'menu-empty'}>
          {list.status === 'offline'
            ? 'No answer from the game server. Rooms come back when it does.'
            : list.status === 'loading'
              ? 'Looking for rooms…'
              : shown.length === 0
                ? list.matches.length > 0
                  ? 'No room like that right now.'
                  : 'Nobody is waiting. Open a room, or take a quick battle.'
                : `${shown.length} ${shown.length === 1 ? 'room' : 'rooms'}`}
        </p>
        {shown.length > 0 && (
          <ul className="menu-options">
            {shown.map((m) => (
              <li key={m.listingId}>
                <MatchCard match={m} myPing={relay.pingMs} busy={busy === m.listingId} mine={mine(m.listingId)} onJoin={() => void join(m.listingId)} />
              </li>
            ))}
          </ul>
        )}
        {list.status === 'offline' ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => roomList.refresh()} className="menu-act">
              Try again
            </button>
            <button type="button" data-sfx="deploy" onClick={() => router.push(playVsAiUrl())} className="menu-act menu-act-plain">
              {PLAY_VS_AI}
            </button>
          </div>
        ) : holding ? null : (
          <Order label={creating ? 'Creating…' : 'Open a room'} note="Anyone can join it" disabled={creating} onClick={() => void create()} />
        )}
      </section>
      <LiveBattles />
      <HomeLive />
    </>
  );
}
