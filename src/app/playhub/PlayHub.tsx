'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import type { RoomSettings } from '@/shared/types';
import { getCountry } from '@/config/countries';
import { relayStore } from '@/lib/relayClient';
import { awaitReopen, createPrivateBriefing, joinAndSeat } from '@/lib/quickPlay';
import { requestInviteSheet } from '@/lib/invite';
import { FIND_PLAYERS } from '@/config/playNames';
import PlayButton, { useServerAnswers } from '@/app/components/PlayButton';
import ContinueCard from '@/app/home/ContinueCard';
import { HomeLive } from '@/app/home/HomeLive';
import OpenMatchesStrip from '@/app/home/OpenMatchesStrip';
import SquadStrip from '@/app/home/SquadStrip';
import { useNationChoice } from '@/app/home/useNationChoice';
import CreateRoomCard from '@/app/lobby/screens/CreateRoomCard';
import JoinByCodeForm from '@/app/lobby/screens/JoinByCodeForm';
import { lobbyActions, useLobbySession } from '@/app/lobby/useLobbyActions';
import { showToast } from '@/app/toasts/toastStore';
import { useJoinByCode } from './useJoinByCode';

/** Under Join and Create while the relay is unreachable: they need it. The notice above says the rest. */
const OFFLINE_REASON = 'Needs the game server: see the notice above.';

/**
 * Against real players (docs/player-flows.md 6.2), in the main menu's panel and on /play alike: rooms open now, a friend's
 * code, a room of your own. QUICK MATCH stands at the panel's foot (QuickMatch below).
 */
export default function PlayHub() {
  const router = useRouter();
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [creating, setCreating] = useState(false);
  const { joining, joinError, join, offlineToast } = useJoinByCode();
  const { lostRoom } = useLobbySession();
  const connected = useServerAnswers();
  /** Seated in a room already (the line above says so): a second one would leave it. */
  const holding = relay.lobby?.phase === 'waiting';
  /** Join or Create pressed while offline: point at the one offline notice instead of repeating it. */
  const showOfflineNotice = () => {
    const el = document.getElementById('playhub-offline');
    if (!el) return offlineToast();
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.focus({ preventScroll: true });
  };
  // A /play#join link: put the cursor in the code box.
  useEffect(() => {
    if (window.location.hash !== '#join') return;
    const id = requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#join input')?.focus({ preventScroll: false }));
    return () => cancelAnimationFrame(id);
  }, []);

  // A guest of a room lost to a relay restart (polish loop 62): wait for the host to reopen it under the
  // same code, then join it, instead of only saying the room is gone.
  const waitCode = lostRoom && !lostRoom.settings ? lostRoom.code : null;
  /** The code whose wait ended without a reopen (the notice then falls back to 'ask for a new invite'). */
  const [waitEnded, setWaitEnded] = useState<string | null>(null);
  const awaiting = waitCode && waitEnded !== waitCode ? waitCode : null;
  useEffect(() => {
    if (!waitCode) return;
    let alive = true;
    void awaitReopen(waitCode, { stillWanted: () => alive }).then((open) => {
      if (!alive) return;
      setWaitEnded(waitCode);
      if (!open) return;
      lobbyActions.clearLostRoom();
      void joinAndSeat({ code: waitCode }, (url) => router.push(url));
    });
    return () => {
      alive = false;
    };
  }, [waitCode, router]);

  const create = async (settings: Partial<RoomSettings>, reopen?: string) => {
    setCreating(true);
    const code = await createPrivateBriefing(settings, (url) => router.push(url), reopen ? { reopen, invite: false } : { invite: false });
    setCreating(false);
    if (!code) return;
    // The relay falls back to a fresh code when it cannot honour the old one (taken, or this address
    // is out of lookup tokens): say so, or the host trusts the old invite the card just promised.
    if (reopen && code !== reopen) {
      showToast({
        key: 'reopen-new-code',
        title: `Room ${reopen} could not be reopened`,
        body: `Share the new invite for ${code}: the old link will not find it.`,
        tone: 'warning',
        durationMs: 10_000,
      });
      requestInviteSheet(code);
    }
    // Playtest 13: the room opens on the roster and Ready up; INVITE FRIENDS is one tap away there
    // (the sheet opened by itself covered the Ready bar on a phone).
    router.push('/lobby');
  };

  return (
    <>
      <ContinueCard rematch={false} />
      {lostRoom && (
        <div
          id="playhub-lost-room"
          role="status"
          className="flex flex-col gap-3 border-l-[5px] border-[var(--warn)] bg-[var(--warn-bg)] p-4 sm:flex-row sm:items-center"
        >
          <div className="flex flex-1 flex-col gap-1">
            <p className="text-[13px] font-semibold text-[var(--warn)]">Room lost</p>
            <p className="text-[13px] text-[var(--text-muted)]">
              Room {lostRoom.code} closed while the link was down (the game server may have restarted).{' '}
              {lostRoom.settings
                ? 'Reopen it with the same settings and code: your invite link works again.'
                : awaiting === lostRoom.code
                  ? `Waiting for the host to reopen ${lostRoom.code}…`
                  : `Press ${FIND_PLAYERS}, or ask your host for a new invite.`}
            </p>
          </div>
          <div className="flex gap-2">
            {lostRoom.settings && (
              <button
                type="button"
                disabled={creating || !connected}
                onClick={() => {
                  const { settings, code } = lostRoom;
                  lobbyActions.clearLostRoom();
                  if (settings) void create(settings, code);
                }}
                className="menu-act"
              >
                {creating ? 'Reopening…' : 'Reopen room'}
              </button>
            )}
            <button
              type="button"
              onClick={() => lobbyActions.clearLostRoom()}
              className="menu-act menu-act-plain"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {!connected && (
        <div
          id="playhub-offline"
          role="status"
          tabIndex={-1}
          className="flex flex-col gap-1 border-l-[5px] border-[var(--warn)] bg-[var(--warn-bg)] p-4 outline-none focus:ring-2 focus:ring-[var(--warn)]"
        >
          <p className="text-[13px] font-semibold text-[var(--warn)]">No answer from the game server</p>
          <p className="text-[13px] text-[var(--text-muted)]">
            Rooms come back when it does. Until then the button below starts a battle against the AI.
          </p>
        </div>
      )}
      <OpenMatchesStrip />
      <section id="join" aria-labelledby="join-title">
        <h2 id="join-title" className="menu-label mb-2">
          Join with a code
        </h2>
        <JoinByCodeForm
          labelledBy="join-title"
          initialCode=""
          disabled={!connected}
          unavailableReason={OFFLINE_REASON}
          onUnavailable={showOfflineNotice}
          busy={joining}
          error={joinError}
          onJoin={(code, team) => void join(code, team)}
        />
      </section>
      {!holding && (
        <section id="create" aria-labelledby="create-title">
          <h2 id="create-title" className="menu-label mb-2">
            Your own room
          </h2>
          <CreateRoomCard disabled={!connected} unavailableReason={OFFLINE_REASON} onUnavailable={showOfflineNotice} busy={creating} onCreate={(settings) => void create(settings)} />
        </section>
      )}
      <SquadStrip />
      <HomeLive />
      <Link href="/matches" className="menu-link self-start">
        All open rooms and live battles
      </Link>
    </>
  );
}

/** The panel's amber bar: into the best open room, for the nation chosen in the menu. */
export function QuickMatch() {
  const [nation] = useNationChoice();
  return <PlayButton nation={getCountry(nation).name} />;
}
