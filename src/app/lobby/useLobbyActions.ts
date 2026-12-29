'use client';

/**
 * Lobby actions and session memory (docs/lobby-redesign.md section 7).
 *
 * - Send wrappers around the relay client: clear the last error, remember the last action (where its
 *   errors are shown) and track one pending action until the next LOBBY_STATE / ERROR or 8 s.
 * - Host settings edits are coalesced and debounced (400 ms for steppers / difficulty) to stay under the
 *   relay's 10 lobby mutations per 5 s.
 * - Link memory: the last room is kept while the socket is down; the lobby reconnects with backoff and
 *   rejoins that room code once (a new seat; the relay does not hold lobby seats).
 *
 * Everything here is UI/session state (never game state); React reads it through useSyncExternalStore.
 */
import { useSyncExternalStore } from 'react';
import { getRelay, loadLastRoom, clearLastRoom } from '@/lib/relayClient';
import type { ChatChannel, CountryId, LobbyState, PartnerId, PlayerId, RoomSettings, ServerMessage } from '@/shared/types';
import type { ActionKind, LastAction } from './errors';
import { showToast } from '@/app/toasts/toastStore';
import { loadProfile } from '@/lib/profile';
import {
  READY_TRACK_INIT,
  aiToDeploy,
  lobbyStateSettles,
  lostRoomOffer,
  me,
  minNations,
  nationCount,
  nationSeats,
  nextReadyTrack,
  type LostRoom,
  type ReadyTrack,
} from './model';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';

const PENDING_TIMEOUT_MS = 8000;
const CHAT_COOLDOWN_MS = 5000;
export const SETTINGS_DEBOUNCE_MS = 400;

export type Relink = 'none' | 'reconnecting' | 'rejoining';

export interface LobbySession {
  pending: ActionKind | null;
  last: LastAction | null;
  /** An action whose answer never came (8 s). */
  timedOut: LastAction | null;
  /** The last room this tab sat in, kept while the link is down (shown dimmed). */
  heldLobby: LobbyState | null;
  /** This tab's seat id in heldLobby (the relay hands out a new one after reconnecting). */
  heldPlayerId: string | null;
  relink: Relink;
  /** True once a relink has lasted 15 s ("Retry now"). */
  relinkLong: boolean;
  /** Host edits not yet answered: shown in the controls instead of the server value. */
  draft: Partial<RoomSettings> | null;
  /** A settings field the server just applied ("Applied" flash). */
  applied: string | null;
  /** The match id this lobby already navigated to /play for (or that ran when the page opened). */
  redirected: string | null;
  /** The match being deployed to (overlay shown while /play loads). */
  deploying: string | null;
  /** Chat sending paused after RATE_LIMITED. */
  chatCooldown: boolean;
  /** A chat line the relay refused (rate limit): the composer restores it. */
  rejectedChat: { seq: number; text: string } | null;
  /** The room closed while the link was down: the Play page explains it and the host can reopen it. */
  lostRoom: LostRoom | null;
  /** Why the relay took this seat's Ready away; cleared by readying again, leaving or changing room. */
  unready: { seq: number; reason: string } | null;
}

const INITIAL: LobbySession = {
  pending: null,
  last: null,
  timedOut: null,
  heldLobby: null,
  heldPlayerId: null,
  relink: 'none',
  relinkLong: false,
  draft: null,
  applied: null,
  redirected: null,
  deploying: null,
  chatCooldown: false,
  rejectedChat: null,
  lostRoom: null,
  unready: null,
};

let state: LobbySession = INITIAL;
const listeners = new Set<() => void>();
let started = false;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let relinkTimer: ReturnType<typeof setTimeout> | null = null;
let relinkLongTimer: ReturnType<typeof setTimeout> | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let appliedTimer: ReturnType<typeof setTimeout> | null = null;
let chatTimer: ReturnType<typeof setTimeout> | null = null;
let queued: Partial<RoomSettings> | null = null;
/** The UPDATE_SETTINGS patch awaiting its answer: only a LOBBY_STATE that carries it settles the edit. */
let sentSettings: Partial<RoomSettings> | null = null;
/**
 * An UPDATE_SETTINGS went out and no answer has settled it yet, even when another action (Ready, a
 * nation pick) was sent right after it and took over `pending` (polish loop 62: the draft then stayed
 * on screen after the relay refused the edit).
 */
