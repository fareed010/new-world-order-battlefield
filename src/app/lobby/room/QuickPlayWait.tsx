'use client';

import { useEffect, useRef, useState } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { useProfile } from '@/app/identity/useProfile';
import { lobbyActions } from '../useLobbyActions';
import { openInviteSheet } from './InviteSheet';
import { getRelay } from '@/lib/relayClient';
import { AUTO_AFTER_S, AUTO_TRACK_INIT, COUNTDOWN_S, autoCountdown, nextAutoTrack } from './autoDeploy';

/**
 * When the local seat started waiting in each briefing: survives a remount (someone joins, then leaves)
 * and, through sessionStorage, a page reload (playtest 7: the timer read 0:02 again after a reload).
 * `keptWaiting`: briefings where the player chose Keep waiting (polish loop 39: the choice was lost on
 * the same remount, and auto-deploy fired 10 s after a passer-by left).
 */
const waitingSince = new Map<string, number>();
const keptWaiting = new Set<string>();
const WAITING_KEY = 'rts.qpWaitingSince';

function storedEntry(matchId: string): { at?: number; keep: boolean } {
  try {
    const v = (JSON.parse(sessionStorage.getItem(WAITING_KEY) ?? '{}') as Record<string, unknown>)[matchId];
    const raw = typeof v === 'object' && v !== null ? (v as { at?: unknown; keep?: unknown }) : { at: v };
    const at = typeof raw.at === 'number' && Number.isFinite(raw.at) && raw.at <= Date.now() ? raw.at : undefined;
    return { at, keep: raw.keep === true };
  } catch {
    return { keep: false };
  }
}

function storeEntry(matchId: string, at: number) {
  waitingSince.set(matchId, at);
  try {
    // One briefing at a time: older entries are dropped.
    sessionStorage.setItem(WAITING_KEY, JSON.stringify({ [matchId]: { at, keep: keptWaiting.has(matchId) } }));
  } catch {
    /* storage off: the in-memory map and set still cover a remount */
  }
}

