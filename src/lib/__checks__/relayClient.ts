/**
 * RelayClient against an in-memory relay (polish loop 6): `npm run test:relay`.
 *
 * A fake browser WebSocket connects the real RelayClient to createRelay. Covered:
 * - messages the game sends while resuming (before REJOIN) do not cost the reclaimed seat;
 * - leaveMatch() during a reconnect still frees the seat on the relay at once (SEAT_LEFT);
 * - after the local match finished, a dropped link reconnects plainly (no REJOIN_FAILED), keeps the
 *   results' seat id, and regroup() settles (rejects on WRONG_PHASE, never hangs; after a post-finish
 *   drop it proves the old seat with its token and regroups, polish 13);
 * - regroup() resolves with the squadmate's offer instead of raising a regroup toast.
 * - lockstep traffic sent while a room move is in flight is held, and sent in order when the move is
 *   refused (polish 16: dropping it froze the old match's lockstep for every seat).
 * - a page reload (a brand-new RelayClient in the same tab) reclaims the stored seat with restoreSeat():
 *   the whole tick history comes back, held submissions / old acks are not resent, lockstep resumes;
 *   a refused or expired restore falls back cleanly; a deliberate leave / the finish forget the seat.
 * - polish 36: a mid-match resume is time-based: offline for 20 s (the relay parks the seat), then the
 *   network returns and the seat is REJOINED; going online redials at once; a resume that runs out of
 *   time keeps the seat's secret and reconnectMatch() still reclaims it.
 * - polish 46: a reload restore with a stale savedAt (no pagehide: a discarded or crashed tab) whose
 *   first dial fails still reclaims the seat; regroup() ignores an unrelated ERROR (a chat
 *   RATE_LIMITED) that arrives in its window.
 */