let settingsInFlight = false;
/** The room the last seen LOBBY_STATE was for: a draft never carries over into another room. */
let draftRoom: string | null = null;
let relinkAttempts = 0;
/** The dropped connection's seat token (never in React state): a relink first takes the seat back with it. */
let heldToken: string | null = null;
/** The relink's REJOIN of the held seat is in flight (a refusal falls back to JOIN_ROOM). */
let seatRejoin = false;
let lastChatText = '';
let rejectSeq = 0;
let readyTrack: ReadyTrack = READY_TRACK_INIT;
/** The room this host sent a Same team invite for, until a teammate arrives. */
let teamInviteRoom: string | null = null;

function set(patch: Partial<LobbySession>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  start();
  listeners.add(l);
  return () => listeners.delete(l);
}

const getSnapshot = () => state;
const getServerSnapshot = () => INITIAL;

// --- toasts (the app-wide store, docs/player-flows.md 7.7) ----------------------------------

export { showToast, dismissAllToasts as dismissToast } from '@/app/toasts/toastStore';

// --- relink -----------------------------------------------------------------------------------

function scheduleReconnect() {
  if (relinkTimer) return;
  const delay = Math.min(10_000, 1000 * 2 ** relinkAttempts);
  relinkAttempts++;
  relinkTimer = setTimeout(() => {
    relinkTimer = null;
    void getRelay().connect();
  }, delay);
}

function endRelink(keepLobby = false) {
  if (relinkTimer) clearTimeout(relinkTimer);
  if (relinkLongTimer) clearTimeout(relinkLongTimer);
  relinkTimer = relinkLongTimer = null;
  relinkAttempts = 0;
  heldToken = null;
  seatRejoin = false;
  set({ relink: 'none', relinkLong: false, ...(keepLobby ? {} : { heldLobby: null }) });
}

/** Reconnect immediately ("Retry now" / "Retry"). */
export function reconnectNow() {
  if (relinkTimer) clearTimeout(relinkTimer);
  relinkTimer = null;
  void getRelay().connect();
}

/** Forget every host edit not yet answered (a new room, a kick, the match starting). */
function clearDraft() {
  dropPendingSettings();
  sentSettings = null;
  settingsInFlight = false;
  if (state.draft) set({ draft: null });
}

function track(next: ReadyTrack) {
  if (next === readyTrack) return;
  readyTrack = next;
  if (next.notice !== state.unready) set({ unready: next.notice });
}

/**
 * The host sent a Same team invite and a friend took a seat in the host's nation: add the AI opponent now.
 * Added at the invite, a host who readied up early started the match without the friend.
 */
function welcomeTeammate(lobby: LobbyState | null, playerId: string | null) {
  if (!lobby || teamInviteRoom !== lobby.matchId || lobby.hostId !== playerId || lobby.phase !== 'waiting') return;
  const nation = me(lobby, playerId)?.countryId;
  if (!nation || nationSeats(lobby, nation).length < 2) return;
  teamInviteRoom = null;
  if (nationCount(lobby) < minNations(lobby)) lobbyActions.addAiOpponent(lobby);
}

