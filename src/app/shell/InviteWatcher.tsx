'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { REJOIN_OFFER_MS, getRelay, loadRejoin, navigationAllowsRestore, relayStore } from '@/lib/relayClient';
import { dismissToast, showToast } from '@/app/toasts/toastStore';
import { lobbyActions } from '@/app/lobby/useLobbyActions';

/**
 * "<name> joined your briefing" / "<name> left" toasts while this tab sits in a waiting room
 * (docs/player-flows.md 7.7), from a diff of the relay's lobby roster. The lobby already plays the
 * join cue, so these are silent there.
 *
 * Also, once per page load: a reload that landed outside the play page while this tab still holds a
 * running match's seat (sessionStorage, within the relay's grace) offers "Rejoin" (the play page
 * itself reconnects on its own).
 *
 * And (polish loop 27): a briefing this tab is seated in that deploys while the player is on another
 * page (the hidden /lobby route runs no effects) follows the match to /play; on another play page (a
 * skirmish) a sticky "Go to battle" toast offers it instead. Lockstep waits on this seat otherwise.
 * That toast goes away (polish loop 30) once the tab is on that battle's page or no longer holds
 * that match (stall-dropped, finished, left), so it never sends the player to a dead battle later.
 */
export default function InviteWatcher() {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const stored = loadRejoin();
    // Only after a reload / Back (a duplicated tab copies the seat but must not take it over).
    if (!stored || stored.finished || !navigationAllowsRestore() || location.pathname.startsWith('/play/') || getRelay().getSnapshot().match) return;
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
  // The match this tab already knew of (at mount, or followed since): only a new one is followed.
  const knownMatch = useRef<string | null | undefined>(undefined);
  const deployedToast = useRef<{ id: number; matchId: string } | null>(null);
  useEffect(() => {
    const m = snap.match;
    if (knownMatch.current === undefined) {
      knownMatch.current = m?.matchId ?? null;
      return;
    }
    if (!m || m.matchId === knownMatch.current) return;
    knownMatch.current = m.matchId;
    if (snap.lobby?.phase !== 'in_game' || !snap.playerId) return;
    const target = `/play/${encodeURIComponent(m.matchId)}`;
    const path = location.pathname;
    if (path.startsWith('/lobby') || path === target) return; // LobbyClient / the play page handle it
    const qs = new URLSearchParams({ player: snap.playerId, seed: String(m.matchSeed) });
    const go = () => {
      if (getRelay().getSnapshot().match?.matchId !== m.matchId) return; // that battle is gone
      lobbyActions.markRedirected(m.matchId);
      router.push(`${target}?${qs.toString()}`);
    };
    if (!path.startsWith('/play/')) return go();
    const id = showToast({
      key: `deployed-${m.matchId}`,
      title: 'Your room deployed',
      body: 'The other commanders are waiting for you.',
      tone: 'info',
      durationMs: 0,
      actions: [{ label: 'Go to battle', onClick: go }],
    });
    deployedToast.current = { id, matchId: m.matchId };
  }, [snap.match, snap.lobby?.phase, snap.playerId, router]);
  // The sticky "Go to battle" toast: gone once that battle's page is open or the match is not ours.
  const currentMatch = snap.match?.matchId ?? null;
  useEffect(() => {
    const t = deployedToast.current;
    if (!t) return;
    if (currentMatch === t.matchId && !pathname.startsWith(`/play/${encodeURIComponent(t.matchId)}`)) return;
    dismissToast(t.id);
    deployedToast.current = null;
  }, [currentMatch, pathname]);
  const seen = useRef<{ room: string; host: string; names: Map<string, string> } | null>(null);
  useEffect(() => {
    const lobby = snap.lobby && snap.lobby.phase === 'waiting' ? snap.lobby : null;
    if (!lobby) {
      seen.current = null;
      return;
    }
    const names = new Map(lobby.players.filter((p) => p.id !== snap.playerId).map((p) => [p.id, p.name]));
    const prev = seen.current;
    seen.current = { room: lobby.matchId, host: lobby.hostId, names };
    if (!prev || prev.room !== lobby.matchId) return;
    const iHost = lobby.hostId === snap.playerId;
    for (const [id, name] of names) {
      if (!prev.names.has(id)) showToast({ title: `${name} joined ${iHost ? 'your' : 'the'} room`, tone: 'ok', silent: location.pathname.startsWith('/lobby') });
    }
    for (const [id, name] of prev.names) {
      if (!names.has(id)) showToast({ title: `${name} left`, body: iHost && prev.host === id ? 'You are the host now.' : undefined, tone: 'info', silent: location.pathname.startsWith('/lobby') });
    }
  }, [snap.lobby, snap.playerId]);
  return null;
}
