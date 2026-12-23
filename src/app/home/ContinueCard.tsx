'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { theatreName } from './feedFormat';
import { relayStore } from '@/lib/relayClient';
import { rematchUrl } from '@/lib/quickPlay';
import { lastSkirmishSummary } from '@/lib/skirmish';
import { leaveFor } from '@/app/menu/stage';
import { useProfile } from '@/app/identity/useProfile';

interface Continue {
  kicker: string;
  title: string;
  action: string;
  go: () => void;
  sfx?: 'deploy';
}

/**
 * Pick up where you left off (docs/player-flows.md 6.1), in priority order: a running match on this tab
 * ("Rejoin battle"), a waiting briefing ("Back to briefing CODE"), else the last skirmish ("Rematch").
 * Null when there is nothing to continue. Without `rematch` (Play and Matches, playtest 13: only Home
 * said you still held a briefing) only a running battle or a waiting briefing counts.
 */
export function useContinue(rematch: boolean): Continue | null {
  const router = useRouter();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const profile = useProfile();
  if (snap.match && snap.playerId && snap.lobby?.phase === 'in_game') {
    const m = snap.match;
    return {
      kicker: 'Battle in progress',
      title: `${theatreName(m.mapId)} · ${m.players.length} nations`,
      action: 'Rejoin battle',
      go: () => router.push(`/play/${encodeURIComponent(m.matchId)}?player=${encodeURIComponent(snap.playerId!)}&seed=${m.matchSeed}`),
    };
  } else if (snap.lobby?.phase === 'waiting') {
    const code = snap.lobby.matchId;
    return { kicker: 'Room waiting', title: `Room ${code} · ${snap.lobby.players.length} commander${snap.lobby.players.length === 1 ? '' : 's'}`, action: `Back to room`, go: () => router.push('/lobby') };
  } else if (rematch && profile.lastSkirmish) {
    // Partner AIs and the alliance mode too (playtest 4: "Iran vs 1 AI" hid a partner and the mode).
    return {
      kicker: 'Last battle',
      title: lastSkirmishSummary(profile.lastSkirmish),
      action: 'Rematch',
      go: () => router.push(leaveFor(rematchUrl())),
      sfx: 'deploy',
    };
  }
  return null;
}

export default function ContinueCard({ rematch = true }: { rematch?: boolean }) {
  const line = useContinue(rematch);
  if (!line) return null;
  return (
    <section aria-label="Continue" data-continue={line.kicker} className="menu-entry">
      <div className="min-w-0 flex-1">
        <p className="menu-label">{line.kicker}</p>
        <p className="menu-entry-name truncate">{line.title}</p>
      </div>
      <button
        type="button"
        data-sfx={line.sfx}
        onClick={line.go}
        className="menu-act"
      >
        {line.action}
      </button>
    </section>
  );
}
