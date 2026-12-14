'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { REJOIN_OFFER_MS, getRelay, loadRejoin, navigationAllowsRestore, relayStore } from '@/lib/relayClient';
import { showToast } from '@/app/toasts/toastStore';

/**
 * "<name> joined your briefing" / "<name> left" toasts while this tab sits in a waiting room
 * (docs/player-flows.md 7.7), from a diff of the relay's lobby roster. The lobby already plays the
 * join cue, so these are silent there.
 *
 * Also, once per page load: a reload that landed outside the play page while this tab still holds a
 * running match's seat (sessionStorage, within the relay's grace) offers "Rejoin" (the play page
 * itself reconnects on its own).
 */
export default function InviteWatcher() {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const router = useRouter();
  useEffect(() => {
    const stored = loadRejoin();
    // Only after a reload / Back (a duplicated tab copies the seat but must not take it over).
    if (!stored || !navigationAllowsRestore() || location.pathname.startsWith('/play/') || getRelay().getSnapshot().match) return;
    const age = Date.now() - stored.savedAt;
    if (!(age >= 0 && age < REJOIN_OFFER_MS)) return;
    showToast({
      key: `rejoin-${stored.matchId}`,
      title: 'Your battle is still running',
      body: 'Your seat is held for a few more seconds.',
      tone: 'info',
      durationMs: Math.max(2000, REJOIN_OFFER_MS - age),
      actions: [{ label: 'Rejoin', onClick: () => router.push(`/play/${encodeURIComponent(stored.matchId)}`) }],
    });
  }, [router]);
  const seen = useRef<{ room: string; names: Map<string, string> } | null>(null);
  useEffect(() => {
    const lobby = snap.lobby && snap.lobby.phase === 'waiting' ? snap.lobby : null;
    if (!lobby) {
      seen.current = null;
      return;
    }
    const names = new Map(lobby.players.filter((p) => p.id !== snap.playerId).map((p) => [p.id, p.name]));
    const prev = seen.current;
    seen.current = { room: lobby.matchId, names };
    if (!prev || prev.room !== lobby.matchId) return;
    const iHost = lobby.hostId === snap.playerId;
    for (const [id, name] of names) {
      if (!prev.names.has(id)) showToast({ title: `${name} joined ${iHost ? 'your' : 'the'} briefing`, tone: 'ok', silent: location.pathname.startsWith('/lobby') });
    }
    for (const [id, name] of prev.names) {
      if (!names.has(id)) showToast({ title: `${name} left`, tone: 'info', silent: location.pathname.startsWith('/lobby') });
    }
  }, [snap.lobby, snap.playerId]);
  return null;
}
