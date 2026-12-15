'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { relayStore } from '@/lib/relayClient';
import { offlineSkirmishUrl } from '@/lib/quickPlay';
import { SKIRMISH_MODES } from '@/lib/skirmish';
import { useProfile } from '@/app/identity/useProfile';

/** "China theatre": a map named after a nation must not read as a second nation ("China vs 1 AI · China", playtest 5). */
function theatreName(mapId: string): string {
  const name = getMapCatalogEntry(mapId).name;
  return /theatre$/i.test(name) ? name : `${name} theatre`;
}

/**
 * Pick up where you left off (docs/player-flows.md 6.1), in priority order: a running match on this tab
 * ("Rejoin battle"), a waiting briefing ("Back to briefing CODE"), else the last skirmish ("Rematch").
 * Hidden when there is nothing to continue.
 */
export default function ContinueCard() {
  const router = useRouter();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const profile = useProfile();
  let line: { kicker: string; title: string; action: string; go: () => void } | null = null;
  if (snap.match && snap.playerId && snap.lobby?.phase === 'in_game') {
    const m = snap.match;
    line = {
      kicker: 'Battle in progress',
      title: `${theatreName(m.mapId)} · ${m.players.length} nations`,
      action: 'Rejoin battle',
      go: () => router.push(`/play/${encodeURIComponent(m.matchId)}?player=${encodeURIComponent(snap.playerId!)}&seed=${m.matchSeed}`),
    };
  } else if (snap.lobby?.phase === 'waiting') {
    const code = snap.lobby.matchId;
    line = { kicker: 'Briefing waiting', title: `Room ${code} · ${snap.lobby.players.length} commander${snap.lobby.players.length === 1 ? '' : 's'}`, action: `Back to briefing`, go: () => router.push('/lobby') };
  } else if (profile.lastSkirmish) {
    const s = profile.lastSkirmish;
    // Partner AIs and the alliance mode too (playtest 4: "Iran vs 1 AI" hid a partner and the mode).
    const partners = s.mode && s.mode !== 'ffa' ? (s.partners?.length ?? 0) : 0;
    const mode = s.mode && s.mode !== 'ffa' ? SKIRMISH_MODES.find((m) => m.id === s.mode)?.label : null;
    line = {
      kicker: 'Last skirmish',
      title: [
        `${getCountry(s.countryId).name} vs ${s.ai.length} AI${partners ? ` + ${partners} partner AI` : ''}`,
        mode,
        theatreName(s.mapId),
      ]
        .filter(Boolean)
        .join(' · '),
      action: 'Rematch',
      go: () => router.push(offlineSkirmishUrl()),
    };
  }
  if (!line) return null;
  return (
    <section aria-label="Continue" className="flex items-center gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">{line.kicker}</p>
        <p className="truncate text-sm font-semibold text-[var(--text-strong)]">{line.title}</p>
      </div>
      <button
        type="button"
        onClick={line.go}
        className="min-h-[44px] shrink-0 rounded-sm border border-[var(--accent)] px-3 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
      >
        {line.action}
      </button>
    </section>
  );
}
