'use client';

import { use, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { getRelay, peekLobbySeat, relayStore, RELAY_URL } from '@/lib/relayClient';
import { loadProfile } from '@/lib/profile';
import { TERMINAL_CODES, placeError } from './errors';
import { leaveDestination, me as findMe, minNations, type LeaveChoice } from './model';
import { dismissToast, lobbyActions, reconnectNow, showToast, useLobbySession } from './useLobbyActions';
import { fallInto } from '@/app/earth/stage';
import { warmBattle } from '@/app/earth/warm';
import type { MapId } from '@/config/maps/catalog';
import { Deploying } from '@/app/menu/Deploying';
import { briefOf } from '@/lib/battleBrief';
import LobbyEarth from './shell/LobbyEarth';
import LobbyShell from './shell/LobbyShell';
import TopBar from './shell/TopBar';
import { announce } from './ui/LiveRegion';
import Button from './ui/Button';
import ConnectingScreen from './screens/ConnectingScreen';
import RelayDownScreen from './screens/RelayDownScreen';
import CrisisRoom from './screens/CrisisRoom';
import RoomScreen from './screens/RoomScreen';
import DeployingOverlay from './screens/DeployingOverlay';
import RemovedScreen from './screens/RemovedScreen';
import HeldUp from './room/HeldUp';
import MenuMusic from '@/app/audio/MenuMusic';
import { useLobbyAudio } from './useLobbyAudio';
import InviteLanding from '@/app/join/InviteLanding';
import { ROOM_CODE_RE } from '@/lib/invite';
import { playVsAiUrl } from '@/lib/quickPlay';

/** Background reconnect while the relay is down: first try after this, doubling up to the max. */
const BACKGROUND_RETRY_MIN_MS = 2000;
const BACKGROUND_RETRY_MAX_MS = 10_000;

function relayHost(): string {
  try {
    return new URL(RELAY_URL).host;
  } catch {
    return RELAY_URL;
  }
}

function playUrl(matchId: string, playerId: string, seed: number) {
  const qs = new URLSearchParams({ player: playerId, seed: String(seed) });
  return `/play/${encodeURIComponent(matchId)}?${qs.toString()}`;
}

/**
 * Lobby screen state machine (docs/lobby-redesign.md section 4). Server state comes only from the relay
 * store; session / UI memory from useLobbySession; view data from the pure model.
 */
export default function LobbyClient() {
  // localStorage + WebSocket: render only in the browser (suspends to the page's <Suspense> on the server).
  use(browser('The lobby reads localStorage and talks to the relay over a WebSocket.'));

  const router = useRouter();
  const search = useSearchParams();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const session = useLobbySession();
  useLobbyAudio(snap);

  // Connect on mount. Never disconnect on unmount: /play reuses the socket.
  useEffect(() => {
    void getRelay().connect();
  }, []);

  // A reload of the briefing (playtest 6): the relay holds the seat for its grace and pagehide kept the
  // seat's secret, so take it back (same seat, nation and host rights) instead of bouncing to /play.
  const [resuming, setResuming] = useState(() => {
    const held = peekLobbySeat();
    const code = search.get('code');
    return !!held && (!code || code.trim().toUpperCase() === held.matchId);
  });
  useEffect(() => {
    if (!resuming) return;
    let sent = false;
    // Driven by relay updates (a subscription callback), so no state is set in the effect body itself.
    const check = () => {
      const s = getRelay().getSnapshot();
      if (s.lobby || s.match || s.lastError || s.status === 'closed') {
        if (sent && s.lobby?.phase === 'waiting') showToast({ title: `Back in ${s.lobby.matchId}`, body: 'Your seat was held while the page reloaded.', tone: 'ok' });
        setResuming(false);
        return;
      }
      if (sent || s.status !== 'open' || !s.playerId) return;
      const held = peekLobbySeat();
      if (!held) {
        setResuming(false);
        return;
      }
      sent = true;
      getRelay().joinRoom(held.matchId, loadProfile().callSign);
    };
    const unsubscribe = relayStore.subscribe(check);
    const first = setTimeout(check, 0);
    return () => {
      clearTimeout(first);
      unsubscribe();
    };
  }, [resuming]);

  // Relay down (no room on screen): keep calling HQ in the background, like the hub's uplink, so the
  // page recovers by itself once the relay is back (playtest 3). Background attempts keep the
  // relay-down screen up (no flicker to "Connecting"); Retry still tries at once.
  const [relayDown, setRelayDown] = useState(false);
  const noRoom = !(snap.lobby && snap.lobby.phase === 'waiting') && session.relink === 'none';
  if (!relayDown && snap.status === 'closed' && noRoom && !snap.match) setRelayDown(true);
  if (relayDown && (snap.status === 'open' || !noRoom)) setRelayDown(false);
  const relayDownClosed = relayDown && snap.status === 'closed';
  useEffect(() => {
    if (!relayDown) return;
    let delay = BACKGROUND_RETRY_MIN_MS;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = () => {
      const r = getRelay();
      if (r.getSnapshot().status === 'closed') void r.connect();
      delay = Math.min(BACKGROUND_RETRY_MAX_MS, delay * 2);
      timer = setTimeout(attempt, delay);
    };
    timer = setTimeout(attempt, delay);
    return () => clearTimeout(timer);
  }, [relayDown]);

  // START_MATCH -> client-side navigation to /play (keeps the socket and buffered TICKs). A match that
  // was already running when this page opened (the user came back) is not redirected again.
  useEffect(() => {
    const m = snap.match;
    if (!m || !snap.playerId || m.matchId === session.redirected) return;
    lobbyActions.markRedirected(m.matchId);
    router.push(fallInto(playUrl(m.matchId, snap.playerId, m.matchSeed), m.mapId));
  }, [snap.match, snap.playerId, session.redirected, router]);

  // Errors whose place is not on screen (another phone tab, a closed sheet) or that are toast-only.
  const lobbyForCopy = snap.lobby ?? session.heldLobby;
  const inviteCode = search.get('code');
  const toasted = useRef<unknown>(null);
  useEffect(() => {
    const err = snap.lastError;
    if (!err || toasted.current === err) return;
    const placed = placeError(err, session.last, {
      seatCap: lobbyForCopy?.settings.maxSeatsPerNation,
      minNations: lobbyForCopy ? minNations(lobbyForCopy) : undefined,
      host: !!lobbyForCopy && lobbyForCopy.hostId === snap.playerId,
    });
    if (placed.copy.placement === 'screen') return;
    // /lobby?code=…: the invite landing shows its own card for a failed join; no second, different alert.
    if (inviteCode && !snap.lobby && INVITE_JOIN_ERRORS.has(err.code)) {
      toasted.current = err;
      getRelay().clearError();
      return;
    }
    // Quick play: a lone commander readying up is expected to wait (QuickPlayWait says so).
    if (err.code === 'NOT_ENOUGH_NATIONS' && lobbyForCopy?.settings.quickPlay) {
      toasted.current = err;
      getRelay().clearError();
      return;
    }
    if (placed.copy.placement === 'inline' && placed.anchor) {
      const el = document.getElementById(placed.anchor);
      if (el && el.getClientRects().length > 0) return;
    }
    toasted.current = err;
    showToast({ title: placed.copy.title, body: placed.copy.body, tone: placed.copy.tone });
    if (placed.copy.placement === 'toast' || !placed.anchor) getRelay().clearError();
  }, [snap.lastError, session.last, lobbyForCopy, inviteCode, snap.lobby, snap.playerId]);

  useEffect(() => {
    if (session.relink !== 'reconnecting') return;
    announce('Uplink lost. Reconnecting.', 'assertive');
    // A stale action error (e.g. "Slow down") no longer applies once the link is gone.
    const e = getRelay().getSnapshot().lastError;
    if (e && !TERMINAL_CODES.has(e.code)) getRelay().clearError();
  }, [session.relink]);

  // A removed / version screen replaces the room: drop any toast left over from before it.
  const terminal = !!snap.lastError && TERMINAL_CODES.has(snap.lastError.code);
  useEffect(() => {
    if (terminal) dismissToast();
  }, [terminal]);

  const relay = getRelay();
  const host = relayHost();
  const lobby = snap.lobby && snap.lobby.phase === 'waiting' ? snap.lobby : null;
  const self = findMe(lobby, snap.playerId);
  const connected = snap.status === 'open' && !!snap.playerId;
  // A war with people waits for nobody's battlefield: it comes while the room is read, and all of it once this player is ready.
  const land = lobby && self ? (lobby.settings.mapId as MapId) : null;
  const certain = !!self?.ready;
  useEffect(() => (land ? warmBattle(land, { certain }) : undefined), [land, certain]);
  const err = snap.lastError;
  // Where the page goes once the room is gone (playtest 13: the way back to the main menu landed on /play, because
  // the no-room redirect below replaced the router.push('/') it raced).
  // Polish loop 67: kept with the room it was chosen in (leaveDestination), so a later lost room in
  // this cached route still goes to /play.
  const [leaveChoice, setLeaveChoice] = useState<LeaveChoice | null>(null);
  const [lastRoom, setLastRoom] = useState<string | null>(null);
  if (lobby && lobby.matchId !== lastRoom) setLastRoom(lobby.matchId);
  const leaveTo = leaveDestination(leaveChoice, lobby?.matchId ?? lastRoom);
  const leave = (to: '/' | '/play' = '/play') => {
    setLeaveChoice({ to, matchId: lobby?.matchId ?? lastRoom });
    lobbyActions.leaveRoom();
  };
  // The relay closes the room a moment before it sends the match: already deploying, so nothing on screen goes and comes back.
  const starting = !snap.match && snap.lobby?.phase === 'in_game' && snap.lobby.matchId === lastRoom && snap.lobby.matchId !== session.redirected;
  // The menu loop fades out while the battlefield loads.
  const deployingNow =
    starting || (!!snap.match && (snap.match.matchId !== session.redirected || session.deploying === snap.match.matchId));

  const topBar = (room: { code: string; isHost: boolean; listed: boolean; alone?: boolean } | null) => (
    <>
      <TopBar status={snap.status} pingMs={snap.pingMs} room={room} onLeave={leave} />
      <MenuMusic scene={deployingNow ? 'off' : 'menu'} />
    </>
  );

  // 2. Terminal. Not on an invite: its own page says it. This screen would take that page away and, once the join has
  // cleared the error, bring it back to join again, for ever.
  if (err && TERMINAL_CODES.has(err.code) && !lobby && inviteCode === null) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <RemovedScreen
          code={err.code}
          by={err.removedBy}
          onBack={() => {
            relay.clearError();
            if (snap.status !== 'open') void relay.connect();
          }}
        />
      </LobbyShell>
    );
  }

  // 3. Deploying.
  const match = snap.match;
  if (deployingNow) {
    const leaving = snap.lobby ?? session.heldLobby;
    return (
      <LobbyShell topBar={topBar(null)} backdrop={leaving && <LobbyEarth lobby={leaving} playerId={snap.playerId ?? session.heldPlayerId} frozen />}>
        {match ? <Deploying brief={briefOf(match.matchId)} /> : <DeployingOverlay lobby={snap.lobby ?? session.heldLobby} playerId={snap.playerId ?? session.heldPlayerId} />}
      </LobbyShell>
    );
  }

  // 4. Reconnecting: the last room stays on screen, dimmed and inert.
  const held = session.relink !== 'none' ? session.heldLobby : snap.status === 'closed' && lobby ? lobby : null;
  if (held) {
    return (
      <LobbyShell
        topBar={topBar({ code: held.matchId, isHost: held.hostId === snap.playerId, listed: held.settings.listed })}
        backdrop={<LobbyEarth lobby={held} playerId={session.heldPlayerId ?? snap.playerId} frozen />}
        inert
        fill
        strip={
          <div role="status" className="border-b border-[rgba(251,191,36,0.35)] bg-[var(--warn-bg)] text-[var(--warn)]">
            <div className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center gap-3 px-3 py-2 text-sm sm:px-6">
              <span aria-hidden className="bf-pulse">
                ◌
              </span>
              <span className="flex-1">
                {session.relink === 'rejoining'
                  ? `Link restored. Rejoining ${held.matchId}…`
                  : 'Uplink lost. Reconnecting… Your room is held for you only while the page stays open.'}
              </span>
              {session.relinkLong && (
                <Button variant="outline" size="sm" onClick={reconnectNow}>
                  Retry now
                </Button>
              )}
            </div>
          </div>
        }
      >
        <RoomScreen lobby={held} playerId={session.heldPlayerId ?? snap.playerId} chat={snap.chat} connected={false} frozen />
      </LobbyShell>
    );
  }

  // A malformed invite code is broken whether or not HQ answers (playtest 10: relay down, /lobby?code=ab
  // read "Can't reach the game server to join AB" and led to a dead end once the relay was back).
  if (inviteCode !== null && !lobby && !ROOM_CODE_RE.test(inviteCode.trim().toUpperCase())) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <InviteLanding rawCode={inviteCode} rawTeam={search.get('team')} />
      </LobbyShell>
    );
  }

  // 6a. Relay down, calling HQ in the background (kept on screen while an attempt is in flight).
  if (relayDown && !lobby && (snap.status === 'connecting' || relayDownClosed)) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <RelayDownScreen
          context={inviteCode ? `Can't reach the game server to join ${inviteCode.toUpperCase()}` : undefined}
          onRetry={() => void relay.connect()}
          retrying={snap.status === 'connecting'}
          onOffline={() => router.push(playVsAiUrl())}
        />
      </LobbyShell>
    );
  }

  // 5. Connecting (or taking a held seat back after a reload).
  if (((snap.status === 'idle' || snap.status === 'connecting') && !snap.playerId) || (resuming && !lobby && !match)) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <ConnectingScreen relayHost={host} />
      </LobbyShell>
    );
  }

  // 6. Relay down.
  if (snap.status === 'closed' && !lobby) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <RelayDownScreen
          context={inviteCode ? `Can't reach the game server to join ${inviteCode.toUpperCase()}` : undefined}
          onRetry={() => void relay.connect()}
          onOffline={() => router.push(playVsAiUrl())}
        />
      </LobbyShell>
    );
  }

  // 8. Room.
  if (lobby && self) {
    return (
      <LobbyShell topBar={topBar({ code: lobby.matchId, isHost: lobby.hostId === self.id, listed: lobby.settings.listed, alone: lobby.players.length === 1 })} backdrop={<LobbyEarth lobby={lobby} playerId={snap.playerId} frozen={!connected} />} statusLink fill strip={<HeldUp heldUp={snap.heldUp} lobby={lobby} self={self} />}>
        {lobby.settings.theatre === null ? <RoomScreen lobby={lobby} playerId={snap.playerId} chat={snap.chat} connected={connected} frozen={false} /> : <CrisisRoom lobby={lobby} playerId={snap.playerId} chat={snap.chat} connected={connected} />}
      </LobbyShell>
    );
  }

  // 7. No room. /lobby?code=CODE is the invite landing (D8); a live match offers the way back;
  // otherwise the old entry screen is gone: Play (/play) is where rooms are found or created.
  const code = search.get('code');
  if (code) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <InviteLanding rawCode={code} rawTeam={search.get('team')} />
      </LobbyShell>
    );
  }
  if (match && snap.playerId) {
    return (
      <LobbyShell topBar={topBar(null)}>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
          <p className="text-[13px] font-semibold text-[var(--accent)]">Battle in progress</p>
          <Button variant="primary" size="lg" onClick={() => router.push(playUrl(match.matchId, snap.playerId!, match.matchSeed))}>
            Return to battle
          </Button>
        </div>
      </LobbyShell>
    );
  }
  return <LeaveForPlay to={leaveTo} />;
}

/** Join failures the invite landing (/lobby?code=…) explains on its own card. */
const INVITE_JOIN_ERRORS: ReadonlySet<string> = new Set(['ROOM_NOT_FOUND', 'WRONG_PHASE', 'ROOM_FULL', 'KICKED']);

function LeaveForPlay({ to = '/play' }: { to?: '/' | '/play' }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(to);
  }, [router, to]);
  return (
    <p role="status" className="p-8 text-[13px] text-[var(--text-muted)]">
      {to === '/' ? 'Back to the main menu…' : 'Back to Play…'}
    </p>
  );
}
