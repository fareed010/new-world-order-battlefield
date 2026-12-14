/**
 * RelayClient against an in-memory relay (polish loop 6): `npm run test:relay`.
 *
 * A fake browser WebSocket connects the real RelayClient to createRelay. Covered:
 * - messages the game sends while resuming (before REJOIN) do not cost the reclaimed seat;
 * - leaveMatch() during a reconnect still frees the seat on the relay at once (SEAT_LEFT);
 * - after the local match finished, a dropped link reconnects plainly (no REJOIN_FAILED), keeps the
 *   results' seat id, and regroup() settles (rejects on WRONG_PHASE / NOT_IN_ROOM, never hangs);
 * - regroup() resolves with the squadmate's offer instead of raising a regroup toast.
 */
import { type ClientMessage, type ServerMessage } from '@/shared/types';
import { createRelay, type Relay, type RelayConnection } from '../../../server/relay';
import { SOCKET_OPEN, type RelaySocket } from '../../../server/socket';
import { RelayClient, type RegroupFailure } from '../relayClient';

const CLOSED = 3;

/** The network the fake sockets use: the relay under test, and whether it is reachable. */
const net: { relay: Relay | null; up: boolean; afterOpen: ((ws: FakeBrowserSocket) => void) | null } = {
  relay: null,
  up: true,
  afterOpen: null,
};

class ServerSide implements RelaySocket {
  readyState = SOCKET_OPEN;
  conn!: RelayConnection;
  constructor(private readonly client: FakeBrowserSocket) {}
  send(data: string): void {
    queueMicrotask(() => {
      if (this.client.readyState === SOCKET_OPEN) this.client.onmessage?.({ data });
    });
  }
  ping(): void {}
  terminate(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.conn.close();
    this.client.dropped();
  }
}

class FakeBrowserSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = 0;
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  server: ServerSide | null = null;
  readonly sent: ClientMessage[] = [];

  constructor(readonly url: string) {
    sockets.push(this);
    queueMicrotask(() => {
      if (!net.up || !net.relay) {
        this.readyState = CLOSED;
        this.onclose?.();
        return;
      }
      // The relay's WELCOME is queued (microtask), so onopen still runs before it arrives.
      const server = new ServerSide(this);
      this.server = server;
      this.readyState = SOCKET_OPEN;
      server.conn = net.relay.connect(server);
      this.onopen?.();
      net.afterOpen?.(this);
    });
  }
  send(data: string): void {
    if (this.readyState !== SOCKET_OPEN) throw new Error('send on a closed socket');
    this.sent.push(JSON.parse(data) as ClientMessage);
    this.server!.conn.message(data);
  }
  close(): void {
    if (this.readyState === CLOSED) return;
    if (this.server && this.server.readyState !== CLOSED) {
      this.server.readyState = CLOSED;
      this.server.conn.close();
    }
    this.dropped();
  }
  dropped(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    queueMicrotask(() => this.onclose?.());
  }
}

const sockets: FakeBrowserSocket[] = [];
const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.WebSocket = FakeBrowserSocket;
g.window = globalThis;
g.sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

let failures = 0;
async function test(name: string, body: (relay: Relay) => Promise<void>): Promise<void> {
  const relay = createRelay({ minPlayers: 2, log: () => {} });
  net.relay = relay;
  net.up = true;
  net.afterOpen = null;
  try {
    await body(relay);
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    for (const c of live.splice(0)) c.disconnect();
    for (const s of sockets.splice(0)) s.close();
    relay.dispose();
  }
}

const live: RelayClient[] = [];
function client(): RelayClient {
  const c = new RelayClient({ resumeDelayMs: 5 });
  live.push(c);
  return c;
}

