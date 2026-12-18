'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import { PLAY_VS_AI, createPrivateBriefing, offlineSkirmishUrl } from '@/lib/quickPlay';
import MatchCard from '@/app/components/MatchCard';
import PlayButton from '@/app/components/PlayButton';
import { useJoinListed } from '@/app/components/useJoinListed';
import { LiveBattles } from '@/app/home/HomeLive';
import ContinueCard from '@/app/home/ContinueCard';
import MatchFilters, { type Filters } from './MatchFilters';

const secondary =
  'min-h-[44px] rounded-sm border border-[var(--line-strong)] px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-strong)] hover:border-[var(--accent)]';

/** /matches (docs/player-flows.md 6.3): listed open briefings as cards, then the live battles. */
export default function MatchesClient() {
  const router = useRouter();
  const list = useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const { busy, join, mine } = useJoinListed();
  // Polish loop 69: already waiting in a briefing, the empty state leads back to it (Create would ask to leave it).
  const holding = relay.lobby?.phase === 'waiting';
  const [filters, setFilters] = useState<Filters>({ mode: 'all', mapId: 'all', hasRoom: true });
  const [creating, setCreating] = useState(false);
  const shown = list.matches.filter(
    (m) =>
      (filters.mode === 'all' || (filters.mode === 'ffa') === (m.diplomacy === 'off')) &&
      (filters.mapId === 'all' || m.mapId === filters.mapId) &&
      (!filters.hasRoom || m.humans < m.maxPlayers),
  );

  return (
    <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-5 px-4 py-6 md:px-8 md:py-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">Open briefings</p>
          <h1 className="text-3xl font-bold tracking-tight text-[var(--text-strong)]">Matches</h1>
        </div>
        {/* Fixed width, right-aligned on wide screens: "Scanning…" -> "N shown · …" must not move it (layout shift). */}
        <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-dim)] sm:w-[24em] sm:text-right" aria-live="polite">
          {list.status === 'ready' ? `${shown.length} shown · refreshes every 5 s` : list.status === 'offline' ? 'Uplink offline' : 'Scanning…'}
        </p>
      </div>
      <ContinueCard rematch={false} />
      <MatchFilters value={filters} onChange={setFilters} />

      {list.status === 'offline' ? (
        <div className="flex min-h-[148px] flex-col items-start gap-3 border border-dashed border-[var(--line)] p-6">
          <p className="text-[15px] font-semibold text-[var(--text-strong)]">Uplink offline.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => router.push(offlineSkirmishUrl())}
              className="min-h-[44px] rounded-sm bg-[var(--cta)] px-4 font-mono text-[12px] font-bold uppercase tracking-[0.16em] text-[var(--on-cta)] hover:bg-[var(--cta-hover)]"
            >
              {PLAY_VS_AI}
            </button>
            <button type="button" onClick={() => roomList.refresh()} className={secondary}>
              Retry
            </button>
          </div>
        </div>
      ) : list.status === 'loading' ? (
        <ul aria-label="Loading briefings" className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {/* One row of card-height placeholders (most of the time there are 0-3 rooms), so the page
              below does not jump up by several hundred px when the list arrives. */}
          {['', 'hidden md:block', 'hidden lg:block'].map((vis, i) => (
            <li key={i} aria-hidden className={`bf-pulse h-[148px] rounded-sm border border-[var(--line)] bg-[var(--panel)] ${vis}`} />
          ))}
        </ul>
      ) : shown.length === 0 ? (
        // min-h matches the loading placeholders (148px), so Live battles below does not jump up when the list lands.
        <div className="flex min-h-[148px] flex-col items-start gap-3 border border-dashed border-[var(--line)] p-6">
          <p className="text-[15px] font-semibold text-[var(--text-strong)]">No open briefings{list.matches.length ? ' match these filters' : ''}.</p>
          <div className="flex w-full max-w-[520px] flex-col gap-2 sm:flex-row">
            <div className="flex-1">
              <PlayButton variant="compact" className="h-11 w-full justify-center" />
            </div>
            <button
              type="button"
              disabled={creating}
              onClick={async () => {
                if (holding) return router.push('/lobby');
                setCreating(true);
                const code = await createPrivateBriefing({ listed: true }, (url) => router.push(url), { invite: false });
                setCreating(false);
                if (!code) return;
                // A listed room: commanders find it in Matches; Invite is one tap away in the room.
                router.push('/lobby');
              }}
              className={secondary}
            >
              {holding ? 'Back to briefing' : creating ? 'Creating…' : 'Create briefing'}
            </button>
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {shown.map((m) => (
            <li key={m.listingId}>
              <MatchCard match={m} myPing={relay.pingMs} busy={busy === m.listingId} mine={mine(m.listingId)} onJoin={() => void join(m.listingId)} />
            </li>
          ))}
        </ul>
      )}

      <LiveBattles />
    </div>
  );
}
