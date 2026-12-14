/**
 * Browser-side singleton connection to the lockstep relay (/server).
 *
 * Framework-agnostic (no React import) so both the lobby UI and the game loop can use it.
 * The socket survives client-side navigation from /lobby to /play/[matchId], and every
 * TICK received after START_MATCH is buffered until the game drains it, so no tick is
 * lost while the play page and engine are mounting.
 *
 * React usage: useSyncExternalStore(relay.subscribe, relay.getSnapshot, relay.getServerSnapshot)
 */
import {
  PROTOCOL_VERSION,
  type ChatMessage,
  type ClientMessage,
  type ErrorMsg,
  type LobbyState,
  type MatchConfig,
  type PlayerId,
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
}

export const RELAY_URL = process.env.NEXT_PUBLIC_RELAY_URL ?? 'ws://localhost:8080';

const SESSION_KEY = 'rts.match';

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
};

/** How often the client measures its round trip to the relay. */
const PING_INTERVAL_MS = 2000;
const MAX_CHAT_LINES = 100;

class RelayClient {
  private ws: WebSocket | null = null;
  private snapshot: RelaySnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private messageHandlers = new Set<(msg: ServerMessage) => void>();
  private tickBuffer: TickMsg[] = [];
  private openWaiters: Array<() => void> = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;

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

    this.tickBuffer = [];
    this.update({ ...EMPTY, status: 'connecting' });
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      this.update({ status: 'open' });
      this.startPing();
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopPing();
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
    return ready;
  }

  disconnect() {
    const ws = this.ws;
    this.ws = null;
    this.stopPing();
    ws?.close();
    this.tickBuffer = [];
    this.update({ ...EMPTY, status: 'closed' });
  }

  send(msg: ClientMessage) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  /** Raw message stream (e.g. for ERROR toasts). Returns unsubscribe. */
  onMessage(handler: (msg: ServerMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  // --- lobby helpers ---

  createRoom(name: string) {
    this.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name });
  }

  joinRoom(matchId: string, name: string) {
    this.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: matchId.trim().toUpperCase(), name });
  }

  /**
   * Leave the current room. The server sends nothing back to the leaver, so the local
   * lobby snapshot is cleared here.
   */
  leaveRoom() {
    this.send({ type: 'LEAVE_ROOM' });
    this.update({ lobby: null, chat: [] });
  }

  sendChat(text: string) {
    const t = text.trim();
    if (t) this.send({ type: 'CHAT', text: t });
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
        this.update({ playerId: msg.playerId });
        for (const w of this.openWaiters.splice(0)) w();
        break;
      case 'LOBBY_STATE':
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
        this.tickBuffer = [];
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
        // Kicked by the host (M2.6): the relay already removed this seat from the room.
        if (msg.code === 'KICKED' && this.snapshot.lobby?.phase === 'waiting') {
          this.update({ lobby: null, chat: [], lastError: msg });
        } else {
          this.update({ lastError: msg });
        }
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
