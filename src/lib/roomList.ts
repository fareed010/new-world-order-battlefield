/**
 * The open-match list for Matches, the home strip and the PLAY sub-label (docs/player-flows.md 5).
 * Polls LIST_MATCHES every 5 s while a subscriber exists and the page is visible; pauses when hidden;
 * backs off to 10 s after RATE_LIMITED. useSyncExternalStore-compatible.
 */
import type { OpenMatch, ServerMessage } from '@/shared/types';
import { getRelay } from './relayClient';

export type RoomListStatus = 'loading' | 'ready' | 'offline';

export interface RoomListSnapshot {
  status: RoomListStatus;
  matches: OpenMatch[];
  /** Date.now() of the last list. */
  at: number | null;
}

const POLL_MS = 5000;
const BACKOFF_MS = 10_000;
/**
 * Relay unreachable: each poll is a reconnect attempt (and a "WebSocket connection failed" line in the
 * console), so back off from 20 s, doubling up to a minute, until a list arrives again. The first
 * poll does not re-dial a relay the match socket has just found closed.
 */
const OFFLINE_MIN_MS = 20_000;
const OFFLINE_MAX_MS = 60_000;
const EMPTY: RoomListSnapshot = { status: 'loading', matches: [], at: null };

let snap: RoomListSnapshot = EMPTY;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let offMsg: (() => void) | null = null;
let offRelay: (() => void) | null = null;
let lastAsk = 0;
let backoff = false;
let offlineMs = 0;
/** Retry pressed: dial the relay on the next poll even if it was just found closed. */
let dialNow = false;

function set(patch: Partial<RoomListSnapshot>) {
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
}

function onMessage(m: ServerMessage) {
  if (m.type === 'MATCH_LIST') {
    backoff = false;
    set({ status: 'ready', matches: m.matches, at: Date.now() });
  } else if (m.type === 'ERROR' && m.code === 'RATE_LIMITED' && Date.now() - lastAsk < 1000) {
    backoff = true;
    getRelay().clearError();
  }
}

async function tick() {
  timer = null;
  if (listeners.size === 0) return;
  if (document.visibilityState === 'visible') {
    const relay = getRelay();
    const skipDial = relay.getSnapshot().status === 'closed' && offlineMs === 0 && !dialNow;
    dialNow = false;
    const ok = skipDial ? false : await relay.ensureConnected(4000);
    if (listeners.size === 0) return;
    if (!ok) {
      set({ status: 'offline' });
      offlineMs = offlineMs === 0 ? OFFLINE_MIN_MS : Math.min(OFFLINE_MAX_MS, offlineMs * 2);
    } else {
      offlineMs = 0;
      lastAsk = Date.now();
      relay.listMatches();
    }
  }
  schedule(offlineMs > 0 ? offlineMs : backoff ? BACKOFF_MS : POLL_MS);
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void tick(), ms);
}

function onVisible() {
  if (document.visibilityState === 'visible' && listeners.size > 0) schedule(0);
}

function start() {
  const relay = getRelay();
  // A list kept from an earlier subscription may be long out of date: start from "loading".
  if (snap.at !== null && Date.now() - snap.at > POLL_MS * 2) snap = EMPTY;
  offMsg = relay.onMessage(onMessage);
  offRelay = relay.subscribe(() => {
    // A dropped link (e.g. the relay restarted) invalidates the list: never show its stale count later.
    const status = relay.getSnapshot().status;
    if (status === 'closed' && snap.status !== 'offline') set({ status: 'offline', matches: [], at: null });
    // Back online through another path (Retry, a join): poll now instead of waiting out the back-off.
    if (status === 'open' && offlineMs > 0) {
      offlineMs = 0;
      schedule(0);
    }
  });
  document.addEventListener('visibilitychange', onVisible);
  schedule(0);
}

function stop() {
  if (timer) clearTimeout(timer);
  timer = null;
  offMsg?.();
  offRelay?.();
  offMsg = offRelay = null;
  document.removeEventListener('visibilitychange', onVisible);
}

export const roomList = {
  subscribe(fn: () => void): () => void {
    if (typeof window === 'undefined') return () => {};
    listeners.add(fn);
    if (listeners.size === 1) start();
    return () => {
      listeners.delete(fn);
      if (listeners.size === 0) stop();
    };
  },
  getSnapshot: (): RoomListSnapshot => snap,
  getServerSnapshot: (): RoomListSnapshot => EMPTY,
  /** Ask now (Retry, or after LISTING_GONE). */
  refresh() {
    offlineMs = 0;
    dialNow = true;
    if (snap.status === 'offline') set({ status: 'loading' });
    schedule(0);
  },
  /** Drop a card that just went away (LISTING_GONE) before the next list arrives. */
  drop(listingId: string) {
    set({ matches: snap.matches.filter((m) => m.listingId !== listingId) });
  },
};
