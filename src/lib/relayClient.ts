/**
 * Browser-side singleton connection to the lockstep relay (/server).
 *
 * Framework-agnostic (no React import) so both the lobby UI and the game loop can use it.
 * The socket survives client-side navigation from /lobby to /play/[matchId], and every
 * TICK received after START_MATCH is buffered until the game drains it, so no tick is
 * lost while the play page and engine are mounting.
 *
 * If the socket drops during a match, the client reconnects and sends REJOIN with the seat's reconnect
 * token (M2.8); inside the relay's disconnect grace it gets its seat back, the relay resends the missed
 * TICKs and lockstep resumes. Meanwhile the status is 'connecting'.
 *
 * React usage: useSyncExternalStore(relay.subscribe, relay.getSnapshot, relay.getServerSnapshot)
 */
import {
  PROTOCOL_VERSION,
  type ChatChannel,
  type ChatMessage,
  type ClientMessage,
  type ErrorMsg,
  type LobbyState,
  type MatchConfig,
  type OpenMatch,
  type PlayerId,
  type RoomSettings,
  type ServerMessage,
  type TickMsg,
  type WaitingMsg,
} from '@/shared/types';
import { SIM_CONTENT_HASH, matchesContentHash } from '@/shared/contentHash';

export type RelayStatus = 'idle' | 'connecting' | 'open' | 'closed';

export interface RelaySnapshot {
  status: RelayStatus;
  playerId: PlayerId | null;
  lobby: LobbyState | null;
  match: MatchConfig | null;
  lastError: ErrorMsg | null;
  waiting: WaitingMsg | null;
  desyncTick: number | null;
  /** Smoothed round trip to the relay (ms); null until measured. */
  pingMs: number | null;
  /** Chat lines of the current room (oldest first, capped). */
  chat: ChatMessage[];
  /** The last public open-match list (LIST_MATCHES), null until one arrives. */
  matchList: OpenMatch[] | null;
  /** When (Date.now) matchList arrived. */
  matchListAt: number | null;
  /** A squadmate regrouped after the match (phase 2): the room to JOIN_ROOM. */
  regroupOffer: { code: string; name: string } | null;
}

export const RELAY_URL = process.env.NEXT_PUBLIC_RELAY_URL ?? 'ws://localhost:8080';

const SESSION_KEY = 'rts.match';
/** The room code of the last lobby this tab sat in (for auto-rejoin after a dropped link). */
const LAST_ROOM_KEY = 'rts.lastRoom';

/** What the lobby stores for /play so a page can at least identify the match after a reload. */
export interface StoredMatchSession {
  matchId: string;
  playerId: PlayerId;
  matchSeed: number;
  config: MatchConfig;
}

const EMPTY: RelaySnapshot = {
  status: 'idle',
  playerId: null,
  lobby: null,
  match: null,
  lastError: null,
  waiting: null,
  desyncTick: null,
  pingMs: null,
  chat: [],
  matchList: null,
  matchListAt: null,
  regroupOffer: null,
};

/** How often the client measures its round trip to the relay. */
const PING_INTERVAL_MS = 2000;
const MAX_CHAT_LINES = 100;
/** REJOIN attempts after a mid-match drop, this far apart (the relay holds the seat ~15 s). */
const RESUME_ATTEMPTS = 6;
const RESUME_DELAY_MS = 2000;

class RelayClient {
  private ws: WebSocket | null = null;
  private snapshot: RelaySnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private messageHandlers = new Set<(msg: ServerMessage) => void>();
  private tickBuffer: TickMsg[] = [];
  private openWaiters: Array<() => void> = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private url: string = RELAY_URL;
  /** This seat's REJOIN secret (WELCOME / START_MATCH / REJOINED). */
  private reconnectToken: string | null = null;
  /** Highest TICK received and highest tick submitted in the current match (for REJOIN). */
  private lastTickSeen = -1;
  private lastSubmitTick = -1;
  /** Reconnecting after a mid-match drop: attempts left (0 = not resuming). */
  private resumeLeft = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;

  // --- store API (arrow fns so they can be passed unbound to useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): RelaySnapshot => this.snapshot;

  getServerSnapshot = (): RelaySnapshot => EMPTY;