function onRelayChange() {
  const snap = getRelay().getSnapshot();
  track(nextReadyTrack(readyTrack, snap.lobby, snap.playerId));
  welcomeTeammate(snap.lobby, snap.playerId);
  if (snap.lobby && snap.lobby.matchId !== draftRoom) {
    if (draftRoom !== null) clearDraft();
    draftRoom = snap.lobby.matchId;
  }
  if (state.relink === 'none') {
    if (snap.status === 'closed' && snap.lobby && snap.lobby.phase === 'waiting' && !snap.match) {
      // The link dropped while in a lobby: keep the room on screen and try to get back in.
      heldToken = getRelay().seatToken();
      set({ relink: 'reconnecting', relinkLong: false, heldLobby: snap.lobby, heldPlayerId: snap.playerId });
      relinkLongTimer = setTimeout(() => set({ relinkLong: true }), 15_000);
      scheduleReconnect();
      return;
    }
    if (state.lostRoom && snap.lobby) set({ lostRoom: null }); // in a room again: the offer is moot
    if (snap.lobby !== state.heldLobby && (snap.status === 'open' || snap.lobby === null)) {
      set({ heldLobby: snap.lobby && snap.lobby.phase === 'waiting' ? snap.lobby : null });
    }
    return;
  }
  // Relinking.
  if (snap.status === 'closed') {
    if (state.relink === 'rejoining') set({ relink: 'reconnecting' });
    scheduleReconnect();
    return;
  }
  if (state.relink === 'reconnecting' && snap.status === 'open' && snap.playerId && !snap.lobby) {
    const code = loadLastRoom() ?? state.heldLobby?.matchId ?? null;
    const name = loadProfile().callSign;
    if (!code || !name) {
      endRelink();
      return;
    }
    set({ relink: 'rejoining' });
    // The relay holds a dropped briefing seat for a short grace: take it back (same seat, nation and
    // host rights) before joining as a new seat (polish loop 28).
    if (heldToken && state.heldPlayerId && code === state.heldLobby?.matchId) {
      seatRejoin = true;
      getRelay().rejoinLobby(code, state.heldPlayerId, heldToken);
      return;
    }
    getRelay().joinRoom(code, name);
  }
}

function onMessage(msg: ServerMessage) {
  if (msg.type === 'LOBBY_STATE') {
    if (state.relink === 'rejoining') {
      const sameSeat = seatRejoin;
      endRelink(true);
      showToast(
        sameSeat
          ? { title: 'Link restored', body: `You are back in ${msg.lobby.matchId}.`, tone: 'ok' }
          : { title: 'Link restored', body: `You rejoined ${msg.lobby.matchId} as a new seat. Choose your nation again.`, tone: 'ok' },
      );
    }
    // Another player's update (a nation pick, a ready toggle) can arrive before the relay applied the
    // host's edit: it leaves the edit pending and its draft on screen (polish loop 59).
    if (lobbyStateSettles(state.pending, sentSettings, msg.lobby.settings)) settle(true);
  } else if (msg.type === 'ERROR') {
    track({ ...readyTrack, expected: false });
    if (state.relink === 'rejoining' && seatRejoin && msg.code !== 'VERSION_MISMATCH' && msg.code !== 'PROTOCOL_MISMATCH') {
      // The seat's grace ran out (or the room is gone): join as a new seat, as before.
      seatRejoin = false;
      heldToken = null;
      const code = loadLastRoom() ?? state.heldLobby?.matchId ?? null;
      const name = loadProfile().callSign;
      getRelay().clearError();
      if (code && name) {
        getRelay().joinRoom(code, name);
        return;
      }
    }
    if (state.relink === 'rejoining') {
      const lostCode = state.heldLobby?.matchId ?? null;
      const lost = msg.code === 'ROOM_NOT_FOUND' ? lostRoomOffer(state.heldLobby, state.heldPlayerId) : null;
      endRelink();
      clearLastRoom();
      if (msg.code === 'VERSION_MISMATCH' || msg.code === 'PROTOCOL_MISMATCH') return; // full screen
      getRelay().clearError();
      // The lobby page sends a roomless tab to /play, whose notice explains the loss and offers "Reopen
      // room" to the host (playtest 12: this toast covered the create button there, and every setting
      // had to be redone by hand). Elsewhere (the tab moved on) the toast still says what happened.
      set({ lostRoom: lost });
      if (lost && window.location.pathname.startsWith('/lobby')) return;
      showToast(
        msg.code === 'ROOM_NOT_FOUND'
          ? {
              title: 'Room lost',
              body: `${lostCode ? `Room ${lostCode}` : 'Your room'} closed while the link was down (the game server may have restarted). Start a new room or press Play.`,
              tone: 'warning',
              durationMs: 10_000,
            }
          : { title: 'Could not rejoin', body: 'Your old room no longer has a seat for you.', tone: 'warning' },
      );
      return;
    }
    if (msg.code === 'RATE_LIMITED' && state.last?.kind === 'chat') {
      if (chatTimer) clearTimeout(chatTimer);
      set({ chatCooldown: true, rejectedChat: { seq: ++rejectSeq, text: lastChatText } });
      chatTimer = setTimeout(() => set({ chatCooldown: false }), CHAT_COOLDOWN_MS);
    }
    if (msg.code === 'KICKED') {
      endRelink();
      clearDraft();
    }
    settle(false);
  } else if (msg.type === 'START_MATCH') {
    settle(true);
    clearDraft();
  }
}

