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
const EMPTY: RoomListSnapshot = { status: 'loading', matches: [], at: null };

let snap: RoomListSnapshot = EMPTY;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let offMsg: (() => void) | null = null;
let offRelay: (() => void) | null = null;
let lastAsk = 0;
let backoff = false;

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
    const ok = await relay.ensureConnected(4000);
    if (listeners.size === 0) return;
    if (!ok) set({ status: 'offline' });
    else {
      lastAsk = Date.now();
      relay.listMatches();
    }
  }
  schedule(backoff ? BACKOFF_MS : POLL_MS);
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
    if (relay.getSnapshot().status === 'closed' && snap.status !== 'offline') set({ status: 'offline', matches: [], at: null });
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
    if (snap.status === 'offline') set({ status: 'loading' });
    schedule(0);
  },
  /** Drop a card that just went away (LISTING_GONE) before the next list arrives. */
  drop(listingId: string) {
    set({ matches: snap.matches.filter((m) => m.listingId !== listingId) });
  },
};