function clock(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Alone in a quick-play briefing (docs/player-flows.md 7.2, D7): a searching banner with "Deploy vs AI
 * now" from second 0, "Invite a friend" and "Keep waiting". After 45 s (Settings: auto-deploy on) a
 * 10 s countdown adds one AI opponent and readies up, so nobody waits forever. Rendered only while the
 * local seat is alone; a human joining unmounts it, which cancels the countdown. A briefing this
 * client opened with Regroup waits for the squad instead (no countdown).
 */
export default function QuickPlayWait({ lobby, self, frozen }: { lobby: LobbyState; self: LobbyPlayer; frozen: boolean }) {
  const profile = useProfile();
  const isHost = lobby.hostId === self.id;
  // Wait start and the last 1 s clock tick (ms); null until the effect has read the stored start.
  const [clockMs, setClockMs] = useState<{ start: number; now: number } | null>(null);
  const [keepWaiting, setKeepWaitingState] = useState(() => keptWaiting.has(lobby.matchId) || storedEntry(lobby.matchId).keep);
  const setKeepWaiting = () => {
    keptWaiting.add(lobby.matchId);
    const at = waitingSince.get(lobby.matchId) ?? storedEntry(lobby.matchId).at;
    if (at !== undefined) storeEntry(lobby.matchId, at);
    setKeepWaitingState(true);
  };
  const deployedRef = useRef(false);
  const [deployed, setDeployed] = useState(false);
  useEffect(() => {
    const stored = storedEntry(lobby.matchId);
    if (stored.keep) keptWaiting.add(lobby.matchId);
    let start = waitingSince.get(lobby.matchId) ?? stored.at ?? Date.now();
    // Back from company (someone joined, then left): never skip straight past the 10 s countdown.
    start = Math.max(start, Date.now() - AUTO_AFTER_S * 1000);
    storeEntry(lobby.matchId, start);
    const tick = () => setClockMs({ start, now: Date.now() });
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lobby.matchId]);
  const canDeploy = isHost && !!self.countryId && !frozen;
  // A briefing opened with Regroup waits for the squad: no auto-deploy countdown there.
  const squad = getRelay().isSquadBriefing(lobby.matchId);
  const auto = profile.prefs.autoDeployAlone && !keepWaiting && canDeploy && !squad;
  const elapsed = clockMs ? Math.max(0, Math.floor((clockMs.now - clockMs.start) / 1000)) : 0;
  // When auto-deploy last became possible (polish loop 68: after second 55 it deployed at once).
  const [autoTrack, setAutoTrack] = useState(AUTO_TRACK_INIT);
  if (clockMs) {
    const next = nextAutoTrack(autoTrack, auto, clockMs.now);
    if (next !== autoTrack) setAutoTrack(next);
  }
  const { counting, left } = clockMs ? autoCountdown(clockMs.start, clockMs.now, autoTrack) : { counting: false, left: COUNTDOWN_S };
  // The countdown deploys once per briefing (polish loop 43: a refused attempt retried every 6 s for
  // as long as the briefing stayed open); a manual Deploy click may still retry.
  const autoFired = useRef(false);
  const [autoTried, setAutoTried] = useState(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    },
    [],
  );
  const deploy = (auto = false) => {
    if (deployedRef.current || !canDeploy) return;
    deployedRef.current = true;
    setDeployed(true);
    if (auto) setAutoTried(true);
    // If the relay refused (e.g. a rate limit), allow another (manual) try.
    if (retryTimer.current !== null) clearTimeout(retryTimer.current);
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      deployedRef.current = false;
      setDeployed(false);
    }, 6000);
    lobbyActions.deployVsAI(lobby);
  };
  useEffect(() => {
    if (!counting || left > 0 || autoFired.current) return;
    autoFired.current = true;
    deploy(true);
  });
  const autoFailed = counting && left <= 0 && autoTried && !deployed;

  return (
    <section aria-labelledby="qp-title" className="bf-ticks flex flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
      <div className="flex items-center gap-3">
        {/* Uplink lost (frozen): nobody can find this briefing, so it stops claiming to search (playtest 9). */}
        <span aria-hidden className={`h-2 w-2 ${frozen ? 'bg-[var(--warn)]' : 'bf-pulse bg-[var(--accent)]'}`} />
        <h2 id="qp-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-strong)]">
          {frozen ? 'Search paused' : squad ? 'Waiting for your squad' : 'Searching for commanders'}
        </h2>
        {!frozen && (
          <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]" aria-hidden>
            {clock(elapsed)}
          </span>
        )}
      </div>
      <p className="text-sm text-[var(--text-muted)]">
        {frozen
          ? 'Uplink lost: nobody can find this briefing until it reconnects. The search resumes on its own.'
          : squad
          ? 'Your squad from the last battle can join this briefing. Others pressing PLAY can land here too. Start against the AI whenever you like.'
          : 'This briefing is listed in Matches. Others pressing PLAY land here. You can also start now against the AI.'}
      </p>
      {counting && left > 0 && (
        <div className="flex flex-wrap items-center gap-3 border border-[var(--cta)] px-3 py-2 text-sm text-[var(--text-strong)]">
          {/* Polish loop 63: the ticking digits are not a live region (read out every second); the
              status says it once. */}
          <span role="status" className="sr-only">
            Deploying vs AI in {COUNTDOWN_S} seconds
          </span>
          <span className="font-mono tabular-nums" aria-hidden>
            Deploying vs AI in {left} s
          </span>
          <button
            type="button"
            onClick={setKeepWaiting}
            className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
          >
            Keep waiting
          </button>
        </div>
      )}
      {autoFailed && (
        <div role="status" className="flex flex-wrap items-center gap-3 border border-[var(--warn)] px-3 py-2 text-sm text-[var(--text-strong)]">
          <span>The battle did not start. Deploy vs AI now to try again.</span>
          <button
            type="button"
            onClick={setKeepWaiting}
            className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
          >
            Keep waiting
          </button>
        </div>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => deploy()}
          disabled={!canDeploy || deployed}
          aria-describedby={!self.countryId ? 'qp-nation-hint' : undefined}
          className="min-h-[52px] flex-1 rounded-sm bg-[var(--cta)] px-4 font-mono text-[13px] font-bold uppercase tracking-[0.16em] text-[var(--on-cta)] hover:bg-[var(--cta-hover)] disabled:opacity-50"
        >
          {deployed ? 'Deploying…' : 'Deploy vs AI now'}
        </button>
        <button
          type="button"
          onClick={openInviteSheet}
          disabled={frozen}
          className="min-h-[52px] rounded-sm border border-[var(--line-strong)] px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-strong)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          Invite a friend
        </button>
        {!keepWaiting && auto && !counting && (
          <button
            type="button"
            onClick={setKeepWaiting}
            className="min-h-[52px] px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            Keep waiting
          </button>
        )}
      </div>
      {!self.countryId && (
        <p id="qp-nation-hint" className="text-xs text-[var(--warn)]">
          Choose a nation first.
        </p>
      )}
      {keepWaiting && <p className="text-xs text-[var(--text-muted)]">Auto-deploy is off for this briefing. Deploy whenever you like.</p>}
    </section>
  );
}