/** The pending action got its answer. */
function settle(ok: boolean) {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  sentSettings = null;
  const wasSettings = state.pending === 'settings';
  // An edit flushed by another action (Ready right after a stepper) is answered too: show the server value.
  const hadSettings = wasSettings || settingsInFlight;
  settingsInFlight = false;
  const field = state.last?.kind === 'settings' ? (state.last.target ?? null) : null;
  set({ pending: null, timedOut: null, ...(hadSettings ? { draft: queued } : {}) });
  if (wasSettings && ok && field) {
    if (appliedTimer) clearTimeout(appliedTimer);
    set({ applied: field });
    appliedTimer = setTimeout(() => set({ applied: null }), 1500);
  }
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const relay = getRelay();
  state = { ...state, redirected: relay.getSnapshot().match?.matchId ?? null, heldLobby: relay.getSnapshot().lobby };
  relay.subscribe(onRelayChange);
  relay.onMessage(onMessage);
}

// --- actions --------------------------------------------------------------------------------

function begin(kind: ActionKind, target?: string, trackPending = true) {
  const relay = getRelay();
  if (relay.getSnapshot().lastError) relay.clearError();
  const last: LastAction = { kind, target, at: Date.now() };
  if (!trackPending) {
    set({ last });
    return;
  }
  if (pendingTimer) clearTimeout(pendingTimer);
  sentSettings = null;
  set({ last, pending: kind, timedOut: null });
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (state.pending === kind) {
      sentSettings = null;
      settingsInFlight = false;
      track({ ...readyTrack, expected: false });
      set({ pending: null, timedOut: last, draft: queued });
    }
  }, PENDING_TIMEOUT_MS);
}

const SETTINGS_FIELD: Record<keyof RoomSettings, string> = {
  mapId: 'map',
  diplomacy: 'diplomacy',
  maxSeatsPerNation: 'seats',
  maxPlayers: 'players',
  partnerMode: 'partners',
  mapEvents: 'events',
  aiNations: 'ai',
  listed: 'listed',
  quickPlay: 'listed',
  theatre: 'map',
};

function flushSettings() {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = null;
  const patch = queued;
  queued = null;
  if (!patch || !Object.keys(patch).length) return;
  const first = Object.keys(patch)[0] as keyof RoomSettings;
  begin('settings', SETTINGS_FIELD[first]);
  sentSettings = patch;
  settingsInFlight = true;
  set({ draft: patch });
  getRelay().send({ type: 'UPDATE_SETTINGS', settings: patch });
}

/**
 * A debounced host edit still waiting goes out now (polish loop 30): SET_READY (or any other room
 * action) sent first reached the relay before it, so the match could launch with the old settings
 * the sheet no longer showed.
 */
function flushPendingSettings() {
  if (settingsTimer) flushSettings();
}

/** Leaving the room: a debounced edit is dropped, never sent later into whatever room comes next. */
function dropPendingSettings() {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = null;
  queued = null;
}

