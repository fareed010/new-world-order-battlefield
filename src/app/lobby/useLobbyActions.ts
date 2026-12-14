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

export const NAME_KEY = 'rts.commanderName';
const PENDING_TIMEOUT_MS = 8000;
const TOAST_MS = 6000;
const CHAT_COOLDOWN_MS = 5000;
export const SETTINGS_DEBOUNCE_MS = 400;

export interface ToastMsg {
  id: number;
  title: string;
  body: string;
  tone: 'error' | 'warning' | 'info' | 'ok';
}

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
  toast: ToastMsg | null;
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
}

const INITIAL: LobbySession = {
  pending: null,
  last: null,
  timedOut: null,
  heldLobby: null,
  heldPlayerId: null,
  relink: 'none',
  relinkLong: false,
  toast: null,
  draft: null,
  applied: null,
  redirected: null,
  deploying: null,
  chatCooldown: false,
  rejectedChat: null,
};

let state: LobbySession = INITIAL;
const listeners = new Set<() => void>();
let started = false;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let relinkTimer: ReturnType<typeof setTimeout> | null = null;
let relinkLongTimer: ReturnType<typeof setTimeout> | null = null;
let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let appliedTimer: ReturnType<typeof setTimeout> | null = null;
let chatTimer: ReturnType<typeof setTimeout> | null = null;
let queued: Partial<RoomSettings> | null = null;
let relinkAttempts = 0;
let toastSeq = 0;
let lastChatText = '';
let rejectSeq = 0;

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

export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

// --- toasts ---------------------------------------------------------------------------------

export function showToast(t: Omit<ToastMsg, 'id'>) {
  if (toastTimer) clearTimeout(toastTimer);
  set({ toast: { ...t, id: ++toastSeq } });
  toastTimer = setTimeout(() => set({ toast: null }), TOAST_MS);
}

export function dismissToast() {
  if (toastTimer) clearTimeout(toastTimer);
  set({ toast: null });
}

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
  set({ relink: 'none', relinkLong: false, ...(keepLobby ? {} : { heldLobby: null }) });
}

/** Reconnect immediately ("Retry now" / "Retry"). */
export function reconnectNow() {
  if (relinkTimer) clearTimeout(relinkTimer);
  relinkTimer = null;
  void getRelay().connect();
}

function onRelayChange() {
  const snap = getRelay().getSnapshot();
  if (state.relink === 'none') {
    if (snap.status === 'closed' && snap.lobby && snap.lobby.phase === 'waiting' && !snap.match) {
      // The link dropped while in a lobby: keep the room on screen and try to get back in.
      set({ relink: 'reconnecting', relinkLong: false, heldLobby: snap.lobby, heldPlayerId: snap.playerId });
      relinkLongTimer = setTimeout(() => set({ relinkLong: true }), 15_000);
      scheduleReconnect();
      return;
    }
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
    const name = savedName().trim();
    if (!code || !name) {
      endRelink();
      return;
    }
    set({ relink: 'rejoining' });
    getRelay().joinRoom(code, name);
  }
}

function onMessage(msg: ServerMessage) {
  if (msg.type === 'LOBBY_STATE') {
    if (state.relink === 'rejoining') {
      endRelink(true);
      showToast({
        title: 'Link restored',
        body: `You rejoined ${msg.lobby.matchId} as a new seat. Choose your nation again.`,
        tone: 'ok',
      });
    }
    settle(true);
  } else if (msg.type === 'ERROR') {
    if (state.relink === 'rejoining') {
      endRelink();
      clearLastRoom();
      if (msg.code === 'VERSION_MISMATCH' || msg.code === 'PROTOCOL_MISMATCH') return; // full screen
      getRelay().clearError();
      showToast(
        msg.code === 'ROOM_NOT_FOUND'
          ? { title: 'Room closed', body: 'The room closed while you were away.', tone: 'info' }
          : { title: 'Could not rejoin', body: 'Your old room no longer has a seat for you.', tone: 'warning' },
      );
      return;
    }
    if (msg.code === 'RATE_LIMITED' && state.last?.kind === 'chat') {
      if (chatTimer) clearTimeout(chatTimer);
      set({ chatCooldown: true, rejectedChat: { seq: ++rejectSeq, text: lastChatText } });
      chatTimer = setTimeout(() => set({ chatCooldown: false }), CHAT_COOLDOWN_MS);
    }
    if (msg.code === 'KICKED') endRelink();
    settle(false);
  } else if (msg.type === 'START_MATCH') {
    settle(true);
  }
}

/** The pending action got its answer. */
function settle(ok: boolean) {
  if (pendingTimer) clearTimeout(pendingTimer);
  pendingTimer = null;
  const wasSettings = state.pending === 'settings';
  const field = state.last?.kind === 'settings' ? (state.last.target ?? null) : null;
  set({ pending: null, timedOut: null, ...(wasSettings ? { draft: queued } : {}) });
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
  set({ last, pending: kind, timedOut: null });
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    if (state.pending === kind) set({ pending: null, timedOut: last, draft: queued });
  }, PENDING_TIMEOUT_MS);
}

const SETTINGS_FIELD: Record<keyof RoomSettings, string> = {
  mapId: 'map',
  diplomacy: 'diplomacy',
  maxSeatsPerNation: 'seats',
  maxPlayers: 'players',
  partnerMode: 'partners',
  aiNations: 'ai',
};

function flushSettings() {
  if (settingsTimer) clearTimeout(settingsTimer);
  settingsTimer = null;
  const patch = queued;
  queued = null;
  if (!patch || !Object.keys(patch).length) return;
  const first = Object.keys(patch)[0] as keyof RoomSettings;
  begin('settings', SETTINGS_FIELD[first]);
  set({ draft: patch });
  getRelay().send({ type: 'UPDATE_SETTINGS', settings: patch });
}

export const lobbyActions = {
  create(name: string, settings?: Partial<RoomSettings>) {
    begin('create');
    getRelay().createRoom(name, settings);
  },
  join(code: string, name: string) {
    begin('join', code);
    getRelay().joinRoom(code, name);
  },
  leaveRoom() {
    begin('leaveRoom', undefined, false);
    endRelink();
    getRelay().leaveRoom();
    set({ heldLobby: null, draft: null });
  },
  selectCountry(id: CountryId | null) {
    begin('selectCountry', id ?? undefined);
    getRelay().send({ type: 'SELECT_COUNTRY', countryId: id });
  },
  claimRoles(mask: number) {
    begin('claimRoles');
    getRelay().send({ type: 'CLAIM_ROLES', roles: mask });
  },
  lockNation(locked: boolean) {
    begin('lock');
    getRelay().send({ type: 'LOCK_NATION', locked });
  },
  selectPartner(p: PartnerId | null) {
    begin('partner');
    getRelay().send({ type: 'SELECT_PARTNER', partnerId: p });
  },
  setReady(ready: boolean) {
    begin('ready');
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
    begin('reorder', 'reorder');
    getRelay().send({ type: 'REORDER_SLOTS', order });
  },
  kick(seat: PlayerId) {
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

export function useLobbySession(): LobbySession {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

export function useLobbyActions(): LobbyActions & Pick<LobbySession, 'pending' | 'last'> {
  const s = useLobbySession();
  return { ...lobbyActions, pending: s.pending, last: s.last };
}