  private update(patch: Partial<RelaySnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  // --- connection ---

  /** Idempotent. Resolves once the socket is open and WELCOME has assigned a player id. */
  connect(url: string = RELAY_URL): Promise<void> {
    if (this.ws && this.snapshot.status === 'open' && this.snapshot.playerId) return Promise.resolve();
    const ready = new Promise<void>((resolve) => this.openWaiters.push(resolve));
    if (this.ws && this.snapshot.status === 'connecting') return ready;

    this.stopResume();
    this.tickBuffer = [];
    this.reconnectToken = null;
    this.url = url;
    this.update({ ...EMPTY, status: 'connecting' });
    this.openSocket();
    return ready;
  }

  private openSocket() {
    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.resumeLeft === 0) this.update({ status: 'open' });
      this.startPing();
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
      // Mid-match drop: try to reclaim the seat while the relay holds it.
      if (this.snapshot.match && this.reconnectToken && this.snapshot.playerId) {
        if (this.resumeLeft === 0) this.resumeLeft = RESUME_ATTEMPTS;
        if (--this.resumeLeft > 0) {
          this.update({ status: 'connecting', pingMs: null });
          this.resumeTimer = setTimeout(() => {
            this.resumeTimer = null;
            this.openSocket();
          }, RESUME_DELAY_MS);
          return;
        }
        this.resumeLeft = 0;
      }
      this.update({ status: 'closed', pingMs: null });
    };
    ws.onerror = () => {
      /* onclose follows */
    };
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.handle(msg);
    };
  }

  private stopResume() {
    this.resumeLeft = 0;
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
  }

  disconnect() {
    this.stopResume();
    this.reconnectToken = null;
    const ws = this.ws;
    this.ws = null;
    this.stopPing();
    ws?.close();
    this.tickBuffer = [];
    this.update({ ...EMPTY, status: 'closed' });
  }

  send(msg: ClientMessage) {
    // Counted even when the socket is down: on REJOIN the relay treats lost submissions as empty.
    if (msg.type === 'SUBMIT_COMMANDS') this.lastSubmitTick = Math.max(this.lastSubmitTick, msg.tick);
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /**
   * Connect if needed and wait at most `timeoutMs` for WELCOME. Resolves false on timeout or a closed
   * socket (quick play's offline fallback, docs/player-flows.md D9); never rejects.
   */
  ensureConnected(timeoutMs = 4000): Promise<boolean> {
    const s = this.snapshot;
    if (this.ws && s.status === 'open' && s.playerId) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      const off = this.subscribe(() => {
        if (this.snapshot.status === 'closed') finish(false);
      });
      void this.connect().then(() => finish(true));
    });
  }

  /** Raw message stream (e.g. for ERROR toasts). Returns unsubscribe. */
  onMessage(handler: (msg: ServerMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  // --- lobby helpers ---

  /** Open a room; `settings` (optional) are the room's initial settings (the relay sanitizes them). */
  createRoom(name: string, settings?: Partial<RoomSettings>) {
    this.send({
      type: 'CREATE_ROOM',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: SIM_CONTENT_HASH,
      name,
      ...(settings && Object.keys(settings).length ? { settings } : {}),
    });
  }

  joinRoom(matchId: string, name: string) {
    this.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: matchId.trim().toUpperCase(), name });
  }

  /** Join the best open quick-play room, or open a listed one (atomic on the relay, D13). */
  quickPlay(name: string) {
    this.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name });
  }

  /** Ask for the public open-match list (MATCH_LIST lands in snapshot.matchList). Rate limited by the relay. */
  listMatches() {
    this.send({ type: 'LIST_MATCHES', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH });
  }

  /** Join a listed room by its opaque listing id. */
  joinListed(listingId: string, name: string) {
    this.send({ type: 'JOIN_LISTED', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, listingId, name });
  }

  /** Host: list or unlist the room in Matches (sugar for UPDATE_SETTINGS). */
  setListed(listed: boolean) {
    this.send({ type: 'UPDATE_SETTINGS', settings: { listed } });
  }

  /** After the match finished: open (or reuse) the next room for the squad (phase 2). */
  regroup() {
    this.send({ type: 'REGROUP' });
  }

  clearRegroupOffer() {
    this.update({ regroupOffer: null });
  }

  /**
   * Leave the current room. The server sends nothing back to the leaver, so the local
   * lobby snapshot is cleared here.
   */
  leaveRoom() {
    this.send({ type: 'LEAVE_ROOM' });
    clearLastRoom();
    this.update({ lobby: null, chat: [] });
  }

  /** Chat on a channel (M2.8): 'all' (default), 'nation', or `{to: countryId}` (a direct message). */
  sendChat(text: string, channel?: ChatChannel) {
    const t = text.trim();
    if (t) this.send(channel === undefined ? { type: 'CHAT', text: t } : { type: 'CHAT', text: t, channel });
  }

  /** In game: a render-only map ping at tile (x, y) (M2.8); default channel 'nation'. */
  sendMapPing(x: number, y: number, channel?: ChatChannel) {
    this.send({ type: 'MAP_PING', x: Math.round(x), y: Math.round(y), ...(channel === undefined ? {} : { channel }) });
  }

  private startPing() {
    this.stopPing();
    const ping = () => this.send({ type: 'PING', clientTime: performance.now(), rttMs: this.snapshot.pingMs ?? undefined });
    ping();
    this.pingTimer = setInterval(ping, PING_INTERVAL_MS);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /**
   * Leave a running match (the socket stays open). The server marks the player as
   * disconnected and stops waiting on their submissions; locally the match, lobby and
   * buffered ticks are cleared so the lobby does not offer "Return to battle".
   */
  leaveMatch() {
    this.send({ type: 'LEAVE_ROOM' });
    this.stopResume();
    this.tickBuffer = [];
    this.update({ lobby: null, match: null, waiting: null, desyncTick: null, chat: [] });
  }

  clearError() {
    this.update({ lastError: null });
  }

  // --- lockstep helpers ---

  /** Remove and return all buffered TICK messages in arrival (== tick) order. */
  drainTicks(): TickMsg[] {
    const out = this.tickBuffer;
    this.tickBuffer = [];
    return out;
  }

  // --- internals ---

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'WELCOME':
        if (this.resumeLeft > 0 && this.snapshot.match && this.reconnectToken && this.snapshot.playerId) {
          // A fresh connection after a mid-match drop: reclaim the seat instead of taking the new id.
          this.send({
            type: 'REJOIN',
            protocolVersion: PROTOCOL_VERSION,
            contentHash: SIM_CONTENT_HASH,
            matchId: this.snapshot.match.matchId,
            seat: this.snapshot.playerId,
            token: this.reconnectToken,
            lastTick: this.lastTickSeen,
            submittedThrough: this.lastSubmitTick,
          });
          return;
        }
        this.reconnectToken = msg.reconnectToken ?? null;
        // 'open' here too: onopen skips it while resuming, and a leaveMatch() before WELCOME ends the resume.
        this.update({ status: 'open', playerId: msg.playerId });
        for (const w of this.openWaiters.splice(0)) w();
        break;
      case 'REJOINED':
        this.stopResume();
        this.reconnectToken = msg.reconnectToken;
        if (!this.snapshot.match) {
          // The player left (leaveMatch) while the REJOIN was in flight: give the seat up again and
          // do not show the running match's lobby.
          this.send({ type: 'LEAVE_ROOM' });
          this.tickBuffer = [];
          this.update({ status: 'open', playerId: msg.playerId, waiting: null });
          for (const w of this.openWaiters.splice(0)) w();
          break;
        }
        this.update({ status: 'open', playerId: msg.playerId, lobby: msg.lobby, waiting: null });
        for (const w of this.openWaiters.splice(0)) w();
        break;
      case 'LOBBY_STATE':
        if (msg.lobby.phase === 'waiting') saveLastRoom(msg.lobby.matchId);
        // Moved on from a finished match (Regroup / Play again / a regroup offer): the relay already
        // took this socket out of the old room, so the play page must not LEAVE_ROOM the new one.
        if (msg.lobby.phase === 'waiting' && this.snapshot.match && this.snapshot.match.matchId !== msg.lobby.matchId) {
          this.stopResume();
          this.tickBuffer = [];
          this.update({ match: null, waiting: null, desyncTick: null });
        }
        // A different room: its chat starts fresh (the server replays recent history after this).
        this.update(
          this.snapshot.lobby?.matchId === msg.lobby.matchId ? { lobby: msg.lobby } : { lobby: msg.lobby, chat: [] },
        );
        break;
      case 'CHAT_MESSAGE':
        if (this.snapshot.lobby?.matchId) {
          this.update({ chat: [...this.snapshot.chat, msg].slice(-MAX_CHAT_LINES) });
        }
        break;
      case 'START_MATCH': {
        // Refuse a match simulated with different rules/data (it would desync): leave the room so
        // the others are not kept waiting on this client, and surface the reason.
        if (!matchesContentHash(msg.config.contentHash)) {
          this.send({ type: 'LEAVE_ROOM' });
          this.tickBuffer = [];
          this.update({
            lobby: null,
            match: null,
            chat: [],
            lastError: {
              type: 'ERROR',
              code: 'VERSION_MISMATCH',
              message: 'This match uses different game data than your client; reload to update',
            },
          });
          return;
        }
        clearLastRoom();
        this.tickBuffer = [];
        this.lastTickSeen = -1;
        this.lastSubmitTick = -1;
        if (msg.reconnectToken) this.reconnectToken = msg.reconnectToken;
        this.update({ match: msg.config, waiting: null, desyncTick: null });
        saveMatchSession({
          matchId: msg.config.matchId,
          playerId: this.snapshot.playerId!,
          matchSeed: msg.config.matchSeed,
          config: msg.config,
        });
        break;
      }
      case 'TICK':
        if (!this.snapshot.match) break; // not in a match (left, or refused it): nothing to step
        if (msg.tick <= this.lastTickSeen) break; // never twice (a REJOIN resends from lastTickSeen + 1)
        this.lastTickSeen = msg.tick;
        this.tickBuffer.push(msg);
        if (this.snapshot.waiting) this.update({ waiting: null });
        break;
      case 'WAITING':
        this.update({ waiting: msg });
        break;
      case 'DESYNC':
        // Keep the first divergence: later ones are consequences of it.
        if (this.snapshot.desyncTick === null) this.update({ desyncTick: msg.tick });
        break;
      case 'ERROR':
        // The seat is no longer held (grace over), or the REJOIN was refused for another reason
        // (e.g. the relay was redeployed with a new protocol): the match is lost for this client.
        if (msg.code === 'REJOIN_FAILED' || this.resumeLeft > 0) {
          this.stopResume();
          this.reconnectToken = null;
          this.update({ status: 'closed', lastError: msg });
          this.ws?.close();
          break;
        }
        // Kicked by the host (M2.6): the relay already removed this seat from the room.
        if (msg.code === 'KICKED') clearLastRoom();
        if (msg.code === 'KICKED' && this.snapshot.lobby?.phase === 'waiting') {
          this.update({ lobby: null, chat: [], lastError: msg });
        } else {
          this.update({ lastError: msg });
        }
        break;
      case 'MATCH_LIST':
        this.update({ matchList: msg.matches, matchListAt: Date.now() });
        break;
      case 'REGROUP_OFFER':
        this.update({ regroupOffer: { code: msg.code, name: msg.name } });
        break;
      case 'PONG': {
        const rtt = performance.now() - Number(msg.clientTime);
        if (Number.isFinite(rtt) && rtt >= 0) {
          const prev = this.snapshot.pingMs;
          // Light smoothing so the indicator does not flicker.
          this.update({ pingMs: Math.round(prev === null ? rtt : prev * 0.6 + rtt * 0.4) });
        }
        break;
      }
    }
    for (const h of this.messageHandlers) h(msg);
  }
}