export const lobbyActions = {
  create(name: string, settings?: Partial<RoomSettings>) {
    clearDraft();
    begin('create');
    getRelay().createRoom(name, settings);
  },
  /** The Play page's lost-room notice was dismissed (or acted on). */
  clearLostRoom() {
    if (state.lostRoom) set({ lostRoom: null });
  },
  join(code: string, name: string) {
    clearDraft();
    begin('join', code);
    getRelay().joinRoom(code, name);
  },
  leaveRoom() {
    clearDraft();
    begin('leaveRoom', undefined, false);
    endRelink();
    getRelay().leaveRoom();
    set({ heldLobby: null });
  },
  selectCountry(id: CountryId | null) {
    flushPendingSettings();
    begin('selectCountry', id ?? undefined);
    getRelay().send({ type: 'SELECT_COUNTRY', countryId: id });
  },
  claimRoles(mask: number) {
    flushPendingSettings();
    begin('claimRoles');
    getRelay().send({ type: 'CLAIM_ROLES', roles: mask });
  },
  lockNation(locked: boolean) {
    flushPendingSettings();
    begin('lock');
    getRelay().send({ type: 'LOCK_NATION', locked });
  },
  selectPartner(p: PartnerId | null) {
    flushPendingSettings();
    begin('partner');
    getRelay().send({ type: 'SELECT_PARTNER', partnerId: p });
  },
  setReady(ready: boolean) {
    flushPendingSettings();
    begin('ready');
    track({ ...readyTrack, expected: !ready });
    getRelay().send({ type: 'SET_READY', ready });
  },
  /** Host edit. With debounceMs, edits within that window are coalesced into one UPDATE_SETTINGS. */
  updateSettings(s: Partial<RoomSettings>, opts?: { debounceMs?: number }) {
    queued = { ...(queued ?? {}), ...s };
    set({ draft: { ...(state.draft ?? {}), ...s } });
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = null;
    if (opts?.debounceMs) settingsTimer = setTimeout(flushSettings, opts.debounceMs);
    else flushSettings();
  },
  reorder(order: CountryId[]) {
    flushPendingSettings();
    begin('reorder', 'reorder');
    getRelay().send({ type: 'REORDER_SLOTS', order });
  },
  /**
   * D7 "Deploy vs AI now" (host): add AI opponents up to the relay's minimum, then ready up. The
   * AI change unreadies everyone, so SET_READY follows it; the relay starts once all are ready.
   */
  deployVsAI(lobby: LobbyState) {
    flushPendingSettings();
    begin('settings', 'ai');
    track({ ...readyTrack, expected: !!me(lobby, getRelay().getSnapshot().playerId)?.ready });
    // The same curve as skirmish: Easy until a first win, then Medium while a newcomer, then Normal.
    const difficulty = defaultVsAiDifficulty(loadHistory());
    getRelay().send({ type: 'UPDATE_SETTINGS', settings: { aiNations: aiToDeploy(lobby, difficulty) } });
    getRelay().send({ type: 'SET_READY', ready: true });
  },
  /** Host: a Same team invite went out for this room (welcomeTeammate). */
  teamInvited(lobby: LobbyState) {
    teamInviteRoom = lobby.matchId;
  },
  /** Host: everyone is in one nation, and a match needs two: add the AI opponent(s) missing. */
  addAiOpponent(lobby: LobbyState) {
    flushPendingSettings();
    begin('settings', 'ai');
    getRelay().send({ type: 'UPDATE_SETTINGS', settings: { aiNations: aiToDeploy(lobby, defaultVsAiDifficulty(loadHistory())) } });
  },
  /** Host: list the room in Matches or make it invite-only (D5). */
  setListed(listed: boolean) {
    flushPendingSettings();
    begin('settings', 'listed');
    getRelay().setListed(listed);
  },
  kick(seat: PlayerId) {
    flushPendingSettings();
    begin('kick', seat);
    getRelay().send({ type: 'KICK', seat });
  },
  sendChat(text: string, channel: ChatChannel) {
    begin('chat', undefined, false);
    lastChatText = text;
    getRelay().sendChat(text, channel);
  },
  clearTimedOut() {
    set({ timedOut: null });
  },
  /** START_MATCH handled: remember it and keep the deploying overlay up while /play loads. */
  markRedirected(matchId: string) {
    if (state.redirected === matchId) return;
    set({ redirected: matchId, deploying: matchId });
    setTimeout(() => {
      if (state.deploying === matchId) set({ deploying: null });
    }, 5000);
  },
};

export type LobbyActions = typeof lobbyActions;

/** The session store outside React (checks): subscribing starts it, as the hook does. */
export const lobbySessionStore = { subscribe, getSnapshot };

export function useLobbySession(): LobbySession {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useLobbyActions(): LobbyActions & Pick<LobbySession, 'pending' | 'last'> {
  const s = useLobbySession();
  return { ...lobbyActions, pending: s.pending, last: s.last };
}