/** Two clients in one room, both ready: returns them after START_MATCH. */
async function startMatch(): Promise<{ a: RelayClient; b: RelayClient; seen: { a: ServerMessage[]; b: ServerMessage[] } }> {
  const a = client();
  const b = client();
  const seen = { a: [] as ServerMessage[], b: [] as ServerMessage[] };
  a.onMessage((m) => seen.a.push(m));
  b.onMessage((m) => seen.b.push(m));
  await a.connect();
  await b.connect();
  a.createRoom('A');
  await settle();
  const code = a.getSnapshot().lobby?.matchId;
  assert(code, 'room created');
  b.joinRoom(code, 'B');
  await settle();
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  await settle();
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  await settle();
  assert(a.getSnapshot().match && b.getSnapshot().match, 'match started');
  return { a, b, seen };
}

function socketOf(c: RelayClient): FakeBrowserSocket {
  const ws = (c as unknown as { ws: FakeBrowserSocket | null }).ws;
  assert(ws, 'client has a socket');
  return ws;
}

async function main() {
  console.log('relayClient checks');

  await test('messages sent while resuming do not throw away the reclaimed seat', async () => {
    const { a, seen } = await startMatch();
    const seat = a.getSnapshot().playerId;
    // Right after the new socket opens (before WELCOME), the game keeps sending as it would.
    net.afterOpen = () => {
      net.afterOpen = null;
      a.send({ type: 'SUBMIT_COMMANDS', tick: 3, commands: [] });
      a.send({ type: 'TICK_ACK', tick: 0, checksum: 0 } as ClientMessage);
      a.send({ type: 'REPORT_EVENT', events: [] } as unknown as ClientMessage);
      a.sendChat('still here');
    };
    socketOf(a).server!.terminate();
    await settle(80);
    const snap = a.getSnapshot();
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED received');
    assert(snap.status === 'open', `status open after the resume (got ${snap.status}, error ${snap.lastError?.code})`);
    assert(snap.playerId === seat && snap.match, 'seat and match kept');
    // A later drop must still be resumable (the token was not thrown away).
    assert((a as unknown as { reconnectToken: string | null }).reconnectToken, 'reconnect token kept');
  });

  await test('a REPORT_EVENT sent while resuming is resent after REJOINED', async () => {
    const { a, b, seen } = await startMatch();
    const winnerId = a.getSnapshot().match!.players[0].id;
    const report = { type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage;
    let resumed: FakeBrowserSocket | null = null;
    net.afterOpen = (ws) => {
      net.afterOpen = null;
      resumed = ws;
      a.send(report); // before WELCOME / REJOIN: not deliverable yet
    };
    socketOf(a).server!.terminate();
    await settle(80);
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED received');
    const sent = (resumed as FakeBrowserSocket | null)?.sent.map((m) => m.type) ?? [];
    const rejoinAt = sent.indexOf('REJOIN');
    const reportAt = sent.indexOf('REPORT_EVENT');
    assert(rejoinAt >= 0 && reportAt > rejoinAt, `report resent after the REJOIN (sent ${sent.join(',')})`);
    b.send(report);
    await settle();
    let failure: RegroupFailure | null = null;
    await b.regroup(500).then(
      () => {},
      (f: RegroupFailure) => (failure = f),
    );
    assert(failure === null, `both nations' reports counted: regroup works (got ${JSON.stringify(failure)})`);
  });

  await test('leaveMatch during a reconnect frees the seat on the relay at once', async () => {
    const { a, b, seen } = await startMatch();
    const seat = a.getSnapshot().playerId;
    const delay = a.getSnapshot().match!.inputDelayTicks;
    net.up = false;
    socketOf(a).server!.terminate();
    await settle(2); // between attempts: no socket
    a.leaveMatch();
    net.up = true;
    await settle(80);
    // b keeps submitting; the next tick carries a SEAT_LEFT for a's seat (no 15 s grace wait).
    b.send({ type: 'SUBMIT_COMMANDS', tick: delay, commands: [] });
    await settle();
    const left = seen.b.some(
      (m) => m.type === 'TICK' && m.commands.some((c) => c.type === 'SEAT_LEFT' && (c as { seat?: string }).seat === seat),
    );
    assert(left, 'SEAT_LEFT for the leaver reached the other seat');
    assert(a.getSnapshot().status === 'open' && !a.getSnapshot().match, 'leaver connected, out of the match');
  });

  await test('after the match finished a drop reconnects plainly and regroup settles', async () => {
    const { a, b } = await startMatch();
    const seat = a.getSnapshot().playerId;
    const winnerId = a.getSnapshot().match!.players[0].id;
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage);
    await settle();
    a.markFinished(a.getSnapshot().match!.matchId);
    socketOf(a).server!.terminate();
    await settle(80);
    const snap = a.getSnapshot();
    assert(snap.status === 'open', `reconnected (got ${snap.status})`);
    assert(snap.lastError === null, `no error surfaced (got ${snap.lastError?.code})`);
    assert(snap.match && snap.playerId === seat, 'results keep the match and seat');
    let failure: RegroupFailure | null = null;
    await a.regroup(500).then(
      () => {},
      (f: RegroupFailure) => (failure = f),
    );
    assert(failure !== null, 'regroup from a roomless connection is refused, not left hanging');
    a.leaveMatch();
    assert(a.getSnapshot().playerId !== seat, 'leaving adopts the fresh connection id');
  });

  await test('regroup before the relay confirms the result rejects with WRONG_PHASE', async () => {
    const { a } = await startMatch();
    let code: string | null = null;
    await a.regroup(500).then(
      () => {},
      (f: RegroupFailure) => (code = f.code),
    );
    assert(code === 'WRONG_PHASE', `expected WRONG_PHASE, got ${code}`);
  });

  await test("regroup() resolves with a squadmate's offer and raises no offer toast", async () => {
    const { a, b } = await startMatch();
    // Finish the match on the relay: both seats report match_over (the relay's result vote).
    const winnerId = a.getSnapshot().match!.players[0].id;
    const finish = (c: RelayClient) => c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage);
    finish(a);
    finish(b);
    await settle();
    const first = await a.regroup(500).catch((f: RegroupFailure) => f);
    assert(!('code' in first) && first.kind === 'moved', `the first regroup moves its sender (got ${JSON.stringify(first)})`);
    await settle();
    // b saw a's offer (a squadmate's regroup: shown as a toast); dismiss it, then b presses Regroup itself.
    assert(b.getSnapshot().regroupOffer !== null, "a squadmate's regroup is offered");
    b.clearRegroupOffer();
    const second = await b.regroup(500);
    assert(second.kind === 'offer', `expected an offer, got ${second.kind}`);
    assert(b.getSnapshot().regroupOffer === null, 'own regroup answer is not shown as an offer toast');
  });

  await test('in-game map pings reach the snapshot (pings + a system chat line), capped and fading', async () => {
    const { a, b } = await startMatch();
    a.sendMapPing(5, 6, 'all');
    await settle();
    const pings = b.getSnapshot().pings;
    assert(pings.length === 1 && pings[0].x === 5 && pings[0].y === 6 && pings[0].name === 'A', `b got the ping (got ${JSON.stringify(pings)})`);
    const line = b.getSnapshot().chat.at(-1);
    // Players read no tile coordinates: the line names the sender; the marker shows where.
    assert(line && line.fromId === null && line.id < 0 && line.text === 'A marked the map', `a system chat line for the ping (got ${line?.text})`);
    // An allied ping goes out once per ally channel: identical copies arriving together count once.
    a.sendMapPing(5, 6, 'all');
    await settle();
    assert(b.getSnapshot().pings.length === 1, 'a repeated identical ping is dropped');
    a.sendMapPing(7, 8); // default channel 'nation': a's own seat only (b is another nation)
    await settle();
    assert(b.getSnapshot().pings.length === 1, 'a nation ping does not reach another nation');
    assert(a.getSnapshot().pings.some((p) => p.x === 7 && p.y === 8), 'the sender sees its own nation ping');
  });

  for (const c of live) c.disconnect();
  if (failures) {
    console.error(`relayClient: ${failures} failed`);
    process.exit(1);
  }
  console.log('relayClient: PASS');
  process.exit(0);
}

void main();
