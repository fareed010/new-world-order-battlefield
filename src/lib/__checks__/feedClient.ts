/**
 * Homepage feed client (polish loop 36): `npm run test:relay`.
 *
 * A fake browser WebSocket drives the real FeedClient and the real match-socket store:
 * - the slow fallback retry armed while the relay was down does not block the 2 s retry of a later
 *   feed-only drop (it used to keep the feed offline for 120 s);
 * - a silent (half-open) feed socket is PINGed, then dropped and redialled once nothing arrives;
 * - going online redials a dropped feed at once.
 */
import { FEED_SCHEMA_VERSION } from '@/shared/types';
import { createFeedClient } from '../feedClient';
import { getRelay } from '../relayClient';

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  readonly sent: { type: string }[] = [];
  constructor(readonly url: string) {
    sockets.push(this);
  }
  /** The relay accepts the connection. */
  accept(): void {
    this.readyState = 1;
    this.onopen?.();
  }
  deliver(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  send(data: string): void {
    if (this.readyState !== 1) throw new Error('send on a closed socket');
    this.sent.push(JSON.parse(data) as { type: string });
  }
  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.();
  }
}

const sockets: FakeSocket[] = [];
const windowEvents = new EventTarget();
const g = globalThis as unknown as Record<string, unknown>;
g.WebSocket = FakeSocket;
g.window = globalThis;
g.addEventListener = windowEvents.addEventListener.bind(windowEvents);
g.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
g.sessionStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

const settle = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
function check(cond: unknown, msg: string): void {
  if (cond) return;
  failures++;
  console.error(`  FAIL ${msg}`);
}

const STATS = { battlesInProgress: 0, openLobbies: 0, commandersInBattle: 0, commandersOnline: 0, structuresRazedToday: 0 };
const snapshotMsg = () => ({ type: 'FEED_SNAPSHOT', schema: FEED_SCHEMA_VERSION, serverTime: Date.now(), stats: STATS, battles: [], events: [] });
/** The match socket's status, as the feed client reads it (relayStore). */
const setRelayStatus = (status: string) => (getRelay() as unknown as { update: (p: { status: string }) => void }).update({ status });
const lastSocket = () => sockets[sockets.length - 1];

async function main() {
  console.log('feedClient checks');

  // 1. Relay down, then back: a later feed-only drop retries in ~2 s, not after the 120 s fallback.
  {
    setRelayStatus('closed');
    const feed = createFeedClient();
    const off = feed.subscribe(() => {});
    check(sockets.length === 0 && feed.getSnapshot().status === 'offline', 'relay down: no feed socket, offline');
    setRelayStatus('open');
    check(sockets.length === 1, `relay back: one feed socket (${sockets.length})`);
    const ws = lastSocket();
    ws.accept();
    ws.deliver(snapshotMsg());
    check(feed.getSnapshot().status === 'live', 'feed live');
    ws.close(); // feed-only drop
    await settle(2500);
    check(sockets.length === 2, `the feed redialled within 2.5 s of a drop (sockets ${sockets.length}, status ${feed.getSnapshot().status})`);
    off();
    await settle(1100); // idle close
  }

  // 2. A half-open feed socket is PINGed, then dropped and redialled.
  {
    sockets.length = 0;
    const feed = createFeedClient({ pingMs: 120, deadMs: 420 });
    const off = feed.subscribe(() => {});
    const ws = lastSocket();
    check(!!ws, 'feed socket opened');
    ws.accept();
    ws.deliver(snapshotMsg());
    await settle(300);
    check(ws.sent.some((m) => m.type === 'PING'), 'the feed PINGs the relay');
    ws.deliver({ type: 'PONG', clientTime: 0, serverTime: Date.now() }); // still alive
    await settle(240);
    check(feed.getSnapshot().status === 'live' && sockets.length === 1, 'an answered PING keeps the feed live');
    // Now nothing arrives any more (half-open): the feed goes offline and dials again.
    await settle(1000);
    check(ws.readyState === 3, 'the silent socket was closed');
    check(feed.getSnapshot().status === 'offline', `a silent feed is not shown as live (status ${feed.getSnapshot().status})`);
    // 3. Going online redials at once (no 2 s wait).
    const before = sockets.length;
    windowEvents.dispatchEvent(new Event('online'));
    check(sockets.length === before + 1, `going online redialled at once (sockets ${before} -> ${sockets.length})`);
    off();
    await settle(1100);
  }

  if (failures) {
    console.error(`feedClient: ${failures} failed`);
    process.exit(1);
  }
  console.log('feedClient: PASS');
  process.exit(0);
}

void main();