import { type ClientMessage, type ServerMessage } from '@/shared/types';
import { createRelay, DISCONNECT_GRACE_MS, PARKED_HOLD_MS, type Relay, type RelayConnection, type RelayOptions } from '../../../server/relay';
import { SOCKET_OPEN, type RelaySocket } from '../../../server/socket';
import { RelayClient, friendsStillHere, getRelay, loadRejoin, type RegroupFailure } from '../relayClient';
import { isMuted, mutesInRoom, toggleMuted } from '../muted';
import { JOIN_ANSWER_MS, askBeforeJoinLeaves, awaitReopen, createPrivateBriefing, joinAndSeat, quickPlay } from '../quickPlay';
import { ERROR_COPY, TERMINAL_CODES } from '@/app/lobby/errors';
import { readFileSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { dismissAllToasts, toastStore } from '@/app/toasts/toastStore';
import { lobbyActions, lobbySessionStore } from '@/app/lobby/useLobbyActions';

const CLOSED = 3;

/** The network the fake sockets use: the relay under test, and whether it is reachable. */
const net: { relay: Relay | null; up: boolean; hang: boolean; afterOpen: ((ws: FakeBrowserSocket) => void) | null; latencyMs: number } = {
  relay: null,
  up: true,
  hang: false,
  afterOpen: null,
  /** Server -> client delivery delay (0: a microtask). */
  latencyMs: 0,
};

class ServerSide implements RelaySocket {
  readyState = SOCKET_OPEN;
  conn!: RelayConnection;
  constructor(private readonly client: FakeBrowserSocket) {}
  send(data: string): void {
    if (this.client.blackhole) return;
    const deliver = () => {
      if (this.client.readyState === SOCKET_OPEN && !this.client.blackhole) this.client.onmessage?.({ data });
    };
    if (net.latencyMs > 0) setTimeout(deliver, net.latencyMs);
    else queueMicrotask(deliver);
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
  /** A half-open link: nothing gets through either way, and no close event ever reaches either end. */
  blackhole = false;

  constructor(readonly url: string) {
    sockets.push(this);
    queueMicrotask(() => {
      // An unanswered SYN: the socket stays CONNECTING and no event ever fires.
      if (net.hang) return;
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
    if (!this.blackhole) this.server!.conn.message(data);
  }
  close(): void {
    if (this.readyState === CLOSED) return;
    if (this.server && this.server.readyState !== CLOSED && !this.blackhole) {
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
// window 'online' events (polish 36): the resume redials at once when the network comes back.
const windowEvents = new EventTarget();
g.addEventListener = windowEvents.addEventListener.bind(windowEvents);
g.removeEventListener = windowEvents.removeEventListener.bind(windowEvents);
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
async function test(name: string, body: (relay: Relay) => Promise<void>, opts: Partial<RelayOptions> = {}): Promise<void> {
  store.clear();
  const relay = createRelay({ minPlayers: 2, log: () => {}, drawStart: () => 0, ...opts });
  net.relay = relay;
  net.up = true;
  net.hang = false;
  net.afterOpen = null;
  net.latencyMs = 0;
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
function client(
  opts: { pingIntervalMs?: number; deadLinkMs?: number; connectTimeoutMs?: number; uplinkRetryMinMs?: number; uplinkRetryMaxMs?: number; uplinkSlowAfterMs?: number; uplinkSlowMaxMs?: number; resumeBudgetMs?: number; now?: () => number } = {},
): RelayClient {
  const c = new RelayClient({ resumeDelayMs: 5, ...opts });
  live.push(c);
  return c;
}

/** Two clients in one room, both ready: returns them after START_MATCH. */
async function startMatch(
  opts: { pingIntervalMs?: number; deadLinkMs?: number; connectTimeoutMs?: number; resumeBudgetMs?: number; now?: () => number } = {},
): Promise<{ a: RelayClient; b: RelayClient; seen: { a: ServerMessage[]; b: ServerMessage[] } }> {
  const a = client(opts);
  const b = client(opts);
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
  b.send({ type: 'SELECT_COUNTRY', countryId: 'russia' });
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
    // Polish 13: the roomless post-finish connection proves its old seat, so regroup works.
    const result = await a.regroup(500).catch((f: RegroupFailure) => f);
    assert(!('code' in result) && result.kind === 'moved', `regroup after a post-finish drop moves the sender (got ${JSON.stringify(result)})`);
    await settle();
    const snap2 = a.getSnapshot();
    assert(snap2.lobby?.phase === 'waiting' && !snap2.match, 'a is in the new room');
    assert(snap2.playerId !== seat && snap2.lobby.hostId === snap2.playerId, 'moving on adopts the fresh connection id');
    assert(b.getSnapshot().regroupWaiting?.code === snap2.lobby.matchId, "the squadmate is offered a's room");
  });

  await test('after a private battle: the friends still at the report, and who was asked into the new room', async () => {
    const { a, b } = await startMatch();
    const { match, lobby, playerId } = a.getSnapshot();
    const id = match!.matchId;
    const other = b.getSnapshot().playerId!;
    const name = lobby!.players.find((p) => p.id === other)!.name;
    const here = (settings: Partial<NonNullable<typeof lobby>['settings']>) =>
      friendsStillHere({ ...a.getSnapshot().lobby!, settings: { ...lobby!.settings, listed: false, quickPlay: false, ...settings } }, id, playerId).join();
    assert(here({}) === name, `a friend still there is named (got "${here({})}")`);
    assert(here({ listed: true }) === '' && here({ quickPlay: true }) === '', 'after a battle open to strangers nobody is');
    assert(friendsStillHere(lobby, 'OTHER', playerId).length === 0, 'nor in another room than that of the battle');
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: match!.players[0].id }] } as unknown as ClientMessage);
    await settle();
    await a.regroup(500);
    await settle();
    const room = a.getSnapshot().lobby!.matchId;
    assert(a.squadAsked(room)?.names.join() === name && a.squadAsked(id) === null, 'the new room knows who was asked');
    const left = friendsStillHere({ ...b.getSnapshot().lobby!, settings: { ...lobby!.settings, listed: false, quickPlay: false } }, id, other);
    assert(left.length === 0, `whoever went ahead is no longer at the report (got "${left.join()}")`);
  });

  await test('polish 26: a post-finish drop still gets the squad offer after the last squadmate regrouped', async () => {
    const { a, b } = await startMatch();
    const winnerId = a.getSnapshot().match!.players[0].id;
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage);
    await settle();
    a.markFinished(a.getSnapshot().match!.matchId);
    socketOf(a).server!.terminate();
    await settle(80);
    assert(a.getSnapshot().status === 'open', 'reconnected plainly');
    assert(socketOf(a).sent.some((m) => m.type === 'REGROUP' && (m as { watch?: boolean }).watch === true), 'the plain reconnect proves its seat (REGROUP watch)');
    assert(a.getSnapshot().lastError === null && a.getSnapshot().regroupWaiting === null, 'the watch raises no error and no offer yet');
    // b is the last connected seat: its regroup destroys the finished room.
    const moved = await b.regroup(500).catch((f: RegroupFailure) => f);
    assert(!('code' in moved) && moved.kind === 'moved', `b moves (got ${JSON.stringify(moved)})`);
    await settle();
    const code = b.getSnapshot().lobby?.matchId;
    assert(code !== undefined && a.getSnapshot().regroupWaiting?.code === code, `a is offered b's room (got ${JSON.stringify(a.getSnapshot().regroupWaiting)})`);
    const result = await a.regroup(500).catch((f: RegroupFailure) => f);
    assert('kind' in result && result.kind === 'offer' && result.code === code, `a's own Regroup lands on b's room (got ${JSON.stringify(result)})`);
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

  await test("regroup() resolves with a squadmate's offer and raises no second one", async () => {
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
    const offered = b.getSnapshot().regroupWaiting;
    assert(offered !== null, "a squadmate's regroup is offered");
    const second = await b.regroup(500);
    assert(second.kind === 'offer', `expected an offer, got ${second.kind}`);
    assert(b.getSnapshot().regroupWaiting === offered, 'the answer to an own regroup is no second offer');
  });

  await test('lockstep traffic sent while a regroup is in flight earns no WRONG_PHASE toast (playtest 3)', async () => {
    const { a, b } = await startMatch();
    const winnerId = a.getSnapshot().match!.players[0].id;
    const finish = (c: RelayClient) => c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage);
    finish(a);
    finish(b);
    await settle();
    const moved = a.regroup(500).catch((f: RegroupFailure) => f);
    // regroup() sends REGROUP after its connection check (a microtask later): wait until it is out.
    for (let i = 0; i < 10 && !socketOf(a).sent.some((m) => m.type === 'REGROUP'); i++) await Promise.resolve();
    assert(socketOf(a).sent.some((m) => m.type === 'REGROUP'), 'REGROUP sent');
    // The old play page still steps a frame before LOBBY_STATE arrives: these must not reach the new room.
    a.send({ type: 'SUBMIT_COMMANDS', tick: 50, commands: [] });
    a.send({ type: 'TICK_ACK', tick: 50, checksum: 0, parts: [] } as unknown as ClientMessage);
    const result = await moved;
    assert(!('code' in result) && result.kind === 'moved', `regroup moves the sender (got ${JSON.stringify(result)})`);
    await settle();
    const snap = a.getSnapshot();
    assert(snap.lobby?.phase === 'waiting' && !snap.match, 'a is in the new room');
    assert(snap.lastError === null, `no error in the new room (got ${snap.lastError?.code} ${snap.lastError?.message})`);
  });

  await test('a refused regroup keeps lockstep traffic flowing', async () => {
    const { a } = await startMatch();
    await a.regroup(500).catch(() => {});
    const sock = socketOf(a);
    const before = sock.sent.length;
    a.send({ type: 'SUBMIT_COMMANDS', tick: 3, commands: [] });
    assert(sock.sent.length === before + 1 && sock.sent.at(-1)?.type === 'SUBMIT_COMMANDS', 'submission sent after the refusal');
  });

  await test('lockstep traffic sent while a refused regroup is in flight still reaches the relay (polish 16)', async () => {
    const { a } = await startMatch();
    const refused = a.regroup(500).catch((f: RegroupFailure) => f);
    for (let i = 0; i < 10 && !socketOf(a).sent.some((m) => m.type === 'REGROUP'); i++) await Promise.resolve();
    const sock = socketOf(a);
    assert(sock.sent.some((m) => m.type === 'REGROUP'), 'REGROUP sent');
    // The LockstepLoop keeps stepping during the round trip: these must not be lost.
    a.send({ type: 'SUBMIT_COMMANDS', tick: 4, commands: [] });
    a.send({ type: 'TICK_ACK', tick: 1, checksum: 0, parts: [] } as unknown as ClientMessage);
    a.send({ type: 'SUBMIT_COMMANDS', tick: 5, commands: [] });
    const result = await refused;
    assert('code' in result && result.code === 'WRONG_PHASE', `regroup refused with WRONG_PHASE (got ${JSON.stringify(result)})`);
    const after = sock.sent.slice(sock.sent.findIndex((m) => m.type === 'REGROUP') + 1);
    const lockstep = after.filter((m) => m.type === 'SUBMIT_COMMANDS' || m.type === 'TICK_ACK').map((m) => `${m.type}:${(m as { tick: number }).tick}`);
    assert(
      lockstep.join(',') === 'SUBMIT_COMMANDS:4,TICK_ACK:1,SUBMIT_COMMANDS:5',
      `the held submissions went out in order after the refusal (got ${lockstep.join(',')})`,
    );
  });

  await test('polish 49: an unrelated ERROR during QUICK_PLAY keeps lockstep traffic held until LOBBY_STATE', async () => {
    const { a } = await startMatch();
    const sock = socketOf(a);
    a.quickPlay('A');
    assert(sock.sent.some((m) => m.type === 'QUICK_PLAY'), 'QUICK_PLAY sent');
    a.send({ type: 'SUBMIT_COMMANDS', tick: 7, commands: [] });
    // An earlier frame's answer (a chat RATE_LIMITED, no `re`) lands before the move's LOBBY_STATE.
    sock.onmessage?.({ data: JSON.stringify({ type: 'ERROR', code: 'RATE_LIMITED', message: 'Slow down: too many chat messages' }) });
    const leaked = () => sock.sent.some((m) => m.type === 'SUBMIT_COMMANDS' && (m as { tick: number }).tick === 7);
    assert(!leaked(), 'the held submission was released by an unrelated error');
    await settle();
    const snap = a.getSnapshot();
    assert(snap.lobby?.phase === 'waiting' && !snap.match, 'a moved to a waiting room');
    assert(!leaked(), 'the old match submission reached the new room');
    assert(snap.lastError?.code !== 'WRONG_PHASE', `WRONG_PHASE in the new room (${snap.lastError?.message})`);
  });

  await test('polish 49: a refused JOIN_ROOM (tagged re) releases the held lockstep traffic', async () => {
    const { a } = await startMatch();
    const sock = socketOf(a);
    a.joinRoom('ZZZZZ', 'A');
    a.send({ type: 'SUBMIT_COMMANDS', tick: 8, commands: [] });
    await settle();
    assert(a.getSnapshot().match, 'a is still in the match');
    assert(sock.sent.some((m) => m.type === 'SUBMIT_COMMANDS' && (m as { tick: number }).tick === 8), 'the held submission went out after ROOM_NOT_FOUND');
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
    // More marks of one person: one line that counts, and only his newest two on the map.
    a.sendMapPing(8, 8, 'all');
    a.sendMapPing(9, 9, 'all');
    await settle();
    const marks = b.getSnapshot().chat.filter((l) => l.pingAt);
    assert(marks.length === 1 && marks[0].text === 'A marked the map (3 times)' && marks[0].pingAt!.x === 9, `one line for all marks of one person (got ${JSON.stringify(marks.map((l) => l.text))})`);
    assert(b.getSnapshot().pings.length === 2 && b.getSnapshot().pings.every((p) => p.x >= 8), 'two marks of one person at most');
  });

  await test('a muted person is not heard: no chat line, no mark on the map, no count for a sound; what he said is gone at once', async () => {
    const { a, b } = await startMatch();
    a.sendChat('one', 'all');
    a.sendMapPing(1, 1, 'all');
    await settle();
    const before = b.getSnapshot().chat.length;
    assert(b.getSnapshot().chat.some((l) => l.text === 'one') && b.getSnapshot().pings.length === 1, 'heard while he is not muted');
    toggleMuted('A');
    try {
      assert(!b.getSnapshot().chat.some((l) => l.name === 'A') && b.getSnapshot().pings.length === 0, `muted, his lines and marks go (${before} before, ${b.getSnapshot().chat.length} after)`);
      const quiet = b.getSnapshot().chat.at(-1)?.id;
      a.sendChat('two', 'all');
      a.sendMapPing(2, 2, 'all');
      a.sendMapPing(3, 3, 'all');
      await settle();
      assert(b.getSnapshot().chat.at(-1)?.id === quiet && b.getSnapshot().pings.length === 0, 'nothing new of him arrives');
      assert(a.getSnapshot().chat.some((l) => l.text === 'two') && a.getSnapshot().pings.length === 2, 'he himself notices nothing');
    } finally {
      toggleMuted('A');
    }
    a.sendChat('three', 'all');
    await settle();
    assert(b.getSnapshot().chat.at(-1)?.text === 'three', 'and he is heard again afterwards');
    // Muted by his seat: another with his call sign is heard, and he himself is not, whatever he calls himself.
    const his = a.getSnapshot().playerId!;
    toggleMuted('A', his);
    try {
      assert(isMuted('A', his) && isMuted('Z', his) && !isMuted('A', 'another seat'), 'he is muted, not the name');
      // Somebody else takes his seat, and he comes back on another one (a running World Crisis).
      const { matchId, players } = b.getSnapshot().lobby!;
      const { person } = players.find((p) => p.id === his)!;
      mutesInRoom(matchId, [{ id: his, person: 'somebody else' }, { id: 'another seat', person }]);
      assert(!isMuted('D', his) && isMuted('Z', 'another seat') && isMuted('Z', person), 'the mute goes with the person');
      mutesInRoom(matchId, players);
      mutesInRoom('another room');
      assert(isMuted('A', 'a new seat') && !isMuted('Z', 'a new seat'), 'in the next room the name still helps');
    } finally {
      toggleMuted('A', his);
    }
  });

  /**
   * The old page goes away (a reload): its socket closes without LEAVE_ROOM and its memory is gone;
   * only this tab's sessionStorage survives. Returns the seat it held.
   */
  const reload = (c: RelayClient) => {
    c.persistSeat(); // pagehide
    const kept = new Map(store);
    c.disconnect(); // the socket closes (no LEAVE_ROOM); in-memory state is gone
    store.clear();
    for (const [k, v] of kept) store.set(k, v);
  };
  /** Both seats submit empty commands for ticks from..to. */
  const play = async (cs: RelayClient[], from: number, to: number) => {
    for (let t = from; t <= to; t++) for (const c of cs) c.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    await settle();
  };

  await test('a page reload reclaims the stored seat: full history, no resent past, lockstep resumes', async () => {
    const { a, b, seen } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    const seat = a.getSnapshot().playerId!;
    const d = a.getSnapshot().match!.inputDelayTicks;
    // One sessionStorage stands in for both tabs here: b's START_MATCH came last, so store a's seat again.
    assert(loadRejoin(matchId)?.seat === b.getSnapshot().playerId, 'START_MATCH stored the seat for a reload');
    a.persistSeat();
    assert(loadRejoin(matchId)?.seat === seat, 'persistSeat stores this seat');
    await play([a, b], d, 399); // well past the old 256-tick window
    a.send({ type: 'SUBMIT_COMMANDS', tick: 400, commands: [] }); // the old page was 3 ticks ahead
    a.send({ type: 'SUBMIT_COMMANDS', tick: 401, commands: [] });
    a.send({ type: 'SUBMIT_COMMANDS', tick: 402, commands: [] });
    await settle();
    reload(a);
    await settle();
    assert(seen.b.some((m) => m.type === 'CHAT_MESSAGE' && m.text === 'A lost connection'), 'the seat is held (lost connection), not left');

    const a2 = client();
    const seen2: ServerMessage[] = [];
    a2.onMessage((m) => seen2.push(m));
    assert(a2.restoreSeat('OTHER') === false, 'no stored seat for another match');
    assert(a2.restoreSeat(matchId) === true, 'restore started');
    assert(a2.getSnapshot().restoring === matchId && a2.getSnapshot().status === 'connecting', 'restoring state for the UI');
    assert(a2.restoreSeat(matchId) === true, 'idempotent (Strict Mode effects)');
    await settle(80);
    const snap = a2.getSnapshot();
    assert(snap.status === 'open' && snap.restoring === null, `restored (status ${snap.status}, error ${snap.lastError?.code})`);
    assert(snap.playerId === seat && snap.match?.matchId === matchId, 'same seat, match config back');
    const ticks = a2.drainTicks().map((m) => m.tick);
    assert(ticks.length === 400 && ticks[0] === 0 && ticks.at(-1) === 399, `ticks 0..399 resent (got ${ticks.length}: ${ticks[0]}..${ticks.at(-1)})`);
    assert(a2.replayThrough === 399, `replayThrough 399 (got ${a2.replayThrough})`);
    const rejoined = seen2.find((m) => m.type === 'REJOINED');
    assert(rejoined && rejoined.type === 'REJOINED' && rejoined.heldThrough === 402, 'the relay holds the old page submissions through 402');
    const ws = socketOf(a2);
    const before = ws.sent.length;
    // Replaying ticks 0..399 submits 3..402 and acks the old boundaries: none of it goes out.
    for (let t = 0; t <= 399; t++) {
      a2.send({ type: 'SUBMIT_COMMANDS', tick: t + d, commands: [] });
      if (t % 100 === 0) a2.send({ type: 'TICK_ACK', tick: t, checksum: 1, parts: [] } as ClientMessage);
    }
    assert(ws.sent.length === before, `nothing from the replayed past was sent (sent ${ws.sent.slice(before).map((m) => m.type).join(',')})`);
    await play([a2, b], 400, 410); // a2 submits 400..402 (skipped: held), b fills them; then both play on
    const after = a2.drainTicks().map((m) => m.tick);
    assert(after[0] === 400 && after.at(-1) === 410, `live ticks 400..410 after the replay (got ${after.join(',')})`);
    assert(a2.getSnapshot().lastError === null, `no error (got ${a2.getSnapshot().lastError?.message})`);
    assert(loadRejoin(matchId)?.token === (a2 as unknown as { reconnectToken: string }).reconnectToken, 'the rotated token is stored');
    assert(seen.b.some((m) => m.type === 'CHAT_MESSAGE' && m.text === 'A reconnected'), 'b sees the reconnect');
    // Playtest 10: the line names the seat it is about, and that seat's own chat leaves it out.
    assert(seen2.some((m) => m.type === 'CHAT_MESSAGE' && m.text === 'A reconnected' && m.aboutId === seat), 'the reconnect line names its seat (aboutId)');
    assert(!a2.getSnapshot().chat.some((l) => / (reconnected|is back and catching up|joined)$/.test(l.text)), `a2 does not read its own reconnect (chat: ${a2.getSnapshot().chat.map((l) => l.text).join(' | ')})`);
    assert(b.getSnapshot().chat.some((l) => l.text === 'A reconnected'), 'b keeps the line in its chat');
    // Playtest 12: a line naming this seat (STOP_WAITING's) reads in the second person here only.
    const line = { type: 'CHAT_MESSAGE', id: 9_999, fromId: null, name: '', text: 'A chose to continue without B', serverTime: Date.now(), youIds: [b.getSnapshot().playerId], youText: 'A chose to continue without you' };
    for (const x of [a2, b]) (x as unknown as { handle(m: unknown): void }).handle(line);
    assert(b.getSnapshot().chat.some((l) => l.text === 'A chose to continue without you') && !b.getSnapshot().chat.some((l) => l.text === 'A chose to continue without B'), 'the released seat reads "without you"');
    assert(a2.getSnapshot().chat.some((l) => l.text === 'A chose to continue without B'), 'other seats read the name');
  }, { tickPacing: false, inboundLimit: null });

  // Polish loop 56: the dead-link check ran only with a match or a lobby set, so a restore whose new
  // socket went half-open right after it opened sat on 'Restoring' with no redial until the seat was lost.
  await test('a reload restore whose socket goes half-open after it opens redials and is restored', async () => {
    const { a } = await startMatch({ pingIntervalMs: 15, deadLinkMs: 60 });
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    net.afterOpen = (ws) => {
      ws.blackhole = true; // the phone's link dies right after the dial
    };
    const a2 = client({ pingIntervalMs: 15, deadLinkMs: 60 });
    const seen2: ServerMessage[] = [];
    a2.onMessage((m) => seen2.push(m));
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(50);
    net.afterOpen = null; // the network is fine again
    const first = sockets.length;
    await settle(600);
    const fresh = sockets.slice(first);
    assert(fresh.some((ws) => ws.sent.some((m) => m.type === 'REJOIN')), `a second socket sent REJOIN (${fresh.length} new sockets)`);
    assert(seen2.some((m) => m.type === 'REJOINED'), 'REJOINED arrived on the redial');
    const snap = a2.getSnapshot();
    assert(snap.status === 'open' && snap.restoring === null && snap.match?.matchId === matchId, `restored (status ${snap.status}, restoring ${snap.restoring})`);
  });

  let now = 1_000_000;
  await test('a restore after the grace fails cleanly (REJOIN_FAILED, stored seat forgotten)', async (relay) => {
    const { a } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    now += DISCONNECT_GRACE_MS + 1;
    relay.heartbeat(); // parked while b plays on (playtest 6) ...
    now += PARKED_HOLD_MS + 1;
    relay.sweep(); // ... and released after the hold (sweep: no pong round that would drop b too)
    const a2 = client();
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(80);
    const snap = a2.getSnapshot();
    assert(snap.lastError?.code === 'REJOIN_FAILED' && snap.restoring === null && !snap.match, `refused (got ${snap.lastError?.code})`);
    assert(loadRejoin() === null, 'the stored seat is forgotten');
    assert(a2.restoreSeat(matchId) === false, 'nothing left to restore');
  }, { now: () => now, stallMs: 0 }); // b's idle test client is not stall-dropped during the hold

  await test('World Crisis: a join leads into the running match, and so does coming back after the seat was given up', async (relay) => {
    const a = client();
    const b = client();
    await a.connect();
    await b.connect();
    a.createRoom('A', { theatre: 'proving', listed: true });
    await settle();
    a.send({ type: 'SET_READY', ready: true });
    await settle();
    const match = a.getSnapshot().match;
    assert(match?.theatre === 'proving', 'one person starts a crisis');
    b.quickPlay('B', { theatre: 'proving' });
    await settle();
    const first = b.getSnapshot();
    const seatOf = (id: string | null) => match.seats!.find((s) => s.id === id);
    assert(first.match?.matchId === match.matchId && seatOf(first.playerId)?.vacant && seatOf(first.playerId)?.nationId === 'n-iran', 'the newcomer has a seat of the other side');
    assert(b.replayThrough >= 0 && b.drainTicks()[0]?.tick === 0, 'and gets the match from its first tick');
    for (const byReload of [false, true]) {
      net.up = false;
      if (byReload) reload(b);
      else socketOf(b).server!.terminate();
      await settle();
      now += 4_000;
      relay.sweep();
      now += PARKED_HOLD_MS + 1;
      relay.sweep();
      net.up = true;
      const back = byReload ? client() : b;
      if (byReload) assert(back.restoreSeat(match.matchId), 'restore attempted');
      await settle(120);
      const snap = back.getSnapshot();
      assert(snap.match?.matchId === match.matchId && snap.lastError === null && snap.restoring === null && snap.status === 'open', `back in the match (${byReload ? 'reload' : 'drop'}: ${snap.status}, ${snap.lastError?.message})`);
      assert(seatOf(snap.playerId)?.nationId === 'n-iran' && snap.lobby?.players.some((p) => p.id === snap.playerId && p.name === 'B'), 'on his side and under his name');
    }
  }, { testTheatres: true, now: () => now, stallMs: 0 });

  await test('World Crisis: who is voted out learns it, and later answers of the relay do not hide it', async () => {
    const a = client();
    const b = client();
    await a.connect();
    await b.connect();
    a.createRoom('A', { theatre: 'proving', listed: true });
    await settle();
    a.send({ type: 'SET_READY', ready: true });
    await settle();
    const side = a.getSnapshot().lobby!.players[0].countryId!;
    b.joinRoom(a.getSnapshot().lobby!.matchId, 'B', { countryId: side });
    await settle();
    assert(b.getSnapshot().match, 'b plays');
    a.send({ type: 'KICK', seat: b.getSnapshot().playerId! });
    b.sendChat('hello', 'nation');
    await settle();
    b.sendChat('hello', 'nation');
    await settle();
    const snap = b.getSnapshot();
    assert(snap.lastError?.code === 'KICKED' && snap.status === 'closed' && loadRejoin() === null, `he knows why (got ${snap.lastError?.code}, ${snap.status})`);
    assert(a.getSnapshot().match && a.getSnapshot().status === 'open', 'the other plays on');
  }, { testTheatres: true, stallMs: 0 });

  await test('playtest 9: a reload during a network blip keeps redialling past 6 attempts and then reclaims the seat', async () => {
    const { a } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    net.up = false;
    const before = sockets.length;
    const a2 = client();
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(250);
    const tried = sockets.length - before;
    assert(tried > 6, `kept redialling while offline (${tried} sockets; the old restore gave up after 6)`);
    let snap = a2.getSnapshot();
    assert(snap.restoring === matchId && snap.status === 'connecting', `still restoring (restoring ${snap.restoring}, status ${snap.status})`);
    assert(loadRejoin(matchId) !== null, 'the stored seat is kept while the relay may hold it');
    net.up = true;
    await settle(120);
    snap = a2.getSnapshot();
    assert(snap.status === 'open' && snap.restoring === null && snap.match?.matchId === matchId, `restored (status ${snap.status}, error ${snap.lastError?.code})`);
  });

  await test('playtest 9: a reload restore that never reaches the relay gives up once the hold is over', async () => {
    const { a } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    net.up = false;
    const a2 = client({ resumeBudgetMs: 80 });
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(300);
    const snap = a2.getSnapshot();
    assert(snap.restoring === null && snap.status === 'closed', `gave up (restoring ${snap.restoring}, status ${snap.status})`);
    assert(loadRejoin(matchId) === null, 'the stored seat is forgotten after the hold');
  });

  await test('polish 30: a parked seat\'s resume does not re-submit the replayed past', async (relay) => {
    const { a, b, seen } = await startMatch();
    const d = a.getSnapshot().match!.inputDelayTicks;
    await play([a, b], d, d + 5);
    a.drainTicks();
    (a as unknown as { resumeDelayMs: number }).resumeDelayMs = 200; // reconnect only after the hold
    socketOf(a).server!.terminate();
    now += DISCONNECT_GRACE_MS + 1;
    relay.sweep(); // a is parked: b plays on alone
    for (let t = d + 6; t <= d + 150; t++) b.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    await settle(300);
    const rejoined = seen.a.find((m) => m.type === 'REJOINED');
    assert(rejoined && rejoined.type === 'REJOINED', 'REJOINED received');
    const replayed = a.drainTicks().map((m) => m.tick);
    assert(replayed.length > 100, `the room's progress is replayed (got ${replayed.length} ticks)`);
    const ws = socketOf(a);
    const before = ws.sent.length;
    // The LockstepLoop steps each replayed tick and submits tick + delay.
    for (const t of replayed) a.send({ type: 'SUBMIT_COMMANDS', tick: t + d, commands: [] });
    await settle();
    const stale = ws.sent.slice(before).filter((m) => m.type === 'SUBMIT_COMMANDS' && m.tick < rejoined.nextTick);
    assert(stale.length === 0, `no submission below nextTick ${rejoined.nextTick} was sent (sent ${stale.length})`);
    const errors = seen.a.filter((m) => m.type === 'ERROR');
    assert(errors.length === 0, `no relay error (got ${errors.length}: ${errors[0] && 'message' in errors[0] ? errors[0].message : ''})`);
  }, { now: () => now, stallMs: 0, tickPacing: false, inboundLimit: null });

  await test('playtest 5: a seat released while away whose battle then ended stays online for the squad regroup', async (relay) => {
    const { a, b } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    now += DISCONNECT_GRACE_MS + 1;
    relay.heartbeat();
    b.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: b.getSnapshot().match!.players[1].id }] } as ClientMessage);
    await settle();
    const a2 = client();
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(80);
    let snap = a2.getSnapshot();
    assert(snap.lastError?.code === 'REJOIN_FAILED' && snap.lastError.matchEnded === true, `told the battle ended (got ${JSON.stringify(snap.lastError)})`);
    assert(snap.endedAway === matchId && snap.status === 'open' && snap.playerId, `stays online (status ${snap.status}, endedAway ${snap.endedAway})`);
    const offered = await b.regroup().catch((f: RegroupFailure) => { throw new Error(`b regroup: ${f.code} ${f.message}`); });
    assert(offered.kind === 'moved', 'b opens the regroup room');
    const code = b.getSnapshot().lobby!.matchId;
    await settle();
    snap = a2.getSnapshot();
    assert(snap.regroupWaiting?.code === code, `the released seat gets b's regroup offer (got ${JSON.stringify(snap.regroupWaiting)})`);
    const r = await a2.regroup().catch((f: RegroupFailure) => { throw new Error(`a2 regroup: ${f.code} ${f.message}`); });
    assert(r.kind === 'offer' && r.code === code, `Regroup answers with the squad's room (got ${JSON.stringify(r)})`);
    // No parking (polish loop 33: a parked seat still votes, so b alone could not end the battle).
  }, { now: () => now, parkedHoldMs: 0 });

  await test('playtest 12: reloading a finished battle shows its result (not "Could not reconnect")', async () => {
    const started = await startMatch();
    let a = started.a;
    const b = started.b;
    const matchId = a.getSnapshot().match!.matchId;
    const winner = a.getSnapshot().match!.players[0].id;
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: winner }] } as unknown as ClientMessage);
    await settle();
    a.markFinished(matchId);
    assert(loadRejoin(matchId)?.finished === true, 'the finished seat is kept for a reload');
    for (let round = 1; round <= 2; round++) {
      reload(a);
      await settle();
      const a2 = client();
      assert(a2.restoreSeat(matchId), `reload ${round}: restore attempted`);
      await settle(80);
      const snap = a2.getSnapshot();
      assert(snap.lastError?.code === 'REJOIN_FAILED' && snap.lastError.matchEnded === true, `reload ${round}: told the battle ended (got ${JSON.stringify(snap.lastError)})`);
      assert(snap.lastError.outcome === 'win', `reload ${round}: with this seat's result (got ${snap.lastError.outcome})`);
      assert(snap.endedAway === matchId && snap.endedSeen, `reload ${round}: ended (seen here), so the page offers the result and Regroup`);
      assert(loadRejoin(matchId)?.finished === true, `reload ${round}: still stored for the next reload`);
      a = a2;
    }
  });

  await test('polish loop 32: restoreSeat on an already-open idle socket keeps its id when the battle ended away', async (relay) => {
    const { a, b } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    reload(a);
    await settle();
    now += DISCONNECT_GRACE_MS + 1;
    relay.heartbeat();
    b.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: b.getSnapshot().match!.players[1].id }] } as ClientMessage);
    await settle();
    const a2 = client();
    await a2.connect(); // another component connected first (UplinkPill)
    const ownId = a2.getSnapshot().playerId;
    const sock = socketOf(a2);
    assert(ownId, 'setup: connected with an id');
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(80);
    let snap = a2.getSnapshot();
    assert(snap.lastError?.code === 'REJOIN_FAILED' && snap.lastError.matchEnded === true, `told the battle ended (got ${JSON.stringify(snap.lastError)})`);
    assert(snap.endedAway === matchId && snap.status === 'open' && snap.playerId === ownId, `keeps the open connection's id (got ${snap.playerId}, want ${ownId})`);
    const offered = await b.regroup().catch((f: RegroupFailure) => { throw new Error(`b regroup: ${f.code} ${f.message}`); });
    assert(offered.kind === 'moved', 'b opens the regroup room');
    const code = b.getSnapshot().lobby!.matchId;
    await settle();
    const r = await a2.regroup().catch((f: RegroupFailure) => { throw new Error(`a2 regroup: ${f.code} ${f.message}`); });
    assert(r.kind === 'offer' && r.code === code, `Regroup answers with the squad's room (got ${JSON.stringify(r)})`);
    assert(socketOf(a2) === sock, 'Regroup did not open a second socket');
    snap = a2.getSnapshot();
    assert(snap.playerId === ownId, 'id unchanged after Regroup');
    // No parking (polish loop 33: a parked seat still votes, so b alone could not end the battle).
  }, { now: () => now, parkedHoldMs: 0 });

  await test('polish loop 48: a duplicated tab refused with SEAT_IN_USE keeps one socket with its own id', async () => {
    const { a } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    const openSockets = () => sockets.filter((x) => x.readyState === FakeBrowserSocket.OPEN).length;
    const dup = client(); // same tab storage: the stored seat is a's, and a keeps playing it
    assert(dup.restoreSeat(matchId), 'restore attempted');
    await settle(200);
    let snap = dup.getSnapshot();
    assert(snap.lastError?.code === 'SEAT_IN_USE' && snap.restoring === null, `gave up with SEAT_IN_USE (got ${snap.lastError?.code}, restoring ${snap.restoring})`);
    assert(snap.status === 'open' && snap.playerId, `the idle socket has its own id (status ${snap.status}, playerId ${snap.playerId})`);
    assert(snap.playerId !== a.getSnapshot().playerId, 'not the seat in use');
    const before = openSockets();
    const sock = socketOf(dup);
    await dup.connect(); // what LobbyClient does on mount
    await settle();
    assert(openSockets() === before && socketOf(dup) === sock, `connect() opened no second socket (open ${before} -> ${openSockets()})`);
    snap = dup.getSnapshot();
    assert(snap.status === 'open' && snap.playerId, 'still open with an id');
    assert(a.getSnapshot().status === 'open' && a.getSnapshot().match, 'the playing tab is untouched');
  });

  await test('polish loop 48: connect() between onopen and WELCOME waits instead of opening a second socket', async () => {
    const c = client();
    const openSockets = () => sockets.filter((x) => x.readyState === FakeBrowserSocket.OPEN).length;
    const before = openSockets();
    let second: Promise<void> | null = null;
    net.afterOpen = () => {
      net.afterOpen = null;
      second = c.connect(); // status 'open', WELCOME not yet delivered
    };
    await c.connect();
    await settle();
    assert(second, 'setup: connect() ran after onopen');
    await second;
    assert(openSockets() === before + 1, `one socket (open ${before} -> ${openSockets()})`);
    assert(c.getSnapshot().playerId, 'has its id');
  });

  await test('a deliberate leave and the end of the match forget the stored seat', async () => {
    const { a, b } = await startMatch();
    const ma = a.getSnapshot().match!.matchId;
    assert(loadRejoin(ma), 'stored at start');
    b.markFinished(ma); // same tab store in this test: b's finish marks it finished (kept for the result)
    assert(loadRejoin(ma)?.finished === true, 'markFinished keeps the seat, marked finished');
    a.persistSeat();
    assert(loadRejoin(ma), 'persistSeat stores it again');
    a.leaveMatch();
    assert(loadRejoin() === null, 'leaveMatch clears it');
    a.persistSeat();
    assert(loadRejoin() === null, 'no match: nothing to persist');
  });

  await test('a silently dead link (no PONGs, no onclose) is dropped and the seat REJOINed in time', async (relay) => {
    const { a, seen } = await startMatch({ pingIntervalMs: 15, deadLinkMs: 60 });
    const seat = a.getSnapshot().playerId;
    const old = socketOf(a);
    old.blackhole = true; // half-open: the browser never fires onclose
    relay.heartbeat(); // the relay's round: the old socket never answers it
    await settle(250);
    const now = socketOf(a);
    assert(now !== old, 'a new socket was opened');
    assert(now.sent.some((m) => m.type === 'REJOIN'), 'the new socket sent REJOIN');
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED received');
    const snap = a.getSnapshot();
    assert(snap.status === 'open' && snap.playerId === seat && snap.match, `seat and match kept (status ${snap.status}, error ${snap.lastError?.code})`);
  });

  await test('a silently dead link in the lobby is dropped: status becomes closed (polish 17)', async () => {
    const a = client({ pingIntervalMs: 15, deadLinkMs: 60 });
    await a.connect();
    a.createRoom('A');
    await settle();
    assert(a.getSnapshot().lobby && !a.getSnapshot().match, 'in a waiting lobby');
    socketOf(a).blackhole = true; // half-open: no PONGs, no onclose
    await settle(250);
    assert(a.getSnapshot().status === 'closed', `the lobby client reports the dead link (status ${a.getSnapshot().status})`);
  });

  await test('SEAT_IN_USE is not fatal: the REJOIN is retried until the old socket fails the heartbeat', async (relay) => {
    const { a, seen } = await startMatch({ pingIntervalMs: 15, deadLinkMs: 60 });
    const old = socketOf(a);
    // The relay still thinks the old socket is alive (no heartbeat round yet). After the first
    // refusal a heartbeat round runs: the old socket misses it.
    let refusedWhileResuming = false;
    a.onMessage((m) => {
      if (m.type !== 'ERROR' || m.code !== 'SEAT_IN_USE' || refusedWhileResuming) return;
      refusedWhileResuming = a.getSnapshot().match !== null && a.getSnapshot().lastError?.code !== 'SEAT_IN_USE';
      relay.heartbeat();
    });
    old.blackhole = true;
    await settle(200);
    assert(refusedWhileResuming, 'the first REJOIN was refused with SEAT_IN_USE, the match kept');
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'the retry took the seat over');
    assert(a.getSnapshot().status === 'open' && a.getSnapshot().lastError === null, `open, no error (got ${a.getSnapshot().lastError?.code})`);
  });

  await test('polish loop 52: a room REJOIN refused with SEAT_IN_USE is retried, not turned into a second seat', async (relay) => {
    const a = client();
    const b = client();
    await a.connect();
    await b.connect();
    a.createRoom('A');
    await settle();
    const code = a.getSnapshot().lobby!.matchId;
    b.joinRoom(code, 'B');
    await settle();
    const seat = a.getSnapshot().playerId!;
    const token = a.seatToken()!;
    assert(seat && token && a.getSnapshot().lobby?.phase === 'waiting', 'setup: a holds a waiting room seat with a token');
    socketOf(a).blackhole = true; // the phone left Wi-Fi: half-open, the relay still counts it alive
    const a2 = client();
    const errors: string[] = [];
    let refused = 0;
    a2.onMessage((m) => {
      if (m.type === 'ERROR') errors.push(m.code);
    });
    await a2.connect();
    const sock = socketOf(a2);
    // The relay's next heartbeat round runs once the first REJOIN has been refused.
    const realSend = sock.onmessage!;
    sock.onmessage = (ev) => {
      const m = JSON.parse(ev.data) as ServerMessage;
      if (m.type === 'ERROR' && m.code === 'SEAT_IN_USE' && refused++ === 0) queueMicrotask(() => relay.heartbeat());
      realSend(ev);
    };
    a2.rejoinLobby(code, seat, token);
    await settle(200);
    assert(refused >= 1, 'setup: the first REJOIN was refused with SEAT_IN_USE');
    assert(!sock.sent.some((m) => m.type === 'JOIN_ROOM'), `no JOIN_ROOM went out (sent ${sock.sent.map((m) => m.type).join(',')})`);
    const snap = a2.getSnapshot();
    assert(snap.playerId === seat && snap.lobby?.matchId === code, `the retry took the old seat back (id ${snap.playerId}, want ${seat})`);
    assert(snap.lobby.players.length === 2, `no ghost seat beside it (${snap.lobby.players.length} seats)`);
    assert(!errors.includes('SEAT_IN_USE') && snap.lastError === null, `the refusal was not passed on (errors ${errors.join(',')})`);
  });

  await test('a reconnect socket that never opens is given up after the connect timeout (polish 15)', async () => {
    const { a, seen } = await startMatch({ connectTimeoutMs: 40 });
    const seat = a.getSnapshot().playerId;
    net.hang = true;
    socketOf(a).server!.terminate();
    await settle(20);
    const hung = socketOf(a);
    assert(hung.readyState === FakeBrowserSocket.CONNECTING, 'the first attempt hangs in CONNECTING');
    net.hang = false;
    await settle(150);
    const now = socketOf(a);
    assert(now !== hung, 'the next attempt started without waiting for onclose');
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED received');
    const snap = a.getSnapshot();
    assert(snap.status === 'open' && snap.playerId === seat && snap.match, `seat kept (status ${snap.status}, error ${snap.lastError?.code})`);
  });

  await test('RATE_LIMITED on a REJOIN is retried, not fatal (polish 15)', async () => {
    const { a, seen } = await startMatch();
    let refused = 0;
    net.afterOpen = (ws) => {
      net.afterOpen = null;
      // The relay answers the first REJOIN with RATE_LIMITED.
      const real = ws.server!.conn;
      let first = true;
      ws.server!.conn = {
        ...real,
        get playerId() {
          return real.playerId;
        },
        message(data: string) {
          if (first && (JSON.parse(data) as ClientMessage).type === 'REJOIN') {
            first = false;
            refused++;
            ws.server!.send(JSON.stringify({ type: 'ERROR', code: 'RATE_LIMITED', message: 'slow down' }));
            return;
          }
          real.message(data);
        },
      };
    };
    socketOf(a).server!.terminate();
    await settle(120);
    assert(refused === 1, 'the first REJOIN was refused');
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'the retry rejoined');
    assert(a.getSnapshot().status === 'open' && a.getSnapshot().match, `still in the match (status ${a.getSnapshot().status})`);
  });

  for (const skew of [-60_000, 60_000]) {
    await test(`chat lines are aged in the local clock (relay clock ${skew > 0 ? 'ahead' : 'behind'} by 60 s)`, async () => {
      const { a, b } = await startMatch();
      b.sendChat('contact north');
      await settle();
      const line = a.getSnapshot().chat.find((l) => l.text === 'contact north');
      assert(line, 'line received');
      assert(Math.abs(line.serverTime - Date.now() - skew) < 2000, 'serverTime is the relay clock');
      assert(Math.abs(Date.now() - line.receivedAt) < 2000, `receivedAt is local time (off by ${Date.now() - line.receivedAt} ms)`);
    }, { now: () => Date.now() + skew });
  }

  {
    let clock = 5_000_000;
    await test('polish 36: offline for 20 s mid-match, then the network returns: the seat is REJOINED', async (relay) => {
      const { a, seen } = await startMatch({ now: () => clock });
      const seat = a.getSnapshot().playerId;
      const before = sockets.length;
      net.up = false;
      socketOf(a).server!.terminate();
      // 20 s offline in 2 s steps: every dial fails at once (the old client gave up after 5, ~10 s).
      for (let i = 0; i < 10; i++) {
        clock += 2000;
        relay.sweep(); // past the 15 s grace the relay parks the seat while b plays on
        await settle(20);
      }
      const tried = sockets.length - before;
      assert(tried > 6, `kept redialling while offline (${tried} sockets)`);
      assert(a.getSnapshot().status === 'connecting' && a.getSnapshot().match, `still resuming after 20 s (status ${a.getSnapshot().status})`);
      net.up = true;
      await settle(100);
      assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED once the network returned');
      const snap = a.getSnapshot();
      assert(snap.status === 'open' && snap.playerId === seat && snap.match && !snap.lastError, `seat kept (status ${snap.status}, error ${snap.lastError?.code})`);
    }, { now: () => clock, stallMs: 0 });
  }

  await test("polish 36: going online redials at once instead of waiting out the backoff", async () => {
    const { a, seen } = await startMatch();
    (a as unknown as { resumeDelayMs: number }).resumeDelayMs = 60_000;
    net.up = false;
    socketOf(a).server!.terminate();
    await settle(20);
    assert(a.getSnapshot().status === 'connecting', 'resuming, waiting out the backoff');
    net.up = true;
    windowEvents.dispatchEvent(new Event('online'));
    await settle(60);
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED right after the online event');
    assert(a.getSnapshot().status === 'open', `open (status ${a.getSnapshot().status})`);
  });

  await test('polish 36: a resume that ran out of time keeps the seat and Reconnect reclaims it', async () => {
    const { a, seen } = await startMatch({ resumeBudgetMs: 60 });
    const matchId = a.getSnapshot().match!.matchId;
    net.up = false;
    socketOf(a).server!.terminate();
    await settle(200);
    const lost = a.getSnapshot();
    assert(lost.status === 'closed' && lost.match && lost.lastError === null, `gave up quietly (status ${lost.status}, error ${lost.lastError?.code})`);
    assert(loadRejoin(matchId) !== null, 'the stored seat is kept');
    assert(a.canReconnectMatch(), 'Reconnect is offered');
    net.up = true;
    assert(a.reconnectMatch(), 'reconnect started');
    await settle(80);
    assert(seen.a.some((m) => m.type === 'REJOINED'), 'REJOINED after Reconnect');
    assert(a.getSnapshot().status === 'open' && !a.canReconnectMatch(), `open (status ${a.getSnapshot().status})`);
  });

  await test('polish 38: a mid-match chat RATE_LIMITED is one-shot and a later drop still offers Reconnect', async () => {
    const { a, seen } = await startMatch({ resumeBudgetMs: 60 });
    for (let i = 0; i < 30; i++) a.sendChat(`spam ${i}`, 'all');
    await settle(40);
    assert(seen.a.some((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED'), 'the relay rate-limited the chat');
    assert(a.getSnapshot().lastError === null, `RATE_LIMITED is not kept as lastError (${a.getSnapshot().lastError?.code})`);
    net.up = false;
    socketOf(a).server!.terminate();
    await settle(200);
    const lost = a.getSnapshot();
    assert(lost.status === 'closed' && lost.lastError === null, `gave up quietly (status ${lost.status}, error ${lost.lastError?.code})`);
    assert(a.canReconnectMatch(), 'Reconnect is still offered');
  });

  await test('playtest 8: chatRoom mirrors the relay chat limit, so held-back lines are never silently dropped', async () => {
    const { a, b, seen } = await startMatch();
    let sent = 0;
    let held = 0;
    for (let i = 0; i < 8; i++) {
      if (a.chatRoom() >= 1) {
        a.sendChat(`line ${i}`, 'all');
        sent++;
      } else held++;
    }
    await settle(40);
    assert(sent === 5 && held === 3, `5 sent, 3 held back (${sent} / ${held})`);
    assert(!seen.a.some((m) => m.type === 'ERROR' && m.code === 'RATE_LIMITED'), 'nothing the client let through was rate-limited');
    const got = seen.b.filter((m) => m.type === 'CHAT_MESSAGE' && m.fromId !== null).length;
    assert(got === sent, `B received every line A sent (${got} / ${sent})`);
    assert(b.chatRoom() === 5, 'the limit is per client');
  });

  await test('keepUplink: a hub page reconnects within seconds once the relay is back, without flickering to connecting (playtest 5)', async () => {
    net.up = false;
    const c = client({ uplinkRetryMinMs: 10, uplinkRetryMaxMs: 20 });
    void c.connect();
    await settle();
    assert(c.getSnapshot().status === 'closed', 'offline while the relay is down');
    const statuses: string[] = [];
    c.subscribe(() => statuses.push(c.getSnapshot().status));
    const release = c.keepUplink();
    await settle(80);
    assert(c.getSnapshot().status === 'closed', 'still offline');
    assert(!statuses.includes('connecting'), `failed probes left the snapshot alone (${statuses.join(',')})`);
    const probes = sockets.length;
    assert(probes >= 3, `probed while down (${probes} sockets)`);
    net.up = true;
    await settle(80);
    assert(c.getSnapshot().status === 'open' && c.getSnapshot().playerId, `reconnected (status ${c.getSnapshot().status})`);
    release();
    // Released: a later drop is not redialled by the uplink keeper.
    net.up = false;
    socketOf(c).server!.terminate();
    await settle(30);
    const after = sockets.length;
    await settle(60);
    assert(sockets.length === after && c.getSnapshot().status === 'closed', 'no probes after release');
  });

  await test('keepUplink: a long outage backs the probe off to the slow cap (playtest 9: a failed-socket console error every ~6 s)', async () => {
    net.up = false;
    const c = client({ uplinkRetryMinMs: 10, uplinkRetryMaxMs: 20, uplinkSlowAfterMs: 60, uplinkSlowMaxMs: 400 });
    void c.connect();
    await settle();
    const release = c.keepUplink();
    await settle(250);
    const before = sockets.length;
    await settle(300);
    const slow = sockets.length - before;
    assert(slow <= 2, `after the slow threshold at most 2 probes in 300 ms (${slow}); the fast cap alone would make ~15`);
    net.up = true;
    await settle(500);
    assert(c.getSnapshot().status === 'open', `still reconnects once the relay is back (status ${c.getSnapshot().status})`);
    release();
  });

  await test('keepUplink: the backoff outlives a page change (playtest 12: every hub page restarted the 2 s probe)', async () => {
    net.up = false;
    const c = client({ uplinkRetryMinMs: 10, uplinkRetryMaxMs: 20, uplinkSlowAfterMs: 60, uplinkSlowMaxMs: 400 });
    void c.connect();
    await settle();
    let release = c.keepUplink();
    await settle(250);
    assert(c.uplinkBackingOff(), 'a failed probe marks the outage');
    // Five page changes: release, then the next page holds the uplink again.
    const before = sockets.length;
    for (let i = 0; i < 5; i++) {
      release();
      release = c.keepUplink();
      await settle(40);
    }
    const dials = sockets.length - before;
    assert(dials <= 1, `page changes did not restart the fast probe (${dials} dials in 200 ms; the reset made ~10)`);
    net.up = true;
    await settle(500);
    assert(c.getSnapshot().status === 'open' && !c.uplinkBackingOff(), `reconnects once the relay is back, outage over (status ${c.getSnapshot().status})`);
    release();
  });

  await test('restore with a stale savedAt: the first dial fails, the seat is still reclaimed (polish 46)', async () => {
    const { a } = await startMatch();
    const matchId = a.getSnapshot().match!.matchId;
    // No persistSeat (the tab was discarded / crashed): savedAt stays the START_MATCH time, 2 min ago.
    const raw = JSON.parse(store.get('rts.rejoin')!);
    raw.seat = a.getSnapshot().playerId;
    raw.savedAt = Date.now() - 120_000;
    raw.token = (a as unknown as { reconnectToken: string }).reconnectToken;
    const kept = JSON.stringify(raw);
    a.disconnect();
    store.set('rts.rejoin', kept);
    await settle();
    // The relay still holds the seat (it dropped just now); the reloaded page's first dial fails.
    net.up = false;
    const a2 = client();
    assert(a2.restoreSeat(matchId), 'restore attempted');
    await settle(20);
    net.up = true;
    await settle(200);
    const snap = a2.getSnapshot();
    assert(snap.match?.matchId === matchId, `seat reclaimed while the relay still held it (status ${snap.status}, restoring ${snap.restoring})`);
    assert(loadRejoin(matchId) !== null, 'the stored seat is kept');
  });

  await test('regroup() ignores an unrelated ERROR in its window (polish 46: a 6th gg chat line failed Regroup)', async () => {
    net.latencyMs = 3;
    const { a, b } = await startMatch();
    const winnerId = a.getSnapshot().match!.players[0].id;
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId }] } as unknown as ClientMessage);
    a.markFinished(a.getSnapshot().match!.matchId);
    await settle(20);
    for (let i = 0; i < 6; i++) a.sendChat('gg ' + i);
    let result: unknown = null;
    await a.regroup(500).then(
      (r) => (result = r),
      (f) => (result = { failed: f }),
    );
    await settle(20);
    assert(!(result as { failed?: unknown }).failed, `regroup failed on an unrelated error: ${JSON.stringify(result)}`);
    assert((result as { kind?: string }).kind === 'moved', `regroup moved (${JSON.stringify(result)})`);
    const lobby = a.getSnapshot().lobby;
    assert(lobby?.phase === 'waiting' && a.isSquadBriefing(lobby.matchId), 'the new room is a squad room');
  });

  for (const how of ['quick match', 'code', 'create'] as const) {
    await test(`an answer that comes after "the game server did not answer" leaves nobody in a room (${how})`, async (r) => {
      const host = client();
      await host.connect();
      host.createRoom('HOST', { listed: true });
      await settle();
      const code = host.getSnapshot().lobby!.matchId;
      const late = getRelay();
      await late.ensureConnected(1000);
      await settle();
      net.latencyMs = JOIN_ANSWER_MS + 300;
      const went: string[] = [];
      dismissAllToasts();
      if (how === 'quick match') await quickPlay((url) => went.push(url));
      else if (how === 'code') await joinAndSeat({ code }, (url) => went.push(url));
      else await createPrivateBriefing();
      assert(toastStore.getSnapshot().some((x) => x.title === 'The game server did not answer'), 'he is told that nobody answered');
      net.latencyMs = 0;
      await settle(900);
      const there = host.getSnapshot().lobby!.players.map((p) => p.name);
      assert(r.roomCount === 1 && there.join() === 'HOST', `only the host waits in a room (${r.roomCount} rooms, ${there})`);
      assert(late.getSnapshot().lobby === null && !went.length, `and his own page knows of no room (${late.getSnapshot().lobby?.matchId}, ${went})`);
      // The next try is an ordinary one.
      await joinAndSeat({ code }, (url) => went.push(url));
      assert(late.getSnapshot().lobby?.matchId === code && went.join() === '/lobby', 'the next try gets him in');
      dismissAllToasts();
      late.disconnect();
    });
  }

  await test('polish 62: PLAY while hosting a waiting room asks first and sends no QUICK_PLAY until confirmed', async () => {
    const relay = getRelay();
    await relay.connect();
    relay.createRoom('Host');
    await settle();
    const code = relay.getSnapshot().lobby?.matchId;
    assert(code && relay.getSnapshot().lobby?.phase === 'waiting', 'hosting a waiting room');
    const sent: string[] = [];
    const realSend = relay.send.bind(relay);
    relay.send = ((m: ClientMessage) => {
      sent.push(m.type);
      return realSend(m);
    }) as typeof relay.send;
    const navigated: string[] = [];
    dismissAllToasts();
    await quickPlay((url) => navigated.push(url));
    await settle();
    assert(!sent.includes('QUICK_PLAY') && !sent.includes('LEAVE_ROOM'), `nothing sent before the player chose (${sent})`);
    assert(relay.getSnapshot().lobby?.matchId === code, 'still in the room');
    const toast = toastStore.getSnapshot().find((t) => t.key === 'leave-briefing');
    assert(toast && toast.title.includes(code), `a toast names the room (${toast?.title})`);
    toast.actions!.find((a) => a.label === 'Back to room')!.onClick();
    assert(navigated.join() === '/lobby', `Back to room goes to the lobby (${navigated})`);
    assert(!sent.includes('QUICK_PLAY'), 'Back to room sends no QUICK_PLAY');
    toast.actions!.find((a) => a.label === 'Leave and find players')!.onClick();
    await settle(80);
    assert(sent.includes('LEAVE_ROOM') && sent.includes('QUICK_PLAY'), `confirming leaves then quick plays (${sent})`);
    relay.send = realSend;
    dismissAllToasts();
    relay.disconnect();
  });

  await test('polish 69: Join on a card or a code while hosting a waiting room asks first and sends no JOIN until confirmed', async () => {
    const relay = getRelay();
    await relay.connect();
    relay.createRoom('Host', { listed: true });
    await settle();
    const own = relay.getSnapshot().lobby;
    assert(own?.phase === 'waiting', 'hosting a waiting room');
    assert(typeof own.listingId === 'string' && own.listingId.length > 0, `members see their room's listingId (${own.listingId})`);
    const other = client();
    await other.connect();
    other.createRoom('Other');
    await settle();
    const otherCode = other.getSnapshot().lobby?.matchId;
    assert(otherCode && otherCode !== own.matchId, 'another room exists');
    const sent: string[] = [];
    const realSend = relay.send.bind(relay);
    relay.send = ((m: ClientMessage) => {
      sent.push(m.type);
      return realSend(m);
    }) as typeof relay.send;
    const navigated: string[] = [];
    let left = 0;
    dismissAllToasts();
    assert(!askBeforeJoinLeaves({ code: own.matchId.toLowerCase() }, (u) => navigated.push(u), () => left++), 'the held room\'s own code never asks');
    assert(!askBeforeJoinLeaves({ listingId: own.listingId! }, (u) => navigated.push(u), () => left++), 'the held room\'s own card never asks');
    assert(askBeforeJoinLeaves({ code: otherCode }, (u) => navigated.push(u), () => left++), 'another code asks first');
    await settle();
    assert(!sent.includes('JOIN_ROOM') && !sent.includes('LEAVE_ROOM'), `nothing sent before the player chose (${sent})`);
    const toast = toastStore.getSnapshot().find((t) => t.key === 'leave-briefing');
    assert(toast && toast.title.includes(own.matchId), `a toast names the room (${toast?.title})`);
    dismissAllToasts();
    assert(askBeforeJoinLeaves({ listingId: 'AAAAAAAA' }, (u) => navigated.push(u), () => left++), 'another card asks first');
    const t2 = toastStore.getSnapshot().find((t) => t.key === 'leave-briefing')!;
    t2.actions!.find((a) => a.label === 'Leave and join')!.onClick();
    await settle();
    assert(left === 1 && sent.includes('LEAVE_ROOM') && !sent.includes('JOIN_LISTED'), `Leave and join leaves, then hands back to the caller (${sent}, ${left})`);
    // The two UI callers check before they join (the regroup / invite paths call joinAndSeat directly).
    const app = joinPath(__dirname, '..', '..', 'app');
    for (const f of [joinPath(app, 'components', 'useJoinListed.ts'), joinPath(app, 'playhub', 'useJoinByCode.ts')]) {
      const src = readFileSync(f, 'utf8');
      const ask = src.indexOf('askBeforeJoinLeaves(');
      assert(ask > 0 && ask < src.indexOf('await joinAndSeat('), `${f}: asks before joinAndSeat`);
    }
    relay.send = realSend;
    dismissAllToasts();
    relay.disconnect();
  });

  await test('loop 215: an invite opened on a page older than the relay asks for a reload, not for a quick match', async (relay) => {
    // The relay was updated: to it, everything this page sends comes from the version before.
    const connect = relay.connect;
    const stale = (ws: Parameters<typeof connect>[0], address?: string) => {
      const conn = connect(ws, address);
      return {
        ...conn,
        message: (data: string) => {
          const m = JSON.parse(data) as { protocolVersion?: number };
          conn.message(JSON.stringify(m.protocolVersion === undefined ? m : { ...m, protocolVersion: m.protocolVersion - 1 }));
        },
      } as ReturnType<typeof connect>;
    };
    net.relay = { ...relay, connect: stale } as Relay;
    const page = getRelay();
    const status = (await page.checkCode('ABCDE'))?.status;
    assert(status === 'PROTOCOL_MISMATCH', `the code check says that the page is old (${status})`);
    const joined = await joinAndSeat({ code: 'ABCDE' }, () => {}, { toastErrors: false });
    assert(joined === 'PROTOCOL_MISMATCH', `so does the join of a returning player (${joined})`);
    assert(await awaitReopen('ABCDE', { stillWanted: () => true, intervalMs: 5, totalMs: 200 }), 'a squad that waits for its room to reopen does not wait in vain');
    page.disconnect();
    const src = readFileSync(joinPath(__dirname, '..', '..', 'app', 'join', 'InviteLanding.tsx'), 'utf8');
    const screen = src.indexOf('TERMINAL_CODES.has(e)) return <RemovedScreen');
    assert(screen > 0 && screen < src.indexOf('to get into another one'), 'the invite page shows the screen with Reload before it offers a quick match');
    const lobby = readFileSync(joinPath(__dirname, '..', '..', 'app', 'lobby', 'LobbyClient.tsx'), 'utf8');
    assert(/TERMINAL_CODES\.has\(err\.code\) && !lobby && inviteCode === null\) \{/.test(lobby), '/lobby?code= leaves the refusal to the invite page (it went round for ever)');
    assert(ERROR_COPY.PROTOCOL_MISMATCH.action?.kind === 'reload' && TERMINAL_CODES.has('VERSION_MISMATCH'), 'and that screen has Reload');
  });

  await test('polish 62: a debounced host edit flushed by Ready does not leave its draft stuck once answered', async () => {
    const relay = getRelay();
    await relay.connect();
    const unsub = lobbySessionStore.subscribe(() => {});
    try {
      lobbyActions.create('Host');
      await settle();
      const code = relay.getSnapshot().lobby?.matchId;
      assert(code, 'room created');
      lobbyActions.updateSettings({ maxSeatsPerNation: 2 }, { debounceMs: 400 });
      assert(lobbySessionStore.getSnapshot().draft?.maxSeatsPerNation === 2, 'the edit shows as a draft');
      lobbyActions.setReady(true); // flushes the edit, then SET_READY takes over `pending`
      await settle(80);
      const s = lobbySessionStore.getSnapshot();
      assert(s.pending === null, `answered (pending ${s.pending})`);
      assert(s.draft === null, `the draft is cleared once the relay answered (draft ${JSON.stringify(s.draft)})`);
      // A draft never carries into another room.
      lobbyActions.updateSettings({ maxSeatsPerNation: 3 }, { debounceMs: 400 });
      lobbyActions.create('Host');
      await settle();
      assert(relay.getSnapshot().lobby?.matchId !== code && lobbySessionStore.getSnapshot().draft === null, 'a new room starts without the old draft');
      lobbyActions.leaveRoom();
    } finally {
      unsub();
      relay.disconnect();
    }
  });

  // Polish loop 63: a seat stepping a tick backlog the relay did not wait for (resuming after the others
  // went on, a defeated watcher whose tab froze) sent one SUBMIT_COMMANDS per stepped tick, all for
  // ticks long broadcast; at up to 600 a second they tripped the relay's inbound frame budget and the
  // socket was terminated right after the replay. The client no longer sends them.
  const clock = { t: 1_000_000 };
  await test(
    'polish 63: 300 moot submissions for long-broadcast ticks are not sent; the seat stays connected under the inbound budget',
    async () => {
      const { a, b, seen } = await startMatch();
      const d = a.getSnapshot().match!.inputDelayTicks;
      for (let t = d; t < d + 400; t++) {
        clock.t += 50;
        a.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
        b.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
        if (t % 50 === 0) await settle(1);
      }
      await settle();
      const last = seen.a.filter((m) => m.type === 'TICK').at(-1) as { tick: number } | undefined;
      assert(last && last.tick >= d + 399, `setup: ticks broadcast (last ${last?.tick})`);
      const ws = socketOf(a);
      const before = ws.sent.length;
      // The backlog: 300 stepped ticks in about half a second, each with its submission.
      for (let t = 50; t < 350; t++) {
        a.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
        if (t % 6 === 0) clock.t += 10;
      }
      await settle();
      const moot = ws.sent.slice(before).filter((m) => m.type === 'SUBMIT_COMMANDS');
      assert(moot.length === 0, `no moot submissions reach the relay (sent ${moot.length})`);
      assert(ws.readyState === SOCKET_OPEN && a.getSnapshot().status === 'open', `the seat stays connected (status ${a.getSnapshot().status})`);
      assert(!seen.a.some((m) => m.type === 'ERROR'), 'no error');
      // Live play right after it is unchanged: the next tick's submission still goes out.
      a.send({ type: 'SUBMIT_COMMANDS', tick: d + 400, commands: [] });
      assert(ws.sent.at(-1)?.type === 'SUBMIT_COMMANDS', 'a live submission is still sent');
    },
    { tickPacing: false, now: () => clock.t },
  );

  for (const c of live) c.disconnect();
  if (failures) {
    console.error(`relayClient: ${failures} failed`);
    process.exit(1);
  }
  console.log('relayClient: PASS');
  process.exit(0);
}

void main();
