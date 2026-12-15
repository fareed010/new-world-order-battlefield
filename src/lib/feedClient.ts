/**
 * Read-only connection to the relay's public live feed (homepage). Separate from the match
 * socket in relayClient.ts: it never joins a room, and it is closed when nobody is watching.
 *
 * React usage: useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot)
 */
import { parseFeedMessage, type FeedServerMsg } from '@/shared/feedSchema';
import { FEED_SCHEMA_VERSION, type FeedBattle, type FeedEvent, type FeedStats } from '@/shared/types';
import { RELAY_URL, relayStore } from './relayClient';

export type FeedStatus = 'connecting' | 'live' | 'offline';

export interface FeedSnapshot {
  status: FeedStatus;
  stats: FeedStats | null;
  battles: FeedBattle[];
  /** Newest first. */
  events: FeedEvent[];
  /** serverTime - Date.now() at the last message (to age server timestamps). */
  clockOffsetMs: number;
  /**
   * Feed schema the relay speaks to us (docs/feed-schema.md): 1 = a relay from before M5.2 (no
   * commanders / winners; battles and events are normalised to the current shape regardless).
   */
  schema: number;
}

const MAX_EVENTS = 40;
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30_000;
/**
 * While the match socket says the relay is down, the feed only re-tries this rarely on its own: it
 * follows the match socket back up instead (the room list keeps re-dialling it with a back-off).
 */
const RELAY_DOWN_RETRY_MS = 120_000;
/** Keep the socket briefly after the last listener leaves (React strict mode remounts). */
const IDLE_CLOSE_MS = 1000;
/**
 * Liveness (polish loop 36): the relay only pushes on changes, so a half-open feed socket (laptop
 * sleep, network switch) kept showing 'live' with frozen battles. PING this often (the relay PONGs
 * any connection); nothing at all for FEED_DEAD_MS means the link is dead: close and redial.
 */
const FEED_PING_MS = 20_000;
const FEED_DEAD_MS = 45_000;

const EMPTY: FeedSnapshot = { status: 'connecting', stats: null, battles: [], events: [], clockOffsetMs: 0, schema: FEED_SCHEMA_VERSION };

class FeedClient {
  private ws: WebSocket | null = null;
  private snapshot: FeedSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private retryMs = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  /** Waiting for the match socket to settle / come back before opening (relay known to be down). */
  private relayWait: (() => void) | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastInboundAt = 0;
  private wakeListening = false;
  private readonly pingMs: number;
  private readonly deadMs: number;