export function saveMatchSession(s: StoredMatchSession) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** Remember the lobby's room code for this tab (auto-rejoin after the link drops). */
export function saveLastRoom(code: string) {
  try {
    sessionStorage.setItem(LAST_ROOM_KEY, code);
  } catch {
    /* storage unavailable */
  }
}

export function loadLastRoom(): string | null {
  try {
    return sessionStorage.getItem(LAST_ROOM_KEY);
  } catch {
    return null;
  }
}

export function clearLastRoom() {
  try {
    sessionStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function loadMatchSession(matchId: string): StoredMatchSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredMatchSession;
    return s.matchId === matchId ? s : null;
  } catch {
    return null;
  }
}

let instance: RelayClient | null = null;

/** Browser-only singleton. */
export function getRelay(): RelayClient {
  if (typeof window === 'undefined') throw new Error('getRelay() is browser-only');
  instance ??= new RelayClient();
  return instance;
}

export type { RelayClient };

/** SSR-safe store bindings: useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot). */
export const relayStore = {
  subscribe: (listener: () => void): (() => void) =>
    typeof window === 'undefined' ? () => {} : getRelay().subscribe(listener),
  getSnapshot: (): RelaySnapshot => (typeof window === 'undefined' ? EMPTY : getRelay().getSnapshot()),
  getServerSnapshot: (): RelaySnapshot => EMPTY,
};
