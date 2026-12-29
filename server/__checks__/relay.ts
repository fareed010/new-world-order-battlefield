/**
 * Relay checks: `npm run test:relay` (backlog M2.2).
 *
 * Drives the transport-independent relay (server/relay.ts) in-process with fake sockets: no
 * port is opened and no process is spawned. Every case gets a fresh relay and disposes it, so
 * no timer outlives the run.
 *
 * Cases cover today's flows: connect/WELCOME, protocol gate, content gate (M2.1), create, join, lobby rules
 * (nation join, ready, host transfer), start (START_MATCH + pre-filled input
 * delay ticks), lockstep tick flush (ordering, stamping, rejects), disconnect mid-match,
 * desync detection, chat, heartbeat, and solo start with minPlayers=1; plus nations as join targets
 * (M2.3: join/switch/leave slots, NATION_FULL, NO_SPAWN, NOT_PLAYABLE, MAP_TOO_SMALL, the start config);
 * plus blocs at start (M2.4: the diplomacy setting, blocIds in the start config checked against the
 * sim's starting alliances, the cap preview, host REORDER_SLOTS, diplomacy commands dropped when 'off');
 * plus online AI nations (M2.5: the aiNations setting, NATION_FULL / NO_SPAWN / MAP_TOO_SMALL counting
 * AI nations, one human plus AI nations starting a match, and an end-to-end run of two clients'
 * LockstepLoops with LocalAIDriver over the relay whose acks carry and agree on the 'ai' part);
 * plus multi-seat nations (M2.6: maxSeatsPerNation, shared slots and join order, effective roles in
 * the lobby, CLAIM_ROLES conflicts (ROLE_TAKEN / ROLE_LIMIT), hoarding prevented, only seats whose
 * roles changed unreadied, LOCK_NATION, KICK, and the start config's per-nation role partition
 * accepted as is by the sim); plus the flush-time role mirror (M2.7: role-forbidden commands dropped
 * with a rate-limited FORBIDDEN_ROLE, payload shape checks, client SEAT_LEFT rejected, the `#relay`
 * SEAT_LEFT injected for a leaver and its heir's commands passing, the defeated flag from agreed
 * reports, and the mirror equal to the seats of a sim run on the forwarded stream); plus abuse controls
 * (M2.8: the lobby token bucket, nation / direct-message chat routing, map pings, DESYNC sent only to
 * the outlier, and a reconnect inside the disconnect grace keeping the seat id); plus partners (M2.9:
 * the partnerMode setting, SELECT_PARTNER errors incl. PARTNER_INELIGIBLE, President only,
 * non-exclusive picks, and the start config's partnerIds merged by the sim); plus the M2 review fixes
 * (per-nation feed tally, per-reporter pending-key quota, KICK by address, PING throttle, command field
 * whitelist, name cleaning, desync checks not blocked by a seat in its grace); plus the M5.1
 * per-nation feed tally (match_over winnerIds sanitised, sybil seats on one nation cannot forge a
 * result, per-playable-nation battles / wins / active commanders in the public stats).
 */
import { Simulation } from '../../src/engine/Simulation';
import { LockstepLoop, type LockstepTransport } from '../../src/engine/LockstepLoop';
import { LocalAIDriver } from '../../src/engine/ai/LocalAIDriver';
import { isDeepStrictEqual } from 'node:util';
import { COUNTRY_IDS, NEW_BATTLE, PLAYABLE_COUNTRY_IDS, isCountryId, isPlayableCountryId, playedTree, type CountryTechTree } from '../../src/config/countries';
import { getMapDefinition, startsOf } from '../../src/config/maps';
import { AIRLIFT } from '../../src/config/supportPowers';
import { BLOCS, NONALIGNED_PARTNERS, blocOf } from '../../src/config/blocs';
import { BASE_STRUCTURES } from '../../src/config/structures';
import {
  ALL_ROLES,
  ROLE_MILITARY,
  ROLE_MINING,
  ROLE_PREMIER,
  ROLE_PRESIDENT,
  isRolePartition,
} from '../../src/shared/roles';
import {
  DEFAULT_INPUT_DELAY_TICKS,
  FEED_SCHEMA_VERSION,
  MAP_PING_MAX_COORD,
  MAX_COMMANDS_PER_TICK,
  MAX_COMMAND_BYTES_PER_TICK,
  MAX_COMMAND_IDS_PER_TICK,
  commandIdCount,
  PROTOCOL_VERSION,
  TOO_MANY_BATTLES,
  STATE_HASH_INTERVAL_TICKS,
  STATE_HASH_PARTS,
  STOP_WAITING_AFTER_MS,
  CATCH_UP_STOP_WAITING_AFTER_MS,
  SIM_HASH_PART_COUNT,
  RELAY_SEAT_ID,
  compareCommands,
  hashPartCount,
  type ErrorCode,
  type FeedStats,
  type GameCommand,
  type LobbyState,
  type MatchConfig,
  type ServerMessage,
  type TickMsg,
} from '../../src/shared/types';
import { SIM_CONTENT_HASH, computeContentHash, currentContentTables, matchesContentHash } from '../../src/shared/contentHash';
import {
  DISCONNECT_GRACE_MS,
  HELD_UP_MS,
  LEFT_ROOM_MS,
  LIFECYCLE_FEED_PER_ADDRESS,
  FEED_MOMENTS_GLOBAL,
  FEED_MOMENTS_PER_ADDRESS,
  LOOKUP_MISS_PER_ADDRESS,
  LOOKUP_MISS_PER_BLOCK,
  STALL_MS,
  PARKED_HOLD_MS,
  LOBBY_BUCKET_CAPACITY,
  LOBBY_BUCKET_WINDOW_MS,
  MAX_FULL_REPLAYS_PER_SEAT,
  MAX_LISTED_MATCHES,
  QUICK_PLAY_MAX_PLAYERS,
  REPLAY_COOLDOWN_MS,
  REPLAY_FREE_TICKS,
  REPLAY_LOW_WATER_BYTES,
  REPLAY_STALL_MS_PER_TICK,
  REPLAY_PROGRESS_GRACE_MS,
  SEND_BUFFER_CAP,
  SEND_BUFFER_CAP_IDLE,
  INBOUND_FRAME_LIMIT,
  SOLO_TICK_HISTORY_BYTE_CAP,
  TICK_LOG_FLOOR_BYTES,
  TICK_LOG_BUDGET_BYTES,
  TICK_ENTRY_BYTES,
  MAX_RUNNING_PER_ADDRESS,
  createRelay,
  inputDelayFor,
  MAX_INPUT_DELAY_TICKS,
  type Relay,
  type RelayConnection,
  type RelayOptions,
} from '../relay';
import { SOCKET_OPEN, type RelaySocket } from '../socket';
import { clientAddress } from '../address';
import { FEED_EVENT_BURST, FEED_EVENTS_PER_S, MAX_PUBLISHED_KEYS, MAX_RAZED_PER_MATCH, newRoomFeed, sanitizeReport, tallyReport } from '../feed';
import { feedMessageProblem, type FeedServerMsg } from '../../src/shared/feedSchema';

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

const SOCKET_CLOSED = 3;

class FakeSocket implements RelaySocket {
  readyState = SOCKET_OPEN;
  readonly inbox: ServerMessage[] = [];
  pings = 0;
  conn!: RelayConnection;

  send(data: string): void {
    this.inbox.push(JSON.parse(data) as ServerMessage);
  }
  ping(): void {
    this.pings++;
  }
  /** Like ws: terminate() closes the socket and fires 'close'. */
  terminate(): void {
    if (this.readyState === SOCKET_CLOSED) return;
    this.readyState = SOCKET_CLOSED;
    this.conn.close();
  }
}

class TestClient {
  readonly ws = new FakeSocket();
  readonly conn: RelayConnection;
  constructor(relay: Relay, address?: string) {
    this.conn = relay.connect(this.ws, address);
    this.ws.conn = this.conn;
  }
  get id(): string {
    return this.conn.playerId;
  }
  /** Untyped on purpose: cases also send malformed messages. */
  send(msg: object): void {
    this.conn.message(JSON.stringify(msg));
  }
  raw(data: string): void {
    this.conn.message(data);
  }
  close(): void {
    this.ws.terminate();
  }
  /** Messages received so far, then forget them. */
  drain(): ServerMessage[] {
    return this.ws.inbox.splice(0);
  }
  ofType<T extends ServerMessage['type']>(type: T): Extract<ServerMessage, { type: T }>[] {
    return this.ws.inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  }
  lastLobby(): LobbyState {
    const all = this.ofType('LOBBY_STATE');
    assert(all.length > 0, 'expected a LOBBY_STATE');
    return all[all.length - 1].lobby;
  }
  errors(): ErrorCode[] {
    return this.ofType('ERROR').map((e) => e.code);
  }
  ticks(): TickMsg[] {
    return this.ofType('TICK');
  }
}

let failures = 0;
let passed = 0;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
function eq<T>(actual: T, expected: T, msg: string): void {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${msg}: expected ${e}, got ${a}`);
}

/**
 * Cases before M2.8 run without the M2.8 abuse controls that would change their flows: no disconnect
 * grace (a dropped socket leaves at once, as before) and no lobby token bucket (they send many lobby
 * mutations back to back). The M2.8 cases pass the production values explicitly (PROD_ABUSE).
 */
const LEGACY_ABUSE: Partial<RelayOptions> = { disconnectGraceMs: 0, lobbyRateLimit: { capacity: 1e9, windowMs: 1 }, inboundLimit: null, listCacheMs: 0, drawStart: () => 0 };
/** Cases that drive hundreds of ticks synchronously (no wall clock passes): no tick pacing. */
const NO_PACING: Partial<RelayOptions> = { tickPacing: false };

/**
 * Mechanics fixture: every DEFINED country may be joined. Most cases predate the playable list
 * (backlog M4.1) and need more distinct nations than are playable (5-nation blocs, 8-spawn maps), so
 * they test the relay rules independently of which countries are flagged playable. The M2.3 / M4.1
 * NOT_PLAYABLE cases use the real default (REAL_PLAYABLE).
 */
const ALL_DEFINED: Partial<RelayOptions> = { isPlayable: isCountryId };
/** The relay's production rule (createRelay's default: the config's isPlayableCountryId). */
const REAL_PLAYABLE: Partial<RelayOptions> = { isPlayable: undefined };

function test(name: string, minPlayers: number, body: (relay: Relay) => void, opts: Partial<RelayOptions> = {}): void {
  const relay = createRelay({ minPlayers, ...LEGACY_ABUSE, ...ALL_DEFINED, ...opts });
  try {
    body(relay);
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures++;
    console.error(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    relay.dispose();
  }
}

const create = (c: TestClient, name = 'Host', settings?: Record<string, unknown>) =>
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name, ...(settings ? { settings } : {}) });
const join = (c: TestClient, matchId: string, name = 'Guest') =>
  c.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId, name });

/** A settable clock (rate limits, graces, lines). */
const clock = { t: 1_000_000 };

/** Host creates, guest joins; returns the room code. */
function lobbyOfTwo(relay: Relay): { host: TestClient; guest: TestClient; code: string } {
  const host = new TestClient(relay);
  const guest = new TestClient(relay);
  create(host);
  const code = host.lastLobby().matchId;
  join(guest, code);
  return { host, guest, code };
}

/** Both pick distinct countries and ready up; returns the START_MATCH config. */
function startTwo(relay: Relay): { host: TestClient; guest: TestClient; config: MatchConfig } {
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  const starts = host.ofType('START_MATCH');
  assert(starts.length === 1, 'host got one START_MATCH');
  host.drain();
  guest.drain();
  return { host, guest, config: starts[0].config };
}

const move = (seq: number, extra: Record<string, unknown> = {}) => ({
  type: 'MOVE',
  seq,
  unitIds: [1],
  target: { x: 4, y: 5 },
  ...extra,
});

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

console.log('relay checks');

test('connect sends WELCOME with the player id', 2, (relay) => {
  const c = new TestClient(relay);
  const w = c.ofType('WELCOME');
  eq(w.length, 1, 'one WELCOME');
  eq(w[0].playerId, c.id, 'WELCOME carries the connection id');
});

test('malformed frames and room-less messages are rejected', 2, (relay) => {
  const c = new TestClient(relay);
  c.drain();
  c.raw('not json');
  c.send({ nope: 1 });
  c.send({ type: 'SET_READY', ready: true });
  eq(c.errors(), ['BAD_MESSAGE', 'BAD_MESSAGE', 'NOT_IN_ROOM'], 'error codes');
});

test('CREATE/JOIN with the wrong protocol version get PROTOCOL_MISMATCH', 2, (relay) => {
  const c = new TestClient(relay);
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION - 1, name: 'Old' });
  c.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION + 1, matchId: 'ABCDE', name: 'New' });
  eq(c.errors(), ['PROTOCOL_MISMATCH', 'PROTOCOL_MISMATCH'], 'error codes');
  eq(relay.roomCount, 0, 'no room created');
});

// --- M2.1 content and version gate ---

/** A content hash from a build whose data differs (one unit's cost changed). */
function otherBuildHash(): string {
  const tables = currentContentTables();
  const units = JSON.parse(JSON.stringify(tables.baseUnits)) as Record<string, { cost: number }>;
  const first = Object.keys(units).sort()[0];
  units[first].cost += 1;
  return computeContentHash({ ...tables, baseUnits: units });
}

test('M2.1: CREATE_ROOM with a mismatched content hash gets VERSION_MISMATCH', 2, (relay) => {
  const stale = otherBuildHash();
  assert(stale !== SIM_CONTENT_HASH, 'mutated tables give another hash');
  const c = new TestClient(relay);
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: stale, name: 'Stale' });
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, name: 'NoHash' });
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: 123, name: 'BadType' });
  eq(c.errors(), ['VERSION_MISMATCH', 'VERSION_MISMATCH', 'VERSION_MISMATCH'], 'error codes');
  eq(c.ofType('LOBBY_STATE').length, 0, 'no lobby sent');
  eq(relay.roomCount, 0, 'no room created');
  // The protocol gate runs first: an old protocol is reported as such even with a bad hash.
  c.drain();
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION - 1, contentHash: stale, name: 'Old' });
  eq(c.errors(), ['PROTOCOL_MISMATCH'], 'protocol checked before content');
});

test('M2.1: JOIN_ROOM with a mismatched content hash gets VERSION_MISMATCH and is not admitted', 2, (relay) => {
  const host = new TestClient(relay);
  create(host);
  const code = host.lastLobby().matchId;
  host.drain();
  const stale = new TestClient(relay);
  stale.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: otherBuildHash(), matchId: code, name: 'Stale' });
  stale.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, matchId: code, name: 'NoHash' });
  eq(stale.errors(), ['VERSION_MISMATCH', 'VERSION_MISMATCH'], 'error codes');
  eq(stale.ofType('LOBBY_STATE').length, 0, 'mismatched client sees no lobby');
  eq(host.ofType('LOBBY_STATE').length, 0, 'room unchanged (no rebroadcast)');
  // A client already in a room keeps it when a mismatched join is refused.
  const other = new TestClient(relay);
  create(other, 'Other');
  const otherCode = other.lastLobby().matchId;
  other.drain();
  other.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: otherBuildHash(), matchId: code, name: 'Other' });
  eq(other.errors(), ['VERSION_MISMATCH'], 'refused');
  eq(relay.roomCount, 2, 'both rooms still open');
  join(stale, code);
  eq(stale.lastLobby().players.map((p) => p.id), [host.id, stale.id], 'a matching hash is admitted');
  eq(stale.errors(), ['VERSION_MISMATCH', 'VERSION_MISMATCH'], 'no new error');
  assert(otherCode !== code, 'distinct rooms');
});

test('M2.1: START_MATCH config carries the content hash; clients refuse a mismatched one', 2, (relay) => {
  const { config } = startTwo(relay);
  eq(config.contentHash, SIM_CONTENT_HASH, 'config.contentHash');
  assert(matchesContentHash(config.contentHash), 'a client accepts its own build hash');
  assert(!matchesContentHash(otherBuildHash()), 'a client refuses another build hash');
  assert(!matchesContentHash(undefined), 'a client refuses a config without a hash');
});

test('create: host lobby in waiting phase with sanitized settings', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, '   ', { maxPlayers: 99, uniqueCountries: false, mapId: 'no-such-map' });
  const lobby = host.lastLobby();
  eq(relay.roomCount, 1, 'one room');
  assert(/^[A-Z2-9]{5}$/.test(lobby.matchId), `room code shape: ${lobby.matchId}`);
  eq(lobby.phase, 'waiting', 'phase');
  eq(lobby.hostId, host.id, 'host id');
  eq(lobby.players.length, 1, 'one player');
  eq(lobby.players[0].name, 'Commander', 'blank name falls back');
  eq(lobby.players[0].isHost, true, 'isHost');
  eq(lobby.players[0].slot, -1, 'no slot before joining a nation');
  assert(lobby.settings.maxPlayers <= 8, 'maxPlayers clamped');
  assert(!('uniqueCountries' in lobby.settings), 'uniqueCountries setting removed (M2.3)');
  assert(lobby.settings.mapId !== 'no-such-map', 'unknown map ignored');
});

test('join: both see the roster, joiner gets chat history, bad joins fail', 2, (relay) => {
  const { host, guest, code } = lobbyOfTwo(relay);
  const hl = host.lastLobby();
  const gl = guest.lastLobby();
  eq(hl, gl, 'host and guest see the same lobby');
  eq(
    gl.players.map((p) => [p.id, p.slot, p.isHost]),
    [
      [host.id, -1, true],
      [guest.id, -1, false],
    ],
    'roster (no nation, no slot yet)',
  );
  const sys = host.ofType('CHAT_MESSAGE').filter((m) => m.fromId === null);
  assert(sys.some((m) => m.text === 'Guest joined'), 'join notice');

  // A late joiner receives the chat history.
  host.send({ type: 'CHAT', text: '  hello\nthere  ' });
  const late = new TestClient(relay);
  join(late, code.toLowerCase(), 'Late');
  const history = late.ofType('CHAT_MESSAGE');
  assert(history.some((m) => m.fromId === host.id && m.text === 'hello there'), 'chat history sanitized and replayed');

  const lost = new TestClient(relay);
  join(lost, 'ZZZZZ');
  eq(lost.errors(), ['ROOM_NOT_FOUND'], 'unknown room');
});

test('join: ROOM_FULL at maxPlayers and WRONG_PHASE once started', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { maxPlayers: 2 });
  const code = host.lastLobby().matchId;
  const a = new TestClient(relay);
  join(a, code);
  const b = new TestClient(relay);
  join(b, code);
  eq(b.errors(), ['ROOM_FULL'], 'third player refused');

  const s = startTwo(relay);
  const c = new TestClient(relay);
  join(c, s.config.matchId);
  eq(c.errors(), ['WRONG_PHASE'], 'in-game room refused');
});

test('CHECK_CODE (playtest 6): OPEN, ROOM_NOT_FOUND, ROOM_FULL, WRONG_PHASE; no seat taken', 2, (relay) => {
  const check = (c: TestClient, code: string) => {
    c.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, code });
    const st = c.ofType('CODE_STATUS');
    return st.length ? `${st[st.length - 1].code}:${st[st.length - 1].status}` : 'none';
  };
  const host = new TestClient(relay);
  create(host, 'Host', { maxPlayers: 2 });
  const code = host.lastLobby().matchId;
  const v = new TestClient(relay);
  // A LIST_MATCHES token per check (a burst of 3): a fresh connection for the later ones.
  eq(check(v, ` ${code.toLowerCase()} `), `${code}:OPEN`, 'open room (code normalised)');
  // Playtest 11: the invite card says who invites and to what.
  eq(v.ofType('CODE_STATUS').at(-1)!.briefing, { hostName: 'Host', mapId: host.lastLobby().settings.mapId, humans: 1, maxPlayers: 2, aiNations: 0 }, 'OPEN carries the room');
  eq(host.lastLobby().players.length, 1, 'checking takes no seat');
  eq(check(v, 'ZZZZZ'), 'ZZZZZ:ROOM_NOT_FOUND', 'unknown code');
  join(new TestClient(relay), code);
  const w = new TestClient(relay);
  eq(check(w, code), `${code}:ROOM_FULL`, 'full room');
  const s = startTwo(relay);
  eq(check(w, s.config.matchId), `${s.config.matchId}:WRONG_PHASE`, 'started match');
  eq([v.errors(), w.errors()], [[], []], 'no errors');
  w.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION - 1, contentHash: SIM_CONTENT_HASH, code });
  eq(w.errors(), ['PROTOCOL_MISMATCH'], 'protocol gate');
});

test('country pick: unknown, nation full, ready rules', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 1 } }); // one seat per nation (M2.6)
  guest.drain();
  guest.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'atlantis' });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  eq(guest.errors(), ['NOT_READY', 'UNKNOWN_COUNTRY', 'NATION_FULL'], 'guest errors');
  guest.drain();
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  guest.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'france' });
  eq(guest.errors(), ['WRONG_PHASE'], 'cannot change country while ready');
  const lobby = guest.lastLobby();
  eq(
    lobby.players.map((p) => [p.countryId, p.ready]),
    [
      ['usa', false],
      ['germany', true],
    ],
    'picks and ready flags',
  );
  eq(lobby.phase, 'waiting', 'not started while host unready');
});

test('settings: host only; the legacy uniqueCountries flag is ignored', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.drain();
  guest.send({ type: 'UPDATE_SETTINGS', settings: { maxPlayers: 3 } });
  eq(guest.errors(), ['NOT_HOST'], 'guest cannot change settings');
  host.send({ type: 'UPDATE_SETTINGS', settings: { uniqueCountries: false, maxPlayers: 3 } });
  const lobby = host.lastLobby();
  eq(lobby.settings.maxPlayers, 3, 'setting applied');
  assert(!('uniqueCountries' in lobby.settings), 'unknown setting dropped');
  eq(lobby.players.map((p) => [p.countryId, p.slot]), [['usa', 0], [null, -1]], 'nations untouched');
});

test('lobby leave: host transfer, empty room destroyed', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  guest.drain();
  host.close();
  const lobby = guest.lastLobby();
  eq(lobby.hostId, guest.id, 'host passed to guest');
  eq(lobby.players.length, 1, 'host removed in lobby phase');
  eq(lobby.players[0].isHost, true, 'isHost updated');
  assert(guest.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.text === 'Host left'), 'leave notice');
  guest.send({ type: 'LEAVE_ROOM' });
  eq(relay.roomCount, 0, 'room destroyed when empty');
});

test('start: the input delay covers the slowest seat\'s round trip', 2, (relay) => {
  eq([[null, null], [40, 95], [100, null], [120, 20], [350, 20], [9000, 20]].map(inputDelayFor), [3, 3, 3, 4, 8, MAX_INPUT_DELAY_TICKS], 'ticks per round trip');
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  host.conn.pong();
  clock.t += 350;
  guest.conn.pong();
  guest.send({ type: 'PING', clientTime: 0, rttMs: 350 });
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  eq(host.ofType('START_MATCH')[0].config.inputDelayTicks, 8, 'the far seat sets it for everyone');
  eq(host.ofType('TICK').length, 8, 'as many ticks are pre-filled');
}, { now: () => clock.t });

for (const answers of [true, false]) test(`loop 218: a made-up ping does not slow down the start of a battle (${answers ? 'his line answers at once' : 'his line never answers'})`, 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  clock.t += 20;
  host.conn.pong();
  if (answers) guest.conn.pong();
  guest.send({ type: 'PING', clientTime: 0, rttMs: 10_000 });
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  eq(host.ofType('START_MATCH')[0].config.inputDelayTicks, DEFAULT_INPUT_DELAY_TICKS, 'orders are as quick as ever');
}, { now: () => clock.t });

test('start: needs minPlayers; START_MATCH config and pre-filled delay ticks', 2, (relay) => {
  const solo = new TestClient(relay);
  create(solo);
  solo.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  solo.send({ type: 'SET_READY', ready: true });
  eq(solo.ofType('START_MATCH').length, 0, 'one player cannot start with minPlayers=2');
  eq(solo.errors(), ['NOT_ENOUGH_NATIONS'], 'the readier is told why');

  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  host.send({ type: 'SET_READY', ready: true });
  eq(host.ofType('START_MATCH').length, 0, 'waits for everyone ready');
  guest.send({ type: 'SET_READY', ready: true });

  const hs = host.ofType('START_MATCH');
  const gs = guest.ofType('START_MATCH');
  eq(hs.length, 1, 'host START_MATCH');
  eq(gs.length, 1, 'guest START_MATCH');
  eq(hs[0].config, gs[0].config, 'identical config for everyone');
  const cfg = hs[0].config;
  eq(cfg.matchId, host.lastLobby().matchId, 'matchId is the room code');
  assert(Number.isInteger(cfg.matchSeed) && cfg.matchSeed >= 0 && cfg.matchSeed < 2 ** 32, 'uint32 seed');
  eq(cfg.inputDelayTicks, DEFAULT_INPUT_DELAY_TICKS, 'input delay');
  eq(
    cfg.players.map((p) => [p.id, p.slot, p.countryId]),
    [
      ['n-usa', 0, 'usa'],
      ['n-germany', 1, 'germany'],
    ],
    'nations sorted by slot',
  );
  eq(host.lastLobby().phase, 'in_game', 'phase in_game');
  for (const c of [host, guest]) {
    eq(
      c.ticks().map((t) => [t.tick, t.commands.length]),
      Array.from({ length: cfg.inputDelayTicks }, (_, t) => [t, 0]),
      'empty ticks 0..inputDelay-1',
    );
  }
  host.drain();
  host.send({ type: 'SELECT_COUNTRY', countryId: 'france' });
  host.send({ type: 'SET_READY', ready: false });
  eq(host.errors(), ['WRONG_PHASE', 'WRONG_PHASE'], 'lobby actions locked in game');
});

test('solo start with minPlayers=1 (MIN_PLAYERS=1 testing mode)', 1, (relay) => {
  const solo = new TestClient(relay);
  create(solo);
  solo.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  solo.send({ type: 'SET_READY', ready: true });
  eq(solo.ofType('START_MATCH').length, 1, 'starts alone');
  solo.drain();
  const d = DEFAULT_INPUT_DELAY_TICKS;
  solo.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [move(1)] });
  eq(
    solo.ticks().map((t) => t.tick),
    [d],
    'own submission flushes immediately',
  );
});

test('tick flush: waits for all, canonical order, relay stamps playerId and tick', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(2), move(1, { playerId: guest.id, tick: 999 })] });
  eq(host.ticks().length + guest.ticks().length, 0, 'no TICK until everyone submitted');
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(7)] });
  const ht = host.ticks();
  const gt = guest.ticks();
  eq(ht, gt, 'everyone receives the same bundle');
  eq(ht.length, 1, 'one TICK');
  eq(ht[0].tick, t, 'tick number');
  const cmds = ht[0].commands;
  for (const c of cmds) eq(c.tick, t, 'tick stamped');
  const byHost = cmds.filter((c) => c.playerId === host.id).map((c) => c.seq);
  const byGuest = cmds.filter((c) => c.playerId === guest.id).map((c) => c.seq);
  eq(byHost, [1, 2], 'spoofed playerId overwritten; seq order within a player');
  eq(byGuest, [7], 'guest command');
  const ids = cmds.map((c) => c.playerId);
  eq(ids, [...ids].sort(), 'commands grouped by playerId in code-unit order');
});

test('tick flush: out-of-order submissions flush consecutively; empty ticks still flush', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  for (const c of [host, guest]) c.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  for (const c of [host, guest]) c.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  eq(host.ticks().length, 0, 'gap at t blocks later ticks');
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(1)] });
  eq(
    host.ticks().map((m) => [m.tick, m.commands.length]),
    [
      [t, 1],
      [t + 1, 0],
      [t + 2, 0],
    ],
    'three ticks in order',
  );
});

test('tick submit rejects: past, duplicate, too far ahead, bad shape, wrong phase', 2, (relay) => {
  const lobbyOnly = lobbyOfTwo(relay);
  lobbyOnly.host.drain();
  lobbyOnly.host.send({ type: 'SUBMIT_COMMANDS', tick: 0, commands: [] });
  eq(lobbyOnly.host.errors(), ['WRONG_PHASE'], 'no submissions before the match');

  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  host.send({ type: 'SUBMIT_COMMANDS', tick: 0, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 61, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: 1.5, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: 'x' });
  eq(host.errors(), ['BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE'], 'bad submissions');
  eq(host.ticks().length, 0, 'nothing broadcast');
  host.drain();

  // A malformed command list is recorded as an empty submission (the tick still flushes).
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(1), { type: 'NOT_A_COMMAND', seq: 2 }] });
  eq(guest.errors(), ['BAD_MESSAGE'], 'malformed command reported');
  eq(host.ticks().map((m) => [m.tick, m.commands.length]), [[t, 0]], 'tick flushed empty');

  // Relay-only commands (SEAT_LEFT) are never accepted from a client.
  guest.drain();
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [{ type: 'SEAT_LEFT', seq: 1, seat: host.id }] });
  eq(guest.errors(), ['BAD_MESSAGE'], 'client SEAT_LEFT rejected');
  eq(guest.ticks().map((m) => [m.tick, m.commands.length]), [[t + 1, 0]], 'SEAT_LEFT never forwarded');

  // Too many commands.
  guest.drain();
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  const flood = Array.from({ length: MAX_COMMANDS_PER_TICK + 1 }, (_, i) => move(i + 1));
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: flood });
  eq(guest.errors(), ['BAD_MESSAGE'], 'flood rejected');
  eq(guest.ticks().map((m) => [m.tick, m.commands.length]), [[t + 2, 0]], 'flood tick flushed empty');
});

test('per-seat submit budget: an id / byte flood is dropped, a split one passes (polish loop 31)', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  const bigMove = (seq: number, base: number) =>
    move(seq, { unitIds: Array.from({ length: 256 }, (_, i) => 100_000 + base + i) });
  // 35 MOVEs of 256 six-digit ids (~65 KB): within the 64-command cap, far past the id budget.
  const flood = Array.from({ length: 35 }, (_, i) => bigMove(i + 1, i * 256));
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: flood });
  eq(guest.errors(), ['BAD_MESSAGE'], 'id flood rejected');
  const ticks = host.ticks();
  eq(ticks.map((m) => [m.tick, m.commands.length]), [[t, 0]], 'id flood tick flushed empty');
  assert(JSON.stringify(ticks[0]).length < MAX_COMMAND_BYTES_PER_TICK, 'broadcast TICK stays under the byte cap');
  // Byte budget alone: many id-free commands with long strings.
  guest.drain();
  host.drain();
  const longStr = 'x'.repeat(200);
  const wordy = Array.from({ length: MAX_COMMANDS_PER_TICK }, (_, i) => ({ type: 'BUILD_UNIT', seq: i, producerId: 1, unitTypeId: longStr, count: 1 }));
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: wordy });
  eq(guest.errors(), ['BAD_MESSAGE'], 'byte flood rejected');
  eq(host.ticks().map((m) => [m.tick, m.commands.length]), [[t + 1, 0]], 'byte flood tick flushed empty');
  // A real client's LockstepLoop splits the same orders so every submission fits the budget.
  guest.drain();
  host.drain();
  const sent: { tick: number; commands: object[] }[] = [];
  const sim = new Simulation(config);
  const fed: TickMsg[] = Array.from({ length: 40 }, (_, i) => ({ type: 'TICK', tick: i, commands: [] }));
  const loop = new LockstepLoop(sim, {
    drainTicks: () => fed.splice(0),
    submit: (tick, commands) => void sent.push({ tick, commands }),
    ack: () => {},
  }, guest.id);
  for (let i = 0; i < 35; i++) {
    const { seq: _seq, ...c } = bigMove(0, i * 256) as Record<string, unknown>;
    void _seq;
    loop.issue(c as never);
  }
  loop.stepAvailable(40);
  const total = sent.reduce((n, s) => n + s.commands.length, 0);
  eq(total, 35, 'every order eventually submitted');
  for (const s of sent) {
    assert(s.commands.reduce((n: number, c) => n + commandIdCount(c), 0) <= MAX_COMMAND_IDS_PER_TICK, 'client submission within id budget');
    assert(JSON.stringify(s.commands).length <= MAX_COMMAND_BYTES_PER_TICK, 'client submission within byte budget');
  }
  const first = sent.find((s) => s.commands.length > 0)!;
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: first.commands });
  eq(guest.errors(), [], 'a split submission is accepted');
  eq(host.ticks().map((m) => [m.tick, m.commands.length]), [[t + 2, first.commands.length]], 'split submission forwarded');
});

test('disconnect mid-match: player kept as disconnected, no longer waited on', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(1)] });
  eq(host.ticks().length, 0, 'waiting on guest');
  guest.close();
  eq(host.ticks().map((m) => m.tick), [t], 'pending tick flushes once the guest is gone');
  const lobby = host.lastLobby();
  eq(
    lobby.players.map((p) => [p.id, p.connected]),
    [
      [host.id, true],
      [guest.id, false],
    ],
    'guest stays in the roster, disconnected',
  );
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.text === 'Guest left'), 'leave notice');
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  eq(host.ticks().map((m) => m.tick), [t, t + 1], 'solo host keeps advancing');
  host.close();
  eq(relay.roomCount, 0, 'room destroyed when the last socket leaves');
});

test('TICK_ACK: matching checksums are silent; differing ones broadcast DESYNC with parts', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  // Advance past the first two hash boundaries.
  const last = 2 * STATE_HASH_INTERVAL_TICKS;
  for (let tick = t; tick <= last; tick++) {
    host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    guest.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  }
  eq(host.ticks().at(-1)?.tick, last, 'flushed through the boundary');
  // A match without AI seats acks SIM_HASH_PART_COUNT parts (no trailing 'ai', M2.5).
  const parts = STATE_HASH_PARTS.slice(0, SIM_HASH_PART_COUNT).map((_, i) => i + 1);
  const b1 = STATE_HASH_INTERVAL_TICKS;
  host.send({ type: 'TICK_ACK', tick: b1, checksum: 42, parts });
  guest.send({ type: 'TICK_ACK', tick: b1, checksum: 42, parts });
  host.send({ type: 'TICK_ACK', tick: b1 + 1, checksum: 1 });
  guest.send({ type: 'TICK_ACK', tick: b1 + 1, checksum: 2 });
  eq(host.ofType('DESYNC').length, 0, 'agreeing or non-boundary acks raise nothing');

  const b2 = 2 * STATE_HASH_INTERVAL_TICKS;
  const otherParts = [...parts];
  otherParts[1] += 100;
  host.send({ type: 'TICK_ACK', tick: b2, checksum: 1, parts });
  eq(host.ofType('DESYNC').length, 0, 'waits for every connected player');
  guest.send({ type: 'TICK_ACK', tick: b2, checksum: 2, parts: otherParts });
  const ds = host.ofType('DESYNC');
  eq(ds.length, 1, 'one DESYNC');
  eq(guest.ofType('DESYNC'), ds, 'broadcast to everyone');
  eq(ds[0].tick, b2, 'desync tick');
  eq(ds[0].checksums, { [host.id]: 1, [guest.id]: 2 }, 'checksums per player');
  eq(ds[0].divergedParts, [STATE_HASH_PARTS[1]], 'diverged part named');
}, NO_PACING);

test('chat: sanitized, broadcast, rate limited', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  guest.drain();
  host.drain();
  host.send({ type: 'CHAT', text: '   ' });
  for (let i = 0; i < 6; i++) host.send({ type: 'CHAT', text: `line ${i}` });
  const lines = guest.ofType('CHAT_MESSAGE').map((m) => m.text);
  eq(lines, ['line 0', 'line 1', 'line 2', 'line 3', 'line 4'], 'five lines, blank dropped');
  eq(host.errors(), ['RATE_LIMITED'], 'sixth line rate limited');
});

test('heartbeat: a socket that never pongs is terminated and leaves its room', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  eq([host.ws.pings, guest.ws.pings], [1, 1], 'pinged on arrival');
  relay.heartbeat();
  eq([host.ws.pings, guest.ws.pings], [2, 2], 'and with the heartbeat');
  host.conn.pong();
  guest.drain();
  relay.heartbeat();
  eq(guest.ws.readyState, SOCKET_CLOSED, 'silent guest terminated');
  eq(host.lastLobby().players.map((p) => p.id), [host.id], 'guest removed from the lobby');
  eq(host.ws.readyState, SOCKET_OPEN, 'responsive host kept');
});

test('PING: PONG echoes clientTime; reported RTT shown in the lobby', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  guest.drain();
  host.send({ type: 'PING', clientTime: 1234, rttMs: 48.6 });
  const pong = host.ofType('PONG');
  eq(pong.length, 1, 'one PONG');
  eq(pong[0].clientTime, 1234, 'clientTime echoed');
  eq(guest.lastLobby().players.find((p) => p.id === host.id)?.pingMs, 49, 'rounded RTT broadcast');
});

// --- M2.3 nations as join targets ---

/** `n` clients in one room (the first hosts it, with `settings`). */
function room(relay: Relay, n: number, settings?: Record<string, unknown>, addresses?: string[]): TestClient[] {
  const cs = Array.from({ length: n }, (_, i) => new TestClient(relay, addresses?.[i]));
  create(cs[0], 'P0', settings);
  const code = cs[0].lastLobby().matchId;
  cs.slice(1).forEach((c, i) => join(c, code, `P${i + 1}`));
  return cs;
}
const pick = (c: TestClient, countryId: string | null) => c.send({ type: 'SELECT_COUNTRY', countryId });
/** [countryId, slot] per seat, in join order. */
const seatsView = (c: TestClient) => c.lastLobby().players.map((p) => [p.name, p.countryId, p.slot]);

test('M2.3: join, switch and leave free nation slots (first seat takes the lowest free slot)', 2, (relay) => {
  const [a, b, c, d] = room(relay, 4, { mapId: 'random', maxPlayers: 4, maxSeatsPerNation: 1 });
  pick(a, 'usa');
  pick(b, 'germany');
  pick(c, 'china');
  eq(seatsView(a), [['P0', 'usa', 0], ['P1', 'germany', 1], ['P2', 'china', 2], ['P3', null, -1]], 'joins take slots 0,1,2');

  // Switch: B leaves germany (slot 1 freed) and founds japan in the lowest free slot.
  pick(b, 'japan');
  eq(seatsView(a)[1], ['P1', 'japan', 1], 'switch reuses the freed slot');
  pick(d, 'germany');
  eq(seatsView(a)[3], ['P3', 'germany', 3], 'germany joinable again after its last seat left');

  // Leave a nation (null): A's slot 0 is freed; switching into a held nation is NATION_FULL.
  pick(a, null);
  eq(seatsView(a)[0], ['P0', null, -1], 'leaving a nation clears country and slot');
  a.drain();
  pick(a, 'china');
  eq(a.errors(), ['NATION_FULL'], 'a nation seats one human with maxSeatsPerNation 1');
  pick(a, 'brazil');
  eq(seatsView(a)[0], ['P0', 'brazil', 0], 'slot 0 reused');

  // Leaving the room frees the nation (and its slot 2) too.
  c.send({ type: 'LEAVE_ROOM' });
  const e = new TestClient(relay);
  join(e, a.lastLobby().matchId, 'P4');
  pick(e, 'china');
  eq(seatsView(a)[3], ['P4', 'china', 2], "the leaver's nation and slot are free again");
});

test('M2.3: NO_SPAWN when the map has no spawn left for another nation; MAP_TOO_SMALL counts nations', 2, (relay) => {
  const cs = room(relay, 5, { mapId: 'random', maxPlayers: 5, maxSeatsPerNation: 1 });
  const [p0, p1, p2, p3, p4] = cs;
  ['usa', 'germany', 'china', 'japan', 'russia'].forEach((cid, i) => pick(cs[i], cid));
  p0.drain();
  p0.send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'usa' } });
  eq(p0.errors(), ['MAP_TOO_SMALL'], '5 nations do not fit 4 spawns');

  // With 4 nations (one seat without a nation) the 4-spawn map is allowed although 5 humans are in.
  pick(p4, null);
  p0.drain();
  p0.send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'usa' } });
  eq(p0.errors(), [], 'nations, not humans, are counted');
  eq(p0.lastLobby().settings.mapId, 'usa', 'map applied');
  eq(p0.lastLobby().players.length, 5, 'five humans kept');

  p4.drain();
  pick(p4, 'russia');
  eq(p4.errors(), ['NO_SPAWN'], 'a fifth nation has no spawn');
  pick(p4, 'usa');
  eq(p4.errors(), ['NO_SPAWN', 'NATION_FULL'], 'an existing nation is full instead');
  eq(seatsView(p0)[4], ['P4', null, -1], 'still nationless');

  // A seat switching nations frees its own spawn first, so switching never hits NO_SPAWN.
  p3.drain();
  pick(p3, 'russia');
  eq(p3.errors(), [], 'switch on a full map');
  eq(seatsView(p0)[3], ['P3', 'russia', 3], 'same slot');

  // Once a nation is released, its spawn is free for a new one.
  pick(p2, null);
  pick(p4, 'brazil');
  eq(seatsView(p0)[4], ['P4', 'brazil', 2], 'freed spawn taken');
  eq(p1.errors(), [], 'bystander saw no errors');
});

test('M2.3: a smaller map renumbers nation slots past its spawns', 2, (relay) => {
  const cs = room(relay, 6, { mapId: 'random', maxPlayers: 6 });
  ['usa', 'germany', 'china', 'japan', 'russia', 'brazil'].forEach((cid, i) => pick(cs[i], cid));
  for (const i of [1, 2, 3, 4]) pick(cs[i], null);
  eq(seatsView(cs[0]).filter((v) => v[1]).map((v) => v[2]), [0, 5], 'nations at slots 0 and 5');
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'usa' } });
  eq(cs[0].errors(), [], 'two nations fit');
  eq(seatsView(cs[0]).filter((v) => v[1]).map((v) => [v[1], v[2]]), [['usa', 0], ['brazil', 1]], 'renumbered in order');
});

test(
  'M2.3 / M4.1: NOT_PLAYABLE for a defined but unplayable country (the real playable list)',
  2,
  (relay) => {
    assert(!isPlayableCountryId('atlantis'), 'unknown ids are not playable');
    const [a] = room(relay, 1);
    pick(a, 'brazil');
    pick(a, 'atlantis');
    eq(a.errors(), ['NOT_PLAYABLE', 'UNKNOWN_COUNTRY'], 'error codes');
    eq(seatsView(a), [['P0', null, -1]], 'not joined');
    pick(a, 'usa');
    eq(seatsView(a), [['P0', 'usa', 0]], 'playable nation joined');
  },
  REAL_PLAYABLE,
);

test(
  'M4.1: humans may join exactly PLAYABLE_COUNTRY_IDS; the former nations stay AI-only',
  2,
  (relay) => {
    const unplayable = COUNTRY_IDS.filter((id) => !PLAYABLE_COUNTRY_IDS.includes(id));
    eq(unplayable, ['australia', 'brazil', 'germany', 'japan'], 'former nations (design (e))');
    const [a] = room(relay, 1, { mapId: 'random' });
    for (const id of unplayable) {
      pick(a, id);
      eq(a.errors(), ['NOT_PLAYABLE'], `${id} cannot be joined`);
      a.drain();
    }
    for (const id of PLAYABLE_COUNTRY_IDS) {
      pick(a, id);
      eq(a.errors(), [], `${id} can be joined`);
      eq(seatsView(a)[0][1], id, `joined ${id}`);
    }
    a.send({ type: 'UPDATE_SETTINGS', settings: { aiNations: [{ countryId: 'germany', difficulty: 'normal' }] } });
    eq(a.errors(), [], 'an unplayable country is still a valid AI nation');
    eq(a.lastLobby().settings.aiNations.map((n) => n.countryId), ['germany'], 'AI nation kept');
  },
  REAL_PLAYABLE,
);

test('M2.3: 2-nation start config lists nations (n-<country>) and their seats; the sim accepts it', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  eq(
    config.players,
    [
      { id: 'n-usa', name: 'Host', slot: 0, countryId: 'usa' },
      { id: 'n-germany', name: 'Guest', slot: 1, countryId: 'germany' },
    ],
    'nations',
  );
  eq(
    config.seats,
    [
      { id: host.id, name: 'Host', nationId: 'n-usa', roles: ALL_ROLES, order: 0, kind: 'human' },
      { id: guest.id, name: 'Guest', nationId: 'n-germany', roles: ALL_ROLES, order: 0, kind: 'human' },
    ],
    'seats',
  );

  // Every client builds the sim from this config; seats are explicit (not implicit) and commands
  // stamped with a seat id act for that seat's nation only.
  const sim = new Simulation(config);
  eq(
    sim.state.seats.map((s) => [s.id, sim.state.players[s.nationIndex].id, s.roles, s.implicit]).sort(),
    [
      [host.id, 'n-usa', ALL_ROLES, false],
      [guest.id, 'n-germany', ALL_ROLES, false],
    ].sort(),
    'sim seats',
  );
  const usaUnit = sim.state.entities.find((e) => e.ownerId === 'n-usa' && e.kind === 'unit');
  assert(usaUnit, 'n-usa has starting units');
  const t = config.inputDelayTicks;
  const target = { x: 2, y: 2 };
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(1, { unitIds: [usaUnit.id], target })] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(1, { unitIds: [usaUnit.id], target })] });
  for (const m of host.ticks()) if (m.tick > sim.tick) {
    while (sim.tick + 1 < m.tick) sim.step([]);
    sim.step(m.commands);
  }
  eq(sim.tick, t, 'stepped through the relayed tick');
  const lastCmd = (id: string) => sim.state.seats.find((s) => s.id === id)!.lastCommandTick;
  eq([lastCmd(host.id), lastCmd(guest.id)], [t, t], 'both seats issued');
  eq(sim.state.entities.find((e) => e.id === usaUnit.id)?.order !== 'idle', true, "the host's MOVE ordered its nation's unit");
});

test('M2.3: feed reports name nations; seat ids are not in the roster', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const { host, guest } = startTwo(relay);
  watcher.drain();
  for (const c of [host, guest]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: guest.id }] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'a seat id is not a sim player');
  for (const c of [host, guest]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-germany' }] });
  const ev = watcher.ofType('FEED_EVENT').map((m) => m.event);
  eq(ev.map((e) => [e.kind, e.target]), [['player_defeated', { name: 'Guest', countryId: 'germany' }]], 'nation event published');
});

test('M2.3: NOT_ENOUGH_NATIONS only for the readier that completes the room', 3, (relay) => {
  const [a, b] = room(relay, 2);
  pick(a, 'usa');
  pick(b, 'germany');
  a.send({ type: 'SET_READY', ready: true });
  b.drain();
  b.send({ type: 'SET_READY', ready: true });
  eq(a.errors(), [], 'not told: someone was still unready');
  eq(b.errors(), ['NOT_ENOUGH_NATIONS'], '2 nations < 3');
  eq(b.lastLobby().phase, 'waiting', 'still waiting');
});

// --- M2.4 blocs at start ---

/** Seats 0..n-1 join `countries` in order (slots 0..n-1) in a room with `settings`. */
function nationsRoom(relay: Relay, countries: string[], settings: Record<string, unknown>): TestClient[] {
  const cs = room(relay, countries.length, { mapId: 'random', maxPlayers: countries.length, ...settings });
  countries.forEach((cid, i) => pick(cs[i], cid));
  return cs;
}
function readyAll(cs: TestClient[]): MatchConfig {
  for (const c of cs) c.send({ type: 'SET_READY', ready: true });
  const starts = cs[0].ofType('START_MATCH');
  assert(starts.length === 1, 'one START_MATCH');
  return starts[0].config;
}
/** Nation id -> the sim's starting allianceId, built from the relayed config. */
function simAlliances(config: MatchConfig): Record<string, number> {
  const sim = new Simulation(config);
  return Object.fromEntries(sim.state.players.map((p) => [p.id, p.allianceId]));
}

test('M2.4: BLOCS data: each country in at most one bloc; non-aligned partners have no bloc', 2, () => {
  const listed = [...BLOCS.flatMap((b) => [...b.superpowers, ...b.partners]), ...NONALIGNED_PARTNERS];
  eq(new Set(listed).size, listed.length, 'no country listed twice');
  eq(new Set(BLOCS.map((b) => b.id)).size, BLOCS.length, 'bloc ids unique');
  for (const b of BLOCS) for (const c of [...b.superpowers, ...b.partners]) eq(blocOf(c), b.id, `blocOf(${c})`);
  for (const c of NONALIGNED_PARTNERS) eq(blocOf(c), null, `blocOf(${c})`);
  eq(blocOf('atlantis'), null, 'unknown country');
  // Every defined country except the non-aligned ones starts in some bloc.
  for (const c of COUNTRY_IDS) if (!NONALIGNED_PARTNERS.includes(c)) assert(blocOf(c) !== null, `${c} has a bloc`);
});

test("M2.4: diplomacy setting: default 'off', host sets a valid mode, junk ignored; preview only for blocs/locked", 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  eq(host.lastLobby().settings.diplomacy, 'off', "default 'off'");
  eq(host.lastLobby().blocPreview, null, 'no preview when off');
  guest.send({ type: 'UPDATE_SETTINGS', settings: { diplomacy: 'blocs' } });
  eq(guest.errors(), ['NOT_HOST'], 'guest cannot change diplomacy');
  host.send({ type: 'UPDATE_SETTINGS', settings: { diplomacy: 'open' } });
  eq(host.lastLobby().settings.diplomacy, 'open', 'open applied');
  eq(host.lastLobby().blocPreview, null, "no preview in 'open'");
  host.send({ type: 'UPDATE_SETTINGS', settings: { diplomacy: 'chaos' } });
  eq(host.lastLobby().settings.diplomacy, 'open', 'unknown mode ignored');
  host.send({ type: 'UPDATE_SETTINGS', settings: { diplomacy: 'locked' } });
  const preview = host.lastLobby().blocPreview;
  eq(preview, { cap: 0, nations: [], solo: [] }, 'empty preview without nations');
  const other = new TestClient(relay);
  create(other, 'Other', { diplomacy: 'blocs' });
  eq(other.lastLobby().settings.diplomacy, 'blocs', 'CREATE_ROOM settings accept diplomacy');
});

test('M2.4: changing the diplomacy mode unreadies every seat; other setting changes do not', 3, (relay) => {
  const cs = nationsRoom(relay, ['usa', 'united_kingdom', 'china'], {});
  cs[1].send({ type: 'SET_READY', ready: true });
  cs[2].send({ type: 'SET_READY', ready: true });
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { maxPlayers: 3 } });
  eq(cs[0].lastLobby().players.map((p) => p.ready), [false, true, true], 'no-op mode keeps readiness');
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { diplomacy: 'blocs' } });
  eq(cs[0].lastLobby().players.map((p) => p.ready), [false, false, false], 'mode change unreadies all');
  // The host readying alone cannot start a 'blocs' match the others readied for as 'off'.
  cs[0].send({ type: 'SET_READY', ready: true });
  eq(cs[0].ofType('START_MATCH').length, 0, 'no start');
});

test("M2.4: 'off' start config has no diplomacy and no blocIds (today's free-for-all)", 2, (relay) => {
  const cs = nationsRoom(relay, ['usa', 'united_kingdom'], {});
  const config = readyAll(cs);
  eq(config.diplomacy, undefined, 'no diplomacy field');
  eq(config.players.map((p) => 'blocId' in p), [false, false], 'no blocId fields');
  eq(simAlliances(config), { 'n-usa': 0, 'n-united_kingdom': 1 }, 'bloc mates start solo');
});

test("M2.4: 'blocs' start config carries blocIds from BLOCS; the sim groups bloc mates", 2, (relay) => {
  const cs = nationsRoom(relay, ['usa', 'china', 'united_kingdom', 'brazil', 'russia'], { diplomacy: 'blocs' });
  const preview = cs[0].lastLobby().blocPreview;
  eq(preview?.cap, 3, 'cap (5 + 1) >> 1');
  eq(preview?.solo, [], 'nobody over the cap');
  const config = readyAll(cs);
  eq(config.diplomacy, 'blocs', 'diplomacy copied');
  eq(
    config.players.map((p) => [p.countryId, p.slot, p.blocId]),
    [
      ['usa', 0, 'atlantic_pacific'],
      ['china', 1, 'eurasian'],
      ['united_kingdom', 2, 'atlantic_pacific'],
      ['brazil', 3, null],
      ['russia', 4, 'eurasian'],
    ],
    'blocIds by slot',
  );
  eq(
    simAlliances(config),
    { 'n-usa': 0, 'n-china': 1, 'n-united_kingdom': 0, 'n-brazil': 3, 'n-russia': 1 },
    'sim starting alliances',
  );
});

test('M2.4: the cap preview names the highest-slot excess member, matching the sim (locked)', 2, (relay) => {
  // 4 nations: cap 2. Atlantic–Pacific has 3 members; germany (slot 3) is the highest-slot one.
  const cs = nationsRoom(relay, ['usa', 'united_kingdom', 'china', 'germany'], { diplomacy: 'locked' });
  const preview = cs[0].lastLobby().blocPreview!;
  eq(preview.cap, 2, 'cap');
  eq(preview.solo, ['germany'], 'highest-slot excess member starts solo');
  eq(
    preview.nations.map((n) => [n.countryId, n.slot, n.blocId]),
    [
      ['usa', 0, 'atlantic_pacific'],
      ['united_kingdom', 1, 'atlantic_pacific'],
      ['china', 2, 'eurasian'],
      ['germany', 3, 'atlantic_pacific'],
    ],
    'preview nations by slot',
  );
  // A guest sees the same preview.
  eq(cs[3].lastLobby().blocPreview, preview, 'broadcast to every seat');
  const config = readyAll(cs);
  eq(config.diplomacy, 'locked', 'locked copied');
  const al = simAlliances(config);
  eq(al, { 'n-usa': 0, 'n-united_kingdom': 0, 'n-china': 2, 'n-germany': 3 }, 'sim agrees: germany solo');
  // Cut by the cap = the sim left it outside the group its bloc's first (lowest-slot) member founded.
  config.players.forEach((n, i) => {
    const founder = config.players.findIndex((q) => q.blocId === n.blocId);
    const cut = n.blocId != null && founder < i && al[n.id] !== al[config.players[founder].id];
    eq(cut, preview.solo.includes(n.countryId), `preview vs sim for ${n.countryId}`);
  });
});

test('M2.4: host REORDER_SLOTS permutes the used slots, unreadies moved seats, changes who starts solo', 2, (relay) => {
  const cs = room(relay, 4, { mapId: 'random', maxPlayers: 4, diplomacy: 'blocs' });
  ['usa', 'united_kingdom', 'russia', 'germany'].forEach((cid, i) => pick(cs[i], cid));
  cs[2].send({ type: 'SET_READY', ready: true });
  cs[3].send({ type: 'SET_READY', ready: true });
  eq(cs[0].lastLobby().blocPreview?.solo, ['germany'], 'germany solo before the reorder');
  for (const c of cs) c.drain();

  // Guests cannot reorder; bad permutations are rejected.
  cs[1].send({ type: 'REORDER_SLOTS', order: ['germany', 'usa', 'united_kingdom', 'russia'] });
  eq(cs[1].errors(), ['NOT_HOST'], 'host only');
  for (const order of [
    ['germany', 'usa', 'united_kingdom'],
    ['germany', 'usa', 'united_kingdom', 'china'],
    ['germany', 'germany', 'usa', 'united_kingdom'],
    'germany',
    ['germany', 'usa', 'united_kingdom', 'russia', 'brazil'],
  ]) cs[0].send({ type: 'REORDER_SLOTS', order });
  eq(cs[0].errors(), Array(5).fill('BAD_MESSAGE'), 'not a permutation of the joined nations');
  eq(cs[0].ofType('LOBBY_STATE').length, 0, 'rejected reorders change nothing');

  cs[0].send({ type: 'REORDER_SLOTS', order: ['germany', 'usa', 'russia', 'united_kingdom'] });
  const lobby = cs[0].lastLobby();
  eq(
    lobby.players.map((p) => [p.countryId, p.slot, p.ready]),
    [
      ['usa', 1, false],
      ['united_kingdom', 3, false],
      ['russia', 2, true],
      ['germany', 0, false],
    ],
    'slots permuted; only moved seats unreadied (russia kept slot 2 and stays ready)',
  );
  eq(lobby.blocPreview?.solo, ['united_kingdom'], 'now the UK is the highest-slot excess member');

  const config = readyAll(cs);
  eq(config.players.map((p) => [p.countryId, p.slot]), [['germany', 0], ['usa', 1], ['russia', 2], ['united_kingdom', 3]], 'config by new slot');
  eq(simAlliances(config), { 'n-germany': 0, 'n-usa': 0, 'n-russia': 2, 'n-united_kingdom': 3 }, 'sim agrees');
  cs[0].drain();
  cs[0].send({ type: 'REORDER_SLOTS', order: ['usa', 'germany', 'russia', 'united_kingdom'] });
  eq(cs[0].errors(), ['WRONG_PHASE'], 'not once started');
});

test("M2.4: diplomacy commands are dropped in 'off' rooms (other commands kept) and relayed otherwise", 2, (relay) => {
  const propose = (seq: number) => ({ type: 'PROPOSE_ALLIANCE', seq, to: 'n-united_kingdom' });
  const leave = (seq: number) => ({ type: 'LEAVE_ALLIANCE', seq });
  for (const diplomacy of ['off', 'open'] as const) {
    const cs = nationsRoom(relay, ['usa', 'united_kingdom'], { diplomacy });
    const config = readyAll(cs);
    for (const c of cs) c.drain();
    const t = config.inputDelayTicks;
    cs[0].send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [propose(1), move(2), leave(3)] });
    cs[1].send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [{ type: 'RESPOND_ALLIANCE', seq: 1, from: 'n-usa', accept: true }] });
    const tick = cs[0].ticks().find((m) => m.tick === t);
    assert(tick, `tick ${t} flushed (${diplomacy})`);
    if (diplomacy === 'off') {
      eq(tick.commands.map((c) => c.type), ['MOVE'], 'only the MOVE survives');
      eq(cs[0].errors(), ['BAD_MESSAGE'], 'sender told');
      eq(cs[1].errors(), ['BAD_MESSAGE'], 'responder told');
    } else {
      eq(tick.commands.map((c) => c.type).sort(), ['LEAVE_ALLIANCE', 'MOVE', 'PROPOSE_ALLIANCE', 'RESPOND_ALLIANCE'], 'all relayed');
      eq([...cs[0].errors(), ...cs[1].errors()], [], 'no errors');
    }
    for (const c of cs) c.close();
  }
});

// --- M2.5 online AI nations ---

const setAI = (c: TestClient, aiNations: unknown) => c.send({ type: 'UPDATE_SETTINGS', settings: { aiNations } });

test('M2.5: aiNations setting: default empty, host only, junk dropped, a change unreadies everyone', 8, (relay) => {
  const cs = room(relay, 2, { mapId: 'random' });
  eq(cs[0].lastLobby().settings.aiNations, [], 'default: no AI nations');
  pick(cs[0], 'usa');
  pick(cs[1], 'united_kingdom');
  for (const c of cs) c.send({ type: 'SET_READY', ready: true });
  for (const c of cs) c.drain(); // minPlayers 8: the readier heard NOT_ENOUGH_NATIONS
  setAI(cs[1], [{ countryId: 'russia', difficulty: 'hard' }]);
  eq(cs[1].errors(), ['NOT_HOST'], 'host only');
  setAI(cs[0], [
    { countryId: 'russia', difficulty: 'hard' },
    { countryId: 'atlantis', difficulty: 'hard' },
    { countryId: 'russia', difficulty: 'easy' },
    { countryId: 'china', difficulty: 'godlike' },
    5,
    null,
    { difficulty: 'easy' },
  ]);
  const lobby = cs[0].lastLobby();
  eq(lobby.settings.aiNations, [{ countryId: 'russia', difficulty: 'hard' }, { countryId: 'china', difficulty: 'normal' }], 'sanitized');
  eq(lobby.players.map((p) => p.ready), [false, false], 'a new AI line-up unreadies every seat');
  for (const c of cs) c.send({ type: 'SET_READY', ready: true });
  for (const c of cs) c.drain();
  setAI(cs[0], [{ countryId: 'russia', difficulty: 'hard' }, { countryId: 'china', difficulty: 'normal' }]);
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { maxPlayers: 3 } });
  eq(cs[0].lastLobby().players.map((p) => p.ready), [true, true], 'the same line-up or other settings keep readiness');
  setAI(cs[0], []);
  eq(cs[0].lastLobby().settings.aiNations, [], 'cleared');
  eq(cs[0].errors(), [], 'no errors for the host');
});

test('M2.5: AI nations hold their nation and a spawn: NATION_FULL both ways, NO_SPAWN / MAP_TOO_SMALL count them', 2, (relay) => {
  const cs = room(relay, 2, { mapId: 'deu' }); // 4 spawns
  pick(cs[0], 'usa');
  setAI(cs[0], [{ countryId: 'usa', difficulty: 'hard' }]);
  eq(cs[0].errors(), ['NATION_FULL'], 'a joined nation cannot become an AI nation');
  eq(cs[0].lastLobby().settings.aiNations, [], 'unchanged');
  cs[0].drain();
  setAI(cs[0], ['russia', 'china', 'germany'].map((countryId) => ({ countryId, difficulty: 'easy' })));
  eq(cs[0].errors(), [], '1 human + 3 AI nations fit 4 spawns');
  pick(cs[1], 'russia');
  eq(cs[1].errors(), ['NATION_FULL'], 'an AI nation cannot be joined');
  cs[1].drain();
  pick(cs[1], 'japan');
  eq(cs[1].errors(), ['NO_SPAWN'], 'AI nations hold spawns');
  eq(cs[0].lastLobby().players[1].countryId, null, 'guest has no nation');
  setAI(cs[0], ['russia', 'china', 'germany', 'japan'].map((countryId) => ({ countryId, difficulty: 'easy' })));
  eq(cs[0].errors(), ['NO_SPAWN'], 'a 4th AI nation does not fit');
  cs[0].drain();
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'random' } });
  setAI(cs[0], ['russia', 'china', 'germany', 'japan'].map((countryId) => ({ countryId, difficulty: 'easy' })));
  eq(cs[0].errors(), [], 'it fits the 8-spawn map');
  cs[0].send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'deu' } });
  eq(cs[0].errors(), ['MAP_TOO_SMALL'], 'a smaller map counts AI nations');
  eq(cs[0].lastLobby().settings.mapId, 'random', 'map unchanged');

  // CREATE_ROOM keeps at most spawns - 1 AI nations (room for the host's nation).
  const solo = new TestClient(relay);
  create(solo, 'Solo', { mapId: 'deu', aiNations: ['russia', 'china', 'germany', 'japan', 'brazil'].map((countryId) => ({ countryId, difficulty: 'hard' })) });
  eq(solo.lastLobby().settings.aiNations.map((n) => n.countryId), ['russia', 'china', 'germany'], 'capped to 3 on a 4-spawn map');
});

test('M2.5: a non-playable country may be an AI nation (humans still get NOT_PLAYABLE)', 2, (relay) => {
  const cs = room(relay, 2, { mapId: 'random' });
  setAI(cs[0], [{ countryId: 'brazil', difficulty: 'normal' }]);
  eq(cs[0].lastLobby().settings.aiNations, [{ countryId: 'brazil', difficulty: 'normal' }], 'accepted as an AI nation');
  pick(cs[1], 'germany');
  eq(cs[1].errors(), ['NOT_PLAYABLE'], 'humans cannot join it');
}, { isPlayable: (c) => c !== 'brazil' && c !== 'germany' });

test('M2.5: one human plus AI nations starts an online match; AI nations fill free slots with kind ai seats', 2, (relay) => {
  const host = new TestClient(relay);
  const ai = [
    { countryId: 'russia', difficulty: 'hard' },
    { countryId: 'china', difficulty: 'easy' },
  ];
  create(host, 'Host', { mapId: 'random', aiNations: ai });
  pick(host, 'usa');
  const preview = host.lastLobby();
  eq(preview.blocPreview, null, "no preview in 'off' rooms");
  host.send({ type: 'SET_READY', ready: true });
  const starts = host.ofType('START_MATCH');
  eq(starts.length, 1, 'started with one human');
  const config = starts[0].config;
  eq(
    config.players,
    [
      { id: 'n-usa', name: 'Host', slot: 0, countryId: 'usa' },
      { id: 'n-russia', name: 'Bastion · Ruthless AI', slot: 1, countryId: 'russia', control: 'ai', aiDifficulty: 'hard' },
      { id: 'n-china', name: 'Ironside · Recruit AI', slot: 2, countryId: 'china', control: 'ai', aiDifficulty: 'easy' },
    ],
    'nations by slot',
  );
  eq(
    config.seats,
    [
      { id: host.id, name: 'Host', nationId: 'n-usa', roles: ALL_ROLES, order: 0, kind: 'human' },
      { id: 'ai-russia', name: 'Bastion · Ruthless AI', nationId: 'n-russia', roles: ALL_ROLES, order: 0, kind: 'ai' },
      { id: 'ai-china', name: 'Ironside · Recruit AI', nationId: 'n-china', roles: ALL_ROLES, order: 0, kind: 'ai' },
    ],
    'AI seats in the config',
  );
  eq(hashPartCount(config), STATE_HASH_PARTS.length, "acks carry the 'ai' part");
  const sim = new Simulation(config);
  eq(
    sim.state.seats.map((x) => [x.id, x.kind, x.implicit]),
    [['ai-china', 'ai', false], ['ai-russia', 'ai', false], [host.id, 'human', false]].sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)),
    'the sim keeps every seat',
  );
  eq(LocalAIDriver.seatsOf(sim), [{ seatId: 'ai-china', difficulty: 'easy' }, { seatId: 'ai-russia', difficulty: 'hard' }], 'clients drive both AI seats');
  eq(sim.stateHashParts().length, STATE_HASH_PARTS.length, 'the sim hashes the ai part');
});

test('M2.5: AI nations count toward MIN_NATIONS; a guest takes a lower slot than the AI nations', 3, (relay) => {
  const cs = room(relay, 2, { mapId: 'random', aiNations: [{ countryId: 'russia', difficulty: 'normal' }] });
  pick(cs[0], 'usa');
  cs[0].send({ type: 'SET_READY', ready: true });
  cs[1].send({ type: 'SET_READY', ready: false });
  // Guest has no nation yet: not everyone ready. Guest picks; host's nation 0, guest 1, AI 2.
  pick(cs[1], 'united_kingdom');
  cs[1].send({ type: 'SET_READY', ready: true });
  const config = cs[0].ofType('START_MATCH')[0]?.config;
  assert(config, '2 human + 1 AI nations reach minPlayers=3');
  eq(config.players.map((p) => [p.countryId, p.slot, p.control ?? 'human']), [['usa', 0, 'human'], ['united_kingdom', 1, 'human'], ['russia', 2, 'ai']], 'slots');

  // Without enough nations, NOT_ENOUGH_NATIONS (AI included in the count).
  const lone = room(relay, 1, { mapId: 'random', aiNations: [{ countryId: 'china', difficulty: 'normal' }] });
  pick(lone[0], 'usa');
  lone[0].send({ type: 'SET_READY', ready: true });
  eq(lone[0].errors(), ['NOT_ENOUGH_NATIONS'], '1 human + 1 AI < 3');
});

test("M2.5: blocs: AI nations start in their bloc (preview and config); 'off' rooms keep today's shape for humans", 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', diplomacy: 'blocs', aiNations: [{ countryId: 'united_kingdom', difficulty: 'hard' }, { countryId: 'russia', difficulty: 'hard' }] });
  pick(host, 'usa');
  const preview = host.lastLobby().blocPreview;
  eq(preview?.nations.map((n) => n.countryId), ['usa', 'united_kingdom', 'russia'], 'preview lists AI nations');
  host.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  eq(config.players.map((p) => p.blocId), [blocOf('usa'), blocOf('united_kingdom'), blocOf('russia')], 'blocIds');
  eq(simAlliances(config), { 'n-usa': 0, 'n-united_kingdom': 0, 'n-russia': 2 }, 'the human allied with the AI bloc mate');
});

/** LockstepTransport over a TestClient: TICKs from its inbox; submissions and acks to the relay. */
function clientTransport(c: TestClient, seen: Set<string>): LockstepTransport {
  return {
    drainTicks: () => {
      const ticks: TickMsg[] = [];
      const inbox = c.ws.inbox;
      for (let i = 0; i < inbox.length; ) {
        const m = inbox[i];
        if (m.type === 'TICK') {
          for (const cmd of m.commands) seen.add(cmd.playerId);
          ticks.push(m);
          inbox.splice(i, 1);
        } else i++;
      }
      return ticks;
    },
    submit: (tick, commands) => c.send({ type: 'SUBMIT_COMMANDS', tick, commands }),
    ack: (tick, checksum, parts) => c.send({ type: 'TICK_ACK', tick, checksum, parts }),
  };
}

test("M2.5: end to end: two clients' LockstepLoops with LocalAIDriver over the relay agree, acks carry the 'ai' part", 2, (relay) => {
  const host = new TestClient(relay);
  const guest = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'russia', difficulty: 'hard' }, { countryId: 'china', difficulty: 'normal' }] });
  join(guest, host.lastLobby().matchId);
  pick(host, 'usa');
  pick(guest, 'united_kingdom');
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  const configs = [host, guest].map((c) => c.ofType('START_MATCH')[0]?.config);
  assert(configs[0] && configs[1], 'both started');
  const seen = new Set<string>();
  const clients = [host, guest];
  const sims = configs.map((cfg) => new Simulation(cfg!));
  const loops = sims.map((sim, i) => new LockstepLoop(sim, clientTransport(clients[i], seen), clients[i].id));
  eq(loops.map((l) => l.ai?.seatIds), [['ai-china', 'ai-russia'], ['ai-china', 'ai-russia']], 'each client drives the AI seats');
  // The host orders its units now and then, so relayed and local AI commands are merged.
  const END = 1000;
  for (let round = 0; Math.min(sims[0].tick, sims[1].tick) < END; round++) {
    assert(round < 50_000, 'lockstep stalled');
    if (round % 97 === 0 && sims[0].tick >= 0) {
      const own = sims[0].state.entities.filter((e) => e.ownerId === 'n-usa' && e.kind === 'unit').map((e) => e.id);
      const home = sims[0].findPlayer('n-usa')!.spawn;
      loops[0].issue({ type: 'MOVE', unitIds: own.slice(0, 4), target: { x: home.x + (round % 2 ? 2 : -2), y: home.y + 2 } });
    }
    loops[0].stepAvailable();
    if (round % 2 === 0) loops[1].stepAvailable();
  }
  eq([...host.ofType('DESYNC'), ...guest.ofType('DESYNC')].length, 0, 'no DESYNC over the run');
  eq([...host.errors(), ...guest.errors()], [], 'no errors');
  assert(seen.has(host.id), 'the host commands were relayed');
  assert(!seen.has('ai-russia') && !seen.has('ai-china'), 'AI commands never cross the relay');
  for (const id of ['n-russia', 'n-china']) {
    const p = sims[1].findPlayer(id)!;
    assert(p.structuresBuilt > 0, `${id} plays (${p.structuresBuilt} structures built)`);
  }
  assert((sims[0].findSeat('ai-russia')?.lastCommandTick ?? 0) > 0, 'AI commands applied');

  // The relay compares the 8-part acks and names the 'ai' part when only it differs.
  const b = Math.floor(Math.min(sims[0].tick, sims[1].tick) / STATE_HASH_INTERVAL_TICKS) * STATE_HASH_INTERVAL_TICKS;
  const rec = [sims[0].getStateHash(b), sims[1].getStateHash(b)];
  assert(rec[0] && rec[1], `hash recorded at ${b}`);
  eq(rec[0].parts.length, STATE_HASH_PARTS.length, 'recorded with the ai part');
  eq(rec[0], rec[1], 'clients agree');
  const forged = [...rec[1].parts];
  forged[STATE_HASH_PARTS.indexOf('ai')] ^= 1;
  host.send({ type: 'TICK_ACK', tick: b, checksum: rec[0].hash, parts: rec[0].parts });
  guest.send({ type: 'TICK_ACK', tick: b, checksum: rec[1].hash ^ 1, parts: forged });
  eq(host.ofType('DESYNC').at(-1)?.divergedParts, ['ai'], "the 'ai' part is named");
  // A 7-part ack in an AI match is not comparable part by part.
  host.send({ type: 'TICK_ACK', tick: b, checksum: 1, parts: rec[0].parts.slice(0, SIM_HASH_PART_COUNT) });
  guest.send({ type: 'TICK_ACK', tick: b, checksum: 2, parts: rec[1].parts.slice(0, SIM_HASH_PART_COUNT) });
  eq(host.ofType('DESYNC').at(-1)?.divergedParts, [], 'parts without the ai part are ignored');
}, NO_PACING);

test('starting places: a war of many has its own on the world map, the same online and offline', 2, (relay) => {
  const placesOf = (sim: Simulation) => sim.state.players.map((p) => `${p.countryId} ${p.spawn.x},${p.spawn.y}`).sort();
  const listOf = (nations: number) => startsOf(getMapDefinition('world'), true, nations);
  for (const ai of [['russia'], ['russia', 'iran'], ['russia', 'iran', 'china', 'united_kingdom']] as const) {
    const host = new TestClient(relay);
    create(host, 'Host', { mapId: 'world', aiNations: ai.map((countryId) => ({ countryId, difficulty: 'normal' as const })) });
    pick(host, 'usa');
    host.send({ type: 'SET_READY', ready: true });
    const online = host.ofType('START_MATCH')[0]?.config;
    assert(online, 'started');
    // What a battle alone is played by (createSkirmish): no seats, and the same nations.
    const { matchId, matchSeed, tickRateHz, mapId } = online;
    const offline: MatchConfig = { matchId, matchSeed, tickRateHz, mapId, inputDelayTicks: 1, mapEvents: true, ...NEW_BATTLE, players: online.players.map(({ id, name, slot, countryId }) => ({ id, name, slot, countryId })) };
    const want = listOf(1 + ai.length).filter((s) => s.home === 'usa' || ai.some((c) => c === s.home)).map((s) => `${s.home} ${s.x},${s.y}`).sort();
    eq(placesOf(new Simulation(online)), want, `${1 + ai.length} nations online`);
    eq(placesOf(new Simulation(offline)), want, `${1 + ai.length} nations offline`);
    const [there, here] = [new Simulation(online), new Simulation(offline)];
    const entities = (sim: Simulation) => sim.stateHashParts()[STATE_HASH_PARTS.indexOf('entities')];
    eq(entities(there), entities(here), 'the same bases and units');
    const again = new Simulation(JSON.parse(JSON.stringify(online)) as MatchConfig);
    for (let t = 0; t < 200; t++) for (const sim of [there, again]) sim.step([]);
    eq(there.checksum(), again.checksum(), 'two clients agree after ten seconds');
  }
  assert(listOf(2) !== listOf(3), 'the world map has places for a war of many');
});


// --- M2.6 multi-seat nations ---

const PRES = ROLE_PRESIDENT;
const PREM = ROLE_PREMIER;
const MINE = ROLE_MINING;
const MIL = ROLE_MILITARY;
const claim = (c: TestClient, roles: unknown) => c.send({ type: 'CLAIM_ROLES', roles });
/** [name, countryId, slot, order, claimedRoles, roles, ready] per seat, in room join order. */
const rolesView = (c: TestClient) =>
  c.lastLobby().players.map((p) => [p.name, p.countryId, p.slot, p.order, p.claimedRoles, p.roles, p.ready]);
const rolesOf = (c: TestClient) => c.lastLobby().players.map((p) => p.roles);

test('M2.6: maxSeatsPerNation setting: default 4, clamped 1..4, caps maxPlayers at spawns x seats', 2, (relay) => {
  const [a, b] = room(relay, 2, { mapId: 'usa', maxPlayers: 8 });
  eq(a.lastLobby().settings.maxSeatsPerNation, 4, 'default 4');
  eq(a.lastLobby().settings.maxPlayers, 8, '4 spawns x 4 seats admits 8 humans (cap 8)');
  eq(a.lastLobby().nationLocked, {}, 'no nation locked');
  a.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 9 } });
  eq(a.lastLobby().settings.maxSeatsPerNation, 4, 'clamped to 4');
  a.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 'x' } });
  eq(a.lastLobby().settings.maxSeatsPerNation, 4, 'junk ignored');
  a.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 0 } });
  eq(a.lastLobby().settings.maxSeatsPerNation, 1, 'clamped to 1');
  eq(a.lastLobby().settings.maxPlayers, 4, 'one seat per nation: at most the 4 spawns');
  a.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 2, maxPlayers: 8 } });
  eq([a.lastLobby().settings.maxSeatsPerNation, a.lastLobby().settings.maxPlayers], [2, 8], '2 seats x 4 spawns');
  b.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 3 } });
  eq(b.errors(), ['NOT_HOST'], 'host only');

  pick(a, 'usa');
  pick(b, 'usa');
  eq(a.errors(), [], 'no errors so far');
  a.send({ type: 'UPDATE_SETTINGS', settings: { maxSeatsPerNation: 1 } });
  eq(a.errors(), ['NATION_FULL'], 'cannot drop below a nation\'s seat count');
  eq(a.lastLobby().settings.maxSeatsPerNation, 2, 'setting unchanged');
});

test('M2.6: seats share their nation\'s slot; join order, default role splits, NATION_FULL at the cap', 2, (relay) => {
  const cs = room(relay, 5, { mapId: 'random', maxPlayers: 5 });
  const [a, b, c, d, e] = cs;
  pick(a, 'usa');
  eq(rolesView(a)[0], ['P0', 'usa', 0, 0, 0, ALL_ROLES, false], 'a lone seat holds every role');
  pick(e, 'germany');
  pick(b, 'usa');
  eq(rolesOf(a).slice(0, 2), [PRES | MIL, PREM | MINE], '2 seats: default split in join order');
  eq(rolesView(a)[1].slice(1, 4), ['usa', 0, 1], 'second seat: same slot, order 1');
  pick(c, 'usa');
  eq(rolesOf(a).slice(0, 3), [PRES | MINE, PREM, MIL], '3 seats');
  pick(d, 'usa');
  eq(rolesOf(a).slice(0, 4), [PRES, PREM, MINE, MIL], '4 seats');
  eq(rolesOf(a)[4], ALL_ROLES, 'the other nation is unaffected');

  // A fifth seat: the nation is full (maxSeatsPerNation 4).
  e.drain();
  pick(e, 'usa');
  eq(e.errors(), ['NATION_FULL'], 'fifth seat refused');

  // The first seat leaves: the rest move up in join order and the split follows.
  pick(a, null);
  eq(rolesView(a)[0], ['P0', null, -1, -1, 0, 0, false], 'nationless seat: no roles, no order');
  eq(
    rolesView(a).slice(1, 4).map((v) => [v[3], v[5]]),
    [
      [0, PRES | MINE],
      [1, PREM],
      [2, MIL],
    ],
    'order and roles renumbered',
  );
  // Rejoining goes to the back of the join order.
  pick(a, 'usa');
  eq(rolesView(a)[0].slice(2, 4), [0, 3], 'same slot, last in order');
});

test('M2.6: CLAIM_ROLES: claims stand, ROLE_TAKEN on conflicts, ROLE_LIMIT, bad input', 2, (relay) => {
  const [a, b, c] = room(relay, 3, { mapId: 'random', maxPlayers: 3 });
  claim(c, PRES);
  eq(c.errors(), ['NOT_READY'], 'needs a nation');
  pick(a, 'usa');
  pick(b, 'usa');
  a.drain();
  claim(a, 16);
  claim(a, -1);
  claim(a, 1.5);
  claim(a, 'x');
  eq(a.errors(), ['BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE'], 'not a role mask');

  // B claims Premier + Military: they stand, A gets the rest.
  claim(b, PREM | MIL);
  eq(rolesView(a).slice(0, 2).map((v) => [v[4], v[5]]), [[0, PRES | MINE], [PREM | MIL, PREM | MIL]], 'claim applied');
  a.drain();
  claim(a, PRES | MIL);
  eq(a.errors(), ['ROLE_TAKEN'], 'overlaps B\'s claim');
  claim(a, PRES | MINE | ROLE_PREMIER);
  eq(a.errors(), ['ROLE_TAKEN', 'ROLE_TAKEN'], 'still overlapping');
  b.drain();
  claim(b, PREM | MIL | MINE);
  eq(b.errors(), ['ROLE_LIMIT'], '3 roles > maxClaimable(2) = 2');
  claim(a, PRES | MINE);
  eq(rolesOf(a).slice(0, 2), [PRES | MINE, PREM | MIL], 'disjoint claims both stand');

  // While ready, a seat cannot change its claim; a release (0) is always within limits.
  a.send({ type: 'SET_READY', ready: true });
  a.drain();
  claim(a, 0);
  eq(a.errors(), ['WRONG_PHASE'], 'ready seats cannot claim');
  a.send({ type: 'SET_READY', ready: false });
  claim(a, 0);
  eq(rolesView(a)[0][4], 0, 'claim released');
  eq(rolesOf(a).slice(0, 2), [PRES | MINE, PREM | MIL], 'unclaimed roles go to the seat with the fewest');

  // Switching nations drops the claim.
  claim(a, PRES);
  pick(a, 'germany');
  eq(rolesView(a)[0].slice(1, 6), ['germany', 1, 0, 0, ALL_ROLES], 'claim reset on switch');
  eq(rolesOf(a)[1], ALL_ROLES, 'B alone in usa holds every role');
  eq(rolesView(a)[1][4], PREM | MIL, "B's claim (within the 1-seat limit) stands");
  eq(a.errors().filter((x) => x !== 'WRONG_PHASE'), [], 'no other errors');
});

test('M2.6: hoarding prevented: limits follow the seat count and leave a role for every unclaimed seat', 2, (relay) => {
  const [a, b, c, d] = room(relay, 4, { mapId: 'random', maxPlayers: 4 });
  pick(a, 'usa');
  claim(a, ALL_ROLES);
  eq(rolesView(a)[0].slice(4, 6), [ALL_ROLES, ALL_ROLES], 'alone: may claim all 4');

  // B joins: A's 4-role claim no longer fits maxClaimable(2) = 2 and is dropped, so B gets roles.
  pick(b, 'usa');
  eq(rolesView(a).slice(0, 2).map((v) => [v[4], v[5]]), [[0, PRES | MIL], [0, PREM | MINE]], 'hoard dropped on join');

  // Three seats: A may claim 2, then B only 1 (C, without a claim, keeps one role), C gets the last.
  pick(c, 'usa');
  claim(a, PRES | PREM);
  b.drain();
  claim(b, MINE | MIL);
  eq(b.errors(), ['ROLE_LIMIT'], 'would leave C nothing');
  claim(b, MINE);
  eq(rolesOf(a).slice(0, 3), [PRES | PREM, MINE, MIL], 'C keeps Military');
  c.drain();
  claim(c, MIL | PRES);
  eq(c.errors(), ['ROLE_TAKEN'], 'President is claimed');

  // Two seats each claimed 2 roles, then a third joins: the latest claim is dropped so it has a role.
  pick(c, null);
  claim(b, MINE | MIL);
  eq(rolesOf(a).slice(0, 2), [PRES | PREM, MINE | MIL], 'two seats, two claims each');
  pick(c, 'usa');
  eq(rolesView(a).slice(0, 3).map((v) => [v[4], v[5]]), [[PRES | PREM, PRES | PREM], [0, MINE], [0, MIL]], 'newest claim dropped for the joiner');

  // Four seats: one role each.
  pick(d, 'usa');
  eq(rolesView(a)[0].slice(4, 6), [0, PRES], "A's 2-role claim exceeds maxClaimable(4) = 1");
  d.drain();
  claim(d, PRES | PREM);
  eq(d.errors(), ['ROLE_LIMIT'], 'at most 1 of 4');
  claim(d, PRES);
  eq(rolesOf(a), [PREM, MINE, MIL, PRES], 'every role has exactly one holder');
  assert(isRolePartition(rolesOf(a)), 'partition');
});

test('M2.6: only seats whose effective roles changed are unreadied', 2, (relay) => {
  // D stays nationless (and unready) so the room never starts.
  const [a, b, c, d] = room(relay, 4, { mapId: 'random', maxPlayers: 4 });
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'germany');
  b.send({ type: 'SET_READY', ready: true });
  c.send({ type: 'SET_READY', ready: true });
  const ready = () => a.lastLobby().players.map((p) => p.ready);
  eq(ready(), [false, true, true, false], 'B and C ready');
  claim(a, PRES | MIL); // A's default roles: nothing changes
  eq(ready(), [false, true, true, false], 'no effective change: nobody unreadied');
  claim(a, PREM | MINE); // swaps A's and B's roles
  eq(rolesOf(a).slice(0, 2), [PREM | MINE, PRES | MIL], 'roles swapped');
  eq(ready(), [false, false, true, false], 'B unreadied, the other nation untouched');

  b.send({ type: 'SET_READY', ready: true });
  pick(d, 'usa'); // a third seat changes the split for A and B
  eq(ready(), [false, false, true, false], 'the join unreadied B, not C');
  b.send({ type: 'SET_READY', ready: true });
  c.send({ type: 'SET_READY', ready: false });
  c.send({ type: 'SET_READY', ready: true });
  // A seat leaving the room hands its roles to the rest of its nation.
  d.send({ type: 'LEAVE_ROOM' });
  eq(ready(), [false, false, true], 'the leave unreadied B (roles changed), not C');
  eq(a.lastLobby().phase, 'waiting', 'still in the lobby');
});

test('M2.6: LOCK_NATION: first seat only; NATION_LOCKED for joiners; lock passes on, cleared when empty', 2, (relay) => {
  const [a, b, c] = room(relay, 3, { mapId: 'random', maxPlayers: 3 });
  a.send({ type: 'LOCK_NATION', locked: true });
  eq(a.errors(), ['NOT_READY'], 'needs a nation');
  pick(a, 'usa');
  pick(b, 'usa');
  b.drain();
  b.send({ type: 'LOCK_NATION', locked: true });
  eq(b.errors(), ['NOT_HOST'], 'not the first seat');
  a.send({ type: 'LOCK_NATION', locked: 'yes' });
  eq(a.errors().slice(-1), ['BAD_MESSAGE'], 'locked must be a boolean');
  a.send({ type: 'LOCK_NATION', locked: true });
  eq(c.lastLobby().nationLocked, { usa: true }, 'usa locked');
  c.drain();
  pick(c, 'usa');
  eq(c.errors(), ['NATION_LOCKED'], 'locked nation refuses joiners');
  pick(c, 'germany');
  eq(c.errors(), ['NATION_LOCKED'], 'other nations are open');

  // The first seat leaves: the lock stays and B (now first) may lift it.
  pick(a, null);
  eq(c.lastLobby().nationLocked, { usa: true }, 'lock kept');
  b.send({ type: 'LOCK_NATION', locked: false });
  eq(c.lastLobby().nationLocked, {}, 'unlocked by the new first seat');
  pick(a, 'usa');
  eq(rolesView(a)[0].slice(1, 4), ['usa', 0, 1], 'joinable again');

  // The last seats leave: the lock ends with the nation.
  b.send({ type: 'LOCK_NATION', locked: true });
  pick(b, null);
  pick(a, null);
  eq(c.lastLobby().nationLocked, {}, 'empty nation: lock cleared');
  pick(b, 'usa');
  eq(rolesView(a)[1].slice(1, 3), ['usa', 0], 'founded anew');
});

test('M2.6: KICK: host only, lobby only; the kicked seat leaves, frees its nation, may not rejoin', 2, (relay) => {
  const [a, b, c] = room(relay, 3, { mapId: 'random', maxPlayers: 3 });
  const code = a.lastLobby().matchId;
  pick(b, 'usa');
  pick(c, 'usa');
  b.drain();
  b.send({ type: 'KICK', seat: c.id });
  eq(b.errors(), ['NOT_HOST'], 'host only');
  a.drain();
  a.send({ type: 'KICK', seat: a.id });
  a.send({ type: 'KICK', seat: 'nobody' });
  a.send({ type: 'KICK' });
  eq(a.errors(), ['BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE'], 'not self, not unknown seats');

  const outsider = new TestClient(relay);
  create(outsider, 'Elsewhere');
  a.send({ type: 'KICK', seat: outsider.id });
  eq(a.errors().length, 4, 'a seat of another room cannot be kicked');
  eq(outsider.lastLobby().players.length, 1, 'outsider untouched');

  c.drain();
  a.send({ type: 'KICK', seat: c.id });
  eq(c.errors(), ['KICKED'], 'the kicked seat is told');
  eq(a.lastLobby().players.map((p) => p.name), ['P0', 'P1'], 'removed from the roster');
  eq(rolesOf(a), [0, ALL_ROLES], 'its roles went back to the nation');
  join(c, code, 'Again');
  eq(c.errors(), ['KICKED', 'KICKED'], 'may not rejoin');
  eq(a.lastLobby().players.length, 2, 'not readmitted');

  // In game: WRONG_PHASE.
  const s = startTwo(relay);
  s.host.send({ type: 'KICK', seat: s.guest.id });
  eq(s.host.errors(), ['WRONG_PHASE'], 'no kicks in game');
});

test('M2.6: start: each nation\'s seats partition its roles; the sim takes them as is', 2, (relay) => {
  const [a, b, c, d] = room(relay, 4, { mapId: 'random', maxPlayers: 4, diplomacy: 'blocs' });
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'usa');
  pick(d, 'russia');
  claim(c, PRES);
  claim(b, MINE | MIL);
  const config = readyAll([a, b, c, d]);
  eq(
    config.players,
    [
      { id: 'n-usa', name: 'P0 & P1 & P2', slot: 0, countryId: 'usa', blocId: blocOf('usa') },
      { id: 'n-russia', name: 'P3', slot: 1, countryId: 'russia', blocId: blocOf('russia') },
    ],
    'nations',
  );
  eq(
    config.seats,
    [
      { id: a.id, name: 'P0', nationId: 'n-usa', roles: PREM, order: 0, kind: 'human' },
      { id: b.id, name: 'P1', nationId: 'n-usa', roles: MINE | MIL, order: 1, kind: 'human' },
      { id: c.id, name: 'P2', nationId: 'n-usa', roles: PRES, order: 2, kind: 'human' },
      { id: d.id, name: 'P3', nationId: 'n-russia', roles: ALL_ROLES, order: 0, kind: 'human' },
    ],
    'seats carry the lobby\'s effective roles',
  );
  for (const nation of config.players) {
    assert(isRolePartition(config.seats!.filter((s) => s.nationId === nation.id).map((s) => s.roles)), `${nation.id} partitioned`);
  }
  const sim = new Simulation(config);
  const simSeats = [...sim.state.seats]
    .map((s) => [s.id, sim.state.players[s.nationIndex].id, s.roles, s.order, s.implicit])
    .sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));
  const expected = config
    .seats!.map((s) => [s.id, s.nationId, s.roles, s.order, false])
    .sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));
  eq(simSeats, expected, 'the sim keeps the relay\'s partition (no fallback, no implicit seats)');
  eq(a.lastLobby().phase, 'in_game', 'started');
  a.drain();
  claim(a, PRES);
  a.send({ type: 'LOCK_NATION', locked: true });
  eq(a.errors(), ['WRONG_PHASE', 'WRONG_PHASE'], 'roles and locks are fixed once started');
});


// --- M2.7 flush-time role mirror ---

/**
 * A started 4-seat match: usa has a (PREM, order 0), b (MINE|MIL, order 1), c (PRES, order 2);
 * russia has d (all roles). Returns the clients, the config and the first submittable tick.
 */
function rolesMatch(relay: Relay, settings: Record<string, unknown> = {}) {
  const [a, b, c, d] = room(relay, 4, { mapId: 'random', maxPlayers: 4, ...settings });
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'usa');
  pick(d, 'russia');
  claim(c, PRES);
  claim(b, MINE | MIL);
  const config = readyAll([a, b, c, d]);
  for (const x of [a, b, c, d]) x.drain();
  return { a, b, c, d, config, t: config.inputDelayTicks };
}
/** Every client in `cs` submits tick `tick`: `cmds[i]` for cs[i] (default: nothing). */
function submitAll(cs: TestClient[], tick: number, cmds: object[][] = []) {
  cs.forEach((c, i) => c.send({ type: 'SUBMIT_COMMANDS', tick, commands: cmds[i] ?? [] }));
}
const powerCmd = (seq: number) => ({ type: 'USE_POWER', seq, powerId: 'x', target: { x: 1, y: 1 } });
const sell = (seq: number) => ({ type: 'SELL', seq, structureId: 1 });
const rally = (seq: number) => ({ type: 'SET_RALLY', seq, structureIds: [1], target: null });
/** [seat, type] of the commands of the last TICK `c` received. */
const lastTickCmds = (c: TestClient) => (c.ticks().at(-1)?.commands ?? []).map((x) => [x.playerId, x.type]);
/** [id, roles, active] of the relay's mirror. */
const mirrorView = (relay: Relay, matchId: string) => relay.mirrorSeats(matchId)!.map((s) => [s.id, s.roles, s.active]);
const sortById = <T extends unknown[]>(rows: T[]) => rows.sort((x, y) => (String(x[0]) < String(y[0]) ? -1 : 1));

const logLines: string[] = [];
const collectLog = { log: (line: string) => void logLines.push(line) };
const quiet = { log: () => undefined };

test('globe loop 7: direct control: checked shapes, one DRIVE and one FIRE_AT per seat and tick, role gate', 2, (relay) => {
  const { a, b, c, d, t } = rolesMatch(relay);
  const drive = (seq: number, more: object = {}) => ({ type: 'DRIVE', seq, unitId: 7, heading: 64, throttle: 1, ...more });
  const fire = (seq: number, aim: unknown) => ({ type: 'FIRE_AT', seq, unitId: 7, aim });
  submitAll([a, b, c, d], t, [
    [],
    [drive(1), fire(2, 9), drive(3, { heading: null, throttle: -1, junk: 1 }), fire(4, { x: -5, y: 900, z: 1 }), move(5), { type: 'RELEASE_UNIT', seq: 6, unitId: 7, junk: 1 }, { type: 'USE_ABILITY', seq: 7, unitId: 7, junk: 1 }],
    [drive(1), fire(2, null)],
    [drive(9), drive(8, { heading: 0 }), fire(10, null)],
  ]);
  const got = (id: string) => a.ticks().at(-1)!.commands.filter((x) => x.playerId === id).map(({ playerId, tick, ...rest }) => (void playerId, void tick, rest));
  eq(
    got(b.id).filter((x) => x.type !== 'MOVE') as object[],
    [
      { type: 'DRIVE', seq: 3, unitId: 7, heading: null, throttle: -1 },
      { type: 'FIRE_AT', seq: 4, unitId: 7, aim: { x: -5, y: 900 } },
      { type: 'RELEASE_UNIT', seq: 6, unitId: 7 },
      { type: 'USE_ABILITY', seq: 7, unitId: 7 },
    ] as object[],
    'the last of each goes on, without unknown fields',
  );
  eq(got(b.id).length, 5, 'other commands are untouched');
  eq(got(c.id), [], 'the President (no unit duty) may not drive');
  eq(got(d.id) as object[], [drive(9), fire(10, null)] as object[], 'the highest seq wins, not the last in the list');
  for (const x of [a, b, c, d]) x.drain();
  const junk: object[] = [
    drive(20, { heading: 256 }), drive(20, { heading: -1 }), drive(20, { heading: 1.5 }), drive(20, { heading: undefined }), drive(20, { heading: '0' }),
    drive(20, { throttle: 2 }), drive(20, { throttle: 0.5 }), drive(20, { throttle: null }), drive(20, { unitId: 1.5 }), drive(20, { unitId: [7] }),
    fire(20, undefined), fire(20, 'x'), fire(20, 1.5), fire(20, { x: 1 }), fire(20, { x: 0.5, y: 1 }), fire(20, { x: 1e300, y: 1 }), fire(20, [1, 2]),
    { type: 'RELEASE_UNIT', seq: 20 }, { type: 'USE_ABILITY', seq: 20 }, { type: 'USE_ABILITY', seq: 20, unitId: '7' },
  ];
  junk.forEach((j, i) => {
    submitAll([a, b, c, d], t + 1 + i, [[], [j, move(21)], [], []]);
    eq(b.errors(), ['BAD_MESSAGE'], `junk ${JSON.stringify(j)} is refused`);
    eq(lastTickCmds(a), [], `junk ${JSON.stringify(j)}: the tick goes out empty`);
    for (const x of [a, b, c, d]) x.drain();
  });
});

test(
  'M2.7: role-forbidden commands are dropped; FORBIDDEN_ROLE rate-limited per seat and logged with the type',
  2,
  (relay) => {
    logLines.length = 0;
    const { a, b, c, d, config, t } = rolesMatch(relay);
    // a = PREM: USE_POWER and SET_RALLY forbidden, MOVE/SELL allowed. b = MINE|MIL: SELL forbidden.
    // c = PRES: MOVE forbidden, USE_POWER allowed. d = all roles: everything allowed.
    submitAll([a, b, c, d], t, [
      [powerCmd(1), move(2), rally(3), sell(4)],
      [sell(1), rally(2)],
      [move(1), powerCmd(2)],
      [powerCmd(1), sell(2), rally(3), move(4)],
    ]);
    const sorted = (rows: string[][]) => sortById(rows.map((r) => [...r]));
    eq(
      sorted(lastTickCmds(a) as string[][]),
      sorted([
        [a.id, 'MOVE'],
        [a.id, 'SELL'],
        [b.id, 'SET_RALLY'],
        [c.id, 'USE_POWER'],
        [d.id, 'USE_POWER'],
        [d.id, 'SELL'],
        [d.id, 'SET_RALLY'],
        [d.id, 'MOVE'],
      ]),
      'only commands a role of the seat may issue are broadcast',
    );
    eq(a.ticks().at(-1), d.ticks().at(-1), 'everyone gets the same filtered bundle');
    eq([a.errors(), b.errors(), c.errors(), d.errors()], [['FORBIDDEN_ROLE'], ['FORBIDDEN_ROLE'], ['FORBIDDEN_ROLE'], []], 'one notice per seat');
    eq(logLines.length, 3, 'one log line per seat');
    assert(logLines.some((l) => l.includes(`seat=${a.id}`) && l.includes('type=USE_POWER')), 'log names the type');
    assert(logLines.some((l) => l.includes(`seat=${b.id}`) && l.includes('type=SELL')), 'log names the type (b)');
    for (const x of [a, b, c, d]) x.drain();
    // Within the notice window more forbidden commands are still dropped, silently.
    submitAll([a, b, c, d], t + 1, [[powerCmd(5)], [], [move(3)], []]);
    eq(lastTickCmds(a), [], 'still dropped');
    eq([a.errors(), c.errors()], [[], []], 'no second notice within the window');
    eq(logLines.length, 3, 'no second log line');
    // The start config's partition is the mirror's (lastCommandTick: the forwarded ticks).
    const mirror = relay.mirrorSeats(config.matchId)!;
    eq(
      mirror.map((s) => [s.id, s.roles, s.active, s.lastCommandTick]),
      sortById([
        [a.id, PREM, true, t],
        [b.id, MINE | MIL, true, t],
        [c.id, PRES, true, t],
        [d.id, ALL_ROLES, true, t],
      ]),
      'mirror: roles unchanged; only forwarded commands count as activity',
    );
  },
  collectLog,
);

test('M2.7: a client-sent SEAT_LEFT is rejected; nobody speaks as #relay; payload shapes are checked', 2, (relay) => {
  const { a, b, c, d, config, t } = rolesMatch(relay, { diplomacy: 'open' });
  const before = mirrorView(relay, config.matchId);
  submitAll([a, b, c, d], t, [[], [], [{ type: 'SEAT_LEFT', seq: 1, seat: a.id }], []]);
  eq(c.errors(), ['BAD_MESSAGE'], 'client SEAT_LEFT rejected');
  eq(lastTickCmds(a), [], 'never forwarded');
  eq(mirrorView(relay, config.matchId), before, 'the mirror is unchanged');
  // A spoofed RELAY_SEAT_ID is overwritten with the sender's seat (then role-checked as that seat).
  submitAll([a, b, c, d], t + 1, [[], [], [powerCmd(1)], [{ ...powerCmd(1), playerId: RELAY_SEAT_ID }]]);
  eq(lastTickCmds(a), [[c.id, 'USE_POWER'], [d.id, 'USE_POWER']].sort((x, y) => (x[0] < y[0] ? -1 : 1)), 'stamped with the real seats');
  for (const x of [a, b, c, d]) x.drain();

  // Payload shapes: one bad command makes the whole submission empty (BAD_MESSAGE).
  const long = 'x'.repeat(65);
  const bad: object[] = [
    { type: 'ASSIGN_ROLE', seq: 1, seat: a.id, role: PRES | PREM },
    { type: 'ASSIGN_ROLE', seq: 1, seat: 7, role: PRES },
    { type: 'CLAIM_VACANT_ROLE', seq: 1, role: 0 },
    { type: 'CLAIM_VACANT_ROLE', seq: 1, role: 16 },
    { type: 'RESPOND_ALLIANCE', seq: 1, from: 'n-russia', accept: 'yes' },
    { type: 'PROPOSE_ALLIANCE', seq: 1, to: long },
    { type: 'BUILD_UNIT', seq: 1, producerId: 1, unitTypeId: long },
    { type: 'BUILD_STRUCTURE', seq: 1, structureTypeId: null, position: { x: 1, y: 1 } },
    { type: 'USE_POWER', seq: 1, target: { x: 1, y: 1 } },
  ];
  let tick = t + 2;
  for (const cmd of bad) {
    submitAll([a, b, c, d], tick, [[], [], [], [cmd]]);
    eq(d.errors(), ['BAD_MESSAGE'], `rejected: ${JSON.stringify(cmd).slice(0, 60)}`);
    eq(lastTickCmds(a), [], 'flushed empty');
    for (const x of [a, b, c, d]) x.drain();
    tick++;
  }
  const good: object[] = [
    { type: 'RESPOND_ALLIANCE', seq: 1, from: 'n-usa', accept: false },
    { type: 'PROPOSE_ALLIANCE', seq: 2, to: 'x'.repeat(64) },
    { type: 'CLAIM_VACANT_ROLE', seq: 3, role: ROLE_MILITARY },
    { type: 'BUILD_UNIT', seq: 4, producerId: 1, unitTypeId: 'rifleman' },
  ];
  submitAll([a, b, c, d], tick, [[], [], [], good]);
  eq(d.errors(), [], 'well-formed payloads accepted');
  eq(lastTickCmds(a).length, good.length, 'and forwarded');
}, { ...quiet, ...NO_PACING });

test('M2.7: a leaver gets a #relay SEAT_LEFT at the next tick; the heir\'s commands pass from then on', 2, (relay) => {
  const { a, b, c, d, config, t } = rolesMatch(relay);
  // a (PREM) may not fire powers yet.
  submitAll([a, b, c, d], t, [[powerCmd(1)], [], [], []]);
  eq(lastTickCmds(a), [], 'forbidden while c holds PRES');
  // c submits two ticks ahead, then leaves while nothing is submitted for t + 1 yet.
  c.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [powerCmd(2)] });
  c.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [powerCmd(3)] });
  for (const x of [a, b, d]) x.drain();
  c.close();
  eq(a.ticks().length, 0, 'the SEAT_LEFT waits for the tick to complete');
  eq(mirrorView(relay, config.matchId).find((r) => r[0] === c.id), [c.id, PRES, true], 'the mirror changes only at flush');
  submitAll([a, b, d], t + 1, [[powerCmd(4)], [], []]);
  const tick1 = a.ticks().at(-1)!;
  eq(tick1.tick, t + 1, 'flushed t + 1');
  eq(tick1.commands[0], { type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, tick: t + 1, seq: 0, seat: c.id }, 'SEAT_LEFT first in the bundle');
  eq(
    tick1.commands.map((x) => [x.playerId, x.type]),
    [
      [RELAY_SEAT_ID, 'SEAT_LEFT'],
      [a.id, 'USE_POWER'],
    ],
    "the heir (lowest order: a) fires in the same tick; the leaver's queued command is dropped",
  );
  submitAll([a, b, d], t + 2, [[powerCmd(5)], [], []]);
  eq(lastTickCmds(a), [[a.id, 'USE_POWER']], "the leaver's later submission is dropped too");
  eq([a.errors(), b.errors(), d.errors()], [[], [], []], 'no FORBIDDEN_ROLE for the heir');
  eq(
    mirrorView(relay, config.matchId),
    sortById([
      [a.id, PREM | PRES, true],
      [b.id, MINE | MIL, true],
      [c.id, 0, false],
      [d.id, ALL_ROLES, true],
    ]),
    'mirror: c inactive, its roles with a',
  );
  const lobby = a.lastLobby();
  assert(!lobby.players.some((p) => p.id === RELAY_SEAT_ID), '#relay is not a seat in the lobby');
  // The last seat of a nation leaves: SEAT_LEFT is still sent; its roles stay with it.
  d.close();
  submitAll([a, b], t + 3, [[], [move(1)]]);
  eq(lastTickCmds(a), [[RELAY_SEAT_ID, 'SEAT_LEFT'], [b.id, 'MOVE']], 'SEAT_LEFT for d (bucket created at the next tick)');
  eq(a.ticks().at(-1)!.commands[0], { type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, tick: t + 3, seq: 1, seat: d.id }, 'relay seq increases');
  eq(mirrorView(relay, config.matchId).find((r) => r[0] === d.id), [d.id, ALL_ROLES, false], 'no heir: roles stay, seat inactive');
  // WAITING never names #relay; a lobby-phase leave sends nothing.
  for (const w of [...a.ofType('WAITING'), ...b.ofType('WAITING')]) assert(!w.waitingFor.includes(RELAY_SEAT_ID), 'not waited on');
}, { ...quiet, ...NO_PACING });

test('LEAVE_ROOM mid-match is a surrender: its #relay SEAT_LEFT carries surrender: true', 2, (relay) => {
  const { a, b, c, d, t } = rolesMatch(relay);
  for (const x of [a, b, d]) x.drain();
  c.send({ type: 'LEAVE_ROOM' });
  submitAll([a, b, d], t, [[], [], []]);
  eq(a.ticks().at(-1)!.commands[0], { type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, tick: t, seq: 0, seat: c.id, surrender: true }, 'deliberate leave');
  // A dropped socket is not a surrender (it may be a crash or a network blip).
  d.close();
  submitAll([a, b], t + 1, [[], []]);
  eq(a.ticks().at(-1)!.commands[0], { type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, tick: t + 1, seq: 1, seat: d.id }, 'socket drop');
}, quiet);

test('M2.7: the defeated flag comes from agreed player_defeated reports', 2, (relay) => {
  const { a, b, c, d, config, t } = rolesMatch(relay);
  submitAll([a, b, c, d], t, [[], [], [], []]);
  // One report is not agreement (4 connected seats need 3).
  c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  submitAll([a, b, c, d], t + 1, [[], [], [{ type: 'ASSIGN_ROLE', seq: 1, seat: a.id, role: ROLE_MILITARY }], []]);
  eq(mirrorView(relay, config.matchId).find((r) => r[0] === a.id), [a.id, PREM | MIL, true], 'not defeated yet: ASSIGN_ROLE applied');
  for (const x of [a, b, d]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  const beforeTicks = relay.mirrorSeats(config.matchId)!.map((s) => s.lastCommandTick);
  submitAll([a, b, c, d], t + 2, [[], [], [{ type: 'ASSIGN_ROLE', seq: 2, seat: b.id, role: PRES }], []]);
  eq(lastTickCmds(a), [[c.id, 'ASSIGN_ROLE']], 'forwarded (the sim drops it itself)');
  const after = relay.mirrorSeats(config.matchId)!;
  eq(after.map((s) => [s.id, s.roles]), sortById([[a.id, PREM | MIL], [b.id, MINE], [c.id, PRES], [d.id, ALL_ROLES]]), 'defeated: roles frozen');
  eq(after.map((s) => s.lastCommandTick), beforeTicks, 'defeated: no activity recorded');
}, quiet);

test('M2.7: the mirror equals the sim\'s seats (sim run on the forwarded stream); forbidden junk changes nothing', 2, (relay) => {
  const { a, b, c, d, config, t } = rolesMatch(relay);
  const cs = [a, b, c, d];
  const sim = new Simulation(config);
  const rawSim = new Simulation(config);
  /** Every command each live client submitted, as the relay stamps it (incl. what it drops). */
  const raw = new Map<number, GameCommand[]>();
  const live = new Set(cs);
  let forbiddenSeen = 0;
  const step = () => {
    for (const msg of a.ticks()) {
      sim.step(msg.commands);
      const relayed = msg.commands.filter((x) => x.playerId === RELAY_SEAT_ID);
      rawSim.step([...relayed, ...(raw.get(msg.tick) ?? [])].sort(compareCommands));
      raw.delete(msg.tick);
      const simSeats = [...sim.state.seats].map((s) => ({
        id: s.id,
        nation: sim.state.players[s.nationIndex].id,
        roles: s.roles,
        order: s.order,
        active: s.active,
        kind: s.kind,
        lastCommandTick: s.lastCommandTick,
      }));
      eq(relay.mirrorSeats(config.matchId), simSeats, `mirror == sim seats at tick ${msg.tick}`);
    }
    for (const x of cs) forbiddenSeen += x.errors().filter((e) => e === 'FORBIDDEN_ROLE').length;
    for (const x of cs) x.drain();
  };
  // rolesMatch drained the pre-filled (empty) input-delay ticks: replay them.
  for (let k = 0; k < t; k++) {
    sim.step([]);
    rawSim.step([]);
  }
  const script = new Map<number, Map<TestClient, object[]>>();
  const at = (tick: number, who: TestClient, ...cmds: object[]) => {
    const m = script.get(tick) ?? new Map<TestClient, object[]>();
    m.set(who, [...(m.get(who) ?? []), ...cmds]);
    script.set(tick, m);
  };
  const assign = (seq: number, seat: TestClient, role: number) => ({ type: 'ASSIGN_ROLE', seq, seat: seat.id, role });
  const claimVacant = (seq: number, role: number) => ({ type: 'CLAIM_VACANT_ROLE', seq, role });
  // Junk every few ticks: commands none of the sender's roles allow.
  for (let k = t; k < t + 400; k += 7) {
    at(k, a, powerCmd(k * 10));
    // c: MOVE is forbidden only while it holds just PRES (it gets PREM at t + 14); SET_RALLY always.
    if (k < t + 12) at(k, c, move(k * 10));
    at(k, c, rally(k * 10 + 1));
    at(k, b, sell(k * 10));
  }
  at(t + 5, c, assign(1, a, ROLE_MILITARY)); // PRES gives MIL to a (b keeps MINE)
  at(t + 6, b, assign(1, a, ROLE_MINING)); // b is not PRES: forbidden
  at(t + 6, b, rally(2)); // b still has MINE: allowed
  at(t + 9, a, claimVacant(1, ROLE_PRESIDENT)); // c is active and not idle: rejected by the reducer
  at(t + 10, a, move(2), claimVacant(3, ROLE_PRESIDENT), assign(4, b, ROLE_PRESIDENT)); // same-tick order
  at(t + 12, c, assign(2, b, ROLE_PRESIDENT)); // c gives PRES away; b is President now
  at(t + 13, c, powerCmd(3)); // c lost PRES: forbidden
  at(t + 14, b, powerCmd(3), assign(4, c, ROLE_PREMIER)); // b (PRES) takes PREM from a for c
  const END = t + 3700;
  const IDLE_CLAIM = t + 3650; // c has issued nothing since t + 14: idle >= VACANT_ROLE_IDLE
  at(t + 3000, a, claimVacant(5, ROLE_PREMIER)); // too early: c not idle long enough
  at(IDLE_CLAIM, a, claimVacant(6, ROLE_PREMIER));
  const LEAVE = t + 3660; // b (PRES|MINE) leaves; the heir is the lowest-order active seat (a)
  for (let k = t; k <= END; k++) {
    if (k === LEAVE) {
      b.close();
      live.delete(b);
    }
    for (const x of cs) {
      if (!live.has(x)) continue;
      const cmds = script.get(k)?.get(x) ?? [];
      raw.set(k, [...(raw.get(k) ?? []), ...cmds.map((cmd) => ({ ...cmd, playerId: x.id, tick: k }) as GameCommand)]);
      x.send({ type: 'SUBMIT_COMMANDS', tick: k, commands: cmds });
    }
    step();
    if (k === t + 14 || k === t + 3000) {
      const r = (x: TestClient) => sim.findSeat(x.id)!.roles;
      eq([r(a), r(b), r(c)], [MIL, MINE | PRES, PREM], `roles after tick ${k} (an early vacant claim is refused)`);
    }
  }
  assert(forbiddenSeen > 0, 'junk was submitted and dropped');
  eq(sim.tick, END, 'simulated every tick');
  const roles = Object.fromEntries(sim.state.seats.map((s) => [s.id, [s.roles, s.active]]));
  eq(
    [roles[a.id], roles[b.id], roles[c.id], roles[d.id]],
    [
      [MIL | PREM | PRES | MINE, true],
      [0, false],
      [0, true],
      [ALL_ROLES, true],
    ],
    'assign, idle claim and SEAT_LEFT all took effect in the sim',
  );
  const boundary = Math.floor(END / STATE_HASH_INTERVAL_TICKS) * STATE_HASH_INTERVAL_TICKS;
  eq(sim.getStateHash(boundary), rawSim.getStateHash(boundary), 'the filter only dropped what the sim drops itself');
}, { ...quiet, ...NO_PACING });


// ---------------------------------------------------------------------------
// M2.8 abuse controls
// ---------------------------------------------------------------------------

/**
 * Manually run timers for the relay's pace timer (polish 17): cases on the fake clock fire them with
 * run() after moving clock.t. Shared by every case; each case's relay is disposed (clearing its own).
 */
const paceTimers = (() => {
  const queue = new Map<number, () => void>();
  let next = 0;
  return {
    opts: {
      set: (fn: () => void) => {
        queue.set(++next, fn);
        return next;
      },
      clear: (h: unknown) => void queue.delete(h as number),
    },
    run(): void {
      for (const [k, fn] of [...queue]) {
        queue.delete(k);
        fn();
      }
    },
    reset(): void {
      queue.clear();
    },
  };
})();
const FAKE_TIMERS: Partial<RelayOptions> = { timers: paceTimers.opts };
/** Tick-log cases that flood max-size frames on purpose: no per-seat submit budget (polish loop 31). */
const UNBUDGETED: Partial<RelayOptions> = { submitBudget: { ids: Infinity, bytes: Infinity } };

const PROD_ABUSE: Partial<RelayOptions> = {
  now: () => clock.t,
  disconnectGraceMs: DISCONNECT_GRACE_MS,
  lobbyRateLimit: { capacity: LOBBY_BUCKET_CAPACITY, windowMs: LOBBY_BUCKET_WINDOW_MS },
};

/**
 * One seat per entry joins that entry's country (entries may repeat: multi-seat nations); everyone
 * readies and the match starts. Returns the seats, their WELCOME tokens and the start config.
 */
function startNations(relay: Relay, countries: string[]): { cs: TestClient[]; tokens: string[]; config: MatchConfig } {
  const cs = countries.map(() => new TestClient(relay));
  const tokens = cs.map((c) => c.ofType('WELCOME')[0].reconnectToken);
  create(cs[0], 'S0', { maxPlayers: 8 });
  const code = cs[0].lastLobby().matchId;
  cs.slice(1).forEach((c, i) => join(c, code, `S${i + 1}`));
  cs.forEach((c, i) => c.send({ type: 'SELECT_COUNTRY', countryId: countries[i] }));
  for (const c of cs) c.send({ type: 'SET_READY', ready: true });
  const starts = cs.map((c) => c.ofType('START_MATCH'));
  assert(starts.every((s) => s.length === 1), 'everyone got one START_MATCH');
  const config = starts[0][0].config;
  for (const c of cs) c.drain();
  return { cs, tokens, config };
}

/** Every seat submits empty commands for ticks from..to (inclusive). */
function advance(cs: TestClient[], from: number, to: number): void {
  for (let tick = from; tick <= to; tick++) for (const c of cs) c.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
}

test('M2.8: lobby token bucket: 10 lobby mutations per 5 s per client, then RATE_LIMITED; refills', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const b = new TestClient(relay);
  create(a); // 1
  const code = a.lastLobby().matchId;
  join(b, code);
  for (let i = 0; i < 9; i++) a.send({ type: 'SELECT_COUNTRY', countryId: i % 2 === 0 ? 'usa' : 'germany' }); // 2..10
  eq(a.errors(), [], 'ten mutations pass');
  eq(a.lastLobby().players[0].countryId, 'usa', 'the tenth took effect');
  a.drain();
  a.send({ type: 'SELECT_COUNTRY', countryId: 'china' });
  eq(a.errors(), ['RATE_LIMITED'], 'the eleventh is rate limited');
  eq(a.ofType('LOBBY_STATE').length, 0, 'and changes nothing');
  a.send({ type: 'CHAT', text: 'chat is not a lobby mutation' });
  a.send({ type: 'PING', clientTime: 1 });
  eq(a.errors(), ['RATE_LIMITED'], 'chat and PING spend no lobby token');
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  eq(b.errors(), [], 'the bucket is per client');
  a.drain();
  clock.t += LOBBY_BUCKET_WINDOW_MS / LOBBY_BUCKET_CAPACITY; // one token back
  a.send({ type: 'SELECT_COUNTRY', countryId: 'china' });
  a.send({ type: 'SELECT_COUNTRY', countryId: 'japan' });
  eq(a.errors(), ['RATE_LIMITED'], 'one refilled token: one more mutation');
  eq(a.lastLobby().players[0].countryId, 'china', 'the refilled mutation took effect');
  a.drain();
  clock.t += LOBBY_BUCKET_WINDOW_MS * 10;
  for (let i = 0; i < LOBBY_BUCKET_CAPACITY; i++) a.send({ type: 'SET_READY', ready: false });
  a.send({ type: 'SET_READY', ready: false });
  eq(a.errors(), ['RATE_LIMITED'], 'the bucket never holds more than its capacity');
  a.send({ type: 'LEAVE_ROOM' });
  eq(relay.roomCount, 1, 'LEAVE_ROOM always works');
  eq(b.lastLobby().players.map((p) => p.id), [b.id], 'a left');
}, PROD_ABUSE);

test("M2.8: chat channels: 'nation' to the sender's nation, {to} to both nations, history keeps 'all' only", 2, (relay) => {
  clock.t = 1_000_000;
  const [a, b, c, d] = [0, 1, 2, 3].map(() => new TestClient(relay));
  create(a, 'A', { maxPlayers: 8 });
  const code = a.lastLobby().matchId;
  join(b, code, 'B');
  join(c, code, 'C');
  join(d, code, 'D');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  c.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  d.send({ type: 'SELECT_COUNTRY', countryId: 'china' });
  const all = [a, b, c, d];
  for (const x of all) x.drain();
  const got = (x: TestClient) => x.ofType('CHAT_MESSAGE').map((m) => [m.text, m.channel ?? 'all']);

  a.send({ type: 'CHAT', text: 'team', channel: 'nation' });
  eq([got(a), got(b), got(c), got(d)], [[['team', 'nation']], [['team', 'nation']], [], []], "'nation' reaches only the nation's seats");
  for (const x of all) x.drain();

  c.send({ type: 'CHAT', text: 'deal?', channel: { to: 'usa' } });
  const dm = [['deal?', { to: 'usa' }]];
  eq([got(a), got(b), got(c), got(d)], [dm, dm, dm, []], '{to} reaches the target nation and the sender\'s own, nobody else');
  eq(a.ofType('CHAT_MESSAGE')[0].fromId, c.id, 'the DM names its sender');
  for (const x of all) x.drain();

  d.send({ type: 'CHAT', text: 'hello all' });
  d.send({ type: 'CHAT', text: 'hello all again', channel: 'all' });
  eq(all.map((x) => got(x).length), [2, 2, 2, 2], "'all' (and no channel) reaches everyone");
  for (const x of all) x.drain();

  // Errors: a seat without a nation, an unknown or absent target nation, a malformed channel.
  const e = new TestClient(relay);
  join(e, code, 'E');
  const history = e.ofType('CHAT_MESSAGE').map((m) => m.text);
  assert(history.includes('hello all') && history.includes('hello all again'), "the history replays 'all' lines");
  assert(!history.includes('team') && !history.includes('deal?'), 'nation and direct lines are not replayed');
  e.drain();
  e.send({ type: 'CHAT', text: 'x', channel: 'nation' });
  e.send({ type: 'CHAT', text: 'x', channel: { to: 'usa' } });
  a.send({ type: 'CHAT', text: 'x', channel: { to: 'japan' } }); // a country nobody joined
  a.send({ type: 'CHAT', text: 'x', channel: { to: 'atlantis' } });
  a.send({ type: 'CHAT', text: 'x', channel: 42 });
  a.send({ type: 'CHAT', text: 'x', channel: { to: 7 } });
  eq([...e.errors(), ...a.errors()], Array(6).fill('BAD_MESSAGE'), 'bad channels are refused');
  eq(all.map((x) => x.ofType('CHAT_MESSAGE').filter((m) => m.text === 'x').length), [0, 0, 0, 0], 'and deliver nothing');
}, PROD_ABUSE);

test('M2.8: chat channels in game; {to} an AI nation reaches only the sender\'s nation; DM shares the chat rate limit', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const b = new TestClient(relay);
  create(a, 'A', { aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  join(b, a.lastLobby().matchId, 'B');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  assert(a.ofType('START_MATCH').length === 1, 'started');
  a.drain();
  b.drain();
  a.send({ type: 'CHAT', text: 'to the AI', channel: { to: 'china' } });
  eq([a.ofType('CHAT_MESSAGE').length, b.ofType('CHAT_MESSAGE').length], [1, 0], 'an AI nation is a valid target; only humans receive');
  for (let i = 0; i < 5; i++) a.send({ type: 'CHAT', text: `dm ${i}`, channel: { to: 'germany' } });
  eq(a.errors(), ['RATE_LIMITED'], 'nation, direct and room lines share the per-client chat limit');
  eq(b.ofType('CHAT_MESSAGE').length, 4, 'four DMs fit beside the first line');
}, PROD_ABUSE);

test("M2.8: map pings: in game only, default 'nation', channels like chat, bounded, rate limited, never in a TICK", 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'usa', 'germany']);
  const [a, b, c] = cs;
  a.send({ type: 'MAP_PING', x: 10, y: 20 });
  const pa = a.ofType('MAP_PING');
  eq(pa.map((p) => [p.fromId, p.name, p.x, p.y, p.channel]), [[a.id, 'S0', 10, 20, 'nation']], "default channel 'nation'");
  eq([b.ofType('MAP_PING').length, c.ofType('MAP_PING').length], [1, 0], 'the nation mate sees it, the other nation does not');
  c.send({ type: 'MAP_PING', x: 1, y: 2, channel: 'all' });
  eq(cs.map((x) => x.ofType('MAP_PING').length), [2, 2, 1], "'all' reaches everyone");
  c.send({ type: 'MAP_PING', x: 3, y: 4, channel: { to: 'usa' } });
  eq(cs.map((x) => x.ofType('MAP_PING').length), [3, 3, 2], '{to} reaches both nations');
  for (const x of cs) x.drain();
  a.send({ type: 'MAP_PING', x: -1, y: 0 });
  a.send({ type: 'MAP_PING', x: 1.5, y: 0 });
  a.send({ type: 'MAP_PING', x: 0, y: MAP_PING_MAX_COORD + 1 });
  a.send({ type: 'MAP_PING', x: '3', y: 0 });
  a.send({ type: 'MAP_PING', x: 0, y: 0, channel: { to: 'japan' } });
  eq(a.errors(), Array(5).fill('BAD_MESSAGE'), 'out of range, non-integer and bad channels refused');
  a.drain();
  for (let i = 0; i < 4; i++) a.send({ type: 'MAP_PING', x: i, y: i }); // with a's first ping: 5 in the window
  a.send({ type: 'MAP_PING', x: 9, y: 9 });
  eq(a.errors(), ['RATE_LIMITED'], 'the sixth ping in 5 s is rate limited');
  clock.t += 5000;
  a.drain();
  a.send({ type: 'MAP_PING', x: 9, y: 9 });
  eq(a.errors(), [], 'the window slides');
  // Pings never enter the lockstep stream.
  const t = config.inputDelayTicks;
  advance(cs, t, t + 2);
  for (const x of cs) eq(x.ticks().flatMap((m) => m.commands), [], 'no ping in any TICK');
  // Lobby: WRONG_PHASE.
  const lone = new TestClient(relay);
  create(lone);
  lone.send({ type: 'MAP_PING', x: 1, y: 1 });
  eq(lone.errors(), ['WRONG_PHASE'], 'no pings in the lobby');
}, PROD_ABUSE);

/** Advance three+ seats to the first hash boundary and ack it with the given checksums. */
function ackBoundary(cs: TestClient[], config: MatchConfig, checksums: number[]): number {
  const b = STATE_HASH_INTERVAL_TICKS;
  advance(cs, config.inputDelayTicks, b);
  cs.forEach((c, i) => c.send({ type: 'TICK_ACK', tick: b, checksum: checksums[i] }));
  return b;
}

test('M2.8: DESYNC goes only to the seat that disagrees with the majority of nations', 3, (relay) => {
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  const quietErr = console.error;
  console.error = () => {};
  try {
    const b = ackBoundary(cs, config, [7, 7, 9]);
    eq(cs.map((c) => c.ofType('DESYNC').length), [0, 0, 1], 'only the outlier hears DESYNC');
    const ds = cs[2].ofType('DESYNC')[0];
    eq(ds.tick, b, 'at the boundary');
    eq(ds.checksums, { [cs[0].id]: 7, [cs[1].id]: 7, [cs[2].id]: 9 }, 'with every checksum');
  } finally {
    console.error = quietErr;
  }
}, NO_PACING);

test('M2.8: DESYNC votes per nation: a split nation does not vote; no strict majority -> everyone', 3, (relay) => {
  const quietErr = console.error;
  console.error = () => {};
  try {
    // usa (2 seats split), germany, china: germany and china agree -> 2 of 3 nations -> majority.
    {
      const { cs, config } = startNations(relay, ['usa', 'usa', 'germany', 'china']);
      ackBoundary(cs, config, [5, 6, 5, 5]);
      eq(cs.map((c) => c.ofType('DESYNC').length), [0, 1, 0, 0], 'only the seat off the majority (the split nation\'s outlier)');
    }
    // usa split, germany 2, china 3: one vote each -> no strict majority -> broadcast.
    {
      const { cs, config } = startNations(relay, ['usa', 'usa', 'germany', 'china']);
      ackBoundary(cs, config, [1, 2, 2, 3]);
      eq(cs.map((c) => c.ofType('DESYNC').length), [1, 1, 1, 1], 'no majority: everyone hears it');
    }
    // A 2-seat nation that agrees counts once: usa (2 seats) says 1, germany and china say 2 -> 2 of 3.
    {
      const { cs, config } = startNations(relay, ['usa', 'usa', 'germany', 'china']);
      ackBoundary(cs, config, [1, 1, 2, 2]);
      eq(cs.map((c) => c.ofType('DESYNC').length), [1, 1, 0, 0], 'nations vote, not seats: both usa seats are the outliers');
    }
  } finally {
    console.error = quietErr;
  }
}, NO_PACING);

test('M2.8: reconnect tokens: WELCOME and START_MATCH carry the seat\'s own token, never shown to others', 2, (relay) => {
  const a = new TestClient(relay);
  const b = new TestClient(relay);
  const ta = a.ofType('WELCOME')[0].reconnectToken;
  const tb = b.ofType('WELCOME')[0].reconnectToken;
  assert(typeof ta === 'string' && ta.length >= 32 && ta !== tb, 'distinct, unguessable tokens');
  create(a);
  join(b, a.lastLobby().matchId);
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  eq([a.ofType('START_MATCH')[0].reconnectToken, b.ofType('START_MATCH')[0].reconnectToken], [ta, tb], 'per-seat START_MATCH');
  const seen = (x: TestClient, token: string) => x.ws.inbox.filter((m) => m.type !== 'WELCOME' && m.type !== 'START_MATCH').some((m) => JSON.stringify(m).includes(token));
  assert(!seen(a, ta) && !seen(a, tb) && !seen(b, ta) && !seen(b, tb), 'no token in any other message');
  assert(!JSON.stringify(a.ofType('START_MATCH')).includes(tb), "a never sees b's token");
}, PROD_ABUSE);

test('polish 13: a seat that keeps answering pings but stops submitting is dropped after STALL_MS, then leaves after the grace', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const d = config.inputDelayTicks;
  host.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] }); // the guest's tab is frozen: it never submits
  const round = () => {
    relay.heartbeat();
    host.conn.pong();
    if (guest.ws.readyState === SOCKET_OPEN) guest.conn.pong(); // the browser still answers pings
  };
  for (let i = 0; i < 5; i++) {
    clock.t += (STALL_MS - 1) / 5;
    round();
  }
  eq(guest.ws.readyState, SOCKET_OPEN, 'still connected just inside STALL_MS');
  eq(host.ticks().length, 0, 'tick d still waits on the guest');
  clock.t += 1;
  round();
  assert(guest.ws.readyState !== SOCKET_OPEN, 'the stalled seat is dropped after STALL_MS');
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.text === 'S1 lost connection'), 'it enters the disconnect grace');
  eq(host.ticks().length, 0, 'the held seat is still waited on during the grace');
  eq(relay.mirrorSeats(config.matchId)!.find((s) => s.id === guest.id)!.active, true, 'no SEAT_LEFT yet');
  clock.t += DISCONNECT_GRACE_MS;
  round();
  const ticks = host.ticks();
  eq(ticks.map((m) => m.tick), [d], 'tick d flushes once the grace ran out');
  eq(ticks[0].commands.map((c) => [c.type, (c as { seat?: string }).seat]), [['SEAT_LEFT', guest.id]], 'with a SEAT_LEFT for the stalled seat');
  host.send({ type: 'SUBMIT_COMMANDS', tick: d + 1, commands: [] });
  eq(host.ticks().map((m) => m.tick), [d, d + 1], 'the match goes on');
}, { ...PROD_ABUSE, tickPacing: false, parkedHoldMs: 0 });

test('playtest 4: sweep() alone drops a stalled seat at STALL_MS and releases it at the grace (no heartbeat needed)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const d = config.inputDelayTicks;
  host.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] }); // the guest never submits
  clock.t += STALL_MS - 1;
  relay.sweep();
  eq(guest.ws.readyState, SOCKET_OPEN, 'still connected just inside STALL_MS');
  clock.t += 1;
  relay.sweep();
  assert(guest.ws.readyState !== SOCKET_OPEN, 'sweep drops the stalled seat right at STALL_MS');
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  const ticks = host.ticks();
  eq(ticks.map((m) => m.tick), [d], 'sweep releases the seat right at the grace');
  eq(ticks[0].commands.map((c) => [c.type, (c as { seat?: string }).seat]), [['SEAT_LEFT', guest.id]], 'with a SEAT_LEFT');
}, { ...PROD_ABUSE, tickPacing: false, parkedHoldMs: 0 });

test('M2.8: a reconnect inside the grace keeps the seat id; missed ticks are resent; lockstep resumes', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const t = config.inputDelayTicks;
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [move(1)] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  eq(guest.ticks().map((m) => m.tick), [t], 'guest received tick t');
  guest.close(); // the socket drops (no LEAVE_ROOM); guest "sends" t+2 while offline (lost)
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.text === 'S1 lost connection'), 'notice');
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  eq(host.ticks().map((m) => m.tick), [t, t + 1], 'tick t+1 (guest submitted it) flushes; t+2 waits on the held seat');
  eq(host.ticks()[1].commands.map((c) => c.playerId), [seat], "the guest's command is in t+1");
  clock.t += DISCONNECT_GRACE_MS - 1;
  relay.heartbeat();
  eq(host.ticks().length, 2, 'still held inside the grace');
  eq(relay.mirrorSeats(config.matchId)!.find((s) => s.id === seat)!.active, true, 'no SEAT_LEFT');

  const back = new TestClient(relay);
  const rejoin = (x: TestClient, extra: Record<string, unknown> = {}) =>
    x.send({
      type: 'REJOIN',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: SIM_CONTENT_HASH,
      matchId: config.matchId,
      seat,
      token: tokens[1],
      lastTick: t,
      submittedThrough: t + 2,
      ...extra,
    });
  rejoin(back, { token: 'wrong' });
  rejoin(back, { seat: host.id }); // the guest's token does not open the host's seat
  eq(back.errors(), ['REJOIN_FAILED', 'REJOIN_FAILED'], 'wrong token or a seat not held: refused');
  back.drain();
  rejoin(back);
  eq(back.errors(), [], 'accepted');
  eq(back.id, seat, 'the connection is the old seat again');
  const rj = back.ofType('REJOINED');
  eq(rj.map((m) => [m.playerId, m.config.matchId, m.nextTick]), [[seat, config.matchId, t + 2]], 'REJOINED');
  assert(rj[0].reconnectToken !== tokens[1], 'the token is rotated');
  eq(back.ticks().map((m) => m.tick), [t + 1, t + 2], 'missed tick t+1 resent, then t+2 (lost submission counted empty) flushed');
  eq(host.ticks().map((m) => m.tick), [t, t + 1, t + 2], 'the host resumes too');
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.text === 'S1 reconnected'), 'reconnect notice');
  // Lockstep continues under the same seat id.
  back.send({ type: 'SUBMIT_COMMANDS', tick: t + 3, commands: [move(2)] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t + 3, commands: [] });
  const last = host.ticks().at(-1)!;
  eq([last.tick, last.commands.map((c) => c.playerId)], [t + 3, [seat]], "the rejoined seat's commands carry its old id");
  eq(rj[0].lobby.players.map((p) => p.connected), [true, true], 'still connected in the roster');
  for (const s of relay.mirrorSeats(config.matchId)!) assert(s.active, 'every seat active');
  for (const m of [...host.ticks(), ...back.ticks()]) assert(!m.commands.some((c) => c.type === 'SEAT_LEFT'), 'no SEAT_LEFT');
  // Once a later REJOIN proves the client has the new token, the old one is spent.
  back.close();
  const again = new TestClient(relay);
  rejoin(again, { lastTick: t + 3, submittedThrough: t + 3, token: rj[0].reconnectToken });
  eq([again.errors(), again.id], [[], seat], 'the new token reclaims the seat');
  const t2 = again.ofType('REJOINED')[0].reconnectToken;
  again.close();
  const third = new TestClient(relay);
  rejoin(third, { lastTick: t + 3, submittedThrough: t + 3 });
  eq(third.errors(), ['REJOIN_FAILED'], 'the rotated-out token is refused');
  third.drain();
  rejoin(third, { lastTick: t + 3, submittedThrough: t + 3, token: t2 });
  eq([third.errors(), third.id], [[], seat], 'the newest token works');
}, PROD_ABUSE);

test('polish 25: a REJOINED lost with its socket does not cost the seat (the presented token stays valid)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const t = config.inputDelayTicks;
  guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  guest.close();
  const rejoin = (x: TestClient, token: string) =>
    x.send({ type: 'REJOIN', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: config.matchId, seat, token, lastTick: t, submittedThrough: t });
  const first = new TestClient(relay);
  rejoin(first, tokens[1]);
  eq([first.errors(), first.ofType('REJOINED').length], [[], 1], 'REJOINED (a new token issued)');
  first.close(); // dropped before the client read REJOINED: it still only knows the old token
  const second = new TestClient(relay);
  rejoin(second, tokens[1]);
  eq([second.errors(), second.id, second.ofType('REJOINED').length], [[], seat, 1], 'the old token still reclaims the seat');
}, PROD_ABUSE);

test('M2.8: a seat of the room cannot REJOIN as another of its seats (the room is not torn down)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const hostId = host.id;
  const t = config.inputDelayTicks;
  guest.close();
  const msg = {
    type: 'REJOIN',
    protocolVersion: PROTOCOL_VERSION,
    contentHash: SIM_CONTENT_HASH,
    matchId: config.matchId,
    seat,
    token: tokens[1],
    lastTick: t - 1,
    submittedThrough: t - 1,
  };
  host.drain();
  host.send(msg);
  eq([host.errors(), host.id], [['REJOIN_FAILED'], hostId], 'refused; the host keeps its own seat');
  eq(relay.mirrorSeats(config.matchId)!.map((s) => s.active), [true, true], 'nobody left');
  const back = new TestClient(relay);
  back.send(msg);
  eq([back.errors(), back.id], [[], seat], 'the real owner still reclaims the seat');
  back.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  eq(host.ticks().at(-1)!.tick, t, 'lockstep continues');
}, PROD_ABUSE);

test('M2.8: after the grace the seat leaves (SEAT_LEFT) and REJOIN fails; LEAVE_ROOM leaves at once', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const t = config.inputDelayTicks;
  // c leaves on purpose: no grace.
  c.send({ type: 'LEAVE_ROOM' });
  a.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  b.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  eq(a.ticks().map((m) => [m.tick, m.commands.map((x) => x.type)]), [[t, ['SEAT_LEFT']]], 'LEAVE_ROOM: SEAT_LEFT at once');
  // b's socket drops: held, then the grace runs out.
  const seat = b.id;
  b.close();
  a.send({ type: 'SUBMIT_COMMANDS', tick: t + 1, commands: [] });
  eq(a.ticks().length, 1, 'waiting on the held seat');
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat();
  let ticks = a.ticks();
  eq(ticks.map((m) => m.tick), [t, t + 1], 'the grace ran out: no longer waited on');
  eq(ticks[1].commands.length, 0, 'parked first (playtest 6): no SEAT_LEFT yet');
  let next = t + 2;
  for (let ms = 0; ms < PARKED_HOLD_MS; ms += 5000) {
    a.send({ type: 'SUBMIT_COMMANDS', tick: next++, commands: [] });
    clock.t += 5000;
    relay.heartbeat();
    a.conn.pong();
  }
  a.send({ type: 'SUBMIT_COMMANDS', tick: next, commands: [] });
  ticks = a.ticks();
  eq(ticks.at(-1)!.commands.map((x) => [x.type, (x as { seat?: string }).seat]), [['SEAT_LEFT', seat]], 'SEAT_LEFT for b');
  eq(a.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'b shown disconnected');
  const late = new TestClient(relay);
  late.send({
    type: 'REJOIN',
    protocolVersion: PROTOCOL_VERSION,
    contentHash: SIM_CONTENT_HASH,
    matchId: config.matchId,
    seat,
    token: tokens[1],
    lastTick: t,
    submittedThrough: t,
  });
  eq(late.errors(), ['REJOIN_FAILED'], 'too late to rejoin');
  assert(late.id !== seat, 'the connection keeps its own id');
}, PROD_ABUSE);

test('M2.8: a REJOIN only counts the grace from the drop: expiry is enforced even before a heartbeat', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const seat = cs[1].id;
  cs[1].close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep(); // parked
  clock.t += PARKED_HOLD_MS;
  const late = new TestClient(relay);
  late.send({
    type: 'REJOIN',
    protocolVersion: PROTOCOL_VERSION,
    contentHash: SIM_CONTENT_HASH,
    matchId: config.matchId,
    seat,
    token: tokens[1],
    lastTick: config.inputDelayTicks - 1,
    submittedThrough: -1,
  });
  eq(late.errors(), ['REJOIN_FAILED'], 'refused');
  eq(cs[0].lastLobby().players.find((p) => p.id === seat)!.connected, false, 'and the seat left');
}, PROD_ABUSE);

const rejoinMsg = (config: MatchConfig, seat: string, token: string, lastTick: number, submittedThrough: number) => ({
  type: 'REJOIN',
  protocolVersion: PROTOCOL_VERSION,
  contentHash: SIM_CONTENT_HASH,
  matchId: config.matchId,
  seat,
  token,
  lastTick,
  submittedThrough,
});

test('reload: a REJOIN with lastTick -1 gets the whole match history; heldThrough covers the old page\'s submissions', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  // Well past the old 256-tick window: 600 ticks with a command from the guest now and then.
  for (let tick = d; tick < 600; tick++) {
    host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    guest.send({ type: 'SUBMIT_COMMANDS', tick, commands: tick % 100 === 0 ? [move(tick)] : [] });
  }
  // The old page had stepped to 599 and so submitted 600..602 before the reload closed its socket.
  for (let tick = 600; tick < 600 + d; tick++) guest.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  const live = guest.ticks();
  eq(live.length, 600 - d, 'the guest saw ticks d..599 (0..d-1 came with the start)');
  guest.close();
  host.send({ type: 'SUBMIT_COMMANDS', tick: 600, commands: [] });
  eq(host.ticks().at(-1)!.tick, 600, 'tick 600 flushes on the submission the old page sent');
  host.drain();

  // The reloaded page: a fresh connection, nothing received, submissions unknown.
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([back.errors(), back.id], [[], seat], 'accepted as the old seat');
  const rj = back.ofType('REJOINED')[0];
  eq([rj.nextTick, rj.heldThrough], [601, 600 + d - 1], 'nextTick and the held submissions (601, 602)');
  const resent = back.ticks();
  eq(resent.map((m) => m.tick), Array.from({ length: 601 }, (_, i) => i), 'every tick 0..600 resent in order');
  eq(JSON.stringify(resent.slice(d, 600)), JSON.stringify(live), 'byte-identical to what the old page received');
  eq(resent.slice(0, d).every((m) => m.commands.length === 0), true, 'the pre-filled input-delay ticks are empty');
  // Replaying, the client skips ticks <= heldThrough; submitting one again is refused.
  back.drain();
  back.send({ type: 'SUBMIT_COMMANDS', tick: rj.heldThrough!, commands: [] });
  eq(back.errors(), ['BAD_MESSAGE'], 'a held tick cannot be submitted twice');
  back.drain();
  host.send({ type: 'SUBMIT_COMMANDS', tick: 601, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: 602, commands: [] });
  host.send({ type: 'SUBMIT_COMMANDS', tick: 603, commands: [] });
  eq(back.ticks().map((m) => m.tick), [601, 602], 'the held ticks flush');
  back.send({ type: 'SUBMIT_COMMANDS', tick: rj.heldThrough! + 1, commands: [move(9)] });
  const last = host.ticks().at(-1)!;
  eq([last.tick, last.commands.map((c) => c.playerId)], [603, [seat]], 'lockstep resumes with the replayed client');
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.text === 'S1 reconnected'), 'reconnect notice');
}, { ...PROD_ABUSE, ...NO_PACING });

test('reload: past the tick-history cap a full REJOIN is refused (a recent one still works)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  advance(cs, config.inputDelayTicks, 299);
  eq(guest.ticks().at(-1)!.tick, 299, 'ticks flowed');
  guest.close();
  const full = new TestClient(relay);
  full.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq(full.errors(), ['REJOIN_FAILED'], 'tick 0 is no longer held: the reload cannot rebuild');
  const recent = new TestClient(relay);
  recent.send(rejoinMsg(config, seat, tokens[1], 290, 299));
  eq([recent.errors(), recent.id], [[], seat], 'a socket drop with a recent lastTick still rejoins');
  eq(recent.ticks().map((m) => m.tick), [291, 292, 293, 294, 295, 296, 297, 298, 299], 'the recent gap is resent');
  void host;
}, { ...PROD_ABUSE, ...NO_PACING, tickHistoryCap: 100 });

test('polish 16: a reload REJOIN 14 s after the drop is not dropped as a stall while it replays', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const gap = 2000;
  advance(cs, config.inputDelayTicks, gap - 1);
  guest.close(); // the page reloads
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap, commands: [] });
  let back: TestClient | null = null;
  const beat = (ms: number) => {
    clock.t += ms;
    relay.heartbeat();
    host.conn.pong();
    if (back && back.ws.readyState === SOCKET_OPEN) back.conn.pong(); // the replaying tab still PINGs
  };
  beat(14_000);
  back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([back.errors(), back.id], [[], seat], 'the reload reclaims its seat');
  for (let i = 0; i < 4; i++) beat(5000);
  eq(back.ws.readyState, SOCKET_OPEN, '20 s into its replay, the reloaded seat is still connected');
  const allowance = STALL_MS + gap * REPLAY_STALL_MS_PER_TICK;
  beat(allowance - 20_000 - 1000);
  eq(back.ws.readyState, SOCKET_OPEN, 'still connected inside its catch-up allowance');
  beat(2000);
  assert(back.ws.readyState !== SOCKET_OPEN, 'a seat that never submits after its catch-up allowance is still dropped');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 8: a slow reload replay that reports progress (PING.replayedTick) is not stall-dropped; one that stops is', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const gap = 2000;
  advance(cs, config.inputDelayTicks, gap - 1);
  guest.close(); // the page reloads on a slow device
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap, commands: [] });
  let back: TestClient | null = null;
  let replayed = 0;
  const beat = (ms: number, progress: number) => {
    clock.t += ms;
    if (back && back.ws.readyState === SOCKET_OPEN && progress > 0) {
      replayed += progress;
      back.send({ type: 'PING', clientTime: 0, replayedTick: replayed });
    }
    relay.heartbeat();
    host.conn.pong();
    if (back && back.ws.readyState === SOCKET_OPEN) back.conn.pong();
  };
  beat(10_000, 0);
  back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([back.errors(), back.id], [[], seat], 'setup: the reload reclaims its seat');
  const allowance = STALL_MS + gap * REPLAY_STALL_MS_PER_TICK;
  // Replays 10 ticks every 2 s: far slower than the per-tick allowance assumes.
  for (let ms = 0; ms < allowance + 30_000; ms += 2000) beat(2000, 10);
  eq(back.ws.readyState, SOCKET_OPEN, 'still replaying (progress reported) well past the per-tick allowance: not dropped');
  eq(back.errors(), [], 'no error');
  assert(!host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && /left/.test(m.text)), 'the others are not told it left');
  // The replay stops moving (a frozen tab): dropped once REPLAY_PROGRESS_GRACE_MS has passed.
  for (let ms = 0; ms < REPLAY_PROGRESS_GRACE_MS + 6000; ms += 2000) beat(2000, 0);
  assert(back.ws.readyState !== SOCKET_OPEN, 'a replay that stops reporting progress is stall-dropped');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 39: a seat replaying a reload can be continued without after CATCH_UP_STOP_WAITING_AFTER_MS; it rejoins the lockstep once caught up', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const gap = 2000;
  advance(cs, config.inputDelayTicks, gap - 1);
  guest.close(); // the page reloads (a slow device: its replay outlasts the allowance)
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap, commands: [] });
  let back: TestClient | null = null;
  const beat = (ms: number) => {
    clock.t += ms;
    relay.heartbeat();
    host.conn.pong();
    if (back && back.ws.readyState === SOCKET_OPEN) back.conn.pong();
  };
  beat(5000);
  back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([back.errors(), back.id], [[], seat], 'setup: the reload reclaims its seat');
  beat(STOP_WAITING_AFTER_MS);
  host.send({ type: 'STOP_WAITING', tick: gap });
  eq(host.ticks().at(-1)!.tick, gap - 1, 'a catching-up seat is not released after only STOP_WAITING_AFTER_MS');
  beat(CATCH_UP_STOP_WAITING_AFTER_MS - STOP_WAITING_AFTER_MS - 5000);
  host.send({ type: 'STOP_WAITING', tick: gap });
  eq(host.errors(), [], 'no error');
  eq(host.ticks().at(-1)!.tick, gap, 'after CATCH_UP_STOP_WAITING_AFTER_MS the battle goes on');
  eq(host.ticks().at(-1)!.commands.map((x) => x.type), [], 'no SEAT_LEFT: the seat is only not waited on');
  eq(back.ws.readyState, SOCKET_OPEN, 'the catching-up seat keeps its socket and replay');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'shown as not connected while it catches up');
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap + 1, commands: [] });
  eq(host.ticks().at(-1)!.tick, gap + 1, 'not waited on while it catches up');
  // Its replayed past: ticks already broadcast (more than RESUME_LATE_SLACK_TICKS back) are dropped silently.
  back.send({ type: 'SUBMIT_COMMANDS', tick: gap - 30, commands: [] });
  eq(back.errors(), [], 'replayed submissions for broadcast ticks are silent');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'still catching up');
  // Caught up (playing live, a tick behind the room): it is back in the lockstep from the next tick.
  back.send({ type: 'SUBMIT_COMMANDS', tick: gap + 1, commands: [] });
  eq(back.errors(), [], 'its live submission is accepted');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, true, 'connected again once caught up');
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap + 2, commands: [] });
  eq(host.ticks().at(-1)!.tick, gap + 2, 'its live submission filled the next tick');
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap + 3, commands: [] });
  eq(host.ticks().at(-1)!.tick, gap + 2, 'waited on again');
  back.send({ type: 'SUBMIT_COMMANDS', tick: gap + 2, commands: [move(1)] });
  eq(host.ticks().at(-1)!.tick, gap + 3, 'and the lockstep runs with it');
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && /caught up/.test(m.text)), 'everyone is told it is back');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 42: a resuming seat (STOP_WAITING while it replayed) that goes silent is dropped, then leaves; the match can end', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const gap = 2000;
  advance(cs, config.inputDelayTicks, gap - 1);
  guest.close(); // the page reloads
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap, commands: [] });
  let back: TestClient | null = null;
  let next = gap + 1;
  // The host plays on; the reloaded tab only answers pings (its JS froze after the REJOIN).
  const beat = (ms: number, submit: boolean) => {
    clock.t += ms;
    if (submit) host.send({ type: 'SUBMIT_COMMANDS', tick: next++, commands: [] });
    relay.heartbeat();
    host.conn.pong();
    if (back && back.ws.readyState === SOCKET_OPEN) back.conn.pong();
  };
  beat(5000, false);
  const rejoinedAt = clock.t;
  back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([back.errors(), back.id], [[], seat], 'setup: the reload reclaims its seat');
  beat(CATCH_UP_STOP_WAITING_AFTER_MS - 5000, false);
  host.send({ type: 'STOP_WAITING', tick: gap });
  eq(host.ticks().at(-1)!.tick, gap, 'setup: the battle goes on without the catching-up seat');
  eq(back.ws.readyState, SOCKET_OPEN, 'setup: it keeps its socket while it may still be replaying');
  const allowance = STALL_MS + gap * REPLAY_STALL_MS_PER_TICK;
  while (clock.t + 2000 < rejoinedAt + allowance) beat(2000, true);
  eq(back.ws.readyState, SOCKET_OPEN, 'kept inside its catch-up allowance');
  beat(2000, true);
  beat(2000, true);
  assert(back.ws.readyState !== SOCKET_OPEN, 'dropped once its catch-up allowance ran out without progress');
  for (let ms = 0; ms < DISCONNECT_GRACE_MS + PARKED_HOLD_MS + 5000; ms += 2000) beat(2000, true);
  beat(0, true);
  assert(
    host.ticks().some((m) => m.commands.some((x) => x.type === 'SEAT_LEFT' && (x as { seat?: string }).seat === seat)),
    'SEAT_LEFT is broadcast for it after the grace and the parked hold',
  );
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
  host.drain();
  host.send({ type: 'REGROUP' });
  eq(host.errors(), [], 'match_over is agreed: Regroup works');
  eq(host.lastLobby().phase, 'waiting', 'regrouped');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 43: a resuming seat dropped by checkResuming can REJOIN with a fresh catch-up allowance', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const gap = 2000;
  advance(cs, config.inputDelayTicks, gap - 1);
  guest.close(); // the page reloads
  host.send({ type: 'SUBMIT_COMMANDS', tick: gap, commands: [] });
  let back: TestClient | null = null;
  let next = gap + 1;
  let replayed = 0;
  const beat = (ms: number, submit: boolean, progress = 0) => {
    clock.t += ms;
    if (submit) host.send({ type: 'SUBMIT_COMMANDS', tick: next++, commands: [] });
    if (back && back.ws.readyState === SOCKET_OPEN && progress > 0) {
      replayed += progress;
      back.send({ type: 'PING', clientTime: 0, replayedTick: replayed });
    }
    relay.heartbeat();
    host.conn.pong();
    if (back && back.ws.readyState === SOCKET_OPEN) back.conn.pong();
  };
  beat(5000, false);
  back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  const token = back.ofType('REJOINED')[0]?.reconnectToken;
  assert(token, 'setup: the reload reclaims its seat');
  beat(CATCH_UP_STOP_WAITING_AFTER_MS - 5000, false);
  host.send({ type: 'STOP_WAITING', tick: gap });
  eq(host.ticks().at(-1)!.tick, gap, 'setup: the battle goes on without the catching-up seat');
  // Its tab is backgrounded: no progress, so checkResuming drops it.
  for (let i = 0; i < 60 && back.ws.readyState === SOCKET_OPEN; i++) beat(2000, true);
  assert(back.ws.readyState !== SOCKET_OPEN, 'setup: dropped by checkResuming');
  beat(2000, true);
  // The tab wakes up 2 s later, having replayed to tick 500, and reports progress every second.
  back = new TestClient(relay);
  replayed = 500;
  back.send(rejoinMsg(config, seat, token, 500, -1));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'REJOINED');
  for (let i = 0; i < 10; i++) beat(1000, true, 200);
  eq(back.ws.readyState, SOCKET_OPEN, 'still connected 10 s after the REJOIN while it reports progress');
  assert(!host.ticks().some((m) => m.commands.some((x) => x.type === 'SEAT_LEFT')), 'it never left');
  // Caught up: its first live submission puts it back in the lockstep.
  back.send({ type: 'SUBMIT_COMMANDS', tick: next, commands: [] });
  eq(back.errors(), [], 'its live submission is accepted');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, true, 'connected again once caught up');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 59: every human of a 2-human match drops at once: the seats are held for grace + parked hold, then the room ends', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['china', 'russia']);
  const [a, b] = cs;
  const d = config.inputDelayTicks;
  advance(cs, d, 39);
  a.close();
  b.close();
  for (let ms = 0; ms < 20_000; ms += 1000) {
    clock.t += 1000;
    relay.sweep();
  }
  assert(relay.tickLogStats(config.matchId) !== null, 'the room survives 20 s with both humans away');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, a.id, tokens[0], 39, 39));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'A rejoins at 20 s and is REJOINED');
  back.close();
  // Nobody comes back: after the grace and the parked hold the room ends, and the refusal no longer
  // guesses at a server restart.
  for (let ms = 0; ms < DISCONNECT_GRACE_MS + PARKED_HOLD_MS + 5000; ms += 1000) {
    clock.t += 1000;
    relay.sweep();
  }
  eq(relay.tickLogStats(config.matchId), null, 'the room ends once the hold runs out');
  const late = new TestClient(relay);
  late.send(rejoinMsg(config, b.id, tokens[1], 39, 39));
  // Polish loop 67: the proven seat is told it was away too long (dropped), not that the battle is gone.
  eq(
    late.ofType('ERROR').map((e) => [e.code, e.dropped ?? false, e.gone ?? false, /restart/.test(e.message), /away too long/.test(e.message)]),
    [['REJOIN_FAILED', true, false, false, true]],
    'a REJOIN after that is told it was away too long, with no restart guess',
  );
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 43: a parked seat that REJOINs with a long gap does not freeze the others while it replays', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [host, guest, mate] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  advance(cs, d, 100);
  guest.close();
  advance([host, mate], 101, 101);
  clock.t += DISCONNECT_GRACE_MS;
  host.conn.pong();
  mate.conn.pong();
  relay.sweep();
  advance([host, mate], 102, 1140);
  eq(host.ticks().at(-1)!.tick, 1140, 'setup: the battle went on while it was parked');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], 100, 100));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'the parked seat is reclaimed');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'not waited on while it replays');
  assert(host.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && /is back and catching up/.test(m.text)), 'everyone is told it is catching up');
  // 5 s of replay: the others keep playing.
  for (let i = 0; i < 5; i++) {
    clock.t += 1000;
    advance([host, mate], 1141 + i * 20, 1160 + i * 20);
    relay.heartbeat();
    host.conn.pong();
    mate.conn.pong();
    back.conn.pong();
  }
  eq(host.ticks().at(-1)!.tick, 1240, 'the host\'s ticks keep flowing while the returning seat replays');
  eq(back.ws.readyState, SOCKET_OPEN, 'the returning seat keeps its socket');
  // Caught up: its first live submission puts it back in the lockstep.
  back.send({ type: 'SUBMIT_COMMANDS', tick: 1241, commands: [] });
  eq(back.errors(), [], 'its live submission is accepted');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, true, 'connected again once caught up');
  advance([host, mate], 1241, 1242);
  eq(host.ticks().at(-1)!.tick, 1241, 'waited on again');
  back.send({ type: 'SUBMIT_COMMANDS', tick: 1242, commands: [] });
  eq(host.ticks().at(-1)!.tick, 1242, 'and the lockstep runs with it');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 11: a resuming seat playing live a few ticks behind the room rejoins the lockstep (no ~7 s drop loop)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  advance(cs, d, 100);
  guest.close(); // its wifi drops; the battle goes on and the seat is parked
  advance([host], 101, 101);
  clock.t += DISCONNECT_GRACE_MS;
  host.conn.pong();
  relay.sweep();
  advance([host], 102, 400);
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], 100, 100));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'setup: the parked seat is reclaimed');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'setup: resuming, not waited on');
  // The host paces the room; the returning seat steps a few ticks behind it, so each submission
  // (its tick + input delay) names a tick the room already broadcast. Before the fix these were
  // dropped silently and checkResuming dropped the seat every REJOIN_SUBMIT_MS + gap * 3 ms.
  const nextTick = host.ticks().at(-1)!.tick + 1;
  back.send({ type: 'SUBMIT_COMMANDS', tick: nextTick - 3, commands: [move(1)] });
  eq(back.errors(), [], 'its late live submission is accepted');
  eq(host.lastLobby().players.find((p) => p.id === seat)!.connected, true, 'connected again: it plays live');
  advance([host], nextTick, nextTick + 1);
  eq(host.ticks().at(-1)!.tick, nextTick, 'its late commands went to the next tick, and the room waits on it again');
  assert(
    host.ticks().at(-1)!.commands.some((c) => c.type === 'MOVE' && c.playerId === seat),
    'the commands of its first live submission are not lost',
  );
  // Its next submission (tick nextTick - 2) carries commands: it lands right after the first.
  back.send({ type: 'SUBMIT_COMMANDS', tick: nextTick - 2, commands: [move(2)] });
  eq(back.errors(), [], 'the re-stamped submission is accepted');
  eq(host.ticks().at(-1)!.tick, nextTick + 1, 'the lockstep runs with it');
  // Empty submissions shrink the shift back to the normal input delay (each skips one slot).
  for (let t = nextTick - 1; t < nextTick + 2; t++) back.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  eq(back.errors(), [], 'no "already broadcast" errors while the shift shrinks');
  advance([host], nextTick + 2, nextTick + 2);
  eq(host.ticks().at(-1)!.tick, nextTick + 1, 'skipped slots are filled by the next submission, not twice');
  advance([back], nextTick + 2, nextTick + 2);
  eq(host.ticks().at(-1)!.tick, nextTick + 2, 'back on its own ticks: submission tick N is relay tick N');
  eq(back.errors(), [], 'no errors');
  // Ten seconds later it is still in the battle (the old loop dropped it after ~6 s).
  for (let i = 0; i < 10; i++) {
    clock.t += 1000;
    const from = host.ticks().at(-1)!.tick + 1;
    advance([host, back], from, from + 19);
    relay.heartbeat();
    host.conn.pong();
    back.conn.pong();
  }
  eq(back.ws.readyState, SOCKET_OPEN, 'not dropped as "stopped catching up"');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 64: a late-shifted seat that drops and REJOINs keeps its numbering: its next orders reach a TICK', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  advance(cs, d, 100);
  guest.close();
  advance([host], 101, 101);
  clock.t += DISCONNECT_GRACE_MS;
  host.conn.pong();
  relay.sweep();
  advance([host], 102, 400);
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], 100, 100));
  eq(back.errors(), [], 'setup: the parked seat is reclaimed');
  const nextTick = host.ticks().at(-1)!.tick + 1;
  // Late by 3: its client tick nextTick - 3 is relay tick nextTick (lateShift 3).
  back.send({ type: 'SUBMIT_COMMANDS', tick: nextTick - 3, commands: [move(1)] });
  advance([host], nextTick, nextTick);
  eq(host.ticks().at(-1)!.tick, nextTick, 'setup: the shifted submission was broadcast');
  // Its socket drops before its next submission; it REJOINs at once.
  const token = back.ofType('REJOINED')[0].reconnectToken;
  back.close();
  const again = new TestClient(relay);
  again.send(rejoinMsg(config, seat, token, nextTick, nextTick - 3));
  eq(again.errors(), [], 'the REJOIN is accepted');
  const rejoined = again.ofType('REJOINED')[0];
  eq([rejoined.nextTick, rejoined.heldThrough], [nextTick + 1, nextTick - 3], 'heldThrough is in the client\'s own numbering');
  // The client submits its next ticks (it skips only through heldThrough): their orders are not lost.
  again.send({ type: 'SUBMIT_COMMANDS', tick: nextTick - 2, commands: [move(2)] });
  again.send({ type: 'SUBMIT_COMMANDS', tick: nextTick - 1, commands: [move(3)] });
  eq(again.errors(), [], 'no "already broadcast" errors');
  advance([host], nextTick + 1, nextTick + 2);
  const ticks = host.ticks().filter((m) => m.tick > nextTick);
  eq(ticks.map((m) => m.tick), [nextTick + 1, nextTick + 2], 'the lockstep runs with it');
  eq(
    ticks.map((m) => m.commands.filter((c) => c.type === 'MOVE' && c.playerId === seat).map((c) => c.seq)),
    [[2], [3]],
    'its orders after the REJOIN reach a TICK',
  );
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 42: a defeated watcher whose tab froze does not block the winner\'s match_over or Regroup', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay, '1.1.1.1');
  const b = new TestClient(relay, '2.2.2.2');
  create(a, 'A', { maxPlayers: 4, aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  join(b, a.lastLobby().matchId, 'B');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  for (const c of [a, b]) c.send({ type: 'SET_READY', ready: true });
  const config = a.ofType('START_MATCH')[0].config;
  const d = config.inputDelayTicks;
  advance([a, b], d, d + 9);
  for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  // a watches; its tab then freezes (pongs only). b plays on for 10 minutes.
  let next = d + 10;
  for (let ms = 0; ms < 10 * 60_000; ms += 2000) {
    clock.t += 2000;
    b.send({ type: 'SUBMIT_COMMANDS', tick: next++, commands: [] });
    relay.heartbeat();
    a.conn.pong();
    b.conn.pong();
  }
  eq(a.ws.readyState, SOCKET_OPEN, 'setup: the frozen watcher keeps its socket');
  b.send({ type: 'REPORT_EVENT', events: [
    { kind: 'player_defeated', playerId: 'n-china' },
    { kind: 'match_over', winnerId: 'n-germany', winnerIds: ['n-germany'] },
  ] });
  b.drain();
  b.send({ type: 'REGROUP' });
  eq(b.errors(), [], 'the win is agreed without the watcher: Regroup works');
  eq(b.lastLobby().phase, 'waiting', 'regrouped');
}, { ...PROD_ABUSE, ...NO_PACING, tallyMinMatchTicks: 0 });

test('polish 42: a defeat agreed after the winner reported match_over decides it without the (frozen) watcher', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  advance(cs, config.inputDelayTicks, config.inputDelayTicks + 9);
  // b reports both at once; a reports only its own defeat, then its tab freezes.
  b.send({ type: 'REPORT_EVENT', events: [
    { kind: 'player_defeated', playerId: 'n-usa' },
    { kind: 'match_over', winnerId: 'n-germany', winnerIds: ['n-germany'] },
  ] });
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  b.drain();
  b.send({ type: 'REGROUP' });
  eq(b.errors(), [], 'the pending match_over is decided once the defeat is agreed');
}, { ...PROD_ABUSE, ...NO_PACING, tallyMinMatchTicks: 0 });

test('polish 16: a seat inside its grace can REJOIN after the others agreed match_over, and see the end', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = c.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 9);
  const lastSeen = c.ticks().at(-1)!.tick;
  for (const tick of [d + 10, d + 11]) c.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  c.close();
  advance([a, b], d + 10, d + 11);
  for (const x of [a, b]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  assert(relay.tickLogStats(config.matchId)!.ticks > 0, 'the tick log is kept while a seat is away');
  clock.t += 3000;
  relay.heartbeat();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[2], lastSeen, d + 11));
  eq([back.errors(), back.id], [[], seat], 'the seat in its grace rejoins the finished match');
  eq(back.ticks().map((m) => m.tick), [d + 10, d + 11], 'and receives the ticks it missed');
  eq(relay.tickLogStats(config.matchId)!.ticks, 0, 'the log is dropped once nobody can need it');
}, { ...PROD_ABUSE, ...NO_PACING });

test('starting places: the first nation of a room starts where the draw says, and two rivals change sides when they regroup', 2, (relay) => {
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  eq(config.players.map((p) => [p.countryId, p.slot]), [['germany', 0], ['usa', 1]], 'the host is drawn to the second place');
  const d = config.inputDelayTicks;
  advance(cs, d, d + 3);
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  // The guest opens the next room and takes another nation: he still changes sides.
  cs[1].send({ type: 'REGROUP' });
  const code = cs[1].lastLobby().matchId;
  cs[1].send({ type: 'SELECT_COUNTRY', countryId: 'china' });
  join(cs[0], code);
  cs[0].send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  eq(cs[1].lastLobby().players.map((p) => [p.countryId, p.slot]), [['china', 1], ['usa', 0]], 'they do not change sides');
}, { ...NO_PACING, drawStart: () => 1 });

test('polish 16: a seat whose grace expires after the finish can still REGROUP from a fresh connection', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = c.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 9);
  c.close();
  for (const x of [a, b]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat();
  eq(relay.tickLogStats(config.matchId)!.ticks, 0, 'the log is dropped when the last away seat expires');
  const fresh = new TestClient(relay);
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[2] });
  eq(fresh.errors(), [], 'the expired seat still regroups with its token');
  eq(fresh.lastLobby().phase, 'waiting', 'into a fresh room');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 5: a seat released mid-match whose battle then ended is told so and offered the squad regroup', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = c.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 9);
  const lastSeen = c.ticks().at(-1)!.tick;
  c.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat(); // the grace runs out while the battle is still on
  for (const x of [a, b]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[2], lastSeen, lastSeen));
  const err = back.ofType('ERROR');
  eq(err.map((e) => [e.code, e.matchEnded ?? false, e.message]), [['REJOIN_FAILED', true, 'The battle ended while you were away']], 'told the battle ended');
  eq(err[0].outcome, 'loss', 'playtest 11: and how it ended for its nation (usa won, china lost)');
  const stranger = new TestClient(relay);
  stranger.send(rejoinMsg(config, seat, tokens[0], lastSeen, lastSeen));
  eq(stranger.ofType('ERROR').map((e) => e.matchEnded ?? false), [false], 'a wrong token learns nothing');
  a.send({ type: 'REGROUP' });
  const code = a.lastLobby().matchId;
  eq(back.ofType('REGROUP_OFFER').map((o) => [o.code, o.name]), [[code, 'S0']], 'the released seat is offered the regroup too');
  eq(stranger.ofType('REGROUP_OFFER').length, 0, 'the stranger is not');
  back.drain();
  back.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[2] });
  eq([back.errors(), back.ofType('REGROUP_OFFER').map((o) => o.code)], [[], [code]], 'and can follow it with its seat token');
  const late = new TestClient(relay);
  late.send(rejoinMsg(config, seat, tokens[2], lastSeen, lastSeen));
  eq(late.ofType('REGROUP_OFFER').map((o) => o.code), [code], 'a later return is offered the open regroup at once');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 28: a defeated seat that dropped mid-match is told the battle ended and can regroup after it', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = a.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 9);
  const lastSeen = a.ticks().at(-1)!.tick;
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  a.close(); // the beaten player's phone locks while it watches the end: a watcher seat, not held
  advance([b, c], d + 10, d + 11);
  for (const x of [b, c]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[1].id }] });
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[0], lastSeen, lastSeen));
  eq(back.ofType('ERROR').map((e) => [e.code, e.matchEnded ?? false]), [['REJOIN_FAILED', true]], 'told the battle ended (not "away too long")');
  b.send({ type: 'REGROUP' });
  const code = b.lastLobby().matchId;
  eq(back.ofType('REGROUP_OFFER').map((o) => o.code), [code], "a squadmate's regroup reaches the returned watcher");
  const fresh = new TestClient(relay);
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[0] });
  eq([fresh.errors(), fresh.ofType('REGROUP_OFFER').map((o) => o.code)], [[], [code]], 'REGROUP with the seat token is accepted');
  const stranger = new TestClient(relay);
  stranger.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[1] });
  eq(stranger.errors(), ['NOT_IN_ROOM'], 'a wrong token is still refused');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 41: a REJOIN replacing a half-open socket right after match_over is told the battle ended and offered the regroup', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const seat = a.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 9);
  const lastSeen = a.ticks().at(-1)!.tick;
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[1].id }] });
  relay.heartbeat();
  b.conn.pong(); // a's old socket went silent (half-open): still in the room, missed this heartbeat
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[0], lastSeen, lastSeen));
  eq(
    back.ofType('ERROR').map((e) => [e.code, e.matchEnded ?? false, e.message]),
    [['REJOIN_FAILED', true, 'The battle ended while you were away']],
    'told the battle ended (not "away too long")',
  );
  b.send({ type: 'REGROUP' });
  const code = b.lastLobby().matchId;
  eq(back.ofType('REGROUP_OFFER').map((o) => o.code), [code], "a squadmate's regroup reaches the returned seat");
  back.drain();
  back.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[0] });
  eq([back.errors(), back.ofType('REGROUP_OFFER').map((o) => o.code)], [[], [code]], 'and it can follow with its seat token');
}, { ...PROD_ABUSE, ...NO_PACING });

const lobbyRejoin = (matchId: string, seat: string, token: string) => ({
  type: 'REJOIN',
  protocolVersion: PROTOCOL_VERSION,
  contentHash: SIM_CONTENT_HASH,
  matchId,
  seat,
  token,
  lastTick: -1,
  submittedThrough: -1,
});

test('polish 28: a lone host whose link blips in the room keeps the room, its code, its nation and host rights', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay);
  const token = host.ofType('WELCOME')[0].reconnectToken;
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  pick(host, 'usa');
  const seat = host.id;
  host.close();
  eq(relay.roomCount, 1, 'the room survives the drop');
  clock.t += 3000;
  relay.heartbeat();
  const friend = new TestClient(relay);
  join(friend, code, 'Friend');
  eq(friend.errors(), [], 'the invite code still works during the blip');
  const lobby = friend.lastLobby();
  eq(lobby.players.map((p) => [p.name, p.connected, p.isHost]), [['Host', false, true], ['Friend', true, false]], 'the host is shown away, still host');
  pick(friend, 'germany');
  friend.send({ type: 'SET_READY', ready: true });
  const back = new TestClient(relay);
  back.send(lobbyRejoin(code, seat, 'wrong-token'));
  eq(back.errors(), ['REJOIN_FAILED'], 'a wrong token is refused');
  back.drain();
  back.send(lobbyRejoin(code, seat, token));
  eq([back.errors(), back.id], [[], seat], 'the seat is back under its old id');
  const after = back.lastLobby();
  eq(after.players.map((p) => [p.id === seat, p.connected, p.isHost, p.countryId]), [[true, true, true, 'usa'], [false, true, false, 'germany']], 'nation and host rights kept');
  host.send({ type: 'SET_READY', ready: true }); // the old socket is gone: nothing happens
  back.send({ type: 'SET_READY', ready: true });
  eq(back.ofType('START_MATCH').length, 1, 'the returned host starts the match');
}, PROD_ABUSE);

test('polish 28: an away seat holds the start; once its grace runs out it leaves the room', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay);
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const guest = new TestClient(relay);
  join(guest, code, 'Guest');
  pick(host, 'usa');
  pick(guest, 'germany');
  guest.send({ type: 'SET_READY', ready: true });
  guest.close();
  host.send({ type: 'SET_READY', ready: true });
  eq(host.ofType('START_MATCH').length, 0, 'no start while a seat is away');
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat();
  eq(host.lastLobby().players.map((p) => p.name), ['Host'], 'the away seat left after its grace');
  host.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat();
  eq(relay.roomCount, 0, 'an empty room is gone after the last grace');
}, PROD_ABUSE);

test('playtest 6: QUICK_PLAY after a reload takes the held seat back; it never seats a copy next to its own ghost', 2, (relay) => {
  clock.t = 1_000_000;
  const qp = (c: TestClient, name: string, held?: unknown) =>
    c.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name, ...(held ? { held } : {}) });
  const a = new TestClient(relay);
  const token = a.ofType('WELCOME')[0].reconnectToken!;
  qp(a, 'ATLAS-99');
  const code = a.lastLobby().matchId;
  const seat = a.id;
  pick(a, 'china');
  a.close(); // page reload: the seat is held for the grace
  // The reloaded tab presents the held seat: it gets it back (same id, nation, host rights).
  const back = new TestClient(relay);
  qp(back, 'ATLAS-99', { matchId: code, seat, token });
  eq([back.errors(), back.id], [[], seat], 'the held seat is back');
  eq(back.lastLobby().players.map((p) => [p.name, p.isHost, p.countryId, p.connected]), [['ATLAS-99', true, 'china', true]], 'no ghost, no copy');
  // Without the secret (another tab): never the room whose away seat carries the same call sign.
  back.close();
  const other = new TestClient(relay);
  qp(other, 'ATLAS-99');
  assert(other.lastLobby().matchId !== code, 'not seated next to its own offline ghost');
  // A stranger is never parked in a briefing whose only seats are offline (playtest 6: a ghost host,
  // "All ready, but X is offline" and no way to start): it gets a live room instead.
  const stranger = new TestClient(relay);
  qp(stranger, 'URSA-36');
  assert(stranger.lastLobby().matchId !== code, 'strangers do not join an all-offline room');
}, PROD_ABUSE);

test('playtest 7: QUICK_PLAY never hands back a held seat in a private room the player walked away from', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const token = a.ofType('WELCOME')[0].reconnectToken!;
  create(a, 'QUASAR-39'); // Play with friends: a private, unlisted room
  const code = a.lastLobby().matchId;
  const seat = a.id;
  a.close(); // the player navigated away: the seat is held for the grace
  const back = new TestClient(relay);
  back.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'QUASAR-39', held: { matchId: code, seat, token } });
  eq(back.errors(), [], 'no error');
  assert(back.lastLobby().matchId !== code, 'PLAY matchmakes instead of returning to the private room');
  assert(back.lastLobby().settings.quickPlay && back.lastLobby().settings.listed, 'a public quick-play room');
}, PROD_ABUSE);

test('M2.8: a REJOIN over a half-open old socket terminates it and takes the seat over', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const last = config.inputDelayTicks - 1;
  const thief = new TestClient(relay);
  thief.send(rejoinMsg(config, seat, tokens[0], last, last)); // someone else's token
  eq(thief.errors(), ['REJOIN_FAILED'], 'a wrong token never touches a live seat');
  eq(guest.ws.readyState, SOCKET_OPEN, 'the live socket is untouched');
  // The old socket goes half-open: it misses a heartbeat round (FakeSocket never pongs).
  relay.heartbeat();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], last, last));
  eq(guest.ws.readyState, SOCKET_CLOSED, 'the old socket is terminated');
  eq([back.errors(), back.id, back.ofType('REJOINED').length], [[], seat, 1], 'the new connection has the seat');
  host.send({ type: 'SUBMIT_COMMANDS', tick: last + 1, commands: [] });
  back.send({ type: 'SUBMIT_COMMANDS', tick: last + 1, commands: [] });
  eq(host.ticks().map((m) => m.tick), [last + 1], 'lockstep goes on');
  eq(guest.ticks().length, 0, 'the old socket gets nothing more');
}, PROD_ABUSE);

test('M2.8: a lone human against AI nations: the room survives a drop and the seat is reclaimed', 1, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const token = a.ofType('WELCOME')[0].reconnectToken;
  create(a, 'A', { aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  a.send({ type: 'SET_READY', ready: true });
  const config = a.ofType('START_MATCH')[0].config;
  const seat = a.id;
  a.close();
  eq(relay.roomCount, 1, 'held during the grace');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, token, config.inputDelayTicks - 1, config.inputDelayTicks - 1));
  eq([back.errors(), back.id], [[], seat], 'reclaimed');
  back.close();
  // Polish loop 67: held (lockstep frozen) for the grace and the parked hold, as long as the client redials.
  clock.t += DISCONNECT_GRACE_MS;
  relay.heartbeat();
  eq(relay.roomCount, 1, 'still held after the plain grace');
  clock.t += PARKED_HOLD_MS;
  relay.heartbeat();
  eq(relay.roomCount, 0, 'nobody came back: the room is gone after the grace and the hold');
}, PROD_ABUSE);

test('polish 5: a defeated seat whose socket drops is not held (no 15 s stall for the survivors)', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const t = config.inputDelayTicks;
  advance(cs, t, t + 1);
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  a.close(); // the beaten player closes the tab: no LEAVE_ROOM
  b.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  c.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  eq(b.ticks().at(-1)?.tick, t + 2, 'tick t+2 flushes at once: the defeated seat is not waited on');
  assert(
    b.ticks().some((m) => m.commands.some((x) => x.type === 'SEAT_LEFT')),
    'the defeated seat left (SEAT_LEFT) instead of being held',
  );
}, PROD_ABUSE);

test('playtest 8: a defeated seat that keeps watching never holds the survivors\' lockstep', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const t = config.inputDelayTicks;
  advance(cs, t, t + 1);
  // b and c already sent t+2; the defeat that is agreed meanwhile releases the tick at once.
  b.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  c.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  eq(b.ticks().at(-1)?.tick, t + 2, 'the tick waiting only on the defeated seat goes out once the defeat is agreed');
  // KEEP WATCHING with a frozen tab: the socket stays open, nothing is submitted.
  b.send({ type: 'SUBMIT_COMMANDS', tick: t + 3, commands: [] });
  c.send({ type: 'SUBMIT_COMMANDS', tick: t + 3, commands: [] });
  eq([b.ticks().at(-1)?.tick, a.ticks().at(-1)?.tick], [t + 3, t + 3], 'later ticks flush without it; the watcher still receives them');
  b.drain();
  clock.t += 60_000;
  relay.heartbeat();
  eq(b.ofType('WAITING').length, 0, 'no WAITING FOR the watcher');
  assert(a.ws.readyState !== SOCKET_CLOSED, 'the watcher is not stall-dropped');
  a.drain();
  a.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  eq(a.errors(), [], "the watcher's late tick is dropped quietly");
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 5: a seat in its grace can still REJOIN after the last other seat left the room', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const t = config.inputDelayTicks;
  advance(cs, t, t + 1);
  const seat = b.id;
  b.close(); // held
  clock.t += 1000;
  a.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  a.send({ type: 'LEAVE_ROOM' });
  eq(relay.roomCount, 1, 'the room survives while a seat is inside its grace');
  clock.t += 1000;
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], t, t + 1));
  eq([back.errors(), back.id, back.ofType('REJOINED').length], [[], seat, 1], 'REJOINED inside the grace');
  eq(back.ticks().map((m) => m.tick), [t + 1], 'the missed TICK is resent');
  back.send({ type: 'SUBMIT_COMMANDS', tick: t + 2, commands: [] });
  eq(back.ticks().at(-1)?.tick, t + 2, 'lockstep goes on for the rejoined seat');
  back.close();
  clock.t += DISCONNECT_GRACE_MS + PARKED_HOLD_MS;
  relay.heartbeat();
  eq(relay.roomCount, 0, 'destroyed once the last held seat expires (grace + hold: polish loop 67)');
}, PROD_ABUSE);

// ---------------------------------------------------------------------------
// M2.9 partners (bonus mode)
// ---------------------------------------------------------------------------

/** The sim plays `tree` with nothing changed but the Airlift, which every room's match adds to its powers. */
function grownFrom(played: CountryTechTree, tree: CountryTechTree): boolean {
  const { supportPowers, ...rest } = played;
  const { supportPowers: own, ...plain } = tree;
  return isDeepStrictEqual(rest, plain) && isDeepStrictEqual(supportPowers, [...own, AIRLIFT]);
}

const partner = (c: TestClient, partnerId: unknown) => c.send({ type: 'SELECT_PARTNER', partnerId });

test('globe loop 28: map events are on until the host turns them off; a change unreadies everyone', 2, (relay) => {
  const [a, b] = room(relay, 2, { mapId: 'random' });
  a.send({ type: 'UPDATE_SETTINGS', settings: { mapEvents: 'nope' } });
  eq(a.lastLobby().settings.mapEvents, true, 'on by default, junk ignored');
  pick(a, 'usa');
  pick(b, 'russia');
  b.send({ type: 'SET_READY', ready: true });
  a.send({ type: 'UPDATE_SETTINGS', settings: { mapEvents: false } });
  eq([a.lastLobby().settings.mapEvents, a.lastLobby().players.map((p) => p.ready)], [false, [false, false]], 'off, and everyone unready');
  assert(!('mapEvents' in readyAll([a, b])), 'off: the start config has no such key');
});

test('globe loop 28: a room with map events starts a match with them', 2, (relay) => {
  const [a, b] = room(relay, 2, { mapId: 'random' });
  pick(a, 'usa');
  pick(b, 'russia');
  const start = readyAll([a, b]);
  eq(start.mapEvents, true, 'the start config asks for them');
  for (const [rule, on] of Object.entries(NEW_BATTLE)) eq(start[rule as keyof typeof NEW_BATTLE], on, `${rule}: an online battle is played by the rules of every new one`);
});

test("M2.9: partnerMode setting: default 'off' (no partnerIds at start, today's shape); toggling unreadies", 2, (relay) => {
  const [a, b] = room(relay, 2, { mapId: 'random' });
  eq([a.lastLobby().settings.partnerMode, a.lastLobby().partners], ['off', {}], "default 'off', no picks");
  a.send({ type: 'UPDATE_SETTINGS', settings: { partnerMode: 'nope' } });
  eq(a.lastLobby().settings.partnerMode, 'off', 'junk ignored');
  pick(a, 'usa');
  pick(b, 'russia');
  b.send({ type: 'SET_READY', ready: true });
  a.send({ type: 'UPDATE_SETTINGS', settings: { partnerMode: 'bonus' } });
  eq(a.lastLobby().settings.partnerMode, 'bonus', "'bonus' applied");
  eq(a.lastLobby().players.map((p) => p.ready), [false, false], 'a partner mode change unreadies everyone');
  a.send({ type: 'UPDATE_SETTINGS', settings: { partnerMode: 'off' } });
  const config = readyAll([a, b]);
  assert(config.players.every((p) => !('partnerId' in p)), "'off': the start config carries no partnerId");
  const sim = new Simulation(config);
  assert(sim.state.players.every((p) => p.partnerId === null && grownFrom(p.techTree, playedTree(p.countryId))), "'off': partner-less trees");
});

test('M2.9: SELECT_PARTNER: PARTNER_INELIGIBLE (off, other bloc, no grant, unknown), President only, bad input', 3, (relay) => {
  const [a, b, c] = room(relay, 3, { mapId: 'random', maxPlayers: 3 });
  partner(a, 'brazil');
  eq(a.errors(), ['NOT_READY'], 'no nation yet');
  a.drain();
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'russia');
  partner(a, 'germany');
  eq(a.errors(), ['PARTNER_INELIGIBLE'], "partners 'off': ineligible");
  a.drain();
  a.send({ type: 'UPDATE_SETTINGS', settings: { partnerMode: 'bonus' } });

  // Only the effective President (2 seats: a holds PRES|MIL, b PREM|MINING).
  eq(rolesOf(a).slice(0, 2), [PRES | MIL, PREM | MINE], 'default split');
  partner(b, 'germany');
  eq(b.errors(), ['FORBIDDEN_ROLE'], 'the Premier may not pick');
  b.drain();
  // Eligibility: the Eurasian bloc gets no Atlantic-Pacific partner; countries without a grant and
  // unknown values are no partners.
  partner(c, 'germany');
  partner(c, 'usa');
  partner(c, 'nope');
  partner(c, 'russia');
  eq(c.errors(), ['PARTNER_INELIGIBLE', 'PARTNER_INELIGIBLE', 'PARTNER_INELIGIBLE', 'PARTNER_INELIGIBLE'], 'ineligible picks refused');
  c.drain();
  partner(c, 42);
  eq(c.errors(), ['BAD_MESSAGE'], 'a non-string partner');
  c.drain();
  eq(a.lastLobby().partners, {}, 'nothing picked yet');

  // Non-exclusive: both nations pick Brazil (eligible for everyone).
  partner(a, 'brazil');
  partner(c, 'brazil');
  eq([a.errors(), c.errors()], [[], []], 'both accepted');
  eq(a.lastLobby().partners, { usa: 'brazil', russia: 'brazil' }, 'non-exclusive picks');
  partner(a, 'germany');
  partner(c, 'domestic');
  eq(a.lastLobby().partners, { usa: 'germany', russia: 'domestic' }, 'bloc partner and domestic');

  // A claim moves the presidency: the new President may pick, the old one may not.
  claim(b, PRES);
  eq(rolesOf(a).slice(0, 2), [PREM | MINE, PRES | MIL], 'b is President now');
  partner(a, 'japan');
  eq(a.errors(), ['FORBIDDEN_ROLE'], 'the old President may not pick');
  a.drain();
  partner(b, 'japan');
  eq(b.errors(), [], 'the new President picks');

  // A changed pick unreadies the nation's seats; a ready President must un-ready first.
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  eq(a.errors(), [], 'a readied');
  b.send({ type: 'SET_READY', ready: false });
  partner(b, null);
  eq(a.lastLobby().partners, { russia: 'domestic' }, 'null drops the pick');
  eq(a.lastLobby().players.map((p) => p.ready), [false, false, false], "the nation's seats are unreadied");
  b.send({ type: 'SET_READY', ready: true });
  partner(b, 'japan');
  eq(b.errors(), ['WRONG_PHASE'], 'un-ready before picking');
});

test('M2.9: start: picks and the domestic default become partnerIds; the sim merges them; picks end with the nation', 2, (relay) => {
  const [a, b] = room(relay, 2, { mapId: 'random', partnerMode: 'bonus', aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  pick(a, 'germany');
  partner(a, 'japan');
  eq(a.lastLobby().partners, { germany: 'japan' }, 'picked');
  pick(a, 'usa');
  eq(a.lastLobby().partners, {}, 'the pick ended with the nation (its last seat left)');
  partner(a, 'australia');
  pick(b, 'russia');
  partner(b, 'brazil');
  partner(b, null);
  eq(a.errors().concat(b.errors()), [], 'no errors');
  const config = readyAll([a, b]);
  eq(
    config.players.map((p) => [p.countryId, p.partnerId]),
    [
      ['usa', 'australia'],
      ['russia', 'domestic'],
      ['china', 'domestic'],
    ],
    'pick, default for an unpicked nation and for the AI nation',
  );
  const sim = new Simulation(config);
  eq(
    sim.state.players.map((p) => [p.countryId, p.partnerId, grownFrom(p.techTree, playedTree(p.countryId, p.partnerId))]),
    [
      ['usa', 'australia', true],
      ['russia', 'domestic', true],
      ['china', 'domestic', true],
    ],
    "the sim merges each nation's grant",
  );
  partner(a, 'germany');
  eq(a.errors(), ['WRONG_PHASE'], 'fixed once the match starts');
});

test('M2.9: SELECT_PARTNER spends a lobby token', 2, (relay) => {
  clock.t = 5_000_000;
  const [a] = room(relay, 1, { mapId: 'random', partnerMode: 'bonus' });
  pick(a, 'usa');
  for (let i = 0; i < LOBBY_BUCKET_CAPACITY - 1; i++) partner(a, i % 2 === 0 ? 'brazil' : 'germany');
  eq(a.errors(), ['RATE_LIMITED'], 'the bucket runs dry (CREATE_ROOM and SELECT_COUNTRY spent two)');
}, PROD_ABUSE);


// --- M2 review fixes ---

test('M2 review: a nation holding a majority of seats cannot get another nation marked defeated (per-nation tally)', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const [a, b, c, d, e] = room(relay, 5, { mapId: 'random', maxPlayers: 5 });
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'usa');
  pick(d, 'russia');
  pick(e, 'russia');
  claim(d, PRES | MIL);
  const config = readyAll([a, b, c, d, e]);
  const t = config.inputDelayTicks;
  const cs = [a, b, c, d, e];
  for (const x of [...cs, watcher]) x.drain();
  const defeatRussia = { kind: 'player_defeated', playerId: 'n-russia' };
  // usa's three seats are 3 of 5 connected seats, but one nation of two: no majority of nations.
  for (const x of [a, b, c]) x.send({ type: 'REPORT_EVENT', events: [defeatRussia] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'no forged defeat on the public feed');
  submitAll(cs, t, [[], [], [], [{ type: 'ASSIGN_ROLE', seq: 1, seat: e.id, role: PRES }], []]);
  const eRow = () => relay.mirrorSeats(config.matchId)!.find((s) => s.id === e.id)!;
  eq(eRow().roles, PRES | PREM | MINE, 'the mirror applied ASSIGN_ROLE (russia is not defeated)');
  submitAll(cs, t + 1, [[], [], [], [], [powerCmd(1)]]);
  eq(lastTickCmds(a), [[e.id, 'USE_POWER']], "the new President's command is forwarded");
  eq(e.errors(), [], 'no FORBIDDEN_ROLE');
  eq(eRow().lastCommandTick, t + 1, 'activity recorded');
  // A nation votes only when all its connected seats agree: one russia seat is not russia's vote.
  d.send({ type: 'REPORT_EVENT', events: [defeatRussia] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'russia split: still no majority');
  // The legitimate result (both nations agree) publishes and freezes the mirror.
  e.send({ type: 'REPORT_EVENT', events: [defeatRussia] });
  eq(watcher.ofType('FEED_EVENT').map((m) => m.event.kind), ['player_defeated'], 'agreed by both nations');
  submitAll(cs, t + 2, [[], [], [], [], [powerCmd(2)]]);
  eq(eRow().lastCommandTick, t + 1, 'defeated: no activity recorded');
});

test('M2 review: a REPORT_EVENT flood cannot block other seats\' reports or player_defeated', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const { host, guest, config } = startTwo(relay);
  const structureType = Object.keys(BASE_STRUCTURES)[0];
  let id = 1;
  for (let i = 0; i < 130; i++) {
    const events = Array.from({ length: 32 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-germany', structureType, byId: null }));
    host.send({ type: 'REPORT_EVENT', events });
  }
  watcher.drain();
  // A real event both seats see still publishes (the guest's share of pending keys is untouched).
  const real = { kind: 'structure_destroyed', entityId: 99_999, ownerId: 'n-usa', structureType, byId: 'n-germany' };
  guest.send({ type: 'REPORT_EVENT', events: [real] });
  host.send({ type: 'REPORT_EVENT', events: [real] });
  eq(watcher.ofType('FEED_EVENT').map((m) => m.event.kind), ['structure_destroyed'], 'a real event still agrees');
  // player_defeated is never refused by the cap: the mirror freezes the nation's activity.
  for (const c of [host, guest]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  eq(watcher.ofType('FEED_EVENT').map((m) => m.event.kind), ['structure_destroyed', 'player_defeated'], 'defeat agreed');
  const t = config.inputDelayTicks;
  submitAll([host, guest], t, [[move(1)], [move(1)]]);
  const row = (c: TestClient) => relay.mirrorSeats(config.matchId)!.find((s) => s.id === c.id)!;
  eq([row(host).lastCommandTick, row(guest).lastCommandTick], [0, t], "the defeated nation's activity is frozen");
});

test('M2 review: a KICKed player cannot come back from a new connection at the same address', 2, (relay) => {
  const a = new TestClient(relay, '10.0.0.1');
  const b = new TestClient(relay, '::ffff:10.0.0.2');
  create(a);
  const code = a.lastLobby().matchId;
  join(b, code);
  a.send({ type: 'KICK', seat: b.id });
  eq(b.errors(), ['KICKED'], 'kicked');
  const again = new TestClient(relay, '10.0.0.2');
  join(again, code, 'Reloaded');
  eq(again.errors(), ['KICKED'], 'a reload from the same address is refused');
  const other = new TestClient(relay, '10.0.0.3');
  join(other, code, 'Other');
  eq(other.errors(), [], 'another address joins');
  eq(a.lastLobby().players.map((p) => p.name), ['Host', 'Other'], 'only the other player was admitted');
});

test('polish 7: a KICK ban covers the whole IPv6 /64 (rotating the low bits does not get back in)', 2, (relay) => {
  const a = new TestClient(relay, '2001:db8:aa:1::1');
  const b = new TestClient(relay, '2001:db8:bb:2::10');
  create(a);
  const code = a.lastLobby().matchId;
  join(b, code);
  a.send({ type: 'KICK', seat: b.id });
  eq(b.errors(), ['KICKED'], 'kicked');
  const again = new TestClient(relay, '2001:db8:bb:2:dead:beef:1:2');
  join(again, code, 'Rotated');
  eq(again.errors(), ['KICKED'], 'another address in the same /64 is refused');
  const other = new TestClient(relay, '2001:db8:bb:3::10');
  join(other, code, 'Other');
  eq(other.errors(), [], 'a different /64 joins');
});

test('M2 review: rapid PINGs update the reported RTT (and the lobby) at most once per window', 2, (relay) => {
  clock.t = 7_000_000;
  const { host, guest } = lobbyOfTwo(relay);
  guest.drain();
  for (let i = 0; i < 100; i++) host.send({ type: 'PING', clientTime: i, rttMs: i % 2 === 0 ? 0 : 100 });
  eq(host.ofType('PONG').length, 100, 'every PING gets its PONG');
  eq(guest.ofType('LOBBY_STATE').length, 1, 'one LOBBY_STATE for 100 PINGs');
  clock.t += 2000;
  host.send({ type: 'PING', clientTime: 1, rttMs: 100 });
  eq(guest.ofType('LOBBY_STATE').length, 2, 'the next window takes a new RTT');
  eq(guest.lastLobby().players.find((p) => p.id === host.id)?.pingMs, 100, 'and shows it');
}, { now: () => clock.t });

test('M2 review: forwarded commands carry only known fields; id lists are bounded like the sim bounds them', 2, (relay) => {
  const { host, guest, config } = startTwo(relay);
  const t = config.inputDelayTicks;
  const ids = Array.from({ length: 5000 }, (_, i) => (i % 3 === 0 ? i : i === 1 ? 'x' : i));
  submitAll([host, guest], t, [
    [move(1, { unitIds: [7, 7, ...ids], junk: 'j'.repeat(30_000), target: { x: 4, y: 5, z: 'nope' } })],
    [{ type: 'SET_RALLY', seq: 1, structureIds: [3], target: null, extra: { deep: true } }],
  ]);
  const cmds = host.ticks().at(-1)!.commands;
  const mv = cmds.find((c) => c.type === 'MOVE') as Extract<GameCommand, { type: 'MOVE' }>;
  eq(Object.keys(mv).sort(), ['playerId', 'seq', 'target', 'tick', 'type', 'unitIds'], 'MOVE fields');
  eq(mv.unitIds.length, 256, 'at most MAX_UNITS_PER_COMMAND ids');
  eq(mv.unitIds.slice(0, 3), [7, 0, 2], 'integers, first occurrence, in order');
  eq(mv.target, { x: 4, y: 5 }, 'a tile carries x and y only');
  const rally = cmds.find((c) => c.type === 'SET_RALLY')!;
  eq(rally, { type: 'SET_RALLY', seq: 1, structureIds: [3], target: null, playerId: guest.id, tick: t }, 'SET_RALLY keeps target null');
  eq(host.ticks().at(-1), guest.ticks().at(-1), 'everyone gets the same bundle');
});

test('M2 review: player names lose control, zero-width and bidi-override characters', 2, (relay) => {
  const a = new TestClient(relay);
  create(a, 'Evil\nName‮gnp.exe​');
  const b = new TestClient(relay);
  join(b, a.lastLobby().matchId, '‮⁦\u0007');
  eq(a.lastLobby().players.map((p) => p.name), ['Evil Namegnp.exe', 'Commander'], 'cleaned names (empty -> Commander)');
  const joined = a.ofType('CHAT_MESSAGE').map((m) => m.text);
  assert(joined.includes('Commander joined'), 'the system line uses the cleaned name');
});

test('polish loop 53: blank-looking names (Hangul filler, braille blank) fall back to Commander', 3, (relay) => {
  const a = new TestClient(relay);
  create(a, '\u3164');
  eq(a.lastLobby().players[0].name, 'Commander', 'a Hangul filler name is blank');
  const b = new TestClient(relay);
  join(b, a.lastLobby().matchId, '\u2800\u00ad\u034f\uffa0');
  const c = new TestClient(relay);
  join(c, a.lastLobby().matchId, 'Ada\u3164\u2800Lin');
  eq(a.lastLobby().players.map((p) => p.name), ['Commander', 'Commander (2)', 'AdaLin'], 'blank characters removed, visible text kept');
});

test('one call sign twice in a room: the second has a number, however long it is, and keeps the longest name within its limit', 4, (relay) => {
  const long = 'ABCDEFGHIJKLMNOPQRSTUVWX';
  const a = new TestClient(relay);
  create(a, 'WOLF-11');
  for (const name of ['WOLF-11', 'WOLF-11', long]) join(new TestClient(relay), a.lastLobby().matchId, name);
  eq(a.lastLobby().players.map((p) => p.name), ['WOLF-11', 'WOLF-11 (2)', 'WOLF-11 (3)', long], 'four people, four names');
  assert(a.ofType('CHAT_MESSAGE').some((m) => m.text === 'WOLF-11 (2) joined'), 'the room is told the name he has there');
  const b = new TestClient(relay);
  create(b, long);
  join(new TestClient(relay), b.lastLobby().matchId, long);
  eq(b.lastLobby().players[1].name, 'ABCDEFGHIJKLMNOPQRST (2)', 'no longer than any name may be');
});

test('polish loop 61: chat loses bidi-override, isolate, zero-width and C1 characters; an invisible line is dropped', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  guest.drain();
  host.send({ type: 'CHAT', text: 'gg \u202Eevah I\u200B \u2067x\u0085y\ufeff' });
  host.send({ type: 'CHAT', text: '\u200B\u202E\u2067\u3164' });
  const lines = guest.ofType('CHAT_MESSAGE').filter((m) => m.fromId === host.id).map((m) => m.text);
  eq(lines, ['gg evah I x y'], 'invisible characters stripped; a line with nothing visible is not forwarded');
  assert(!/[\u202a-\u202e\u2066-\u2069\u200b-\u200f\u0080-\u009f\ufeff]/.test(lines.join('')), 'no bidi / zero-width / C1 characters reach the other seat');
});

test('M2 review: a seat in its disconnect grace does not block desync checks', 3, (relay) => {
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  const b = STATE_HASH_INTERVAL_TICKS;
  advance(cs, config.inputDelayTicks, b);
  cs[2].close(); // held for the grace: still waited on for ticks, but its acks are lost
  const quietErr = console.error;
  console.error = () => {};
  try {
    cs[0].send({ type: 'TICK_ACK', tick: b, checksum: 1 });
    cs[1].send({ type: 'TICK_ACK', tick: b, checksum: 2 });
    eq([cs[0].ofType('DESYNC').length, cs[1].ofType('DESYNC').length], [1, 1], 'compared without the away seat');
    // Lockstep itself still waits on the away seat (it may REJOIN inside the grace).
    for (const c of cs.slice(0, 2)) c.send({ type: 'SUBMIT_COMMANDS', tick: b + 1, commands: [] });
    eq(cs[0].ticks().at(-1)?.tick, b, 'the away seat is still waited on for ticks');
  } finally {
    console.error = quietErr;
  }
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 47: defeated watchers flooding REPORT_EVENT cannot fill the pending-key cap', 2, (relay) => {
  clock.t = 1_000_000;
  const feedWatch = new TestClient(relay);
  feedWatch.send({ type: 'SUBSCRIBE_FEED' });
  const { cs } = startNations(relay, ['usa', 'germany', 'china', 'russia']);
  const [a, b, c, d] = cs;
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  for (const x of [b, c, d]) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-germany' }] });
  eq(feedWatch.ofType('FEED_EVENT').filter((m) => m.event.kind === 'player_defeated').length, 2, 'setup: two nations defeated');
  feedWatch.drain();
  const structureType = Object.keys(BASE_STRUCTURES)[0];
  let id = 1;
  // Each watcher sends 2100 made-up destructions (66 frames of 32): 4200 keys, past the room cap of 4000.
  for (const w of [a, b]) {
    for (let i = 0; i < 66; i++) {
      const events = Array.from({ length: 32 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-china', structureType, byId: null }));
      w.send({ type: 'REPORT_EVENT', events });
    }
  }
  eq(feedWatch.ofType('FEED_EVENT').length, 0, 'nothing a watcher reports is published');
  const real = { kind: 'structure_destroyed', entityId: 99_999, ownerId: 'n-china', structureType, byId: 'n-russia' };
  for (const x of [c, d]) x.send({ type: 'REPORT_EVENT', events: [real] });
  eq(feedWatch.ofType('FEED_EVENT').map((m) => m.event.kind), ['structure_destroyed'], 'the fighting nations\' real destruction still publishes');
}, PROD_ABUSE);

// --- Polish loop 1 ---

test('polish: 1 human + AI nations cannot flood the public feed (rate limit, no razed stat)', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'russia', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  assert(host.ofType('START_MATCH').length === 1, 'a solo human with one AI nation starts');
  watcher.drain();
  const structureType = Object.keys(BASE_STRUCTURES)[0];
  let id = 1;
  const flood = () =>
    host.send({
      type: 'REPORT_EVENT',
      events: Array.from({ length: 64 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-russia', structureType, byId: 'n-usa' })),
    });
  flood();
  const first = watcher.ofType('FEED_EVENT');
  eq(first.length, FEED_EVENT_BURST, 'one 64-event message publishes at most the burst');
  eq(first.at(-1)?.stats.structuresRazedToday, 0, 'a room with one voting nation does not count razed structures');
  watcher.drain();
  clock.t += 1000;
  flood();
  eq(watcher.ofType('FEED_EVENT').length, FEED_EVENTS_PER_S, 'one second later only the refill is published');
  // Terminal events are not rate limited (bounded by the roster).
  watcher.drain();
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-russia' }] });
  eq(watcher.ofType('FEED_EVENT').map((m) => m.event.kind), ['player_defeated'], 'player_defeated still publishes');
}, PROD_ABUSE);

test('polish: published feed keys are bounded per room', 2, () => {
  const feed = newRoomFeed('x');
  const connected = new Map([['s', 'n-usa']]);
  for (let i = 1; i <= MAX_PUBLISHED_KEYS + 50; i++) {
    tallyReport(feed, 's', { kind: 'structure_destroyed', entityId: i, ownerId: 'n-usa', structureType: 'power_plant', byId: null }, connected);
  }
  eq(feed.published.size, MAX_PUBLISHED_KEYS, 'oldest keys evicted');
  eq(feed.reports.size, 0, 'nothing left pending');
});

test('polish: a repeated SUBSCRIBE_FEED from the same socket sends no second snapshot', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  eq(watcher.ofType('FEED_SNAPSHOT').length, 1, 'one snapshot');
});

// ---------------------------------------------------------------------------
// Player flows (docs/player-flows.md section 4): minNations (M1-M2), KICK address end to end (K7),
// the opt-in public listing and quick play (L1-L14), REGROUP (R1-R3).
// ---------------------------------------------------------------------------

const listReq = (c: TestClient, contentHash = SIM_CONTENT_HASH) =>
  c.send({ type: 'LIST_MATCHES', protocolVersion: PROTOCOL_VERSION, contentHash });
const lastList = (c: TestClient) => {
  const all = c.ofType('MATCH_LIST');
  assert(all.length > 0, 'expected a MATCH_LIST');
  return all[all.length - 1].matches;
};
const joinListed = (c: TestClient, listingId: unknown, name = 'Lister') =>
  c.send({ type: 'JOIN_LISTED', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, listingId, name });
const quickPlay = (c: TestClient, name = 'Quick') =>
  c.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name });
const setListed = (c: TestClient, listed: unknown) => c.send({ type: 'UPDATE_SETTINGS', settings: { listed } });
/** Every string anywhere inside a message (keys included). */
function allStrings(v: unknown, out: string[] = []): string[] {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) allStrings(x, out);
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
    out.push(k);
    allStrings(x, out);
  }
  return out;
}
function assertNoSecrets(msgs: unknown[], code: string, ids: string[], what: string) {
  for (const s of allStrings(msgs)) {
    assert(!s.includes(code), `${what} contains the room code (${s})`);
    assert(!ids.includes(s), `${what} contains a player id (${s})`);
  }
}

test('M1: LOBBY_STATE carries minNations from the relay (minPlayers 3)', 3, (relay) => {
  const host = new TestClient(relay);
  create(host);
  eq(host.lastLobby().minNations, 3, 'minNations');
  const q = new TestClient(relay);
  quickPlay(q);
  eq(q.lastLobby().minNations, 3, 'quick-play rooms carry it too');
});

test('M2: LOBBY_STATE carries minNations from the relay (minPlayers 1)', 1, (relay) => {
  const host = new TestClient(relay);
  create(host);
  eq(host.lastLobby().minNations, 1, 'minNations');
});

test('K7: a spoofed X-Forwarded-For cannot get another player banned (no proxy env: socket addresses)', 2, (relay) => {
  // server/index.ts passes clientAddress(req) with process.env; without FLY_APP_NAME / TRUST_PROXY the
  // forged header is ignored, so the two clients keep their own socket addresses.
  const spoofed = { 'x-forwarded-for': '203.0.113.9', 'fly-client-ip': '203.0.113.9' };
  const noEnv = {};
  const addrA = clientAddress({ headers: spoofed, socket: { remoteAddress: '10.1.0.1' } }, noEnv);
  const addrB = clientAddress({ headers: spoofed, socket: { remoteAddress: '10.1.0.2' } }, noEnv);
  eq([addrA, addrB], ['10.1.0.1', '10.1.0.2'], 'socket addresses');
  const host = new TestClient(relay, '10.1.0.9');
  create(host);
  const code = host.lastLobby().matchId;
  const a = new TestClient(relay, addrA);
  const b = new TestClient(relay, addrB);
  join(a, code, 'A');
  join(b, code, 'B');
  host.send({ type: 'KICK', seat: a.id });
  eq(a.errors(), ['KICKED'], 'a kicked');
  b.send({ type: 'LEAVE_ROOM' });
  const b2 = new TestClient(relay, clientAddress({ headers: spoofed, socket: { remoteAddress: '10.1.0.2' } }, noEnv));
  join(b2, code, 'B again');
  eq(b2.errors(), [], 'b rejoins despite sharing the forged header with a');
  const a2 = new TestClient(relay, addrA);
  join(a2, code, 'A again');
  eq(a2.errors(), ['KICKED'], 'a stays out');
});

test('L1: CREATE_ROOM defaults to listed:false; LIST_MATCHES returns []', 2, (relay) => {
  const host = new TestClient(relay);
  create(host);
  eq([host.lastLobby().settings.listed, host.lastLobby().settings.quickPlay], [false, false], 'private custom room');
  const viewer = new TestClient(relay);
  listReq(viewer);
  eq(lastList(viewer), [], 'nothing listed');
});

test('L2: a host lists the room; the entry has no code, no matchId and no player ids', 2, (relay) => {
  const { host, guest, code } = lobbyOfTwo(relay);
  host.send({ type: 'PING', clientTime: 0, rttMs: 44 });
  setListed(host, true);
  eq(host.lastLobby().settings.listed, true, 'everyone sees Public');
  // Polish loop 69: members (who already hold the code) see their own listing id, so their Matches page
  // marks that card 'Your briefing'. The list itself still never carries the code.
  const viewer = new TestClient(relay);
  listReq(viewer);
  const list = lastList(viewer);
  eq(list.length, 1, 'one listing');
  const m = list[0];
  eq([host.lastLobby().listingId, guest.lastLobby().listingId], [m.listingId, m.listingId], 'members see their own listing id');
  setListed(host, false);
  eq(host.lastLobby().listingId, null, 'unlisted: the members\' listing id is cleared');
  setListed(host, true);
  listReq(viewer);
  eq(host.lastLobby().listingId === lastList(viewer)[0].listingId && host.lastLobby().listingId !== m.listingId, true, 're-listed: the new id, not the old one');
  eq(
    [m.mapId, m.diplomacy, m.quickPlay, m.humans, m.maxPlayers, m.hostName, m.aiNations, m.pingMs],
    [host.lastLobby().settings.mapId, 'off', false, 2, 4, 'Host', 0, 40],
    'entry fields (median ping rounded to 10)',
  );
  eq(Object.keys(m).sort(), ['ageS', 'aiNations', 'diplomacy', 'hostName', 'humans', 'listingId', 'mapId', 'maxPlayers', 'nations', 'pingMs', 'quickPlay'], 'no other fields');
  assertNoSecrets(viewer.ofType('MATCH_LIST'), code, [host.id, guest.id, viewer.id], 'MATCH_LIST');
});

test('L3: only the host may set listed; a non-boolean is BAD_MESSAGE', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  setListed(guest, true);
  eq(guest.errors(), ['NOT_HOST'], 'guest');
  setListed(host, 'yes');
  eq(host.errors(), ['BAD_MESSAGE'], 'listed must be boolean');
  eq(host.lastLobby().settings.listed, false, 'unchanged');
  host.send({ type: 'UPDATE_SETTINGS', settings: { quickPlay: true } });
  eq(host.lastLobby().settings.quickPlay, false, 'quickPlay is read-only');
});

test('L4: JOIN_LISTED joins by listing id (the joiner learns the code); unknown / garbage ids fail', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { listed: true });
  const code = host.lastLobby().matchId;
  const viewer = new TestClient(relay);
  listReq(viewer);
  const id = lastList(viewer)[0].listingId;
  joinListed(viewer, 'AAAAAAAA');
  eq(viewer.errors(), ['LISTING_GONE'], 'unknown id');
  viewer.drain();
  joinListed(viewer, 'not a valid id!');
  joinListed(viewer, 42);
  joinListed(viewer, 'x'.repeat(17));
  eq(viewer.errors(), ['BAD_MESSAGE', 'BAD_MESSAGE', 'BAD_MESSAGE'], 'garbage ids');
  viewer.drain();
  joinListed(viewer, id, 'Viewer');
  eq(viewer.errors(), [], 'joined');
  eq(viewer.lastLobby().matchId, code, "the joiner's LOBBY_STATE has the code");
  eq(host.lastLobby().players.map((p) => p.name), ['Host', 'Viewer'], 'roster');
});

test('L5: unlist then relist: the old listing id is gone and the new one differs', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { listed: true });
  const viewer = new TestClient(relay);
  listReq(viewer);
  const first = lastList(viewer)[0].listingId;
  setListed(host, false);
  listReq(viewer);
  eq(lastList(viewer), [], 'unlisted');
  setListed(host, true);
  listReq(viewer);
  const second = lastList(viewer)[0].listingId;
  assert(second !== first, 'a fresh listing id');
  viewer.drain();
  joinListed(viewer, first);
  eq(viewer.errors(), ['LISTING_GONE'], 'stale id');
});

test('L6: a room that starts its match leaves the list; its id is gone', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  setListed(host, true);
  const viewer = new TestClient(relay);
  listReq(viewer);
  const id = lastList(viewer)[0].listingId;
  pick(host, 'usa');
  pick(guest, 'germany');
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  assert(host.ofType('START_MATCH').length === 1, 'started');
  listReq(viewer);
  eq(lastList(viewer), [], 'not listed in game');
  joinListed(viewer, id);
  eq(viewer.errors(), ['LISTING_GONE'], 'in game');
});

test('L7: a full room is not listed; JOIN_LISTED to it is LISTING_GONE', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { listed: true, maxPlayers: 2 });
  const viewer = new TestClient(relay);
  listReq(viewer);
  const id = lastList(viewer)[0].listingId;
  const other = new TestClient(relay);
  joinListed(other, id, 'Other');
  eq(other.errors(), [], 'second seat taken');
  listReq(viewer);
  eq(lastList(viewer), [], 'full: not listed');
  joinListed(viewer, id);
  eq(viewer.errors(), ['LISTING_GONE'], 'full maps to LISTING_GONE');
});

test('L7b: a listed room whose only seat is offline in its grace is not listed or joinable (polish loop 32)', 2, (relay) => {
  const host = new TestClient(relay, '203.0.113.70');
  create(host, 'Host', { listed: true });
  const viewer = new TestClient(relay);
  listReq(viewer);
  const id = lastList(viewer)[0]?.listingId;
  assert(id !== undefined, 'listed while the host is here');
  host.close();
  const fresh = new TestClient(relay);
  listReq(fresh);
  eq(lastList(fresh), [], 'a room of offline ghosts is not listed');
  joinListed(fresh, id);
  eq(fresh.errors(), ['LISTING_GONE'], 'JOIN_LISTED to it is LISTING_GONE');
  // The same address can list one more room, but the parked room still counts toward its cap once back.
  const again = new TestClient(relay, '203.0.113.70');
  create(again, 'Again', { listed: true });
  const third = new TestClient(relay);
  listReq(third);
  eq(lastList(third).length, 1, 'only the live room is listed');
}, { disconnectGraceMs: DISCONNECT_GRACE_MS });

test('L8: another content hash sees no listings; JOIN_LISTED with it is VERSION_MISMATCH', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'Host', { listed: true });
  const viewer = new TestClient(relay);
  listReq(viewer, otherBuildHash());
  eq(lastList(viewer), [], 'nothing for another build');
  listReq(viewer);
  const id = lastList(viewer)[0].listingId;
  viewer.send({ type: 'JOIN_LISTED', protocolVersion: PROTOCOL_VERSION, contentHash: otherBuildHash(), listingId: id, name: 'X' });
  eq(viewer.errors(), ['VERSION_MISMATCH'], 'content gate');
  viewer.send({ type: 'LIST_MATCHES', protocolVersion: PROTOCOL_VERSION - 1, contentHash: SIM_CONTENT_HASH });
  eq(viewer.errors(), ['VERSION_MISMATCH', 'PROTOCOL_MISMATCH'], 'protocol gate');
});

test('L9: LIST_MATCHES: a burst of 3, the 4th within 2 s is RATE_LIMITED; works again later; no lobby token spent', 2, (relay) => {
  clock.t = 9_000_000;
  const viewer = new TestClient(relay);
  for (let i = 0; i < 4; i++) listReq(viewer);
  eq(viewer.ofType('MATCH_LIST').length, 3, 'three lists');
  eq(viewer.errors(), ['RATE_LIMITED'], 'fourth refused');
  viewer.drain();
  clock.t += 2000;
  listReq(viewer);
  listReq(viewer);
  eq([viewer.ofType('MATCH_LIST').length, viewer.errors()], [1, ['RATE_LIMITED']], 'one token per 2 s');
  viewer.drain();
  // The lobby bucket is untouched: ten lobby mutations still pass.
  create(viewer);
  for (let i = 0; i < 9; i++) viewer.send({ type: 'SET_READY', ready: false });
  eq(viewer.errors(), [], 'lobby tokens unspent by lists');
}, PROD_ABUSE);

test('L10: the list is capped at 24 entries and one per host address', 2, (relay) => {
  for (let i = 0; i < 30; i++) create(new TestClient(relay, `10.2.0.${i + 1}`), `H${i}`, { listed: true });
  const viewer = new TestClient(relay);
  listReq(viewer);
  eq(lastList(viewer).length, MAX_LISTED_MATCHES, 'capped');
  const relay2 = createRelay({ minPlayers: 2, ...LEGACY_ABUSE });
  try {
    for (let i = 0; i < 3; i++) create(new TestClient(relay2, '10.3.0.1'), `Same${i}`, { listed: true });
    create(new TestClient(relay2, '10.3.0.2'), 'Other', { listed: true });
    const v = new TestClient(relay2);
    listReq(v);
    eq(lastList(v).map((m) => m.hostName), ['Same0', 'Other'], 'one entry per host address (the oldest)');
  } finally {
    relay2.dispose();
  }
});

test('polish 69: LIST_MATCHES and QUICK_PLAY read a memoised listings view, not a scan of every room per request', 2, (relay) => {
  clock.t = 12_000_000;
  for (let i = 0; i < 60; i++) create(new TestClient(relay, `10.9.${i >> 8}.${(i & 255) + 1}`), `H${i}`, { listed: true });
  const viewer = new TestClient(relay, '10.8.0.1');
  listReq(viewer);
  const first = relay.listingScans;
  listReq(viewer);
  listReq(viewer);
  eq([relay.listingScans - first, viewer.ofType('MATCH_LIST').length], [0, 3], 'nothing changed: three lists, no rescan');
  // Quick players each pick from the view (re-checked), not from a fresh scan of all 60 rooms.
  const qs = Array.from({ length: 2 }, (_, i) => new TestClient(relay, `10.7.0.${i + 1}`));
  for (const [i, q] of qs.entries()) quickPlay(q, `Q${i}`);
  eq(relay.listingScans - first, 0, 'QUICK_PLAYs within the cache window: no rescan');
  eq(qs[1].lastLobby().matchId, qs[0].lastLobby().matchId, 'a quick room opened since the view was built is filled at once');
  viewer.drain();
  clock.t += 2000;
  listReq(viewer);
  eq(relay.listingScans - first, 1, 'after a change and the cache window: one rebuild');
  eq([lastList(viewer)[0].quickPlay, lastList(viewer)[0].humans], [true, 2], 'the rebuilt list leads with the new quick room and its two players');
}, { ...PROD_ABUSE, listCacheMs: 500 });

test('L11: QUICK_PLAY creates a listed quick room; later quick players fill it, then a new one opens', 2, (relay) => {
  const qs = Array.from({ length: 5 }, () => new TestClient(relay));
  quickPlay(qs[0], 'Q0');
  const first = qs[0].lastLobby();
  eq(
    [first.settings.listed, first.settings.quickPlay, first.settings.maxPlayers, first.settings.mapId, first.settings.diplomacy, first.settings.aiNations, first.hostId],
    [true, true, QUICK_PLAY_MAX_PLAYERS, 'random', 'off', [], qs[0].id],
    'quick room defaults; creator hosts',
  );
  for (let i = 1; i < 4; i++) quickPlay(qs[i], `Q${i}`);
  for (let i = 1; i < 4; i++) eq(qs[i].lastLobby().matchId, first.matchId, `Q${i} joins the same room`);
  eq(qs[0].lastLobby().players.length, 4, 'full');
  quickPlay(qs[4], 'Q4');
  assert(qs[4].lastLobby().matchId !== first.matchId, 'a full room makes QUICK_PLAY open a new one');
  eq(relay.roomCount, 2, 'two rooms');
});

test('playtest 3: a lone quick player readying up waits silently (no NOT_ENOUGH_NATIONS)', 2, (relay) => {
  const q = new TestClient(relay);
  quickPlay(q, 'Lone');
  q.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  q.send({ type: 'SET_READY', ready: true });
  eq(q.errors(), [], 'no error traffic');
  eq(q.lastLobby().players[0].ready, true, 'the ready flag is kept for when someone joins');
  eq(q.ofType('START_MATCH').length, 0, 'no start alone');
});

test('L12: QUICK_PLAY ignores private rooms, prefers quick rooms, falls back to custom listed rooms whose host picked a nation; a kicked client is placed elsewhere', 2, (relay) => {
  const priv = new TestClient(relay, '10.4.0.1');
  create(priv);
  const q = new TestClient(relay, '10.4.0.3');
  quickPlay(q, 'Q');
  const qRoom = q.lastLobby().matchId;
  assert(qRoom !== priv.lastLobby().matchId, 'a private room is never a quick-play candidate');
  eq(q.lastLobby().settings.quickPlay, true, 'a new quick room');
  const custom = new TestClient(relay, '10.4.0.2');
  create(custom, 'Custom', { listed: true });
  const customRoom = custom.lastLobby().matchId;
  const k = new TestClient(relay, '10.4.0.4');
  quickPlay(k, 'K');
  eq(k.lastLobby().matchId, qRoom, 'a quick room beats a custom listed room');
  q.send({ type: 'KICK', seat: k.id });
  eq(k.errors(), ['KICKED'], 'kicked');
  // The custom host has not picked a nation yet: an idle briefing is no quick-play target.
  const k2 = new TestClient(relay, '10.4.0.4');
  quickPlay(k2, 'K again');
  assert(k2.lastLobby().matchId !== customRoom, 'an idle custom host (no nation) is skipped by quick play');
  eq(k2.lastLobby().settings.quickPlay, true, 'a new quick room instead');
  eq(relay.roomCount, 4, 'one new quick room');
  k2.send({ type: 'LEAVE_ROOM' });
  eq(relay.roomCount, 3, 'the empty quick room closes');
  pick(custom, 'usa');
  const k3 = new TestClient(relay, '10.4.0.4');
  quickPlay(k3, 'K third');
  eq(k3.lastLobby().matchId, customRoom, 'the kicked address falls back to the custom listed room once its host picked a nation');
  eq(relay.roomCount, 3, 'no new room while a listed room has a free seat');
  eq(custom.lastLobby().players.length, 2, 'the custom host sees the quick player join');
});

test('L13: quick play alone plus one AI nation, all ready, starts the match (D7)', 2, (relay) => {
  const q = new TestClient(relay);
  quickPlay(q);
  pick(q, 'usa');
  q.send({ type: 'UPDATE_SETTINGS', settings: { aiNations: [{ countryId: 'germany', difficulty: 'normal' }] } });
  q.send({ type: 'SET_READY', ready: true });
  eq(q.errors(), [], 'no errors');
  const start = q.ofType('START_MATCH');
  eq(start.length, 1, 'START_MATCH');
  eq(start[0].config.players.map((p) => [p.countryId, p.control ?? 'human']), [['usa', 'human'], ['germany', 'ai']], 'one human, one AI nation');
});

test('polish 20: a listed room with no nation a joiner could take is skipped by MATCH_LIST, JOIN_LISTED and QUICK_PLAY; JOIN_ROOM is ROOM_FULL', 2, (relay) => {
  const host = new TestClient(relay, '10.20.0.1');
  create(host, 'Host', { listed: true, mapId: 'aus', maxSeatsPerNation: 1 });
  pick(host, 'china');
  const viewer = new TestClient(relay, '10.20.0.2');
  listReq(viewer);
  eq(lastList(viewer).length, 1, 'listed while spawns are free');
  const listingId = lastList(viewer)[0].listingId;
  setAI(host, [
    { countryId: 'usa', difficulty: 'normal' },
    { countryId: 'germany', difficulty: 'normal' },
    { countryId: 'russia', difficulty: 'normal' },
  ]);
  eq(host.errors(), [], 'setup');
  const code = host.lastLobby().matchId;
  eq(host.lastLobby().settings.maxPlayers, 4, 'maxPlayers alone still says 4 (spawns x seats)');
  listReq(viewer);
  eq(lastList(viewer).length, 0, 'every spawn is taken and china has its one seat: not listed');
  joinListed(viewer, listingId);
  eq(viewer.errors(), ['LISTING_GONE'], 'JOIN_LISTED refuses it');
  const stranger = new TestClient(relay, '10.20.0.3');
  quickPlay(stranger, 'Stranger');
  assert(stranger.lastLobby().matchId !== code, 'QUICK_PLAY does not park a stranger in a room with no joinable nation');
  const byCode = new TestClient(relay, '10.20.0.4');
  join(byCode, code, 'ByCode');
  eq(byCode.errors(), ['ROOM_FULL'], 'JOIN_ROOM is ROOM_FULL');
  eq(host.lastLobby().players.length, 1, 'nobody was admitted');
  // One AI nation fewer frees a spawn: the room is joinable again.
  setAI(host, [
    { countryId: 'usa', difficulty: 'normal' },
    { countryId: 'germany', difficulty: 'normal' },
  ]);
  join(byCode, code, 'ByCode');
  eq(host.lastLobby().players.length, 2, 'a freed spawn admits a joiner');
  pick(byCode, 'iran');
  eq(byCode.errors(), ['ROOM_FULL'], 'and that joiner can take a nation');
});

test('polish 20: a locked nation holding the last spawn, or 4 AI + 1 human using every playable country, is not joinable', 2, (relay) => {
  const host = new TestClient(relay, '10.21.0.1');
  create(host, 'Host', { listed: true, mapId: 'random' });
  pick(host, 'usa');
  setAI(host, [
    { countryId: 'china', difficulty: 'normal' },
    { countryId: 'iran', difficulty: 'normal' },
    { countryId: 'russia', difficulty: 'normal' },
    { countryId: 'united_kingdom', difficulty: 'normal' },
  ]);
  eq(host.errors(), [], 'setup');
  const code = host.lastLobby().matchId;
  host.send({ type: 'LOCK_NATION', locked: true });
  const q = new TestClient(relay, '10.21.0.2');
  quickPlay(q, 'Q');
  assert(q.lastLobby().matchId !== code, 'no playable country left and usa locked: QUICK_PLAY goes elsewhere');
  const q2 = new TestClient(relay, '10.21.0.3');
  listReq(q2);
  eq(lastList(q2).length, 1, 'only the stranger\'s new quick room is listed');
  host.send({ type: 'LOCK_NATION', locked: false });
  listReq(q2);
  eq(lastList(q2).length, 2, 'unlocked, usa has a free seat: listed again');
  join(q2, code, 'Q2');
  eq(host.lastLobby().players.length, 2, 'JOIN_ROOM admits');
  pick(q2, 'usa');
  eq(q2.errors(), [], 'and the joiner can take a seat in usa');
}, REAL_PLAYABLE);

test('L14: no FEED_* message or MATCH_LIST in a create/list/join/start/finish run contains the room code', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const host = new TestClient(relay);
  quickPlay(host, 'Alpha');
  const code = host.lastLobby().matchId;
  listReq(watcher);
  const guest = new TestClient(relay);
  joinListed(guest, lastList(watcher)[0].listingId, 'Bravo');
  listReq(watcher);
  pick(host, 'usa');
  pick(guest, 'germany');
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  for (const c of [host, guest]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  listReq(watcher);
  const pub = watcher.ws.inbox.filter((m) => m.type.startsWith('FEED_') || m.type === 'MATCH_LIST');
  assert(pub.some((m) => m.type === 'FEED_EVENT' && m.event.kind === 'match_won'), 'the run finished in the feed');
  assertNoSecrets(pub, code, [host.id, guest.id, watcher.id], 'public messages');
});

test('polish 5: an unlisted lobby never appears in the public feed battle list (FEED_SNAPSHOT / FEED_BATTLES)', 2, (relay) => {
  const host = new TestClient(relay);
  create(host, 'PrivateName');
  const guest = new TestClient(relay);
  join(guest, host.lastLobby().matchId, 'OtherPrivate');
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const snap = watcher.ofType('FEED_SNAPSHOT')[0];
  eq(snap.battles.length, 0, 'no lobby in the battle list (both FEED_SNAPSHOT and FEED_BATTLES use battles())');
  eq(snap.stats.openLobbies, 1, 'the lobby is still counted');
  assert(!JSON.stringify(watcher.ws.inbox).includes('PrivateName'), 'no lobby player name reaches the subscriber');
  pick(host, 'usa');
  pick(guest, 'germany');
  host.send({ type: 'SET_READY', ready: true });
  guest.send({ type: 'SET_READY', ready: true });
  const late = new TestClient(relay);
  late.send({ type: 'SUBSCRIBE_FEED' });
  eq(late.ofType('FEED_SNAPSHOT')[0].battles.map((b) => b.phase), ['in_game'], 'a running match is listed');
});

const regroupRun = (relay: Relay, finish = true) => {
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  if (finish) for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  for (const c of cs) c.drain();
  return cs;
};

/** Presses Quick match, and picks a nation if one is given. */
function quickPlayer(relay: Relay, name: string, countryId?: string, theatre?: string): TestClient {
  const c = new TestClient(relay);
  c.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name, ...(theatre ? { theatre } : {}) });
  if (countryId) c.send({ type: 'SELECT_COUNTRY', countryId });
  return c;
}
/** The last word a page heard of who is waited for. */
const heldUp = (c: TestClient) => c.ofType('LOBBY_STATE').at(-1)?.heldUp;

for (const theatre of [undefined, 'gulf']) test(`loop 217: a quick-play host who never presses Ready cannot keep the others: after a countdown they go on without him (${theatre ?? 'battle'})`, 2, (relay) => {
  clock.t = 1_000_000;
  const pickFor = (countryId: string) => (theatre ? undefined : countryId);
  const idle = quickPlayer(relay, 'Idle', pickFor('usa'), theatre);
  const code = idle.lastLobby().matchId;
  const others = ['germany', 'china'].map((c, i) => quickPlayer(relay, `P${i}`, pickFor(c), theatre));
  eq(others.map((c) => c.lastLobby().matchId), [code, code], 'setup: all in one room');
  eq(heldUp(others[0]), undefined, 'nobody is ready, nobody is waited for');
  const wasReady = others.map((c) => (c.send({ type: 'SET_READY', ready: true }), c));
  eq(heldUp(idle)?.find((h) => h.id === idle.id)?.msLeft, HELD_UP_MS, 'he hears how long they wait, and so do they');
  eq(heldUp(wasReady[0])?.map((h) => h.id), [idle.id], 'only he is waited for');
  clock.t += HELD_UP_MS - 1000;
  relay.sweep();
  eq([idle.ofType('ERROR').length, others[0].ofType('START_MATCH').length], [0, 0], 'not a second early');
  clock.t += 1000;
  relay.sweep();
  eq(idle.ofType('ERROR').map((e) => [e.code, e.removedBy]), [['KICKED', 'wait']], 'he is told why');
  eq(others.map((c) => c.ofType('START_MATCH').length), [1, 1], 'the battle starts');
  eq(others[0].ofType('START_MATCH')[0].config.seats!.some((s) => s.id === idle.id), false, 'without him');
}, PROD_ABUSE);

test('loop 217: with one ready seat left the room is his; whoever presses Ready in time stays; a private room waits as long as it likes', 2, (relay) => {
  clock.t = 1_000_000;
  const idle = quickPlayer(relay, 'Idle', 'usa');
  const guest = quickPlayer(relay, 'Guest', 'germany');
  guest.send({ type: 'SET_READY', ready: true });
  clock.t += HELD_UP_MS;
  relay.sweep();
  const l = guest.lastLobby();
  eq([l.hostId, l.players.length, heldUp(guest)], [guest.id, 1, undefined], 'he is the host now, and waits for nobody');
  idle.drain();
  const late = quickPlayer(relay, 'Late', 'china');
  eq(heldUp(late)?.[0].msLeft, HELD_UP_MS, 'a newcomer has the whole time');
  clock.t += HELD_UP_MS / 2;
  late.send({ type: 'SET_READY', ready: true });
  eq(late.ofType('START_MATCH').length, 1, 'pressed in time: they play');

  const { host, guest: friend } = lobbyOfTwo(relay);
  friend.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  friend.send({ type: 'SET_READY', ready: true });
  clock.t += HELD_UP_MS * 10;
  relay.sweep();
  eq([host.errors(), heldUp(friend)], [[], undefined], 'friends in a private room are left alone');
}, PROD_ABUSE);

test('loop 217: a quick-play room closed to others waits for the invited friend as long as it likes, and the count begins afresh once it is open again', 2, (relay) => {
  clock.t = 1_000_000;
  const ann = quickPlayer(relay, 'Ann', 'usa');
  ann.send({ type: 'SET_READY', ready: true });
  const ben = new TestClient(relay);
  join(ben, ann.lastLobby().matchId, 'Ben');
  pick(ben, 'germany');
  eq(heldUp(ben)?.map((h) => h.id), [ben.id], 'setup: open to all, he is waited for');
  clock.t += HELD_UP_MS / 2;
  ann.send({ type: 'UPDATE_SETTINGS', settings: { listed: false } });
  eq(heldUp(ben), undefined, 'the countdown he saw is gone');
  clock.t += HELD_UP_MS * 10;
  relay.sweep();
  eq([ben.errors(), ann.lastLobby().players.length], [[], 2], 'he may stay');
  ann.send({ type: 'UPDATE_SETTINGS', settings: { listed: true } });
  eq(heldUp(ben)?.[0].msLeft, HELD_UP_MS, 'open to all again: a whole minute');
}, PROD_ABUSE);

test('loop 217: a quick-play host who is not ready cannot hold a ready player by closing the room and opening it again', 2, (relay) => {
  clock.t = 1_000_000;
  const idle = quickPlayer(relay, 'Idle', 'usa');
  const ben = quickPlayer(relay, 'Ben', 'germany');
  ben.send({ type: 'SET_READY', ready: true });
  clock.t += HELD_UP_MS - 1000;
  idle.send({ type: 'UPDATE_SETTINGS', settings: { listed: false } });
  idle.send({ type: 'UPDATE_SETTINGS', settings: { listed: true } });
  eq(heldUp(ben)?.[0].msLeft, 1000, 'the count goes on');
  idle.send({ type: 'UPDATE_SETTINGS', settings: { listed: false } });
  clock.t += 1000;
  relay.sweep();
  eq([idle.ofType('ERROR').map((e) => e.removedBy), ben.lastLobby().hostId], [['wait'], ben.id], 'he is removed, closed or not');
}, PROD_ABUSE);

test('loop 217: whoever was removed for the wait and presses Quick battle finds the player who still waits', 2, (relay) => {
  clock.t = 1_000_000;
  const ann = quickPlayer(relay, 'Ann', 'usa');
  const ben = quickPlayer(relay, 'Ben', 'germany');
  ann.send({ type: 'SET_READY', ready: true });
  clock.t += HELD_UP_MS;
  relay.sweep();
  eq(ben.ofType('ERROR').map((e) => e.removedBy), ['wait'], 'setup: removed');
  clock.t += 3000;
  ben.drain();
  ben.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'Ben' });
  eq(ben.lastLobby().matchId, ann.lastLobby().matchId, 'he is with her again');
  pick(ben, 'germany');
  ben.send({ type: 'SET_READY', ready: true });
  eq([ann, ben].map((c) => c.ofType('START_MATCH').length), [1, 1], 'and they play');
}, PROD_ABUSE);

test('loop 217: quick play does not lead back to the room one has just left, unless it was a search called off', 2, (relay) => {
  clock.t = 1_000_000;
  const idle = quickPlayer(relay, 'Idle', 'usa');
  const code = idle.lastLobby().matchId;
  const again = (c: TestClient) => (c.drain(), c.send({ type: 'QUICK_PLAY', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'P' }), c.lastLobby().matchId);
  const p = quickPlayer(relay, 'P', 'germany');
  clock.t += 3000;
  p.send({ type: 'LEAVE_ROOM' });
  eq(again(p), code, 'called off after 3 s and pressed again: the same people');
  clock.t += 30_000;
  p.send({ type: 'LEAVE_ROOM' });
  assert(again(p) !== code, 'he sat there for half a minute and left: somewhere else');
  idle.send({ type: 'LEAVE_ROOM' });
  eq(again(idle), p.lastLobby().matchId, 'another player is not concerned');
  const q = quickPlayer(relay, 'Q');
  clock.t += 20_000;
  q.send({ type: 'LEAVE_ROOM' });
  clock.t += LEFT_ROOM_MS;
  eq(again(q), p.lastLobby().matchId, 'after two minutes it may be that room again');
}, PROD_ABUSE);

test('R1: REGROUP after the finish opens a waiting room hosted by the sender, offered to connected seats only', 3, (relay) => {
  const [a, b, c] = regroupRun(relay);
  c.close();
  a.send({ type: 'REGROUP' });
  eq(a.errors(), [], 'no error');
  const fresh = a.lastLobby();
  eq([fresh.phase, fresh.hostId, fresh.players.length], ['waiting', a.id, 1], 'fresh room, sender hosts');
  eq(b.ofType('REGROUP_OFFER').map((o) => [o.code, o.name]), [[fresh.matchId, 'S0']], 'b is offered it');
  eq(c.ofType('REGROUP_OFFER').length, 0, 'the disconnected seat is not');
  join(b, fresh.matchId, 'S1');
  eq(a.lastLobby().players.length, 2, 'accepting is a JOIN_ROOM');
}, { disconnectGraceMs: 0 });

test('polish 20: REGROUP after a quick-play match opens a private room; a stranger QUICK_PLAY does not land in it', 2, (relay) => {
  const [a, b] = [new TestClient(relay, '10.22.0.1'), new TestClient(relay, '10.22.0.2')];
  quickPlay(a, 'A');
  quickPlay(b, 'B');
  eq(b.lastLobby().matchId, a.lastLobby().matchId, 'one quick room');
  pick(a, 'usa');
  pick(b, 'germany');
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  const start = a.ofType('START_MATCH');
  eq(start.length, 1, 'started');
  for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: start[0].config.players[0].id }] });
  a.send({ type: 'REGROUP' });
  eq(a.errors(), [], 'no error');
  const fresh = a.lastLobby();
  eq([fresh.phase, fresh.settings.listed, fresh.settings.quickPlay], ['waiting', false, false], 'a private squad room');
  const stranger = new TestClient(relay, '10.22.0.3');
  quickPlay(stranger, 'Stranger');
  assert(stranger.lastLobby().matchId !== fresh.matchId, 'QUICK_PLAY does not take a squad seat');
  eq(a.lastLobby().players.length, 1, 'the squad room still holds only its host');
  join(b, fresh.matchId, 'B');
  eq(a.lastLobby().players.length, 2, 'the squadmate joins by its offer');
});

test('R2: a second REGROUP reuses the regrouped room', 3, (relay) => {
  const [a, b] = regroupRun(relay);
  a.send({ type: 'REGROUP' });
  const code = a.lastLobby().matchId;
  b.drain();
  b.send({ type: 'REGROUP' });
  eq(b.ofType('REGROUP_OFFER').map((o) => o.code), [code], 'the same offer');
  eq(relay.roomCount, 2, 'no third room');
});

test('loop 216: a loser who says nothing keeps nobody: whoever saw the end may Regroup, and it settles no result', 2, (relay) => {
  const { cs, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [winner, watcher, silent] = cs;
  const nation = (country: string) => config.players.find((p) => p.countryId === country)!.id;
  const report = (c: TestClient, event: object) => c.send({ type: 'REPORT_EVENT', events: [event] });
  for (const c of cs) report(c, { kind: 'player_defeated', playerId: nation('germany') });
  report(winner, { kind: 'match_over', winnerId: nation('usa') });
  report(watcher, { kind: 'match_over', winnerId: nation('usa') });
  silent.send({ type: 'REGROUP' });
  eq(silent.errors(), ['WRONG_PHASE'], 'who has not seen the end stays');
  for (const c of cs) c.drain();
  winner.send({ type: 'REGROUP' });
  const next = winner.lastLobby();
  eq([winner.errors(), next.phase, next.matchId !== config.matchId], [[], 'waiting', true], 'the winner has his next room at once');
  eq(watcher.ofType('REGROUP_OFFER').map((o) => o.code), [next.matchId], 'and whoever watched the end is asked along');
  eq(silent.ofType('REGROUP_OFFER').length, 0, 'the silent one is not: for him the battle runs');
  // Alone in the room, he claims the win. The winner's vote stands against it.
  report(silent, { kind: 'match_over', winnerId: nation('china') });
  eq(decided(relay), false, 'one word against another decides nothing');
}, { ...NO_PACING });

test('R3: REGROUP before the finish is WRONG_PHASE', 3, (relay) => {
  const [a] = regroupRun(relay, false);
  a.send({ type: 'REGROUP' });
  eq(a.errors(), ['WRONG_PHASE'], 'not finished');
});

test('polish 13: a seat whose socket dropped after the finish regroups from a fresh connection with its old token', 3, (relay) => {
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  for (const c of cs) c.drain();
  const [a, b] = cs;
  const seat = a.id;
  a.close(); // dropped after the end: the relay does not hold the seat
  const fresh = new TestClient(relay);
  fresh.send({ type: 'REGROUP' });
  eq(fresh.errors(), ['NOT_IN_ROOM'], 'a bare REGROUP from a roomless connection is refused');
  fresh.drain();
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[2] });
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat: b.id, token: tokens[0] });
  eq(fresh.errors(), ['NOT_IN_ROOM', 'NOT_IN_ROOM'], "a wrong token, or a seat that never dropped, is refused");
  fresh.drain();
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[0] });
  eq(fresh.errors(), [], 'the old seat token re-attaches the connection');
  const lobby = fresh.lastLobby();
  eq([lobby.phase, lobby.hostId, lobby.players.map((p) => p.name)], ['waiting', fresh.id, ['S0']], 'a fresh room under the old call sign');
  eq(b.ofType('REGROUP_OFFER').map((o) => [o.code, o.name]), [[lobby.matchId, 'S0']], 'squadmates are offered it');
}, { disconnectGraceMs: DISCONNECT_GRACE_MS });

// --- Polish loop 8 ---

test('polish 8: flooding the dedup memory cannot republish player_defeated in a solo room', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  assert(host.ofType('START_MATCH').length === 1, 'solo match starts');
  watcher.drain();
  const structureType = Object.keys(BASE_STRUCTURES)[0];
  let id = 1;
  for (let round = 0; round < 3; round++) {
    host.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-germany' }] });
    for (let m = 0; m < 66; m++) {
      host.send({
        type: 'REPORT_EVENT',
        events: Array.from({ length: 32 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-germany', structureType, byId: null })),
      });
    }
  }
  assert(id > MAX_PUBLISHED_KEYS * 2, 'flooded past the dedup bound');
  eq(watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'player_defeated').length, 1, 'one player_defeated');
}, PROD_ABUSE);

/** Whether the relay counts a battle as finished: what a newcomer to the public feed is told. */
function decided(relay: Relay): boolean {
  const viewer = new TestClient(relay);
  viewer.send({ type: 'SUBSCRIBE_FEED' });
  const { battles } = viewer.ofType('FEED_SNAPSHOT')[0];
  viewer.close();
  return battles.some((b) => b.phase === 'finished');
}

test('polish 8: a pending match_over is decided when the other voter leaves (grace expiry, LEAVE_ROOM)', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  b.close();
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  eq(decided(relay), false, 'still undecided while b is held');
  clock.t += DISCONNECT_GRACE_MS + 1000;
  relay.sweep();
  // Polish loop 33: a parked seat still votes, so its grace running out decides nothing yet.
  eq(decided(relay), false, 'still undecided while b is parked');
  clock.t += PARKED_HOLD_MS;
  relay.sweep();
  eq(decided(relay), true, 'decided once b left');
  a.send({ type: 'REGROUP' });
  eq(a.errors(), [], 'regroup works');
  eq(a.lastLobby().phase, 'waiting', 'regrouped');
}, PROD_ABUSE);

test('polish 8: LEAVE_ROOM after a lone match_over report decides it', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  watcher.drain();
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'one of two nations: not yet');
  b.send({ type: 'LEAVE_ROOM' });
  eq(watcher.ofType('FEED_EVENT').map((m) => m.event.kind), ['player_left', 'match_won'], 'decided after b left');
}, PROD_ABUSE);

test('polish 8: changing the map unreadies everyone (no START_MATCH on a map the guest never agreed to)', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  guest.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  guest.send({ type: 'SET_READY', ready: true });
  host.send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'aus' } });
  eq(host.errors(), [], 'map changed');
  eq(host.lastLobby().players.find((p) => p.id === guest.id)!.ready, false, 'guest unreadied');
  host.send({ type: 'SET_READY', ready: true });
  eq(host.ofType('START_MATCH').length, 0, 'no start');
});

// --- Polish loop 12 ---

test('polish 12: SUBMIT_COMMANDS is paced by the wall clock; the tick log is bounded by bytes', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const d = config.inputDelayTicks;
  const ids = Array.from({ length: 45 }, (_, k) => k + 1);
  const big = Array.from({ length: MAX_COMMANDS_PER_TICK }, (_, i) => ({ type: 'MOVE', seq: i, unitIds: ids, target: { x: 4, y: 5 } }));
  const flood = (from: number, ticks: number) => {
    for (let tick = from; tick < from + ticks; tick++) {
      a.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
      b.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    }
  };
  flood(d, 2000);
  let stats = relay.tickLogStats(config.matchId)!;
  // Polish 17: early submissions are held (up to MAX_LEAD_TICKS ahead), not refused; the broadcast
  // stops at the match clock plus PACE_SLACK_TICKS (2).
  eq(stats.nextTick, d + 3, 'no wall time passed: the match stops at the clock (input delay + 2 slack ticks)');
  assert(a.errors().length > 0 && a.errors().every((c) => c === 'BAD_MESSAGE'), 'submissions past the lead window are refused');
  assert(a.ticks().at(-1)!.commands.length === MAX_COMMANDS_PER_TICK, 'the paced ticks carried their commands');
  a.drain();
  // 10 s = 200 ticks at 20 Hz; the pace timer fires as each held tick falls due (polish 18: a
  // single 10 s jump would be a blocked room, which no longer banks catch-up credit).
  for (let step = 0; step < 200; step++) {
    clock.t += 50;
    paceTimers.run();
    // More than three times what the lead window takes.
    flood(relay.tickLogStats(config.matchId)!.nextTick, 200);
  }
  stats = relay.tickLogStats(config.matchId)!;
  eq(stats.nextTick, d + 200 + 3, '10 s later, 200 more ticks flow (the held ones included)');
  assert(stats.bytes <= 200_000, `the tick log stays under its byte cap (${stats.bytes})`);
  assert(stats.ticks < stats.nextTick, 'the oldest ticks were trimmed');
  // A full REJOIN past the trimmed history is refused cleanly.
  b.close();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, b.id, tokens[1], -1, -1));
  eq([back.errors(), back.ofType('REJOINED').length], [['REJOIN_FAILED'], 0], 'no REJOINED for a trimmed history');
}, { ...PROD_ABUSE, ...UNBUDGETED, ...FAKE_TIMERS, tickHistoryByteCap: 200_000 });

test('polish 12: a REJOIN against a seat whose socket is alive is refused (SEAT_IN_USE); the seat keeps its socket', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  // A duplicated tab: same seat and token, nothing received yet.
  const dup = new TestClient(relay);
  dup.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([dup.errors(), dup.ofType('REJOINED').length], [['SEAT_IN_USE'], 0], 'refused while the seat is connected');
  eq(guest.ws.readyState, SOCKET_OPEN, 'the live socket is untouched');
  // A heartbeat round the seat answers: still alive, still refused.
  relay.heartbeat();
  host.conn.pong();
  guest.conn.pong();
  dup.drain();
  dup.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq(dup.errors(), ['SEAT_IN_USE'], 'still refused after an answered heartbeat');
  // The seat misses a round (half-open), but a REJOIN that fails validation still never kills it.
  relay.heartbeat();
  host.conn.pong();
  const bad = new TestClient(relay);
  bad.send(rejoinMsg(config, seat, tokens[1], 1_000_000, -1));
  eq(bad.errors(), ['BAD_MESSAGE'], 'a bad lastTick is refused');
  eq(guest.ws.readyState, SOCKET_OPEN, 'and the seat keeps its socket');
  guest.conn.pong();
  host.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] });
  guest.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [move(1)] });
  const last = host.ticks().at(-1)!;
  eq([last.tick, last.commands.map((c) => c.playerId)], [d, [seat]], 'lockstep goes on with the original socket');
}, PROD_ABUSE);


// --- Polish loop 15 ---

test('polish 15: full-history REJOINs are rate limited per seat; a recent-gap REJOIN is not', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const seat = cs[1].id;
  advance(cs, config.inputDelayTicks, REPLAY_FREE_TICKS + 200);
  const nextTick = relay.tickLogStats(config.matchId)!.nextTick;
  cs[1].close();
  const r1 = new TestClient(relay);
  r1.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq([r1.errors(), r1.ticks().length], [[], nextTick], 'the first full replay is served');
  const token = r1.ofType('REJOINED')[0].reconnectToken;
  r1.close();
  const r2 = new TestClient(relay);
  r2.send(rejoinMsg(config, seat, token, -1, -1));
  eq([r2.errors(), r2.ticks().length, r2.ofType('REJOINED').length], [['RATE_LIMITED'], 0, 0], '2nd full replay refused, nothing sent');
  const r3 = new TestClient(relay);
  r3.send(rejoinMsg(config, seat, token, -1, -1));
  eq([r3.errors(), r3.ticks().length], [['RATE_LIMITED'], 0], '3rd full replay refused');
  const recent = new TestClient(relay);
  recent.send(rejoinMsg(config, seat, token, nextTick - 5, nextTick - 1));
  eq([recent.errors(), recent.ticks().length], [[], 4], 'a short gap still rejoins at once');
  const t2 = recent.ofType('REJOINED')[0].reconnectToken;
  recent.close();
  clock.t += REPLAY_COOLDOWN_MS + 1;
  const r4 = new TestClient(relay);
  r4.send(rejoinMsg(config, seat, t2, -1, -1));
  eq([r4.errors(), r4.ticks().length], [[], nextTick], 'after the cooldown a full replay works again');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 15: a REJOIN replay is paced by bufferedAmount and stays in order; a peer that never reads is dropped', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  const ids = Array.from({ length: 200 }, (_, k) => k + 1);
  const big = Array.from({ length: MAX_COMMANDS_PER_TICK }, (_, i) => ({ type: 'MOVE', seq: i, unitIds: ids, target: { x: 4, y: 5 } }));
  for (let tick = d; tick < d + 200; tick++) {
    a.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
    b.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  }
  const stats = relay.tickLogStats(config.matchId)!;
  assert(stats.bytes > 2 * REPLAY_LOW_WATER_BYTES, `the log holds more than two buffers (${stats.bytes})`);
  b.close();
  /** Counts what it was sent as unsent bytes until drained by hand. */
  class SlowSocket extends FakeSocket {
    bufferedAmount = 0;
    override send(data: string): void {
      this.bufferedAmount += data.length;
      super.send(data);
    }
  }
  const ws = new SlowSocket();
  const conn = relay.connect(ws);
  ws.conn = conn;
  conn.message(JSON.stringify(rejoinMsg(config, seat, tokens[1], -1, -1)));
  const ticksOf = () => ws.inbox.filter((m): m is TickMsg => m.type === 'TICK').map((m) => m.tick);
  const first = ticksOf();
  assert(first.length > 0 && first.length < stats.nextTick, `only part of the replay was written at once (${first.length}/${stats.nextTick})`);
  // The socket drains; the next live tick resumes the replay ahead of itself.
  ws.bufferedAmount = 0;
  a.send({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick, commands: [] });
  conn.message(JSON.stringify({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick, commands: [] }));
  ws.bufferedAmount = 0;
  a.send({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick + 1, commands: [] });
  conn.message(JSON.stringify({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick + 1, commands: [] }));
  for (let k = 0; k < 20 && ticksOf().at(-1) !== stats.nextTick + 1; k++) {
    ws.bufferedAmount = 0;
    a.send({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick + 2 + k, commands: [] });
    conn.message(JSON.stringify({ type: 'SUBMIT_COMMANDS', tick: stats.nextTick + 2 + k, commands: [] }));
  }
  const all = ticksOf();
  eq(all, Array.from({ length: all.length }, (_, i) => i), 'every tick exactly once, in order');
  assert(all.length > stats.nextTick + 1, 'the replay caught up with the live ticks');
  // A peer whose send buffer only grows is terminated on the next heartbeat.
  ws.bufferedAmount = SEND_BUFFER_CAP + 1;
  relay.heartbeat();
  eq(ws.readyState, SOCKET_CLOSED, 'terminated');
}, { ...PROD_ABUSE, ...UNBUDGETED, ...NO_PACING });

test('polish 15: after the agreed match_over the tick log is dropped and stays empty', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  const d = config.inputDelayTicks;
  for (let tick = d; tick < d + 50; tick++) host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  assert(relay.tickLogStats(config.matchId)!.bytes > 0, 'ticks were logged');
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  eq(relay.tickLogStats(config.matchId)!.bytes, 0, 'dropped at match_over');
  for (let tick = d + 50; tick < d + 150; tick++) host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  const stats = relay.tickLogStats(config.matchId)!;
  eq([stats.bytes, stats.ticks], [0, 0], 'nothing logged while the results screen keeps stepping');
  assert(stats.nextTick >= d + 150, 'ticks still flow');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 15: KICK does not ban an address the host (or another seat) shares', 2, (relay) => {
  const host = new TestClient(relay, '203.0.113.7');
  const sibling = new TestClient(relay, '203.0.113.7');
  create(host);
  const code = host.lastLobby().matchId;
  join(sibling, code, 'Sibling');
  host.send({ type: 'KICK', seat: sibling.id });
  eq(sibling.errors(), ['KICKED'], 'kicked');
  const again = new TestClient(relay, '203.0.113.7');
  join(again, code, 'Housemate');
  eq(again.errors(), [], 'another tab behind the same NAT can still join');
  // The kicked seat id stays banned, and a lone address is still banned as before.
  const lone = new TestClient(relay, '198.51.100.9');
  join(lone, code, 'Lone');
  host.send({ type: 'KICK', seat: lone.id });
  const loneAgain = new TestClient(relay, '198.51.100.9');
  join(loneAgain, code, 'Lone again');
  eq(loneAgain.errors(), ['KICKED'], 'an unshared address is banned');
});

// --- Polish loop 17 ---

test('polish 17: one human plus AI submitting on every TICK (hidden tab) runs at about 20 Hz with no ERROR', 1, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  const d = config.inputDelayTicks;
  let seen = 0;
  let lastSubmit = d - 1;
  const samples: number[] = [];
  // Each round: 15 ms of wall clock (the RTT), due pace timers fire, and the client answers every
  // TICK it got with a submission for tick + inputDelay at once (a hidden tab's stepAvailable).
  for (let round = 1; round <= 400; round++) {
    clock.t += 15;
    paceTimers.run();
    const ticks = host.ticks();
    for (; seen < ticks.length; seen++) {
      const next = ticks[seen].tick + d;
      if (next > lastSubmit) {
        host.send({ type: 'SUBMIT_COMMANDS', tick: next, commands: [] });
        lastSubmit = next;
      }
    }
    if (round % 100 === 0) samples.push(relay.tickLogStats(config.matchId)!.nextTick);
  }
  eq(host.errors(), [], 'no submission is refused');
  // 400 rounds x 15 ms = 6 s = 120 ticks at 20 Hz (plus the input delay and 2 slack ticks).
  for (let i = 0; i < samples.length; i++) {
    const want = d + Math.floor(((i + 1) * 100 * 15 * 20) / 1000) + 2;
    assert(Math.abs(samples[i] - want) <= 2, `nextTick ${samples[i]} after ${(i + 1) * 1.5} s, expected about ${want} (samples ${samples.join(',')})`);
  }
}, { ...PROD_ABUSE, ...FAKE_TIMERS });

test('polish 17: a seat that REJOINs after every stall drop but never submits leaves within 2 stall periods', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, griefer] = cs;
  const seat = griefer.id;
  const d = config.inputDelayTicks;
  advance([host], d, d + 2); // the honest seat plays; the griefer never submits
  let token = tokens[1];
  let current = griefer;
  let rejoins = 0;
  const start = clock.t;
  let leftAt = -1;
  while (clock.t - start < 4 * STALL_MS && leftAt < 0) {
    clock.t += 1000;
    relay.heartbeat();
    host.conn.pong();
    if (current.ws.readyState === SOCKET_OPEN) current.conn.pong();
    else {
      // Dropped: REJOIN at once with the latest token, claiming to be fully caught up.
      const back = new TestClient(relay);
      const nextTick = relay.tickLogStats(config.matchId)!.nextTick;
      back.send(rejoinMsg(config, seat, token, nextTick - 1, d - 1));
      const ok = back.ofType('REJOINED')[0];
      if (ok) {
        token = ok.reconnectToken;
        current = back;
        rejoins++;
      }
    }
    if (host.ticks().some((m) => m.commands.some((c) => c.type === 'SEAT_LEFT' && (c as { seat?: string }).seat === seat))) leftAt = clock.t - start;
  }
  assert(leftAt >= 0, `the REJOIN-looping seat never left (rejoins ${rejoins}, nextTick ${relay.tickLogStats(config.matchId)!.nextTick})`);
  assert(leftAt <= 2 * STALL_MS + 5000, `the seat left only after ${leftAt} ms`);
  assert(rejoins >= 1, 'setup: the griefer did REJOIN');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet });

test('polish 68: a seat released by the stall loop keeps its token: REJOIN learns the battle ended and REGROUP works', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, griefer] = cs;
  const seat = griefer.id;
  const d = config.inputDelayTicks;
  advance([host], d, d + 2);
  let token = tokens[1];
  let current = griefer;
  let left = false;
  const start = clock.t;
  while (clock.t - start < 4 * STALL_MS && !left) {
    clock.t += 1000;
    relay.heartbeat();
    host.conn.pong();
    if (current.ws.readyState === SOCKET_OPEN) current.conn.pong();
    else {
      const back = new TestClient(relay);
      const nextTick = relay.tickLogStats(config.matchId)!.nextTick;
      back.send(rejoinMsg(config, seat, token, nextTick - 1, d - 1));
      const ok = back.ofType('REJOINED')[0];
      if (ok) {
        token = ok.reconnectToken;
        current = back;
      }
    }
    left = host.ticks().some((m) => m.commands.some((c) => c.type === 'SEAT_LEFT' && (c as { seat?: string }).seat === seat));
  }
  assert(left, 'setup: the stall-looping seat left');
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  const late = new TestClient(relay);
  late.send(rejoinMsg(config, seat, token, d, d));
  const err = late.ofType('ERROR');
  eq(err.map((e) => [e.code, e.matchEnded ?? false, e.message]), [['REJOIN_FAILED', true, 'The battle ended while you were away']], 'told the battle ended, not away too long');
  eq(err[0].outcome, 'loss', 'and how it ended for its nation');
  const fresh = new TestClient(relay);
  fresh.send({ type: 'REGROUP', matchId: config.matchId, seat, token });
  eq(fresh.errors(), [], 'the released seat regroups with its token');
  eq(fresh.lastLobby().phase, 'waiting', 'into a fresh room');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet });

// --- Polish loop 18 ---

test('polish 18: a seat that full-replay REJOINs every cooldown without submitting leaves within 2 stall periods', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, griefer] = cs;
  const seat = griefer.id;
  const d = config.inputDelayTicks;
  advance(cs, d, 999); // 1000 ticks played
  host.send({ type: 'SUBMIT_COMMANDS', tick: 1000, commands: [] }); // the honest seat is waiting
  let token = tokens[1];
  let rejoins = 0;
  let nextRejoin = clock.t;
  const start = clock.t;
  let leftAt = -1;
  // The griefer never pongs or submits; every REPLAY_COOLDOWN_MS it opens a new socket and REJOINs
  // from tick 0 with its newest token.
  while (clock.t - start < 10 * 60_000 && leftAt < 0) {
    clock.t += 1000;
    relay.heartbeat();
    host.conn.pong();
    if (clock.t >= nextRejoin) {
      nextRejoin = clock.t + REPLAY_COOLDOWN_MS;
      const back = new TestClient(relay);
      back.send(rejoinMsg(config, seat, token, -1, -1));
      const ok = back.ofType('REJOINED')[0];
      if (ok) {
        token = ok.reconnectToken;
        rejoins++;
      }
    }
    if (host.ticks().some((m) => m.commands.some((c) => c.type === 'SEAT_LEFT' && (c as { seat?: string }).seat === seat))) leftAt = clock.t - start;
  }
  assert(rejoins >= 1, 'setup: the griefer did REJOIN');
  assert(leftAt >= 0, `the REJOIN-looping seat never left (rejoins ${rejoins}, nextTick ${relay.tickLogStats(config.matchId)!.nextTick})`);
  assert(leftAt <= 2 * STALL_MS + 5000, `the seat left only after ${leftAt} ms (rejoins ${rejoins})`);
  assert(relay.tickLogStats(config.matchId)!.nextTick > 1000, 'the match moves on without the seat');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet });

test('polish 18: an honest reload that replays and then plays may reload again later', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const seat = guest.id;
  const d = config.inputDelayTicks;
  advance(cs, d, 999);
  let token = tokens[1];
  let current = guest;
  for (let round = 0; round < 3; round++) {
    current.close(); // the page reloads
    const next = relay.tickLogStats(config.matchId)!.nextTick;
    const back = new TestClient(relay);
    current = back;
    back.send(rejoinMsg(config, seat, token, -1, -1));
    const ok = back.ofType('REJOINED')[0];
    assert(ok, `reload ${round} rejoins (${back.errors().join(',')})`);
    token = ok.reconnectToken;
    const held = Math.max(next - 1, ok.heldThrough ?? next - 1);
    for (let tick = next; tick < next + 50; tick++) {
      if (tick > held) back.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
      host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    }
    eq(back.errors(), [], `reload ${round} plays on`);
    clock.t += REPLAY_COOLDOWN_MS + 1;
  }
  void host;
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet });

test('polish 18: after a 15 s block, network-speed submissions advance at about 20 ticks per second', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const d = config.inputDelayTicks;
  const seen = cs.map(() => 0);
  const lastSubmit = cs.map(() => 2 * d - 1);
  // The answers to the input-delay ticks every seat got with START_MATCH.
  for (const c of cs) for (let tick = d; tick < 2 * d; tick++) c.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  /** One 15 ms round: due pace timers fire, and each live seat answers every TICK at once. */
  const round = (live: boolean[]) => {
    clock.t += 15;
    paceTimers.run();
    cs.forEach((c, i) => {
      if (!live[i]) return;
      const ticks = c.ticks();
      for (; seen[i] < ticks.length; seen[i]++) {
        const next = ticks[seen[i]].tick + d;
        if (next > lastSubmit[i]) {
          c.send({ type: 'SUBMIT_COMMANDS', tick: next, commands: [] });
          lastSubmit[i] = next;
        }
      }
    });
  };
  for (let i = 0; i < 667; i++) round([true, true]); // ~10 s of real-time play
  // The guest stops for 15 s (a disconnect grace, a slow loader): the room is blocked.
  for (let i = 0; i < 1000; i++) round([true, false]);
  const before = relay.tickLogStats(config.matchId)!.nextTick;
  for (let i = 0; i < 67; i++) round([true, true]); // ~1 s at network speed
  const advanced = relay.tickLogStats(config.matchId)!.nextTick - before;
  assert(advanced >= 15 && advanced <= 26, `1 s after the block the match advanced ${advanced} ticks (about 20 expected)`);
  for (const c of cs) eq(c.errors(), [], 'no submission refused');
}, { ...PROD_ABUSE, ...FAKE_TIMERS });

let budgetTrims = 0;
test('polish 25: a log down to one tick over the floor does not hang the budget trim', 2, (relay) => {
  clock.t = 1_000_000;
  budgetTrims = 0;
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const ids = Array.from({ length: 256 }, (_, i) => 1e15 + i);
  const big = Array.from({ length: MAX_COMMANDS_PER_TICK }, (_, i) => ({ type: 'MOVE', seq: i, unitIds: ids, target: { x: 1, y: 1 } }));
  const t = config.inputDelayTicks;
  for (const c of cs) c.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: big });
  const stats = relay.tickLogStats(config.matchId)!;
  assert(stats.bytes > TICK_LOG_FLOOR_BYTES, `one tick is over the floor (${stats.bytes})`);
  eq(stats.nextTick, t + 1, 'the tick flushed and the submit returned');
  assert(budgetTrims < 10, `the trim stopped (${budgetTrims} trims)`);
}, {
  ...PROD_ABUSE,
  ...UNBUDGETED,
  ...NO_PACING,
  tickLogBudgetBytes: 1,
  log: (line: string) => {
    if (line.includes('tick log budget') && ++budgetTrims > 50) throw new Error('enforceTickLogBudget loops');
  },
});

/** A solo-vs-AI match (one human seat); returns the seat and its config. */
function startSolo(relay: Relay): { host: TestClient; config: MatchConfig } {
  const host = new TestClient(relay);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  host.drain();
  return { host, config };
}

const bigFrame = () => {
  const ids = Array.from({ length: 200 }, (_, k) => k + 1);
  return Array.from({ length: MAX_COMMANDS_PER_TICK }, (_, i) => ({ type: 'MOVE', seq: i, unitIds: ids, target: { x: 4, y: 5 } }));
};

test('polish 18: two solo-vs-AI rooms flooding max-size frames stay under the relay-wide tick log budget', 1, (relay) => {
  clock.t = 1_000_000;
  const budget = 2 * 1024 * 1024;
  const rooms = [startSolo(relay), startSolo(relay)];
  const big = bigFrame();
  const d = rooms[0].config.inputDelayTicks;
  let peak = 0;
  for (let tick = d; tick < d + 300; tick++) {
    for (const { host } of rooms) host.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
    const total = rooms.reduce((sum, r) => sum + relay.tickLogStats(r.config.matchId)!.bytes, 0);
    peak = Math.max(peak, total);
  }
  for (const { host } of rooms) eq(host.errors(), [], 'the floods were accepted');
  assert(peak <= budget, `the logs together stay under the budget (peak ${peak} > ${budget})`);
  const stats = rooms.map((r) => relay.tickLogStats(r.config.matchId)!);
  assert(stats.every((s) => s.nextTick === d + 300), 'both matches still run');
  assert(stats.some((s) => s.bytes <= TICK_LOG_FLOOR_BYTES + 100_000), `a trimmed log keeps only about the floor (${stats.map((s) => s.bytes)})`);
}, { ...PROD_ABUSE, ...UNBUDGETED, ...NO_PACING, ...quiet, soloTickHistoryByteCap: 64 * 1024 * 1024, tickHistoryByteCap: 64 * 1024 * 1024, tickLogBudgetBytes: 2 * 1024 * 1024 });

test('polish 38: solo rooms flooding from one address are trimmed before a two-address match', 1, (relay) => {
  clock.t = 1_000_000;
  const solo = () => {
    const host = new TestClient(relay, '9.9.9.9');
    create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
    host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
    host.send({ type: 'SET_READY', ready: true });
    const config = host.ofType('START_MATCH')[0].config;
    return { host, config };
  };
  const a = new TestClient(relay, '1.1.1.1');
  const b = new TestClient(relay, '2.2.2.2');
  create(a, 'A', { mapId: 'random' });
  join(b, a.lastLobby().matchId, 'B');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  a.send({ type: 'SET_READY', ready: true });
  b.send({ type: 'SET_READY', ready: true });
  const shared = a.ofType('START_MATCH')[0].config;
  const big = bigFrame();
  let tick = shared.inputDelayTicks;
  while (relay.tickLogStats(shared.matchId)!.bytes < 1024 * 1024) {
    a.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
    b.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    tick++;
  }
  const sharedBytes = relay.tickLogStats(shared.matchId)!.bytes;
  const floods = [solo(), solo(), solo()];
  const d = floods[0].config.inputDelayTicks;
  for (let t = d; t < d + 300; t++) for (const { host } of floods) host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: big });
  eq(relay.tickLogStats(shared.matchId)!.bytes, sharedBytes, 'the two-address match keeps its whole log');
  const soloBytes = floods.map((f) => relay.tickLogStats(f.config.matchId)!.bytes);
  assert(soloBytes.some((n) => n <= TICK_LOG_FLOOR_BYTES + 100_000), `the solo floods were trimmed (${soloBytes})`);
}, { ...PROD_ABUSE, ...UNBUDGETED, ...NO_PACING, ...quiet, soloTickHistoryByteCap: 64 * 1024 * 1024, tickHistoryByteCap: 64 * 1024 * 1024, tickLogBudgetBytes: 3 * 1024 * 1024 });

/** A solo-vs-AI match from an address of its own. */
function soloFrom(relay: Relay, address: string): { host: TestClient; config: MatchConfig | undefined } {
  const host = new TestClient(relay, address);
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  return { host, config: host.ofType('START_MATCH')[0]?.config };
}

test('loop 214: the tick logs together stay inside their budget, however many battles run and however little each says', 1, (relay) => {
  const budget = 400_000;
  const rooms = Array.from({ length: 20 }, (_, i) => soloFrom(relay, `9.9.0.${i}`));
  const d = rooms[0].config!.inputDelayTicks;
  let peak = 0;
  for (let tick = d; tick < d + 1500; tick++) {
    for (const { host } of rooms) host.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    const held = rooms.reduce((sum, r) => { const s = relay.tickLogStats(r.config!.matchId)!; return sum + s.bytes + s.ticks * TICK_ENTRY_BYTES; }, 0);
    peak = Math.max(peak, held);
  }
  assert(peak <= budget, `20 battles of empty ticks took ${peak} of ${budget} bytes`);
  const kept = rooms.map((r) => relay.tickLogStats(r.config!.matchId)!.ticks);
  assert(Math.min(...kept) >= 90, `each keeps its share, so a short break still heals (${kept})`);
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet, tickLogBudgetBytes: 400_000 });

test('loop 214: an hour-long battle can still be reloaded into while 31 rooms of one address flood the relay', 1, (relay) => {
  clock.t = 1_000_000;
  const [a, b] = [new TestClient(relay, '1.1.1.1'), new TestClient(relay, '2.2.2.2')];
  const token = b.ofType('WELCOME')[0].reconnectToken;
  create(a, 'A', { mapId: 'random' });
  join(b, a.lastLobby().matchId, 'B');
  pick(a, 'usa');
  pick(b, 'germany');
  readyAll([a, b]);
  const config = a.ofType('START_MATCH')[0].config;
  const d = config.inputDelayTicks;
  const hour = 60 * 60 * 20;
  for (let tick = d; tick < hour; tick++) {
    // An order every second from each side.
    const commands = tick % 20 === 0 ? [{ type: 'MOVE', seq: tick, unitIds: [1, 2, 3, 4, 5, 6], target: { x: 4, y: 5 } }] : [];
    for (const c of [a, b]) c.send({ type: 'SUBMIT_COMMANDS', tick, commands });
    if (tick % 1000 === 0) for (const c of [a, b]) c.drain();
  }
  const mine = relay.tickLogStats(config.matchId)!;
  eq(mine.ticks, mine.nextTick, 'the whole hour is kept');
  const floods = Array.from({ length: 31 }, () => soloFrom(relay, '9.9.9.9'));
  const big = bigFrame();
  for (let tick = d; tick < d + 600; tick++) for (const { host } of floods) {
    host.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
    host.drain();
  }
  const held = [config, ...floods.map((f) => f.config!)].reduce((sum, c) => { const s = relay.tickLogStats(c.matchId)!; return sum + s.bytes + s.ticks * TICK_ENTRY_BYTES; }, 0);
  assert(held <= TICK_LOG_BUDGET_BYTES && held > TICK_LOG_BUDGET_BYTES / 2, `the floods filled the budget and no more (${held})`);
  eq(relay.tickLogStats(config.matchId)!.ticks, mine.ticks, 'the hour is still whole');
  b.close();
  const back = new TestClient(relay, '2.2.2.2');
  back.send(rejoinMsg(config, b.id, token, -1, -1));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'the reloaded page is let back in');
}, { ...PROD_ABUSE, ...UNBUDGETED, ...NO_PACING, ...quiet });

test('loop 214: one address runs a class full of battles and no more; when one ends, Ready starts the next', 1, (relay) => {
  clock.t = 1_000_000;
  const running = Array.from({ length: MAX_RUNNING_PER_ADDRESS }, () => soloFrom(relay, '9.9.9.9'));
  assert(running.length >= 30 && running.every((r) => r.config), 'a class of 30 plays, each against the computer');
  const late = soloFrom(relay, '9.9.9.9').host;
  eq([late.ofType('START_MATCH').length, late.errors()], [0, ['RATE_LIMITED']], 'the next one does not start');
  assert(late.ofType('ERROR')[0].message.startsWith(TOO_MANY_BATTLES), 'and hears why');
  eq(late.lastLobby().players[0].ready, false, 'he stands down, so Ready asks again');
  assert(soloFrom(relay, '8.8.8.8').config, 'another address is not concerned');
  running[0].host.send({ type: 'LEAVE_ROOM' });
  late.send({ type: 'SET_READY', ready: true });
  eq(late.ofType('START_MATCH').length, 1, 'a battle ended: his starts');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet });

test('polish 18: a solo-vs-AI room keeps a much smaller tick log than a multi-human one', 1, (relay) => {
  clock.t = 1_000_000;
  const { host, config } = startSolo(relay);
  const big = bigFrame();
  const d = config.inputDelayTicks;
  for (let tick = d; tick < d + 200; tick++) host.send({ type: 'SUBMIT_COMMANDS', tick, commands: big });
  const stats = relay.tickLogStats(config.matchId)!;
  assert(stats.bytes <= SOLO_TICK_HISTORY_BYTE_CAP, `solo log ${stats.bytes} <= ${SOLO_TICK_HISTORY_BYTE_CAP}`);
  assert(stats.ticks < stats.nextTick, 'the oldest ticks were trimmed');
}, { ...PROD_ABUSE, ...UNBUDGETED, ...NO_PACING });


// --- M5.1: per-nation feed tally ---

test('M5.1: sanitizeReport match_over: winnerIds unique, sorted, nation ids only, at most the nation count', 1, () => {
  const roster = new Set(['n-usa', 'n-russia', 'n-iran']);
  const s = (raw: object) => sanitizeReport(raw, roster);
  eq(s({ kind: 'match_over', winnerId: 'n-usa' }), { kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }, 'legacy report: [winnerId]');
  eq(s({ kind: 'match_over', winnerId: null }), { kind: 'match_over', winnerId: null, winnerIds: [] }, 'legacy draw: []');
  eq(
    s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa', 'n-iran'] }),
    { kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-iran', 'n-usa'] },
    'alliance victory: sorted',
  );
  eq(s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa', 'n-usa'] }), null, 'duplicates refused');
  eq(s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa', 'seat-7'] }), null, 'non-nation id refused');
  eq(s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa', 'n-iran', 'n-russia', 'n-usa'] }), null, 'more than the nation count');
  eq(s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-iran'] }), null, 'winnerId must be among the winners');
  eq(s({ kind: 'match_over', winnerId: null, winnerIds: ['n-iran'] }), null, 'a draw names no winner');
  eq(s({ kind: 'match_over', winnerId: 'n-usa', winnerIds: 'n-usa' }), null, 'not an array');
  eq(s({ kind: 'player_defeated', playerId: 'p-1' }), null, 'sim-event ids are nation ids only');
});

test('M5.1: four sybil seats on one nation cannot forge match_over; a legitimate 2-nation result publishes and is tallied', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const cs = room(relay, 5, { mapId: 'random', maxPlayers: 5 }, ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5']);
  const [a, b, c, d, e] = cs;
  for (const x of [a, b, c, d]) pick(x, 'usa');
  pick(e, 'iran');
  const config = readyAll(cs);
  eq(config.players.map((p) => p.countryId), ['usa', 'iran'], 'two nations, four seats on usa');
  const started = watcher.ofType('FEED_EVENT').find((m) => m.event.kind === 'match_started');
  assert(started, 'match_started on the feed');
  const tally = (stats: FeedStats) => Object.fromEntries((stats.nations ?? []).map((n) => [n.countryId, [n.battlesToday, n.winsToday, n.activeCommanders]]));
  eq(
    started.stats.nations?.map((n) => n.countryId),
    [...PLAYABLE_COUNTRY_IDS],
    'one row per playable nation (Iran included), in config order',
  );
  eq(Object.keys(started.stats.nations![0]).sort(), ['activeCommanders', 'battlesToday', 'countryId', 'winsToday'], 'counts only: no names or ids');
  // Battles count at the agreed result (polish loop 21), not at the start.
  eq(tally(started.stats).usa, [0, 0, 4], 'usa: four commanders in it, no battle counted yet');
  eq(tally(started.stats).iran, [0, 0, 1], 'iran: one commander');
  eq(tally(started.stats).china, [0, 0, 0], 'china: idle');
  for (const x of [...cs, watcher]) x.drain();

  const forged = { kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] };
  for (const x of [a, b, c, d]) x.send({ type: 'REPORT_EVENT', events: [forged] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'four usa seats are one nation of two: no forged win');
  watcher.send({ type: 'SUBSCRIBE_FEED' }); // already subscribed: no second snapshot
  eq(watcher.ofType('FEED_SNAPSHOT').length, 0, 'no resubscribe snapshot');

  const late = new TestClient(relay);
  late.send({ type: 'SUBSCRIBE_FEED' });
  const snap = late.ofType('FEED_SNAPSHOT')[0];
  eq([tally(snap.stats).usa, tally(snap.stats).iran], [[0, 0, 4], [0, 0, 1]], 'nothing tallied; the match still runs');

  // The legitimate result: iran's seat agrees, so both nations vote for it.
  e.send({ type: 'REPORT_EVENT', events: [forged] });
  const won = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'match_won');
  eq(won.length, 1, 'agreed by both nations: published');
  eq(won[0].event.actor?.countryId, 'usa', 'usa won');
  eq([tally(won[0].stats).usa, tally(won[0].stats).iran], [[1, 1, 0], [1, 0, 0]], 'usa credited once (not per seat)');
}, { tallyMinMatchTicks: 0 });

test('M5.1: a split nation casts no vote; once every seat agrees the result publishes', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const cs = room(relay, 3, { mapId: 'random', maxPlayers: 3 }, ['10.0.0.1', '10.0.0.2', '10.0.0.3']);
  const [a, b, c] = cs;
  pick(a, 'usa');
  pick(b, 'usa');
  pick(c, 'iran');
  readyAll(cs);
  for (const x of [...cs, watcher]) x.drain();
  const result = { kind: 'match_over', winnerId: 'n-iran', winnerIds: ['n-iran'] };
  // usa split (one seat claims a usa win): usa casts no vote, so iran alone is no majority of two.
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
  for (const x of [b, c]) x.send({ type: 'REPORT_EVENT', events: [result] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'split nation: nothing published');
  // a's seat leaves; the remaining voters (usa: b, iran: c) agree, and the pending key is re-decided.
  a.send({ type: 'LEAVE_ROOM' });
  const won = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'match_won');
  eq(won.length, 1, 'published once');
  eq(won[0].event.actor?.countryId, 'iran', 'iran won');
  const row = (id: string) => won[0].stats.nations?.find((n) => n.countryId === id);
  eq([row('iran')?.battlesToday, row('iran')?.winsToday, row('iran')?.activeCommanders], [1, 1, 0], 'iran: one battle, one win; the match is over');
  eq([row('usa')?.battlesToday, row('usa')?.winsToday], [1, 0], 'usa: one battle, no win');
}, { tallyMinMatchTicks: 0 });

test('M5.1: a solo-vs-AI room publishes its result but adds nothing to the per-nation tally', 1, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const { host } = startSolo(relay);
  watcher.drain();
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
  const won = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'match_won');
  eq(won.length, 1, 'the solo result is on the feed');
  const usa = won[0].stats.nations?.find((n) => n.countryId === 'usa');
  eq([usa?.battlesToday, usa?.winsToday], [0, 0], 'no battle, no win (one voter decides alone)');
  const germany = won[0].stats.nations?.find((n) => n.countryId === 'germany');
  eq(germany?.battlesToday ?? 0, 0, 'the AI nation is never counted');
}, { tallyMinMatchTicks: 0 });

// --- Polish loop 21: the public tally cannot be farmed ---

/** Per-nation [battlesToday, winsToday] from a fresh feed snapshot. */
function feedTally(relay: Relay): Record<string, [number, number]> {
  const w = new TestClient(relay);
  w.send({ type: 'SUBSCRIBE_FEED' });
  const snap = w.ofType('FEED_SNAPSHOT')[0];
  w.close();
  return Object.fromEntries((snap.stats.nations ?? []).map((n) => [n.countryId, [n.battlesToday, n.winsToday]]));
}

/** Two seats (iran, usa) on the given addresses start a match and both report an iran win at once. */
function fakeMatch(relay: Relay, addresses: [string, string]): void {
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, addresses);
  pick(cs[0], 'iran');
  pick(cs[1], 'usa');
  readyAll(cs);
  for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-iran', winnerIds: ['n-iran'] }] });
  for (const c of cs) c.close();
}

test('polish 21: matches started and left at once add no battles to the tally', 1, (relay) => {
  const c = new TestClient(relay, '1.2.3.4');
  for (let i = 0; i < 5; i++) {
    create(c, 'Farmer', { mapId: 'random' });
    pick(c, 'china');
    c.send({ type: 'SET_READY', ready: true });
    assert(c.ofType('START_MATCH').length === i + 1, `match ${i + 1} started`);
    c.send({ type: 'LEAVE_ROOM' });
  }
  eq(feedTally(relay).china, [0, 0], 'china: no battle counted');
});

test('polish 21: an instant agreed win from one address is not tallied', 2, (relay) => {
  for (let i = 0; i < 3; i++) fakeMatch(relay, ['1.2.3.4', '1.2.3.4']);
  eq([feedTally(relay).iran, feedTally(relay).usa], [[0, 0], [0, 0]], 'one address: nothing tallied (even with no minimum length)');
}, { tallyMinMatchTicks: 0 });

test('polish 21: an agreed win at tick 0 from two addresses is not tallied', 2, (relay) => {
  for (let i = 0; i < 3; i++) fakeMatch(relay, ['1.2.3.4', '5.6.7.8']);
  eq([feedTally(relay).iran, feedTally(relay).usa], [[0, 0], [0, 0]], 'shorter than TALLY_MIN_MATCH_TICKS: nothing tallied');
});

test('polish 21: a full-length match from two addresses is tallied once', 2, (relay) => {
  fakeMatch(relay, ['1.2.3.4', '5.6.7.8']);
  eq([feedTally(relay).iran, feedTally(relay).usa], [[1, 1], [1, 0]], 'iran: a battle and a win; usa: a battle');
}, { tallyMinMatchTicks: 0 });

// --- Polish loop 22: tally participants, lifecycle feed flood ---

test('polish 22: a voter in its disconnect grace does not count as a second address', 2, (relay) => {
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.2.3.4', '1.2.3.4']);
  pick(cs[0], 'iran');
  pick(cs[1], 'usa');
  readyAll(cs);
  const result = { kind: 'match_over', winnerId: 'n-iran', winnerIds: ['n-iran'] };
  cs[1].send({ type: 'REPORT_EVENT', events: [result] });
  cs[1].close(); // held in its grace: still a voter, but no live client
  cs[0].send({ type: 'REPORT_EVENT', events: [result] });
  eq([feedTally(relay).iran, feedTally(relay).usa], [[0, 0], [0, 0]], 'one address: nothing tallied');
}, { tallyMinMatchTicks: 0, disconnectGraceMs: DISCONNECT_GRACE_MS });

test('polish 22: a win by the opponent leaving is tallied (two addresses)', 2, (relay) => {
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.2.3.4', '5.6.7.8']);
  pick(cs[0], 'iran');
  pick(cs[1], 'usa');
  readyAll(cs);
  cs[1].send({ type: 'LEAVE_ROOM', surrender: true });
  cs[0].send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-iran', winnerIds: ['n-iran'] }] });
  eq([feedTally(relay).iran, feedTally(relay).usa], [[1, 1], [1, 0]], 'iran: a battle and a win; usa: a battle');
}, { tallyMinMatchTicks: 0 });

test('polish 22: throwaway solo rooms cannot flood the feed with lifecycle events', 1, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const c = new TestClient(relay, '1.2.3.4');
  for (let i = 0; i < 10; i++) {
    create(c, 'Flood', { mapId: 'random' });
    pick(c, 'china');
    c.send({ type: 'SET_READY', ready: true });
    assert(c.ofType('START_MATCH').length === i + 1, `match ${i + 1} started`);
    c.send({ type: 'LEAVE_ROOM' });
  }
  const kinds = watcher.ofType('FEED_EVENT').map((m) => m.event.kind);
  assert(kinds.length <= LIFECYCLE_FEED_PER_ADDRESS.capacity, `at most ${LIFECYCLE_FEED_PER_ADDRESS.capacity} lifecycle events, got ${kinds.length}`);
  const other = new TestClient(relay, '9.9.9.9');
  create(other, 'Other', { mapId: 'random' });
  pick(other, 'china');
  other.send({ type: 'SET_READY', ready: true });
  eq(watcher.ofType('FEED_EVENT').length, kinds.length + 1, 'another address still announces its match');
});

// --- Polish loop 23: departed votes, solo-room feed flood ---

test('polish 23: a forged match_over is not decided by the honest opponent leaving', 2, (relay) => {
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.1.1.1', '2.2.2.2']);
  const [a, b] = cs;
  pick(a, 'china');
  pick(b, 'usa');
  readyAll(cs);
  watcher.drain();
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-china', winnerIds: ['n-china'] }] });
  b.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
  eq(watcher.ofType('FEED_EVENT').length, 0, 'conflicting reports: nothing published');
  b.send({ type: 'LEAVE_ROOM' });
  const kinds = watcher.ofType('FEED_EVENT').map((m) => m.event.kind);
  assert(!kinds.includes('match_won'), `no match_won after the honest seat left (got ${kinds})`);
  eq(feedTally(relay).china?.[1] ?? 0, 0, 'china: no win tallied');
}, { tallyMinMatchTicks: 0 });

test('polish 23: solo-vs-AI rooms from one address cannot flood the feed with in-match moments', 1, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const rooms: TestClient[] = [];
  for (let i = 0; i < 4; i++) {
    const c = new TestClient(relay, '1.2.3.4');
    create(c, 'Solo', { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
    pick(c, 'usa');
    c.send({ type: 'SET_READY', ready: true });
    const config = c.ofType('START_MATCH')[0].config;
    const ai = config.players.find((n) => n.control === 'ai')!.id;
    rooms.push(c);
    c.send({
      type: 'REPORT_EVENT',
      events: Array.from({ length: 10 }, (_, k) => ({ kind: 'structure_destroyed', entityId: 1000 + k, ownerId: ai, structureType: 'power_plant', byId: null })),
    });
  }
  const n = watcher.ofType('FEED_EVENT').length;
  assert(n <= LIFECYCLE_FEED_PER_ADDRESS.capacity, `at most ${LIFECYCLE_FEED_PER_ADDRESS.capacity} feed events from one address, got ${n}`);
  assert(n >= 1, 'the first solo room still shows on the feed');
}, PROD_ABUSE);

// --- M5.2: feed schema ---

const feedMsgs = (c: TestClient): FeedServerMsg[] =>
  c.ws.inbox.filter((m): m is FeedServerMsg => m.type === 'FEED_SNAPSHOT' || m.type === 'FEED_EVENT' || m.type === 'FEED_BATTLES');

/** Usa (two seats), germany, china; three addresses so the result is a real multi-nation vote. */
function schemaRoom(relay: Relay): { cs: TestClient[]; config: MatchConfig } {
  const cs = room(relay, 4, { mapId: 'random', maxPlayers: 4 }, ['10.1.0.1', '10.1.0.2', '10.1.0.3', '10.1.0.4']);
  pick(cs[0], 'usa');
  pick(cs[1], 'usa');
  pick(cs[2], 'germany');
  pick(cs[3], 'china');
  return { cs, config: readyAll(cs) };
}

test('M5.2: SUBSCRIBE_FEED negotiates the schema: absent/junk = 1, newer = ours', 1, (relay) => {
  const subs = [undefined, 'two', 0, 1.5, 1, 2, 99].map((schema) => {
    const c = new TestClient(relay);
    c.send(schema === undefined ? { type: 'SUBSCRIBE_FEED' } : { type: 'SUBSCRIBE_FEED', schema });
    return c;
  });
  eq(
    subs.map((c) => c.ofType('FEED_SNAPSHOT')[0].schema ?? 1),
    [1, 1, 1, 1, 1, FEED_SCHEMA_VERSION, FEED_SCHEMA_VERSION],
    'schema per subscriber',
  );
  assert(!('schema' in subs[0].ofType('FEED_SNAPSHOT')[0]), 'a schema 1 message carries no stamp');
});

test('M5.2: a live match shows on the feed: nations with commanders, match_started lists nations, commandersInBattle counts seats', 2, (relay) => {
  const v2 = new TestClient(relay);
  v2.send({ type: 'SUBSCRIBE_FEED', schema: FEED_SCHEMA_VERSION });
  const v1 = new TestClient(relay);
  v1.send({ type: 'SUBSCRIBE_FEED' });
  const { config } = schemaRoom(relay);
  eq(config.players.map((p) => p.countryId), ['usa', 'germany', 'china'], 'three nations');
  const started = v2.ofType('FEED_EVENT').find((m) => m.event.kind === 'match_started');
  assert(started, 'match_started on the v2 feed');
  eq(started.schema, FEED_SCHEMA_VERSION, 'stamped');
  eq(
    started.event.players,
    [
      { name: 'P0 & P1', countryId: 'usa', commanders: ['P0', 'P1'] },
      { name: 'P2', countryId: 'germany', commanders: ['P2'] },
      { name: 'P3', countryId: 'china', commanders: ['P3'] },
    ],
    'one entry per nation, its call signs in join order',
  );
  eq(started.stats.commandersInBattle, 4, 'seats, not nations');
  const late = new TestClient(relay);
  late.send({ type: 'SUBSCRIBE_FEED', schema: FEED_SCHEMA_VERSION });
  const snap = late.ofType('FEED_SNAPSHOT')[0];
  eq(snap.battles.length, 1, 'the running match is listed');
  const b = snap.battles[0];
  eq([b.phase, b.players.map((p) => [p.countryId, p.commanders]), b.winner, b.winners], ['in_game', [['usa', ['P0', 'P1']], ['germany', ['P2']], ['china', ['P3']]], null, []], 'a live battle');
  const v1Started = v1.ofType('FEED_EVENT').find((m) => m.event.kind === 'match_started');
  assert(v1Started, 'match_started on the v1 feed');
  eq(v1Started.event.players, [{ name: 'P0 & P1', countryId: 'usa' }, { name: 'P2', countryId: 'germany' }, { name: 'P3', countryId: 'china' }], 'v1: the original shape');
  for (const c of [v1, v2, late]) for (const m of feedMsgs(c)) eq(feedMessageProblem(m), null, `${m.type} valid`);
});

test('M5.2: an alliance victory: winners (winner first), winner = winners[0]; v1 subscribers get winner only', 2, (relay) => {
  const v2 = new TestClient(relay);
  v2.send({ type: 'SUBSCRIBE_FEED', schema: FEED_SCHEMA_VERSION });
  const v1 = new TestClient(relay);
  v1.send({ type: 'SUBSCRIBE_FEED' });
  const { cs } = schemaRoom(relay);
  for (const c of [...cs, v1, v2]) c.drain();
  for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-china', winnerIds: ['n-china', 'n-usa'] }] });
  const won = v2.ofType('FEED_EVENT').find((m) => m.event.kind === 'match_won');
  assert(won, 'match_won published');
  eq(won.event.winners?.map((w) => w.countryId), ['china', 'usa'], 'winnerId first, then slot order');
  eq(won.event.actor, won.event.winners?.[0], 'actor = winners[0]');
  const late = new TestClient(relay);
  late.send({ type: 'SUBSCRIBE_FEED', schema: FEED_SCHEMA_VERSION });
  const b = late.ofType('FEED_SNAPSHOT')[0].battles[0];
  eq([b.phase, b.winners?.map((w) => w.countryId), b.winner?.countryId], ['finished', ['china', 'usa'], 'china'], 'finished battle');
  eq(b.winners?.[1].commanders, ['P0', 'P1'], 'winner commanders');
  const v1Won = v1.ofType('FEED_EVENT').find((m) => m.event.kind === 'match_won');
  assert(v1Won, 'v1 sees the win');
  eq([v1Won.event.actor, 'winners' in v1Won.event], [{ name: 'P3', countryId: 'china' }, false], 'v1: winner only, no commanders');
  for (const c of [v1, v2, late]) for (const m of feedMsgs(c)) eq(feedMessageProblem(m), null, `${m.type} valid`);
});

// --- Polish loop 26 ---

test('polish 26: a seat that dropped on the results screen still regroups after the last squadmate regrouped', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  const seat = b.id;
  b.close(); // dropped after the finish: not held
  const back = new TestClient(relay); // the plain reconnect, roomless
  back.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[1], watch: true });
  eq([back.errors(), back.ofType('REGROUP_OFFER').length], [[], 0], 'a watch is not answered before anyone regrouped');
  a.send({ type: 'REGROUP' }); // the last connected seat leaves: the finished room is destroyed
  const code = a.lastLobby().matchId;
  eq(back.ofType('REGROUP_OFFER').map((o) => [o.code, o.name]), [[code, 'S0']], 'the watching seat gets the squad offer');
  back.drain();
  back.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[1] });
  eq([back.errors(), back.ofType('REGROUP_OFFER').map((o) => o.code)], [[], [code]], 'its token REGROUP is offered the squad room');
  const stranger = new TestClient(relay);
  stranger.send({ type: 'REGROUP', matchId: config.matchId, seat, token: tokens[0] });
  eq(stranger.errors(), ['NOT_IN_ROOM'], 'a wrong token is refused');
  const later = new TestClient(relay);
  later.send(rejoinMsg(config, seat, tokens[1], 0, 0));
  eq(
    [later.ofType('ERROR').map((e) => e.matchEnded ?? false), later.ofType('REGROUP_OFFER').map((o) => o.code)],
    [[true], [code]],
    'a REJOIN after the room is gone hears the battle ended and gets the offer',
  );
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 26: a solo seat against AI whose socket dropped after the finish can still regroup', 1, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const token = a.ofType('WELCOME')[0].reconnectToken;
  create(a, 'A', { aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  pick(a, 'usa');
  a.send({ type: 'SET_READY', ready: true });
  const config = a.ofType('START_MATCH')[0].config;
  a.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: config.players[0].id }] });
  const seat = a.id;
  a.close();
  eq(relay.roomCount, 0, 'the room is gone with its only socket');
  const back = new TestClient(relay);
  back.send({ type: 'REGROUP', matchId: config.matchId, seat, token });
  eq(back.errors(), [], 'regroup from the stub');
  const lobby = back.lastLobby();
  eq([lobby.phase, lobby.settings.aiNations?.map((n) => n.countryId)], ['waiting', ['china']], 'a fresh room with the saved settings');
  clock.t += 11 * 60_000;
  relay.sweep();
  const late = new TestClient(relay);
  late.send({ type: 'REGROUP', matchId: config.matchId, seat, token });
  eq(late.errors(), ['NOT_IN_ROOM'], 'the stub expires');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 26: two sockets from one address cannot flood the feed or the razed stat', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay, '9.9.9.9');
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['5.5.5.5', '5.5.5.5']);
  pick(cs[0], 'usa');
  pick(cs[1], 'russia');
  readyAll(cs);
  watcher.drain();
  let id = 1;
  for (let s = 0; s < 60; s++) {
    const events = Array.from({ length: 5 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-russia', structureType: 'power_plant', byId: 'n-usa' }));
    for (const c of cs) c.send({ type: 'REPORT_EVENT', events });
    clock.t += 1000;
  }
  const got = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'structure_destroyed');
  const cap = LIFECYCLE_FEED_PER_ADDRESS.capacity + Math.ceil(60_000 / LIFECYCLE_FEED_PER_ADDRESS.refillMs);
  assert(got.length <= cap, `at most ${cap} of 300 fabricated kills published, got ${got.length}`);
  eq(Math.max(0, ...watcher.ofType('FEED_EVENT').map((m) => m.stats.structuresRazedToday)), 0, 'no razed structures counted');
  // Control: the same flood from two addresses is a real two-player vote and counts.
  const two = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['6.6.6.1', '6.6.6.2']);
  pick(two[0], 'usa');
  pick(two[1], 'russia');
  readyAll(two);
  for (const c of two) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'structure_destroyed', entityId: 1, ownerId: 'n-russia', structureType: 'power_plant', byId: 'n-usa' }] });
  assert((watcher.ofType('FEED_EVENT').at(-1)?.stats.structuresRazedToday ?? 0) >= 1, 'two addresses still count');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 48: 40 rooms on two addresses cannot flood the feed or the razed stat', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay, '9.9.9.9');
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const rooms: TestClient[][] = [];
  for (let r = 0; r < 40; r++) {
    const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.1.1.1', '2.2.2.2']);
    pick(cs[0], 'usa');
    pick(cs[1], 'russia');
    readyAll(cs);
    rooms.push(cs);
  }
  watcher.drain();
  let id = 1;
  for (let s = 0; s < 10; s++) {
    for (const cs of rooms) {
      const events = Array.from({ length: 10 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-russia', structureType: 'power_plant', byId: 'n-usa' }));
      for (const c of cs) c.send({ type: 'REPORT_EVENT', events });
    }
    clock.t += 1000;
  }
  const got = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'structure_destroyed');
  const perAddress = FEED_MOMENTS_PER_ADDRESS.capacity + Math.ceil(10_000 / FEED_MOMENTS_PER_ADDRESS.refillMs);
  const global = FEED_MOMENTS_GLOBAL.capacity + Math.ceil(10_000 / FEED_MOMENTS_GLOBAL.refillMs);
  assert(got.length > 0, 'two-address rooms still publish');
  assert(got.length <= Math.min(perAddress, global), `at most ${Math.min(perAddress, global)} of 4000 fabricated kills published, got ${got.length}`);
  const razed = Math.max(0, ...watcher.ofType('FEED_EVENT').map((m) => m.stats.structuresRazedToday));
  assert(razed <= got.length, `the razed stat stays bounded (${razed})`);
}, { now: () => clock.t, ...NO_PACING, maxRunningPerAddress: 40 });

test('polish 48: one match adds at most MAX_RAZED_PER_MATCH to the razed stat', 2, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay, '9.9.9.9');
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['3.3.3.1', '3.3.3.2']);
  pick(cs[0], 'usa');
  pick(cs[1], 'russia');
  readyAll(cs);
  let id = 1;
  for (let s = 0; s < 80; s++) {
    const events = Array.from({ length: 5 }, () => ({ kind: 'structure_destroyed', entityId: id++, ownerId: 'n-russia', structureType: 'power_plant', byId: 'n-usa' }));
    for (const c of cs) c.send({ type: 'REPORT_EVENT', events });
    clock.t += 1000;
  }
  const published = watcher.ofType('FEED_EVENT').filter((m) => m.event.kind === 'structure_destroyed').length;
  const razed = Math.max(0, ...watcher.ofType('FEED_EVENT').map((m) => m.stats.structuresRazedToday));
  assert(published > MAX_RAZED_PER_MATCH, `setup: more than ${MAX_RAZED_PER_MATCH} kills published (${published})`);
  eq(razed, MAX_RAZED_PER_MATCH, 'the razed stat counts one match up to its cap');
}, { now: () => clock.t, ...NO_PACING, momentFeedLimit: { perAddress: { capacity: 1000, refillMs: 1 }, global: { capacity: 1000, refillMs: 1 } } });

test('polish 26: a defeated seat watching the match reconnects as a watcher after a blip', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 1);
  for (const x of cs) x.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-china' }] });
  const lastSeen = c.ticks().at(-1)!.tick;
  const seat = c.id;
  c.close();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[2], lastSeen, lastSeen + 1));
  eq([back.errors(), back.id, back.ofType('REJOINED').length], [[], seat, 1], 'REJOINED as a watcher');
  a.send({ type: 'SUBMIT_COMMANDS', tick: d + 2, commands: [] });
  b.send({ type: 'SUBMIT_COMMANDS', tick: d + 2, commands: [] });
  eq(a.ticks().at(-1)?.tick, d + 2, 'the survivors are not waited on the watcher');
  assert(back.ticks().some((m) => m.tick === d + 2), 'the watcher sees the live ticks');
  const thief = new TestClient(relay);
  thief.send(rejoinMsg(config, seat, tokens[0], lastSeen, lastSeen));
  eq(thief.errors(), ['REJOIN_FAILED'], 'a wrong token is refused');
}, { ...PROD_ABUSE, ...NO_PACING });

// --- Polish loop 27 ---

test('polish 27: PONG echoes only a finite numeric clientTime', 2, (relay) => {
  const c = new TestClient(relay);
  c.drain();
  c.send({ type: 'PING', clientTime: 'x'.repeat(60_000) });
  c.send({ type: 'PING', clientTime: { nested: [1, 2, 3] } });
  c.send({ type: 'PING', clientTime: 42.5 });
  eq(c.ofType('PONG').map((m) => m.clientTime), [0, 0, 42.5], 'non-numbers echo as 0');
});

test('polish 27: nothing is queued past SEND_BUFFER_CAP; the next frame terminates the socket', 2, (relay) => {
  class StuckSocket extends FakeSocket {
    bufferedAmount = 0;
    override send(data: string): void {
      this.bufferedAmount += data.length;
      super.send(data);
    }
  }
  const ws = new StuckSocket();
  const conn = relay.connect(ws);
  ws.conn = conn;
  conn.message(JSON.stringify({ type: 'PING', clientTime: 1 }));
  eq(ws.inbox.filter((m) => m.type === 'PONG').length, 1, 'a reading peer gets its PONG');
  ws.bufferedAmount = SEND_BUFFER_CAP + 1;
  const before = ws.inbox.length;
  conn.message(JSON.stringify({ type: 'PING', clientTime: 2 }));
  eq([ws.inbox.length - before, ws.readyState], [0, SOCKET_CLOSED], 'no PONG queued; the socket is terminated');
});

test('polish 27: a seat looping full-history REJOINs with a far-ahead submission runs out of replays', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [host, griefer] = cs;
  const seat = griefer.id;
  advance(cs, config.inputDelayTicks, REPLAY_FREE_TICKS + 200);
  griefer.close();
  let token = tokens[1];
  let served = 0;
  let refused = false;
  for (let k = 0; k < MAX_FULL_REPLAYS_PER_SEAT + 3 && !refused; k++) {
    const back = new TestClient(relay);
    const next = relay.tickLogStats(config.matchId)!.nextTick;
    back.send(rejoinMsg(config, seat, token, -1, next + 59));
    const ok = back.ofType('REJOINED')[0];
    if (!ok) {
      eq([served, back.errors()], [MAX_FULL_REPLAYS_PER_SEAT, ['REJOIN_FAILED']], 'past the budget the REJOIN is refused');
      refused = true;
      break;
    }
    served++;
    token = ok.reconnectToken;
    // One far-ahead tick clears replayIdle; the relay is not waiting on it.
    back.send({ type: 'SUBMIT_COMMANDS', tick: next + 60, commands: [] });
    for (let t = next; t <= next + 60; t++) host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] }); // the match plays on
    back.close();
    clock.t += REPLAY_COOLDOWN_MS + 1;
    host.conn.pong();
  }
  assert(refused, `the loop was never refused (${served} full replays served)`);
  eq(served, MAX_FULL_REPLAYS_PER_SEAT, 'exactly the budget of full replays was served');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 38: a seat parked again and again (playing in between) is welcomed back every time', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 4);
  let lastSeen = d + 4;
  let token = tokens[1];
  let back = b;
  for (let round = 1; round <= MAX_FULL_REPLAYS_PER_SEAT + 2; round++) {
    back.close();
    // The others play ~25 s (500 ticks) while the seat is away: the grace runs out and it is parked.
    advance([a, c], lastSeen + 1, lastSeen + 1);
    clock.t += DISCONNECT_GRACE_MS;
    a.conn.pong();
    c.conn.pong();
    relay.sweep();
    advance([a, c], lastSeen + 2, lastSeen + 500);
    eq(relay.tickLogStats(config.matchId)!.nextTick, lastSeen + 501, `round ${round}: the match played on`);
    clock.t += 20_000;
    a.conn.pong();
    c.conn.pong();
    back = new TestClient(relay);
    back.send(rejoinMsg(config, seat, token, lastSeen, lastSeen));
    const ok = back.ofType('REJOINED')[0];
    assert(ok, `round ${round}: REJOINED (errors ${JSON.stringify(back.errors())})`);
    token = ok.reconnectToken;
    // Back in the fight: it catches up and plays on with the others.
    advance([a, back, c], ok.nextTick, ok.nextTick + 2);
    lastSeen = ok.nextTick + 2;
    clock.t += 11_000;
  }
}, { ...PROD_ABUSE, ...NO_PACING });

// --- Playtest 6 ---

test('playtest 6: a stall-dropped seat that comes back after the grace is parked, not gone: it reclaims its seat', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 4);
  const lastSeen = b.ticks().at(-1)!.tick;
  // b's tab freezes (a sleeping laptop): it never submits again, its browser still answers pings.
  for (const x of [a, c]) x.send({ type: 'SUBMIT_COMMANDS', tick: d + 5, commands: [] });
  clock.t += STALL_MS;
  relay.sweep();
  assert(b.ws.readyState !== SOCKET_OPEN, 'the frozen seat is stall-dropped');
  eq(a.ticks().at(-1)!.tick, d + 4, 'waited on during the grace');
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  const flushed = a.ticks().at(-1)!;
  eq(flushed.tick, d + 5, 'after the grace the match goes on without it');
  eq(flushed.commands.map((x) => x.type), [], 'no SEAT_LEFT yet: the seat is parked');
  eq(a.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'shown out of contact');
  assert(a.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.text.includes('can still rejoin')), 'the squad is told it can come back');
  // Playtest 11: the lobby state carries the rejoin window, so the HUD can count it down.
  const parkedNow = a.ofType('LOBBY_STATE').at(-1)!.parked ?? [];
  eq(parkedNow.map((x) => x.id), [seat], 'LOBBY_STATE names the parked seat');
  assert(parkedNow[0].rejoinMsLeft > 0, `with its rejoin window (${parkedNow[0].rejoinMsLeft} ms)`);
  for (const x of [a, c]) x.send({ type: 'SUBMIT_COMMANDS', tick: d + 6, commands: [] });
  eq(a.ticks().at(-1)!.tick, d + 6, 'not waited on while parked');
  // 50 s after the freeze began (5 s past stall + grace) b wakes up and rejoins.
  clock.t += 5000;
  relay.sweep();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], lastSeen, d + 4));
  eq(back.errors(), [], 'the parked seat is reclaimed');
  eq(back.ofType('REJOINED').length, 1, 'REJOINED');
  eq(a.lastLobby().players.find((p) => p.id === seat)!.connected, true, 'shown connected again');
  eq(a.ofType('LOBBY_STATE').at(-1)!.parked, undefined, 'and no longer parked');
  for (const x of [a, c]) x.send({ type: 'SUBMIT_COMMANDS', tick: d + 7, commands: [] });
  eq(a.ticks().at(-1)!.tick, d + 6, 'lockstep waits on it again');
  back.send({ type: 'SUBMIT_COMMANDS', tick: d + 7, commands: [] });
  eq(a.ticks().at(-1)!.tick, d + 7, 'and resumes once it submits');
  assert(!a.ticks().some((m) => m.commands.some((x) => x.type === 'SEAT_LEFT')), 'it never left');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 7: STOP_WAITING still works right after the stall timeout drops the frozen seat (its grace)', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  for (const x of [a, c]) x.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] }); // b is frozen
  clock.t += STALL_MS;
  relay.sweep();
  assert(b.ws.readyState !== SOCKET_OPEN, 'the stall timeout dropped the frozen seat (now in its grace)');
  // The stall timer restarted, but the room has been held on this tick for STALL_MS: the offer stays.
  clock.t += 1000;
  a.send({ type: 'STOP_WAITING', tick: d });
  eq(a.errors(), [], 'no error');
  eq(a.ticks().at(-1)?.tick, d, 'the battle goes on at once (no wait for the rest of the grace)');
  assert(a.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && /chose to continue without/.test(m.text)), 'everyone is told');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq(back.errors(), [], 'the released seat can still be reclaimed');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 6: STOP_WAITING after STOP_WAITING_AFTER_MS releases a frozen seat at once (parked: it can still rejoin)', 3, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany', 'china']);
  const [a, b, c] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  advance(cs, d, d + 4);
  const lastSeen = b.ticks().at(-1)!.tick;
  for (const x of [a, c]) x.send({ type: 'SUBMIT_COMMANDS', tick: d + 5, commands: [] });
  clock.t += STOP_WAITING_AFTER_MS - 1;
  a.send({ type: 'STOP_WAITING', tick: d + 5 });
  eq(b.ws.readyState, SOCKET_OPEN, 'too early: ignored');
  clock.t += 1;
  a.send({ type: 'STOP_WAITING', tick: d + 4 });
  eq(b.ws.readyState, SOCKET_OPEN, 'a stale tick: ignored');
  a.send({ type: 'STOP_WAITING', tick: d + 5 });
  eq(a.errors(), [], 'no error');
  assert(b.ws.readyState !== SOCKET_OPEN, 'the frozen seat is dropped');
  eq(a.ticks().at(-1)!.tick, d + 5, 'the battle goes on at once (no 15 s grace)');
  eq(a.ticks().at(-1)!.commands.map((x) => x.type), [], 'no SEAT_LEFT: the seat is parked');
  assert(a.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && /chose to continue without/.test(m.text)), 'everyone is told who chose it');
  // Playtest 12: the released seat reads the line as 'without you' when it is back.
  assert(a.ofType('CHAT_MESSAGE').some((m) => m.fromId === null && m.youIds?.includes(seat) && /continue without you$/.test(m.youText ?? '')), 'the released seat gets a second-person line');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokens[1], lastSeen, d + 4));
  eq(back.errors(), [], 'the released seat can still be reclaimed');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 6: a parked seat leaves (SEAT_LEFT) once PARKED_HOLD_MS runs out; a lone human is never parked', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const seat = b.id;
  const d = config.inputDelayTicks;
  b.close();
  a.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] });
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  eq(a.ticks().map((m) => [m.tick, m.commands.length]), [[d, 0]], 'parked after the grace');
  // a keeps playing through the hold (one tick per 5 s keeps it clear of the stall timeout).
  let next = d + 1;
  for (let ms = 0; ms < PARKED_HOLD_MS; ms += 5000) {
    a.send({ type: 'SUBMIT_COMMANDS', tick: next++, commands: [] });
    clock.t += 5000;
    relay.sweep();
  }
  eq(a.ticks().some((m) => m.commands.length > 0), false, 'held through PARKED_HOLD_MS');
  a.send({ type: 'SUBMIT_COMMANDS', tick: next, commands: [] });
  eq(a.ticks().at(-1)!.commands.map((x) => [x.type, (x as { seat?: string }).seat]), [['SEAT_LEFT', seat]], 'SEAT_LEFT after the hold');
  const late = new TestClient(relay);
  late.send(rejoinMsg(config, seat, tokens[1], d - 1, -1));
  eq(late.errors(), ['REJOIN_FAILED'], 'too late now');
  // Playtest 10: the proven seat is told it was dropped and the battle goes on (not 'server restarted?').
  eq(late.ofType('ERROR').map((e) => [e.code, e.dropped ?? false, e.matchEnded ?? false]), [['REJOIN_FAILED', true, false]], 'told it was dropped (the battle is live)');
  const stranger = new TestClient(relay);
  stranger.send(rejoinMsg(config, seat, 'not-the-token', d - 1, -1));
  eq(stranger.ofType('ERROR').map((e) => [e.code, e.dropped ?? false, e.gone ?? false]), [['REJOIN_FAILED', false, false]], 'a wrong token learns nothing (no dropped or gone flag)');
  // Polish loop 67: the last human (vs AI nations only) is held, lockstep frozen, for the grace plus the
  // parked hold (the client redials that long). Its room ended with the plain grace, and the REJOIN
  // inside the client's budget was told the server had restarted.
  const lastSeat = a.id;
  a.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  assert(relay.tickLogStats(config.matchId) !== null, 'the lone human is still held after the plain grace');
  eq(relay.tickLogStats(config.matchId)!.nextTick, next + 1, 'no tick runs while the lone human is away');
  clock.t += PARKED_HOLD_MS - 5000;
  relay.sweep();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, lastSeat, tokens[0], next, next));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'REJOINED inside grace + hold');
  const backToken = back.ofType('REJOINED')[0].reconnectToken;
  // Away past grace + hold too: now the room goes.
  back.close();
  clock.t += DISCONNECT_GRACE_MS + PARKED_HOLD_MS;
  relay.sweep();
  eq(relay.tickLogStats(config.matchId), null, 'the room is gone after grace + hold');
  // A late REJOIN with the seat's token is told it was away too long (dropped), not 'server restarted'.
  const lateLast = new TestClient(relay);
  lateLast.send(rejoinMsg(config, lastSeat, backToken, next, next));
  eq(
    lateLast.ofType('ERROR').map((e) => [e.code, e.dropped ?? false, e.gone ?? false, /away too long/.test(e.message)]),
    [['REJOIN_FAILED', true, false, true]],
    'a seat of an abandoned match is told it was away too long',
  );
  const lateStranger = new TestClient(relay);
  lateStranger.send(rejoinMsg(config, lastSeat, 'not-the-token', next, next));
  eq(lateStranger.ofType('ERROR').map((e) => [e.code, e.dropped ?? false]), [['REJOIN_FAILED', false]], 'a wrong token learns nothing about the abandoned match');
  // Polish loop 56: a REJOIN to a match the relay does not have (a restart or redeploy) says so, not
  // 'away too long'.
  const restarted = new TestClient(relay);
  const unknownCode = config.matchId === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  restarted.send({ ...rejoinMsg(config, seat, tokens[1], d - 1, -1), matchId: unknownCode });
  eq(
    restarted.ofType('ERROR').map((e) => [e.code, e.gone ?? false, /no longer running/.test(e.message), /away too long/.test(e.message)]),
    [['REJOIN_FAILED', true, true, false]],
    'a REJOIN to a match the relay no longer has says the battle is gone',
  );
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish loop 67: the last active human beside a defeated watcher is held (lockstep frozen), not parked behind the spectator', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay, '1.1.1.1');
  const b = new TestClient(relay, '2.2.2.2');
  const tokenB = b.ofType('WELCOME')[0].reconnectToken;
  create(a, 'A', { maxPlayers: 4, aiNations: [{ countryId: 'china', difficulty: 'easy' }] });
  join(b, a.lastLobby().matchId, 'B');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  for (const c of [a, b]) c.send({ type: 'SET_READY', ready: true });
  const config = a.ofType('START_MATCH')[0].config;
  const d = config.inputDelayTicks;
  advance([a, b], d, d + 9);
  // a's nation is defeated: a only watches. b, the only active human, then drops past its grace.
  for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  const seatB = b.id;
  b.close();
  clock.t += DISCONNECT_GRACE_MS + 1000;
  relay.sweep();
  eq(a.ofType('LOBBY_STATE').flatMap((m) => (m.parked ?? []).map((p) => p.id)), [], 'the last active human is not parked behind a watcher (the AI would play on)');
  assert(relay.tickLogStats(config.matchId) !== null, 'the room is held');
  clock.t += PARKED_HOLD_MS - 10_000;
  relay.sweep();
  const back = new TestClient(relay, '2.2.2.2');
  back.send(rejoinMsg(config, seatB, tokenB, -1, d + 9));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'REJOINED inside grace + hold');
}, { ...PROD_ABUSE, ...NO_PACING });

test('playtest 6: a quick-play joiner does not get the join/leave history of earlier strangers', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  quickPlay(a, 'ARROW-32');
  const code = a.lastLobby().matchId;
  const b = new TestClient(relay);
  quickPlay(b, 'ATLAS-99');
  eq(b.lastLobby().matchId, code, 'setup: same room');
  b.send({ type: 'LEAVE_ROOM' });
  a.send({ type: 'CHAT', text: 'anyone?' });
  const c = new TestClient(relay);
  quickPlay(c, 'VALOR-50');
  const texts = c.ofType('CHAT_MESSAGE').map((m) => m.text);
  eq(texts, ['anyone?', 'VALOR-50 joined'], 'only real chat, then its own arrival');
}, PROD_ABUSE);

// --- Polish loop 30: solo lifecycle lines, away-seat KICK ban, orphaned host ---

test('polish 30: solo rooms with an instant match_over cannot flood the feed with forged wins', 1, (relay) => {
  clock.t = 1_000_000;
  const watcher = new TestClient(relay);
  watcher.send({ type: 'SUBSCRIBE_FEED' });
  for (let i = 0; i < 30; i++) {
    const c = new TestClient(relay, '1.2.3.4');
    create(c, `FAKE NEWS ${i}`, { mapId: 'random', aiNations: [{ countryId: 'germany', difficulty: 'easy' }] });
    pick(c, 'usa');
    c.send({ type: 'SET_READY', ready: true });
    const config = c.ofType('START_MATCH')[0].config;
    const me = config.players.find((n) => n.control !== 'ai')!.id;
    const ai = config.players.find((n) => n.control === 'ai')!.id;
    c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: ai }, { kind: 'match_over', winnerId: me, winnerIds: [me] }] });
    c.close();
    clock.t += 1000;
    relay.sweep();
  }
  const kinds = watcher.ofType('FEED_EVENT').map((m) => m.event.kind);
  const cap = LIFECYCLE_FEED_PER_ADDRESS.capacity + Math.ceil(30_000 / LIFECYCLE_FEED_PER_ADDRESS.refillMs);
  assert(kinds.length <= cap, `at most ${cap} feed events from one address in 30 s, got ${kinds.length} (${kinds.filter((k) => k === 'match_won').length} match_won)`);
}, { ...PROD_ABUSE, tallyMinMatchTicks: 0 });

test('polish 30: KICK of a room seat in its reconnect grace bans its address too', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay, '10.0.0.1');
  create(host);
  const code = host.lastLobby().matchId;
  const guest = new TestClient(relay, '10.0.0.2');
  join(guest, code);
  const seat = guest.id;
  guest.close(); // held in its grace
  host.send({ type: 'KICK', seat });
  eq(host.errors(), [], 'the away seat is kicked');
  eq(host.lastLobby().players.map((p) => p.name), ['Host'], 'and removed');
  const again = new TestClient(relay, '10.0.0.2');
  join(again, code, 'Reloaded');
  eq(again.errors(), ['KICKED'], 'a reload from the same address is refused');
  // The household exception: an away seat sharing the host's address bans nobody.
  const mate = new TestClient(relay, '10.0.0.1');
  join(mate, code, 'Mate');
  mate.close();
  host.send({ type: 'KICK', seat: mate.id });
  const other = new TestClient(relay, '10.0.0.1');
  join(other, code, 'Sibling');
  eq(other.errors(), [], 'the shared address is not banned');
}, PROD_ABUSE);

test('polish 30: the host leaving while every other seat is in its grace hands the host to a returning seat', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay);
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const guest = new TestClient(relay);
  const token = guest.ofType('WELCOME')[0].reconnectToken!;
  join(guest, code, 'Guest');
  const seat = guest.id;
  guest.close();
  host.send({ type: 'LEAVE_ROOM' });
  const back = new TestClient(relay);
  back.send(lobbyRejoin(code, seat, token));
  eq([back.errors(), back.id], [[], seat], 'the seat is back');
  const lobby = back.lastLobby();
  eq([lobby.hostId, lobby.players.map((p) => p.isHost)], [seat, [true]], 'the returning seat is host');
  back.send({ type: 'UPDATE_SETTINGS', settings: { mapId: 'random' } });
  eq(back.errors(), [], 'and may change the settings');
}, PROD_ABUSE);

test('polish 31: room-code guessing is bounded per address, not per socket', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay, '198.51.100.7');
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const wrong = code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  // Fresh sockets from one address: every miss spends from the same bucket.
  const misses: string[] = [];
  for (let i = 0; i < LOOKUP_MISS_PER_ADDRESS.capacity; i++) {
    const probe = new TestClient(relay, '203.0.113.9');
    if (i % 3 === 0) probe.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, code: wrong });
    else join(probe, wrong, 'Probe');
    misses.push(...probe.errors(), ...probe.ofType('CODE_STATUS').map((m) => m.status));
    probe.close();
  }
  eq(misses.every((e) => e === 'ROOM_NOT_FOUND'), true, 'the first misses answer ROOM_NOT_FOUND');
  // Spent: even the real code is refused, so the answer tells nothing.
  const late = new TestClient(relay, '203.0.113.9');
  join(late, code, 'Late');
  late.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, code });
  late.send({ type: 'REJOIN', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: wrong, seat: 'x', token: 'y', lastTick: -1, submittedThrough: -1 });
  eq(late.errors(), ['RATE_LIMITED', 'RATE_LIMITED', 'RATE_LIMITED'], 'an address out of misses is rate limited');
  // Another address is unaffected and joins.
  const friend = new TestClient(relay, '192.0.2.44');
  join(friend, code, 'Friend');
  eq(friend.errors(), [], 'another address still joins');
  // The bucket refills: a real player who mistyped can try again a little later.
  clock.t += LOOKUP_MISS_PER_ADDRESS.refillMs;
  join(late, code, 'Late');
  eq(late.errors(), ['RATE_LIMITED', 'RATE_LIMITED', 'RATE_LIMITED'], 'a hit spends nothing once refilled');
  eq(late.lastLobby().players.length, 3, 'seated after the refill');
}, PROD_ABUSE);

// --- Polish loop 36: room-code guessing from one IPv6 /48, and relay-wide ---

test('polish 36: room-code guessing is bounded per IPv6 /48, not only per /64', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay, '198.51.100.7');
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const wrong = code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  // Every probe from a fresh /64 inside one /48: the /64 buckets alone would allow 20 each.
  let notFound = 0;
  let limited = 0;
  for (let i = 0; i < 200; i++) {
    const probe = new TestClient(relay, `2001:db8:77:${i.toString(16)}::1`);
    join(probe, wrong, 'Probe');
    const errs = probe.errors();
    if (errs.includes('ROOM_NOT_FOUND')) notFound++;
    if (errs.includes('RATE_LIMITED')) limited++;
    probe.close();
  }
  eq(notFound, LOOKUP_MISS_PER_BLOCK.capacity, 'one /48 gets its own miss budget, not 65536 x 20');
  eq(limited, 200 - LOOKUP_MISS_PER_BLOCK.capacity, 'the rest are rate limited');
  const sameBlock = new TestClient(relay, '2001:db8:77:ffff::1');
  join(sameBlock, code, 'Late');
  eq(sameBlock.errors(), ['RATE_LIMITED'], 'even the real code is refused from that /48');
  const other = new TestClient(relay, '2001:db8:78:1::1');
  join(other, code, 'Friend');
  eq(other.errors(), [], 'another /48 still joins');
}, PROD_ABUSE);

test('polish 36: a relay-wide miss bucket refuses unproven lookups from any address once spent', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay, '198.51.100.7');
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const wrong = code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  for (let i = 0; i < 5; i++) {
    const probe = new TestClient(relay, `203.0.113.${i + 1}`);
    join(probe, wrong, 'Probe');
    eq(probe.errors(), ['ROOM_NOT_FOUND'], `miss ${i + 1} answered`);
    probe.close();
  }
  const fresh = new TestClient(relay, '192.0.2.200');
  join(fresh, code, 'Fresh');
  eq(fresh.errors(), ['RATE_LIMITED'], 'the relay-wide bucket is spent');
  clock.t += 1_000;
  join(fresh, code, 'Fresh');
  eq(fresh.lastLobby().players.length, 2, 'seated once it refills');
}, { ...PROD_ABUSE, lookupMissGlobalLimit: { capacity: 5, refillMs: 500 } });

// --- Polish loop 33: parked voters, STOP_WAITING from a watcher ---

test('polish 33: a parked seat still votes: one side alone cannot end the match for it', 2, (relay) => {
  clock.t = 1_000_000;
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.1.1.1', '2.2.2.2']);
  const tokens = cs.map((c) => c.ofType('WELCOME')[0].reconnectToken);
  pick(cs[0], 'usa');
  pick(cs[1], 'germany');
  const config = readyAll(cs);
  const [a, b] = cs;
  const seat = b.id;
  const before = feedTally(relay);
  b.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  eq(a.lastLobby().players.find((p) => p.id === seat)!.connected, false, 'setup: b is parked');
  a.send({ type: 'REPORT_EVENT', events: [
    { kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] },
    { kind: 'player_defeated', playerId: 'n-germany' },
  ] });
  relay.sweep();
  const back = new TestClient(relay, '2.2.2.2');
  back.send(rejoinMsg(config, seat, tokens[1], config.inputDelayTicks - 1, -1));
  eq(back.errors(), [], 'the parked seat can still rejoin (the battle did not end on one word)');
  eq(back.ofType('REJOINED').length, 1, 'REJOINED');
  eq(feedTally(relay), before, 'the forged win is not tallied');
}, { ...PROD_ABUSE, ...NO_PACING, tallyMinMatchTicks: 0 });

test('polish 37: a parked seat does not stop its own nation voting when a squadmate is connected', 2, (relay) => {
  clock.t = 1_000_000;
  const cs = room(relay, 3, { mapId: 'random', maxPlayers: 4 }, ['1.1.1.1', '2.2.2.2', '3.3.3.3']);
  pick(cs[0], 'usa');
  pick(cs[1], 'usa');
  pick(cs[2], 'germany');
  readyAll(cs);
  const [a1, a2, b] = cs;
  a2.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  eq(a1.lastLobby().players.find((p) => p.id === a2.id)!.connected, false, 'setup: a2 is parked');
  const ev = { type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-germany', winnerIds: ['n-germany'] }] } as const;
  a1.send(ev);
  b.send(ev);
  b.drain();
  b.send({ type: 'REGROUP' });
  eq(b.errors(), [], 'both nations agreed: the match is over and Regroup works');
  eq(b.lastLobby().phase, 'waiting', 'regrouped');
}, { ...PROD_ABUSE, ...NO_PACING, tallyMinMatchTicks: 0 });

test('polish 37: a parked loser that reload-rejoins and reports the past match_over lets the match end', 2, (relay) => {
  clock.t = 1_000_000;
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.1.1.1', '2.2.2.2']);
  const tokens = cs.map((c) => c.ofType('WELCOME')[0].reconnectToken);
  pick(cs[0], 'usa');
  pick(cs[1], 'germany');
  const config = readyAll(cs);
  const [a, b] = cs;
  const seat = b.id;
  b.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  const ev = { type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] } as const;
  a.send(ev);
  const back = new TestClient(relay, '2.2.2.2');
  back.send(rejoinMsg(config, seat, tokens[1], -1, -1));
  eq(back.ofType('REJOINED').length, 1, 'setup: the parked seat rejoined by reloading');
  a.drain();
  eq(decided(relay), false, 'undecided until the rejoined seat reports');
  // The reloaded page's catch-up reports the replayed match_over (controller finishCatchUp, polish 37).
  back.send(ev);
  eq(decided(relay), true, 'decided once the rejoined seat reported its catch-up');
}, { ...PROD_ABUSE, ...NO_PACING, tallyMinMatchTicks: 0 });

test('polish 33: a defeated watcher cannot STOP_WAITING the last active human out of the match', 2, (relay) => {
  clock.t = 1_000_000;
  const a = new TestClient(relay);
  const b = new TestClient(relay);
  const tokenB = b.ofType('WELCOME')[0].reconnectToken;
  create(a, 'A', { maxPlayers: 4, aiNations: [{ countryId: 'japan', difficulty: 'easy' }] });
  join(b, a.lastLobby().matchId, 'B');
  a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
  for (const c of [a, b]) c.send({ type: 'SET_READY', ready: true });
  const config = a.ofType('START_MATCH')[0].config;
  const seat = b.id;
  const d = config.inputDelayTicks;
  for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-germany' }] });
  b.close();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, tokenB, d - 1, d - 1));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'setup: b is back as a watcher');
  a.drain();
  // a goes quiet (a background tab, a slow frame) past STOP_WAITING_AFTER_MS.
  clock.t += STOP_WAITING_AFTER_MS + 1000;
  back.send({ type: 'STOP_WAITING', tick: d });
  eq(a.ws.readyState, SOCKET_OPEN, 'the active human is not released by a watcher');
  assert(!a.ofType('CHAT_MESSAGE').some((m) => /chose to continue without/.test(m.text)), 'no "chose to continue" line');
  a.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] });
  eq(a.errors(), [], 'a keeps playing');
}, PROD_ABUSE);

test('polish 33: an unpaced room whose only socket is a watcher does not busy-loop on flush', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const d = config.inputDelayTicks;
  for (const c of cs) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-germany' }] });
  b.close();
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, b.id, tokens[1], d - 1, d - 1));
  eq(back.ofType('REJOINED').length, 1, 'setup: b is back as a watcher');
  a.close();
  clock.t += DISCONNECT_GRACE_MS;
  relay.sweep();
  back.send({ type: 'SUBMIT_COMMANDS', tick: d, commands: [] });
  assert(back.ticks().length < 1000, 'no runaway flush');
}, { ...PROD_ABUSE, ...NO_PACING });

// --- Polish loop 34: the room-code miss gate never blocks a seat its token proves ---

/** Spend an address's whole room-code miss bucket from fresh sockets (a co-located guesser). */
function spendMisses(relay: Relay, address: string, code: string) {
  const wrong = code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ';
  for (let i = 0; i < LOOKUP_MISS_PER_ADDRESS.capacity + 2; i++) {
    const probe = new TestClient(relay, address);
    join(probe, wrong, 'Probe');
    probe.close();
  }
}

test('polish 34: an in-match REJOIN with a valid token is not RATE_LIMITED by its address spending room-code misses', 2, (relay) => {
  clock.t = 1_000_000;
  const cs = room(relay, 2, { mapId: 'random', maxPlayers: 2 }, ['1.1.1.1', '2.2.2.2']);
  const tokens = cs.map((c) => c.ofType('WELCOME')[0].reconnectToken);
  pick(cs[0], 'usa');
  pick(cs[1], 'germany');
  const config = readyAll(cs);
  const [, b] = cs;
  const seat = b.id;
  const startToken = b.ofType('START_MATCH')[0].reconnectToken ?? tokens[1];
  spendMisses(relay, '2.2.2.2', config.matchId);
  const blocked = new TestClient(relay, '2.2.2.2');
  join(blocked, config.matchId, 'Guess');
  eq(blocked.errors(), ['RATE_LIMITED'], 'setup: the address is out of misses');
  b.close();
  const forged = new TestClient(relay, '2.2.2.2');
  forged.send(rejoinMsg(config, seat, 'not-the-token', config.inputDelayTicks - 1, -1));
  eq(forged.errors(), ['RATE_LIMITED'], 'a REJOIN without a valid token is still gated');
  const back = new TestClient(relay, '2.2.2.2');
  back.send(rejoinMsg(config, seat, startToken, config.inputDelayTicks - 1, -1));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'the seat with its token is REJOINED');
}, { ...PROD_ABUSE, ...NO_PACING });

test('polish 34: a lobby REJOIN with a valid token gets WELCOME although its address spent its misses', 2, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay, '1.1.1.1');
  create(host, 'Host');
  const code = host.lastLobby().matchId;
  const guest = new TestClient(relay, '2.2.2.2');
  const token = guest.ofType('WELCOME')[0].reconnectToken!;
  join(guest, code, 'Guest');
  const seat = guest.id;
  spendMisses(relay, '2.2.2.2', code);
  guest.close();
  const back = new TestClient(relay, '2.2.2.2');
  back.send(lobbyRejoin(code, seat, token));
  eq([back.errors(), back.id], [[], seat], 'the seat is back');
  eq(back.ofType('WELCOME').some((m) => m.playerId === seat), true, 'WELCOME for the seat');
}, PROD_ABUSE);

// --- Polish loop 44: relay logic run from timers is guarded ---

test('polish 44: a throw inside the pace timer is logged, not uncaught; the relay keeps serving', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [a, b] = cs;
  const d = config.inputDelayTicks;
  for (let tick = d; tick < d + 8; tick++) {
    a.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
    b.send({ type: 'SUBMIT_COMMANDS', tick, commands: [] });
  }
  eq(relay.tickLogStats(config.matchId)!.nextTick, d + 3, 'setup: later ticks are held for the pace timer');
  // A bug in the flush path (here: a socket that throws on a TICK frame) runs from the pace timer.
  const send = a.ws.send.bind(a.ws);
  a.ws.send = (data: string) => {
    if (data.includes('"type":"TICK"')) throw new Error('boom');
    send(data);
  };
  const logged: string[] = [];
  const err = console.error;
  console.error = (...args: unknown[]) => void logged.push(String(args[0]));
  try {
    clock.t += 50;
    paceTimers.run();
  } catch (e) {
    throw new Error(`the pace timer threw out of its callback (${e instanceof Error ? e.message : String(e)}): it would crash the process`);
  } finally {
    console.error = err;
  }
  assert(logged.some((l) => l.includes('[relay] pace timer error')), `the throw is logged (${logged.join(' | ')})`);
  a.ws.send = send;
  // The sweep keeps running for every room, and the relay still answers new connections.
  relay.sweep();
  relay.heartbeat();
  const late = new TestClient(relay);
  create(late, 'Late');
  eq(late.errors(), [], 'a new room is created after the throw');
  assert(late.lastLobby().matchId.length > 0, 'the new room has a code');
}, { ...PROD_ABUSE, ...FAKE_TIMERS });

test('polish 54: a throw while handling a socket close is contained (it would crash the relay under ws)', 2, (relay) => {
  const { host, guest } = lobbyOfTwo(relay);
  // Seat A's transport fails while seat B's close broadcasts the lobby to it.
  host.ws.send = () => {
    throw new Error('transport send failed');
  };
  const logged: string[] = [];
  const err = console.error;
  console.error = (...args: unknown[]) => void logged.push(String(args[0]));
  try {
    guest.conn.close();
  } catch (e) {
    throw new Error(`conn.close() threw (${e instanceof Error ? e.message : String(e)}): under ws that ends the process`);
  } finally {
    console.error = err;
  }
  assert(logged.some((l) => l.includes('[relay] close error')), `the throw is logged (${logged.join(' | ')})`);
  // The relay keeps serving: a new room still opens.
  const late = new TestClient(relay);
  create(late, 'Late');
  eq(late.errors(), [], 'a new room is created after the throw');
});

test('polish 58: uncoercible fields do not throw, and a peer cannot flood the log with handler errors', 1, (relay) => {
  const evil = { toString: 1, valueOf: 1 };
  const logged: string[] = [];
  const err = console.error;
  console.error = (...args: unknown[]) => void logged.push(String(args[0]));
  try {
    // PING needs no room and no token: 1000 frames whose rttMs cannot be coerced.
    const c = new TestClient(relay);
    c.drain();
    for (let i = 0; i < 1000; i++) c.send({ type: 'PING', clientTime: 1, rttMs: evil });
    eq(logged.length, 0, `no handler error is logged for an object rttMs (${logged[0] ?? ''})`);
    eq(c.errors().length, 0, 'no error replies for an object rttMs');
    eq(c.ofType('PONG').length, 1000, 'every PING is still answered');
    // The other coerced fields: JOIN_ROOM / REJOIN matchId, CHECK_CODE code.
    c.drain();
    c.send({ type: 'JOIN_ROOM', matchId: evil, name: 'X', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH });
    c.send({ type: 'CHECK_CODE', code: evil });
    c.send({ type: 'REJOIN', matchId: evil, playerId: 'p', token: 't', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH });
    eq(logged.length, 0, `no handler error for object matchId / code (${logged[0] ?? ''})`);
    assert(!c.ofType('ERROR').some((e) => e.message === 'Server error handling message'), 'no server-error reply for object matchId / code');
    // A handler that still throws (here: the transport, on PONG) is logged once and the peer dropped.
    const d = new TestClient(relay);
    const send = d.ws.send.bind(d.ws);
    d.ws.send = (data: string) => {
      if (data.includes('"type":"PONG"')) throw new Error('boom');
      send(data);
    };
    for (let i = 0; i < 1000; i++) d.send({ type: 'PING', clientTime: 1 });
    eq(logged.filter((l) => l.includes('[relay] handler error')).length, 1, 'one log line per peer per minute');
    assert(d.ws.readyState === SOCKET_CLOSED, 'the peer is dropped after repeated handler errors');
    assert(d.errors().length < 25, `no reply flood (${d.errors().length} error replies)`);
  } finally {
    console.error = err;
  }
});

// Polish loop 62: one socket streaming large frames stalled every match on the relay thread.
test('polish 62: 300 frames of 15 KiB back to back terminate the sender; another room plays on', 2, (relay) => {
  clock.t = 1_000_000;
  const { host, guest, config } = startTwo(relay);
  const flooder = new TestClient(relay, '6.6.6.6');
  const big = JSON.stringify({ type: 'PING', clientTime: 1, pad: 'x'.repeat(15 * 1024) });
  let handled = 0;
  for (let i = 0; i < 300 && flooder.ws.readyState !== SOCKET_CLOSED; i++) {
    flooder.raw(big);
    handled++;
  }
  assert(flooder.ws.readyState === SOCKET_CLOSED, 'the flooding socket is terminated');
  assert(handled < 300 && handled <= INBOUND_FRAME_LIMIT.burst, `terminated within its budget (${handled} frames reached the relay)`);
  const pongs = flooder.ofType('PONG').length;
  assert(pongs < handled, `the frame over budget was not handled (${pongs} PONGs for ${handled} frames)`);
  // The other room: its TICKs flow and its PINGs are answered.
  const d = config.inputDelayTicks;
  for (let t = d; t < d + 20; t++) {
    clock.t += 50;
    host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    host.send({ type: 'PING', clientTime: t });
  }
  assert(host.ticks().some((m) => m.tick === d + 19) && guest.ticks().some((m) => m.tick === d + 19), 'the other match kept ticking');
  eq(host.ofType('PONG').length, 20, 'the other room gets its PONGs');
  assert(host.ws.readyState === SOCKET_OPEN && guest.ws.readyState === SOCKET_OPEN, 'the other room stays connected');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet, inboundLimit: undefined });

test('polish 62: ordinary play (20 Hz submits, acks, pings) and a catch-up burst stay inside the inbound budget', 2, (relay) => {
  clock.t = 1_000_000;
  const { host, guest, config } = startTwo(relay);
  const d = config.inputDelayTicks;
  // A hidden tab coming back: a burst of submissions and acks at once.
  for (let t = d; t < d + 60; t++) {
    host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [move(t)] });
    host.send({ type: 'TICK_ACK', tick: t, checksum: 0, parts: [] });
  }
  // Then ten minutes of steady play at 20 Hz.
  for (let t = d + 60; t < d + 60 + 20 * 600; t++) {
    clock.t += 50;
    host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    guest.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    if (t % 20 === 0) host.send({ type: 'PING', clientTime: t });
  }
  assert(host.ws.readyState === SOCKET_OPEN && guest.ws.readyState === SOCKET_OPEN, 'neither seat was terminated');
}, { ...PROD_ABUSE, ...NO_PACING, ...quiet, inboundLimit: undefined });

// Polish loop 62: a room lost to a relay restart is reopened under the code its guests already hold.
test('polish 62: CREATE_ROOM reopen brings a lost room back under its old code after a restart', 2, (relay) => {
  const host = new TestClient(relay, '1.2.3.4');
  create(host, 'Host', { maxSeatsPerNation: 2 });
  const code = host.lastLobby().matchId;
  relay.dispose(); // the relay restarts: every room is gone
  const fresh = createRelay({ minPlayers: 2, ...LEGACY_ABUSE, ...ALL_DEFINED });
  try {
    const host2 = new TestClient(fresh, '1.2.3.4');
    host2.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'Host', reopen: code });
    eq(host2.lastLobby().matchId, code, 'the reopened room has the old code');
    const guest = new TestClient(fresh, '5.6.7.8');
    join(guest, code);
    eq(guest.errors(), [], 'the guest joins with the old code');
    assert(guest.lastLobby().players.some((p) => p.id === guest.id), 'the guest is seated');
    // A code in use is never taken over: the second reopen gets a fresh code.
    const other = new TestClient(fresh, '9.9.9.9');
    other.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'Other', reopen: code });
    assert(other.lastLobby().matchId !== code, 'a live code is not reused');
    eq(host2.lastLobby().players.length, 2, 'the live room is untouched');
    // Malformed codes fall back to a random one.
    for (const bad of ['abc', 'IIIII', 42, 'TOOLONG1']) {
      const c = new TestClient(fresh, '9.9.9.8');
      c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'X', reopen: bad });
      assert(/^[A-HJ-NP-Z2-9]{5}$/.test(c.lastLobby().matchId) && c.lastLobby().matchId !== String(bad).toUpperCase(), `bad reopen ${String(bad)} gets a random code`);
    }
  } finally {
    fresh.dispose();
  }
});

// Polish loop 67: once the host reopened the lost room under its old code, a guest still redialling the
// match got 'away too long' (no gone flag), so it never found the reopened room.
test('polish 67: after a restart and a reopen under the old code, a guest REJOIN to the old match is told it is gone', 2, (relay) => {
  const { cs, tokens, config } = startNations(relay, ['usa', 'germany']);
  const code = config.matchId;
  const guestSeat = cs[1].id;
  relay.dispose(); // the relay restarts: every room is gone
  const fresh = createRelay({ minPlayers: 2, ...LEGACY_ABUSE, ...ALL_DEFINED });
  try {
    const host2 = new TestClient(fresh);
    host2.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'Host', reopen: code });
    eq(host2.lastLobby().matchId, code, 'reopened under the old code');
    const guest = new TestClient(fresh);
    guest.send(rejoinMsg(config, guestSeat, tokens[1], 10, 10));
    eq(
      guest.ofType('ERROR').map((e) => [e.code, e.gone ?? false, /away too long/.test(e.message)]),
      [['REJOIN_FAILED', true, false]],
      'the guest is told the battle is gone (void / reopen flow), not away too long',
    );
    eq(host2.lastLobby().players.length, 1, 'the reopened room is untouched');
  } finally {
    fresh.dispose();
  }
});

test('polish 62: reopen attempts spend lookup-miss tokens (no better an oracle than CHECK_CODE)', 2, (relay) => {
  clock.t = 1_000_000;
  // One socket per attempt: the lobby token bucket is per connection, the lookup-miss one per address.
  for (let i = 0; i < LOOKUP_MISS_PER_ADDRESS.capacity; i++)
    new TestClient(relay, '7.7.7.7').send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'P', reopen: 'ABCDE' });
  const c = new TestClient(relay, '7.7.7.7');
  c.send({ type: 'CREATE_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, name: 'P', reopen: 'ZZZZZ' });
  assert(c.lastLobby().matchId !== 'ZZZZZ', 'an address out of lookup tokens gets a random code');
  c.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, code: 'QQQQQ' });
  assert(c.errors().includes('RATE_LIMITED'), 'and its CHECK_CODE lookups are rate limited too');
}, { ...PROD_ABUSE, listRateLimit: { capacity: 1e9, refillMs: 1 } });

// --- Polish loop 66 ---

test('polish 66: a defeated solo watcher who blips keeps the battle; REJOIN inside the grace is a watcher, then the room goes', 1, (relay) => {
  clock.t = 1_000_000;
  const host = new TestClient(relay);
  const token = host.ofType('WELCOME')[0].reconnectToken;
  create(host, 'Host', { mapId: 'random', aiNations: [{ countryId: 'china', difficulty: 'easy' }, { countryId: 'russia', difficulty: 'easy' }] });
  host.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
  host.send({ type: 'SET_READY', ready: true });
  const config = host.ofType('START_MATCH')[0].config;
  const seat = host.id;
  const d = config.inputDelayTicks;
  for (let t = d; t <= d + 4; t++) host.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
  const lastSeen = host.ticks().at(-1)!.tick;
  host.send({ type: 'REPORT_EVENT', events: [{ kind: 'player_defeated', playerId: 'n-usa' }] });
  host.close();
  eq(relay.roomCount, 1, 'the running battle survives its defeated watcher\'s blip');
  clock.t += DISCONNECT_GRACE_MS - 1000;
  relay.sweep();
  eq(relay.roomCount, 1, 'still up inside the grace');
  const back = new TestClient(relay);
  back.send(rejoinMsg(config, seat, token, lastSeen, lastSeen));
  eq([back.errors(), back.ofType('REJOINED').length], [[], 1], 'REJOINED as a watcher');
  const token2 = back.ofType('REJOINED')[0].reconnectToken;
  back.close();
  clock.t += DISCONNECT_GRACE_MS + 1;
  relay.sweep();
  eq(relay.roomCount, 0, 'the room goes once the watcher\'s grace is over');
  const late = new TestClient(relay);
  late.send(rejoinMsg(config, seat, token2, lastSeen, lastSeen));
  eq(late.errors(), ['REJOIN_FAILED'], 'a REJOIN after the grace is refused');
}, { ...PROD_ABUSE, ...NO_PACING });

{
  // Polish loop 66: a room destroyed inside a paced flush (its last socket terminated over the send cap)
  // re-armed its WAITING notice every second forever, past dispose().
  const waiting = new Map<number, () => void>();
  let nextWaiting = 0;
  const waitingTimers = {
    set: (fn: () => void) => {
      waiting.set(++nextWaiting, fn);
      return nextWaiting;
    },
    clear: (h: unknown) => void waiting.delete(h as number),
  };
  test('polish 66: a room destroyed during a paced flush leaves no WAITING timer behind', 2, (relay) => {
    clock.t = 1_000_000;
    paceTimers.reset();
    const a = new TestClient(relay, '1.1.1.1');
    const b = new TestClient(relay, '2.2.2.2');
    create(a);
    join(b, a.lastLobby().matchId);
    a.send({ type: 'SELECT_COUNTRY', countryId: 'usa' });
    b.send({ type: 'SELECT_COUNTRY', countryId: 'germany' });
    a.send({ type: 'SET_READY', ready: true });
    b.send({ type: 'SET_READY', ready: true });
    const config = a.ofType('START_MATCH')[0].config;
    for (const c of [a, b]) c.send({ type: 'REPORT_EVENT', events: [{ kind: 'match_over', winnerId: 'n-usa', winnerIds: ['n-usa'] }] });
    b.send({ type: 'LEAVE_ROOM' });
    const d = config.inputDelayTicks;
    for (let t = d; t < d + 10; t++) a.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    Object.assign(a.ws, { bufferedAmount: SEND_BUFFER_CAP + 1 }); // a stops reading
    clock.t += 1000;
    paceTimers.run();
    eq([relay.roomCount, a.ws.readyState], [0, SOCKET_CLOSED], 'setup: the over-cap socket was terminated and the room destroyed');
    for (let k = 0; k < 3 && waiting.size > 0; k++) for (const [h, fn] of [...waiting]) {
      waiting.delete(h);
      fn();
    }
    eq(waiting.size, 0, 'no WAITING notice re-arms on the destroyed room');
  }, { ...PROD_ABUSE, ...FAKE_TIMERS, waitingTimers, tickPacing: true });
  eq(waiting.size, 0, 'polish 66: no WAITING timer outlives dispose');
}

/** Runs `body` with setTimeout captured (the feed's debounced FEED_BATTLES); `run` fires what is queued. */
function withFeedTimers(body: (run: () => void) => void): void {
  const real = globalThis.setTimeout;
  const queued: (() => void)[] = [];
  globalThis.setTimeout = ((fn: () => void) => {
    queued.push(fn);
    return 0;
  }) as unknown as typeof setTimeout;
  try {
    body(() => {
      for (const fn of queued.splice(0)) fn();
    });
  } finally {
    globalThis.setTimeout = real;
  }
}
const feedBattles = (c: TestClient) => c.ws.inbox.filter((m) => (m as { type: string }).type === 'FEED_BATTLES');
const NO_WAITING_TIMERS: Partial<RelayOptions> = { waitingTimers: { set: () => 0, clear: () => {} } };

test('polish 66: lobby PING updates push no unchanged FEED_BATTLES; a real change still does', 2, (relay) => {
  clock.t = 1_000_000;
  withFeedTimers((run) => {
    const viewer = new TestClient(relay, '9.9.9.9');
    viewer.send({ type: 'SUBSCRIBE_FEED', schema: 2 });
    const host = new TestClient(relay, '1.1.1.1');
    create(host);
    run();
    const base = feedBattles(viewer).length;
    eq(base, 1, 'a new lobby (openLobbies) is pushed once');
    for (let i = 0; i < 6; i++) {
      clock.t += 2000;
      host.drain();
      host.send({ type: 'PING', clientTime: 1, rttMs: 40 + (i % 2) * 30 });
      assert(host.ofType('LOBBY_STATE').length === 1, 'setup: the ping change rebroadcast the lobby');
      run();
    }
    eq(feedBattles(viewer).length - base, 0, 'no FEED_BATTLES for lobby ping changes');
    create(new TestClient(relay, '2.2.2.2'));
    run();
    eq(feedBattles(viewer).length - base, 1, 'another lobby is pushed');
  });
}, { ...PROD_ABUSE, ...NO_WAITING_TIMERS });

test('match: the input delay follows the lines, and a slow match names the seat it waits for', 2, (relay) => {
  clock.t = 1_000_000;
  paceTimers.reset();
  const { cs, config } = startNations(relay, ['usa', 'germany']);
  const [host, guest] = cs;
  const both = [host, guest];
  const sent = new Map(both.map((c) => [c, config.inputDelayTicks - 1] as const));
  let delay = config.inputDelayTicks;
  let pinged = -Infinity;
  let played = 0;
  const due: { at: number; run: () => void }[] = [];
  // The ticks filled in at the start are answered at once.
  for (const c of both) {
    for (let t = delay; t < 2 * delay; t++) c.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
    sent.set(c, 2 * delay - 1);
  }
  /** `seconds` of play; the guest's submissions arrive `lateMs` after the tick they answer. */
  const play = (seconds: number, rttMs: number, lateMs: number) => {
    const from = played;
    const changes: number[] = [];
    const slow = new Set<string>();
    for (const end = clock.t + seconds * 1000; clock.t < end; clock.t += 10) {
      paceTimers.run();
      if (clock.t - pinged >= 2000) {
        pinged = clock.t;
        guest.send({ type: 'PING', clientTime: 0, rttMs });
      }
      for (const m of host.ticks().slice(played)) {
        played++;
        if (m.delay !== undefined) changes.push((delay = m.delay));
        if (m.slow !== undefined) slow.add(m.slow);
        for (const c of both) {
          const through = m.tick + delay;
          due.push({ at: clock.t + (c === guest ? lateMs : 0), run: () => {
            for (let t = sent.get(c)! + 1; t <= through; t++) c.send({ type: 'SUBMIT_COMMANDS', tick: t, commands: [] });
            sent.set(c, Math.max(sent.get(c)!, through));
          } });
        }
      }
      for (let i = 0; i < due.length; ) if (due[i].at <= clock.t) due.splice(i, 1)[0].run();
      else i++;
    }
    return { hz: (played - from) / seconds, changes, slow: [...slow] };
  };
  const good = play(6, 40, 40);
  assert(good.hz > 19 && good.changes.length === 0 && good.slow.length === 0, `a good line keeps ${JSON.stringify(good)}`);
  const bad = play(12, 400, 400);
  eq(bad.changes, [9], 'a line that got worse');
  assert(bad.hz > 16, `the pace after it: ${bad.hz}`);
  eq(play(6, 400, 400).hz >= 19.5, true, 'full pace on the bad line');
  const awful = play(8, 900, 900);
  eq(awful.slow, [guest.id], 'the seat beyond what the delay can cover is named');
  const calm = play(120, 40, 40);
  eq(calm.changes, [13, 12, 11, 10, 9, 8, 7, 6, 5, 4], 'back a tick at a time');
  assert(calm.hz > 19.5, `the pace on the way back: ${calm.hz}`);
}, { ...PROD_ABUSE, ...FAKE_TIMERS, ...NO_WAITING_TIMERS });

test('polish 66: a feed subscriber past the idle send cap gets no more feed messages and is dropped', 2, (relay) => {
  clock.t = 1_000_000;
  withFeedTimers((run) => {
    const viewer = new TestClient(relay, '9.9.9.9');
    viewer.send({ type: 'SUBSCRIBE_FEED', schema: 2 });
    const reader = new TestClient(relay, '9.9.9.8');
    reader.send({ type: 'SUBSCRIBE_FEED', schema: 2 });
    Object.assign(viewer.ws, { bufferedAmount: SEND_BUFFER_CAP_IDLE + 1 }); // well under the 4 MB replay cap
    create(new TestClient(relay, '1.1.1.1'));
    run();
    eq([feedBattles(viewer).length, feedBattles(reader).length], [0, 1], 'nothing more is queued to the stuck subscriber');
    relay.heartbeat();
    eq([viewer.ws.readyState, reader.ws.readyState], [SOCKET_CLOSED, SOCKET_OPEN], 'the heartbeat drops it');
  });
}, { ...PROD_ABUSE, ...NO_WAITING_TIMERS });

test('polish 66: chat to a nation (sendTo) skips a seat past the send cap', 2, (relay) => {
  clock.t = 1_000_000;
  const { cs } = startNations(relay, ['usa', 'usa', 'germany']);
  const [a, b] = cs;
  Object.assign(b.ws, { bufferedAmount: SEND_BUFFER_CAP_IDLE + 1 });
  b.drain();
  a.send({ type: 'CHAT', text: 'hold the bridge', channel: 'nation' });
  eq(b.ofType('CHAT_MESSAGE').length, 0, 'no CHAT_MESSAGE queued past the cap');
  eq(a.ofType('CHAT_MESSAGE').map((m) => m.text), ['hold the bridge'], 'the sender still gets its own line');
}, { ...PROD_ABUSE, ...NO_PACING, ...NO_WAITING_TIMERS });

console.log(`relay checks: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