  constructor(opts: { pingMs?: number; deadMs?: number } = {}) {
    this.pingMs = opts.pingMs ?? FEED_PING_MS;
    this.deadMs = opts.deadMs ?? FEED_DEAD_MS;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (!this.ws && !this.retryTimer) this.open();
    this.listenWake(true);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.idleTimer = setTimeout(() => this.close(), IDLE_CLOSE_MS);
    };
  };

  getSnapshot = (): FeedSnapshot => this.snapshot;

  getServerSnapshot = (): FeedSnapshot => EMPTY;

  private update(patch: Partial<FeedSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  /**
   * The match socket (relayClient) already reports whether the relay is reachable. While it is
   * connecting or closed, opening a second socket only adds another "WebSocket connection failed"
   * console error per retry: wait for it to open instead (with a slow fallback retry).
   */
  private relayBlocked(): boolean {
    const status = relayStore.getSnapshot().status;
    if (status !== 'connecting' && status !== 'closed') return false;
    if (!this.relayWait) {
      const off = relayStore.subscribe(() => {
        const st = relayStore.getSnapshot().status;
        if (st === 'connecting') return;
        if (st === 'closed') {
          this.update({ status: 'offline' });
          return;
        }
        off();
        this.relayWait = null;
        // The relay is back: the slow RELAY_DOWN_RETRY_MS fallback must not block the short retry
        // of a later feed drop (polish loop 36: scheduleRetry saw it armed and waited 120 s).
        this.clearRetry();
        if (this.listeners.size > 0 && !this.ws) this.open();
      });
      this.relayWait = off;
    }
    if (status === 'closed') {
      this.update({ status: 'offline' });
      if (!this.retryTimer && this.listeners.size > 0) {
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          this.relayWait?.();
          this.relayWait = null;
          if (this.listeners.size > 0 && !this.ws) this.open(true);
        }, RELAY_DOWN_RETRY_MS);
      }
    }
    return true;
  }

  private open(force = false) {
    if (!force && this.relayBlocked()) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(RELAY_URL);
    } catch {
      return this.scheduleRetry();
    }
    this.ws = ws;
    ws.onopen = () => {
      this.clearRetry();
      this.lastInboundAt = Date.now();
      ws.send(JSON.stringify({ type: 'SUBSCRIBE_FEED', schema: FEED_SCHEMA_VERSION }));
      this.startPing(ws);
    };
    ws.onmessage = (ev) => {
      if (this.ws === ws) this.lastInboundAt = Date.now();
      let raw: unknown;
      try {
        raw = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      // Validated and normalised to the current schema, whatever version the relay speaks.
      const msg = parseFeedMessage(raw);
      if (msg) this.handle(msg);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
    ws.onclose = () => this.dropped(ws);
  }

  /** The feed socket `ws` is gone (onclose, or found dead by the liveness check): go offline and redial. */
  private dropped(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.stopPing();
    this.update({ status: 'offline' });
    if (this.listeners.size > 0) this.scheduleRetry();
  }

  private startPing(ws: WebSocket) {
    this.stopPing();
    this.pingTimer = setInterval(() => {
      if (this.ws !== ws) return this.stopPing();
      if (Date.now() - this.lastInboundAt >= this.deadMs) return this.killSocket(ws);
      try {
        ws.send(JSON.stringify({ type: 'PING', clientTime: 0 }));
      } catch {
        /* closing: onclose follows */
      }
    }, this.pingMs);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /** A silent (half-open) socket: detach it, take the onclose path, and close it. */
  private killSocket(ws: WebSocket) {
    ws.onopen = null;
    ws.onclose = null;
    ws.onmessage = null;
    ws.onerror = null;
    this.dropped(ws);
    try {
      ws.close();
    } catch {
      /* already closing */
    }
  }

  private clearRetry() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.retryMs = RETRY_MIN_MS;
  }

  /** Going online / becoming visible: redial a dropped feed now, and check a live one at once. */
  private wake = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.listeners.size === 0) return;
    const ws = this.ws;
    if (ws) {
      // Asleep long enough that the link may be half-open: let the next ping round decide, sooner.
      if (ws.readyState === WebSocket.OPEN && Date.now() - this.lastInboundAt >= this.pingMs) {
        try {
          ws.send(JSON.stringify({ type: 'PING', clientTime: 0 }));
        } catch {
          /* onclose follows */
        }
      }
      return;
    }
    this.clearRetry();
    this.open();
  };

  private listenWake(on: boolean) {
    if (on === this.wakeListening) return;
    this.wakeListening = on;
    const w = typeof window !== 'undefined' ? window : null;
    const d = typeof document !== 'undefined' ? document : null;
    if (on) {
      if (w && typeof w.addEventListener === 'function') w.addEventListener('online', this.wake);
      if (d && typeof d.addEventListener === 'function') d.addEventListener('visibilitychange', this.wake);
    } else {
      if (w && typeof w.removeEventListener === 'function') w.removeEventListener('online', this.wake);
      if (d && typeof d.removeEventListener === 'function') d.removeEventListener('visibilitychange', this.wake);
    }
  }

  private scheduleRetry() {
    if (this.retryTimer) return;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.listeners.size > 0 && !this.ws) this.open();
    }, this.retryMs);
    this.retryMs = Math.min(RETRY_MAX_MS, this.retryMs * 2);
  }

  private close() {
    this.idleTimer = null;
    this.relayWait?.();
    this.relayWait = null;
    this.clearRetry();
    this.stopPing();
    this.listenWake(false);
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.snapshot = EMPTY;
  }

  private handle(msg: FeedServerMsg) {
    const schema = msg.schema ?? 1;
    switch (msg.type) {
      case 'FEED_SNAPSHOT':
        this.clearRetry();
        return this.update({
          status: 'live',
          schema,
          stats: msg.stats,
          battles: msg.battles,
          events: [...msg.events].reverse().slice(0, MAX_EVENTS),
          clockOffsetMs: msg.serverTime - Date.now(),
        });
      case 'FEED_EVENT':
        return this.update({
          stats: msg.stats,
          events: [msg.event, ...this.snapshot.events].slice(0, MAX_EVENTS),
          clockOffsetMs: msg.event.at - Date.now(),
        });
      case 'FEED_BATTLES':
        return this.update({ stats: msg.stats, battles: msg.battles, clockOffsetMs: msg.serverTime - Date.now() });
    }
  }
}

export type { FeedClient };

/** A fresh client with its own timings (tests); the app uses getFeed(). */
export function createFeedClient(opts: { pingMs?: number; deadMs?: number } = {}): FeedClient {
  return new FeedClient(opts);
}

let instance: FeedClient | null = null;

export function getFeed(): FeedClient {
  instance ??= new FeedClient();
  return instance;
}
