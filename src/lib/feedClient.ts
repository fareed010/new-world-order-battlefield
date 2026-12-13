/**
 * Read-only connection to the relay's public live feed (homepage). Separate from the match
 * socket in relayClient.ts: it never joins a room, and it is closed when nobody is watching.
 *
 * React usage: useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getServerSnapshot)
 */
import type { FeedBattle, FeedEvent, FeedStats, ServerMessage } from '@/shared/types';
import { RELAY_URL } from './relayClient';

export type FeedStatus = 'connecting' | 'live' | 'offline';

export interface FeedSnapshot {
  status: FeedStatus;
  stats: FeedStats | null;
  battles: FeedBattle[];
  /** Newest first. */
  events: FeedEvent[];
  /** serverTime - Date.now() at the last message (to age server timestamps). */
  clockOffsetMs: number;
}

const MAX_EVENTS = 40;
const RETRY_MIN_MS = 2000;
const RETRY_MAX_MS = 30_000;
/** Keep the socket briefly after the last listener leaves (React strict mode remounts). */
const IDLE_CLOSE_MS = 1000;

const EMPTY: FeedSnapshot = { status: 'connecting', stats: null, battles: [], events: [], clockOffsetMs: 0 };

class FeedClient {
  private ws: WebSocket | null = null;
  private snapshot: FeedSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private retryMs = RETRY_MIN_MS;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (!this.ws && !this.retryTimer) this.open();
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

  private open() {
    let ws: WebSocket;
    try {
      ws = new WebSocket(RELAY_URL);
    } catch {
      return this.scheduleRetry();
    }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'SUBSCRIBE_FEED' }));
    ws.onmessage = (ev) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.handle(msg);
    };
    ws.onerror = () => {
      /* onclose follows */
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.update({ status: 'offline' });
      if (this.listeners.size > 0) this.scheduleRetry();
    };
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
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    this.snapshot = EMPTY;
  }

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'FEED_SNAPSHOT':
        this.retryMs = RETRY_MIN_MS;
        return this.update({
          status: 'live',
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

let instance: FeedClient | null = null;

export function getFeed(): FeedClient {
  instance ??= new FeedClient();
  return instance;
}
