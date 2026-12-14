/**
 * Standalone lockstep relay.
 *
 * Responsibilities:
 *  1. Create / join rooms (room code == matchId).
 *  2. Broadcast lobby state (country locks, ready flags) in real time and
 *     enforce unique countries when the room setting is on.
 *  3. Generate a shared uint32 matchSeed once everyone is ready and send START_MATCH.
 *  4. Lockstep relay: collect each connected client's SUBMIT_COMMANDS for tick N,
 *     then broadcast one TICK N bundle (canonically ordered) to everyone.
 *
 * The server never simulates the game; it only orders and relays player intent.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { WebSocket, WebSocketServer } from 'ws';
import { isCountryId } from '../src/config/countries';
import { DEFAULT_MAP_ID, getMapCatalogEntry, isMapId } from '../src/config/maps/catalog';
import {
  LiveFeed,
  MAX_REPORTED_EVENTS,
  feedPlayer,
  newRoomFeed,
  sanitizeReport,
  tallyReport,
  type FeedRoomView,
  type RoomFeed,
} from './feed';
import {
  CHAT_MAX_LENGTH,
  type ChatMessage,
  STATE_HASH_INTERVAL_TICKS,
  STATE_HASH_PARTS,
  type StateHashPart,
  COMMAND_TYPES,
  RELAY_COMMAND_TYPES,
  DEFAULT_INPUT_DELAY_TICKS,
  MAX_COMMANDS_PER_TICK,
  PROTOCOL_VERSION,
  TICK_RATE_HZ,
  compareCommands,
  type ClientMessage,
  type ErrorCode,
  type GameCommand,
  type LobbyPlayer,
  type LobbyState,
  type MatchConfig,
  type PlayerId,
  type ReportedEvent,
  type RoomSettings,
  type ServerMessage,
  type Tick,
} from '../src/shared/types';

const PORT = Number(process.env.PORT ?? 8080);
/**
 * Minimum players before a match may start. Defaults to 2; set MIN_PLAYERS=1 explicitly
 * for solo testing. Invalid values fall back to the default.
 */
const MIN_PLAYERS = (() => {
  const raw = process.env.MIN_PLAYERS;
  const n = raw === undefined || raw.trim() === '' ? 2 : Number(raw);
  if (!Number.isInteger(n) || n < 1) {
    console.warn(`[relay] ignoring invalid MIN_PLAYERS=${String(raw)}; using 2`);
    return 2;
  }
  return Math.min(n, 8);
})();
const MAX_PLAYERS_CAP = 8;
/** After this long blocked on a tick, tell clients who we're waiting on. */
const WAITING_NOTICE_MS = 1000;
/** Max ticks a client may submit ahead of the last broadcast tick (anti-flood). */
const MAX_LEAD_TICKS = 60;
/** Acks older than this many ticks behind the broadcast frontier are discarded. */
const ACK_WINDOW_TICKS = 600;
/** Heartbeat: ping every interval; a socket that has not ponged since the last ping is terminated. */
const HEARTBEAT_MS = 5000;
/** Max inbound frame size (SUBMIT_COMMANDS with 64 commands is a few KiB). */
const MAX_PAYLOAD_BYTES = 64 * 1024;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Chat: lines kept per room for late joiners, and the per-client rate limit. */
const CHAT_HISTORY = 50;
const CHAT_WINDOW_MS = 5000;
const CHAT_MAX_PER_WINDOW = 5;
/** Ping reports: ignore absurd values; rebroadcast the lobby only on a noticeable change. */
const MAX_REPORTED_PING_MS = 10_000;
const PING_REBROADCAST_DELTA_MS = 5;

const DEFAULT_SETTINGS: RoomSettings = { uniqueCountries: true, maxPlayers: 4, mapId: DEFAULT_MAP_ID };

interface Client {
  id: PlayerId;
  ws: WebSocket;
  room: Room | null;
  /** Pong received since the last heartbeat ping. */
  alive: boolean;
  /** Times (ms) of recent chat lines, for rate limiting. */
  chatTimes: number[];
}

interface Room {
  lobby: LobbyState;
  sockets: Map<PlayerId, WebSocket>;
  config: MatchConfig | null;
  /** Next tick to broadcast. */
  nextTick: Tick;
  /** tick -> (player -> commands). A player key being present means "submitted". */
  submissions: Map<Tick, Map<PlayerId, GameCommand[]>>;
  acks: Map<Tick, Map<PlayerId, AckRecord>>;
  /** First tick a desync was detected at (null = in sync so far). */
  firstDesyncTick: Tick | null;
  desyncCount: number;
  waitingTimer: NodeJS.Timeout | null;
  /** Recent chat (sent to players who join later). */
  chat: ChatMessage[];
  nextChatId: number;
  /** Public live-feed state (opaque id, timings, pending event reports). */
  feed: RoomFeed;
}

const rooms = new Map<string, Room>();

function feedView(room: Room): FeedRoomView {
  return {
    feed: room.feed,
    phase: room.lobby.phase,
    mapId: room.config?.mapId ?? room.lobby.settings.mapId,
    maxPlayers: room.lobby.settings.maxPlayers,
    players: [...room.lobby.players].sort((a, b) => a.slot - b.slot),
  };
}

const liveFeed = new LiveFeed(
  () => [...rooms.values()].map(feedView),
  () => clients.size,
);

// ---------------------------------------------------------------------------
// I/O helpers
// ---------------------------------------------------------------------------

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function broadcast(room: Room, msg: ServerMessage) {
  const data = JSON.stringify(msg);
  for (const ws of room.sockets.values()) if (ws.readyState === WebSocket.OPEN) ws.send(data);
}

function fail(ws: WebSocket, code: ErrorCode, message: string) {
  send(ws, { type: 'ERROR', code, message });
}

function broadcastLobby(room: Room) {
  broadcast(room, { type: 'LOBBY_STATE', lobby: room.lobby });
  liveFeed.battlesChanged();
}

// ---------------------------------------------------------------------------
// Rooms
// ---------------------------------------------------------------------------

function newRoomCode(): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < 5; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    if (!rooms.has(code)) return code;
  }
}

function sanitizeSettings(base: RoomSettings, patch: Partial<RoomSettings> | undefined): RoomSettings {
  const next = { ...base };
  if (patch && typeof patch.uniqueCountries === 'boolean') next.uniqueCountries = patch.uniqueCountries;
  if (patch && Number.isInteger(patch.maxPlayers)) {
    next.maxPlayers = Math.min(MAX_PLAYERS_CAP, Math.max(1, patch.maxPlayers!));
  }
  if (patch && isMapId(patch.mapId)) next.mapId = patch.mapId;
  if (!isMapId(next.mapId)) next.mapId = DEFAULT_MAP_ID;
  // A map has a fixed number of spawns: never allow more players than it can seat.
  next.maxPlayers = Math.min(next.maxPlayers, getMapCatalogEntry(next.mapId).maxPlayers);
  return next;
}

function sanitizeName(name: unknown): string {
  return (typeof name === 'string' ? name.trim().slice(0, 24) : '') || 'Commander';
}

function addPlayer(room: Room, client: Client, name: string) {
  const used = new Set(room.lobby.players.map((p) => p.slot));
  let slot = 0;
  while (used.has(slot)) slot++;
  room.lobby.players.push({
    id: client.id,
    name,
    slot,
    countryId: null,
    ready: false,
    isHost: room.lobby.hostId === client.id,
    connected: true,
    pingMs: null,
  });
  room.sockets.set(client.id, client.ws);
  client.room = room;
}

function sanitizeChat(text: unknown): string {
  if (typeof text !== 'string') return '';
  // Drop control characters (incl. newlines); collapse whitespace.
  return text
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CHAT_MAX_LENGTH);
}

/** Append to the room's chat history and broadcast. fromId null = system notice. */
function postChat(room: Room, fromId: PlayerId | null, text: string, name = '') {
  const msg: ChatMessage = { type: 'CHAT_MESSAGE', id: room.nextChatId++, fromId, name, text, serverTime: Date.now() };
  room.chat.push(msg);
  if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
  broadcast(room, msg);
}

function destroyRoom(room: Room) {
  if (room.waitingTimer) clearTimeout(room.waitingTimer);
  rooms.delete(room.lobby.matchId);
  liveFeed.roomClosed(feedView(room));
}

function leaveRoom(client: Client) {
  const room = client.room;
  if (!room) return;
  const leaverName = room.lobby.players.find((pl) => pl.id === client.id)?.name ?? 'A player';
  client.room = null;
  room.sockets.delete(client.id);

  if (room.lobby.phase === 'in_game') {
    // Keep the player in the roster (their units stay in the sim) but stop waiting on them.
    const p = room.lobby.players.find((pl) => pl.id === client.id);
    if (p) p.connected = false;
  } else {
    room.lobby.players = room.lobby.players.filter((pl) => pl.id !== client.id);
  }

  if (room.lobby.hostId === client.id) {
    const nextHost = room.lobby.players.find((p) => p.connected);
    if (nextHost) {
      room.lobby.hostId = nextHost.id;
      for (const p of room.lobby.players) p.isHost = p.id === nextHost.id;
    }
  }

  if (room.lobby.phase === 'in_game' && room.feed.finishedAt === null) {
    const p = room.lobby.players.find((pl) => pl.id === client.id);
    if (p) liveFeed.publish(feedView(room), { kind: 'player_left', actor: feedPlayer(p), target: null });
  }
  if (room.sockets.size === 0) return destroyRoom(room);
  broadcastLobby(room);
  const leaver = room.lobby.players.find((pl) => pl.id === client.id)?.name ?? leaverName;
  postChat(room, null, `${leaver} left`);

  if (room.lobby.phase === 'waiting') maybeStartMatch(room);
  else if (room.lobby.phase === 'in_game') {
    // Pending ack comparisons may now be complete (or only waiting on the leaver).
    for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
    flushTicks(room);
  }
}

// ---------------------------------------------------------------------------
// Match start
// ---------------------------------------------------------------------------

function maybeStartMatch(room: Room) {
  const players = room.lobby.players;
  if (players.length < MIN_PLAYERS) return;
  if (!players.every((p) => p.ready && p.countryId)) return;

  room.lobby.phase = 'in_game';
  room.config = {
    matchId: room.lobby.matchId,
    matchSeed: randomInt(0, 2 ** 32 - 1) >>> 0,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: DEFAULT_INPUT_DELAY_TICKS,
    mapId: room.lobby.settings.mapId,
    players: [...players]
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({ id: p.id, name: p.name, slot: p.slot, countryId: p.countryId! })),
  };
  room.feed.startedAt = Date.now();
  broadcastLobby(room);
  broadcast(room, { type: 'START_MATCH', config: room.config });
  liveFeed.publish(feedView(room), {
    kind: 'match_started',
    actor: null,
    target: null,
    players: room.config.players.map(feedPlayer),
  });

  // Pre-fill the input-delay window with empty ticks so the clients can start simulating.
  for (let t = 0; t < room.config.inputDelayTicks; t++) {
    broadcast(room, { type: 'TICK', tick: t, commands: [] });
  }
  room.nextTick = room.config.inputDelayTicks;
  armWaitingNotice(room);
}

// ---------------------------------------------------------------------------
// Lockstep
// ---------------------------------------------------------------------------

function connectedIds(room: Room): PlayerId[] {
  return room.lobby.players.filter((p) => p.connected).map((p) => p.id);
}

/** Broadcast every consecutive tick that all connected players have submitted. */
function flushTicks(room: Room) {
  let advanced = false;
  for (;;) {
    const subs = room.submissions.get(room.nextTick);
    const waiting = connectedIds(room).filter((id) => !subs?.has(id));
    if (waiting.length > 0) break;

    const commands = subs ? [...subs.values()].flat().sort(compareCommands) : [];
    room.submissions.delete(room.nextTick);
    broadcast(room, { type: 'TICK', tick: room.nextTick, commands });
    room.nextTick += 1;
    advanced = true;
  }
  if (advanced) armWaitingNotice(room);
}

function armWaitingNotice(room: Room) {
  if (room.waitingTimer) clearTimeout(room.waitingTimer);
  const tick = room.nextTick;
  room.waitingTimer = setTimeout(() => {
    room.waitingTimer = null;
    if (room.lobby.phase !== 'in_game' || room.nextTick !== tick) return;
    const subs = room.submissions.get(tick);
    const waitingFor = connectedIds(room).filter((id) => !subs?.has(id));
    if (waitingFor.length) broadcast(room, { type: 'WAITING', tick, waitingFor });
    armWaitingNotice(room);
  }, WAITING_NOTICE_MS);
}

/**
 * Compare checksums for `tick` once every currently connected player has acked it.
 * Acks from players who have since disconnected are ignored.
 */
interface AckRecord {
  checksum: number;
  parts: number[] | null;
}

function hex32(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

function evaluateAcks(room: Room, tick: Tick) {
  const acks = room.acks.get(tick);
  if (!acks) return;
  const live = connectedIds(room);
  if (live.length === 0 || !live.every((id) => acks.has(id))) return;
  const checksums: Record<PlayerId, number> = {};
  for (const id of live) checksums[id] = acks.get(id)!.checksum;
  room.acks.delete(tick);
  if (new Set(Object.values(checksums)).size <= 1) return;

  // Which sections differ (only comparable when every client sent a full parts list).
  const divergedParts: StateHashPart[] = [];
  const partLists = live.map((id) => acks.get(id)!.parts);
  if (partLists.every((p) => p && p.length === STATE_HASH_PARTS.length)) {
    STATE_HASH_PARTS.forEach((name, i) => {
      if (new Set(partLists.map((p) => p![i])).size > 1) divergedParts.push(name);
    });
  }
  room.desyncCount++;
  const first = room.firstDesyncTick === null;
  if (first) room.firstDesyncTick = tick;
  const nameOf = (id: PlayerId) => room.lobby.players.find((p) => p.id === id)?.name ?? id;
  const detail = live.map((id) => `${nameOf(id)}=${hex32(checksums[id])}`).join(' ');
  if (first || room.desyncCount % 10 === 0) {
    console.error(
      `[relay] DESYNC room=${room.lobby.matchId} tick=${tick}${first ? ' (first)' : ` (#${room.desyncCount}, first at ${room.firstDesyncTick})`}` +
        ` diverged=[${divergedParts.join(',') || 'unknown'}] ${detail}`,
    );
  }
  broadcast(room, { type: 'DESYNC', tick, checksums, divergedParts });
}

/** Turn an agreed client report into a public feed event (names come from the roster, not the report). */
function publishAgreed(room: Room, e: ReportedEvent, roster: Map<PlayerId, LobbyPlayer>) {
  const who = (id: PlayerId | null) => {
    const p = id === null ? undefined : roster.get(id);
    return p ? feedPlayer(p) : null;
  };
  const view = feedView(room);
  switch (e.kind) {
    case 'structure_destroyed':
      return liveFeed.publish(view, { kind: e.kind, actor: who(e.byId), target: who(e.ownerId), structureType: e.structureType });
    case 'structure_captured':
      return liveFeed.publish(view, { kind: e.kind, actor: who(e.byId), target: null, structureType: e.structureType });
    case 'superweapon_fired':
      return liveFeed.publish(view, { kind: e.kind, actor: who(e.playerId), target: null });
    case 'player_defeated':
      return liveFeed.publish(view, { kind: e.kind, actor: null, target: who(e.playerId) });
    case 'match_over': {
      if (room.feed.finishedAt !== null) return;
      room.feed.finishedAt = Date.now();
      room.feed.winner = who(e.winnerId);
      const finished = feedView(room);
      liveFeed.publish(finished, { kind: e.winnerId ? 'match_won' : 'match_drawn', actor: room.feed.winner, target: null });
      return liveFeed.battlesChanged();
    }
  }
}

function isCommandShape(c: unknown): boolean {
  if (typeof c !== 'object' || c === null) return false;
  const o = c as Record<string, unknown>;
  // Relay-only commands (SEAT_LEFT) are never accepted from clients (the sim would drop them anyway).
  return (
    typeof o.type === 'string' &&
    (COMMAND_TYPES as readonly string[]).includes(o.type) &&
    !(RELAY_COMMAND_TYPES as readonly string[]).includes(o.type) &&
    Number.isInteger(o.seq)
  );
}

// ---------------------------------------------------------------------------
// Message handling
// ---------------------------------------------------------------------------

function handle(client: Client, msg: ClientMessage) {
  const { ws } = client;

  switch (msg.type) {
    case 'PING': {
      send(ws, { type: 'PONG', clientTime: msg.clientTime, serverTime: Date.now() });
      const rtt = Number(msg.rttMs);
      const me = client.room?.lobby.players.find((p) => p.id === client.id);
      if (!me || !Number.isFinite(rtt) || rtt < 0 || rtt > MAX_REPORTED_PING_MS) return;
      const ms = Math.round(rtt);
      const changed = me.pingMs === null || Math.abs(me.pingMs - ms) >= PING_REBROADCAST_DELTA_MS;
      me.pingMs = ms;
      // Pings only matter in the lobby; avoid LOBBY_STATE traffic during a match.
      if (changed && client.room!.lobby.phase === 'waiting') broadcastLobby(client.room!);
      return;
    }

    case 'CREATE_ROOM': {
      if (msg.protocolVersion !== PROTOCOL_VERSION)
        return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
      if (client.room) leaveRoom(client);
      const matchId = newRoomCode();
      const room: Room = {
        lobby: {
          matchId,
          hostId: client.id,
          phase: 'waiting',
          settings: sanitizeSettings(DEFAULT_SETTINGS, msg.settings),
          players: [],
        },
        sockets: new Map(),
        config: null,
        nextTick: 0,
        submissions: new Map(),
        acks: new Map(),
        firstDesyncTick: null,
        desyncCount: 0,
        waitingTimer: null,
        chat: [],
        nextChatId: 1,
        feed: newRoomFeed(randomBytes(4).toString('hex')),
      };
      rooms.set(matchId, room);
      addPlayer(room, client, sanitizeName(msg.name));
      return broadcastLobby(room);
    }

    case 'JOIN_ROOM': {
      if (msg.protocolVersion !== PROTOCOL_VERSION)
        return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
      const code = String(msg.matchId ?? '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) return fail(ws, 'ROOM_NOT_FOUND', `No room ${code}`);
      if (client.room === room) return broadcastLobby(room);
      if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
      if (room.lobby.players.length >= room.lobby.settings.maxPlayers) return fail(ws, 'ROOM_FULL', 'Room is full');
      if (client.room) leaveRoom(client);
      addPlayer(room, client, sanitizeName(msg.name));
      broadcastLobby(room);
      // History first (to the joiner only), then announce them to everyone.
      for (const c of room.chat) send(ws, c);
      return postChat(room, null, `${sanitizeName(msg.name)} joined`);
    }

    case 'LEAVE_ROOM':
      return leaveRoom(client);

    case 'SUBSCRIBE_FEED':
      return liveFeed.subscribe(ws);
  }

  const room = client.room;
  if (!room) return fail(ws, 'NOT_IN_ROOM', 'Create or join a room first');
  const me = room.lobby.players.find((p) => p.id === client.id)!;

  switch (msg.type) {
    case 'CHAT': {
      const text = sanitizeChat(msg.text);
      if (!text) return;
      const now = Date.now();
      client.chatTimes = client.chatTimes.filter((t) => now - t < CHAT_WINDOW_MS);
      if (client.chatTimes.length >= CHAT_MAX_PER_WINDOW) return fail(ws, 'RATE_LIMITED', 'Slow down: too many chat messages');
      client.chatTimes.push(now);
      return postChat(room, me.id, text, me.name);
    }

    case 'UPDATE_SETTINGS': {
      if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can change settings');
      if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
      const next = sanitizeSettings(room.lobby.settings, msg.settings);
      if (getMapCatalogEntry(next.mapId).maxPlayers < room.lobby.players.length) {
        return fail(ws, 'MAP_TOO_SMALL', 'Too many players in the room for that map');
      }
      if (next.maxPlayers < room.lobby.players.length) next.maxPlayers = room.lobby.players.length;
      // Turning unique countries on clears duplicate picks (everyone but the earliest slot) and un-readies them.
      if (next.uniqueCountries && !room.lobby.settings.uniqueCountries) {
        const seen = new Set<string>();
        for (const p of [...room.lobby.players].sort((a, b) => a.slot - b.slot)) {
          if (!p.countryId) continue;
          if (seen.has(p.countryId)) {
            p.countryId = null;
            p.ready = false;
          } else seen.add(p.countryId);
        }
      }
      room.lobby.settings = next;
      return broadcastLobby(room);
    }

    case 'SELECT_COUNTRY': {
      if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Countries are locked');
      if (me.ready) return fail(ws, 'WRONG_PHASE', 'Un-ready before changing country');
      const countryId = msg.countryId;
      if (countryId !== null) {
        if (!isCountryId(countryId)) return fail(ws, 'UNKNOWN_COUNTRY', `Unknown country ${String(countryId)}`);
        if (
          room.lobby.settings.uniqueCountries &&
          room.lobby.players.some((p) => p.id !== me.id && p.countryId === countryId)
        )
          return fail(ws, 'COUNTRY_TAKEN', 'Another player already locked that country');
      }
      me.countryId = countryId;
      return broadcastLobby(room);
    }

    case 'SET_READY': {
      if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
      if (msg.ready && !me.countryId) return fail(ws, 'NOT_READY', 'Lock in a country first');
      me.ready = msg.ready === true;
      broadcastLobby(room);
      return maybeStartMatch(room);
    }

    case 'SUBMIT_COMMANDS': {
      if (room.lobby.phase !== 'in_game') return fail(ws, 'WRONG_PHASE', 'Match not running');
      const tick = msg.tick;
      if (!Number.isInteger(tick) || !Array.isArray(msg.commands))
        return fail(ws, 'BAD_MESSAGE', 'SUBMIT_COMMANDS needs integer tick and commands[]');
      if (tick < room.nextTick) return fail(ws, 'BAD_MESSAGE', `Tick ${tick} already broadcast`);
      if (tick > room.nextTick + MAX_LEAD_TICKS) return fail(ws, 'BAD_MESSAGE', `Tick ${tick} too far ahead`);
      const subs = room.submissions.get(tick) ?? new Map<PlayerId, GameCommand[]>();
      if (subs.has(client.id)) return fail(ws, 'BAD_MESSAGE', `Already submitted tick ${tick}`);

      const problem =
        msg.commands.length > MAX_COMMANDS_PER_TICK
          ? 'Too many commands'
          : !msg.commands.every(isCommandShape)
            ? 'Malformed command'
            : null;
      if (problem) {
        // Record an empty submission so this tick can still be broadcast (otherwise every
        // player would wait on it forever), then report the dropped commands.
        subs.set(client.id, []);
        room.submissions.set(tick, subs);
        fail(ws, 'BAD_MESSAGE', `${problem}; tick ${tick} submitted empty`);
        return flushTicks(room);
      }

      subs.set(
        client.id,
        msg.commands.map((c) => ({ ...c, playerId: client.id, tick }) as GameCommand),
      );
      room.submissions.set(tick, subs);
      return flushTicks(room);
    }

    case 'REPORT_EVENT': {
      if (room.lobby.phase !== 'in_game' || !Array.isArray(msg.events)) return;
      const roster = new Map(room.lobby.players.map((p) => [p.id, p]));
      const rosterIds = new Set(roster.keys());
      const connected = connectedIds(room);
      for (const raw of msg.events.slice(0, MAX_REPORTED_EVENTS)) {
        const report = sanitizeReport(raw, rosterIds);
        if (!report) continue;
        const agreed = tallyReport(room.feed, client.id, report, connected);
        if (agreed) publishAgreed(room, agreed, roster);
      }
      return;
    }

    case 'TICK_ACK': {
      if (room.lobby.phase !== 'in_game' || !Number.isInteger(msg.tick)) return;
      // Only ticks that were actually broadcast and are recent: bounds room.acks to
      // ACK_WINDOW_TICKS entries no matter what clients send.
      if (msg.tick >= room.nextTick || msg.tick < room.nextTick - ACK_WINDOW_TICKS) return;
      // Only state-hash boundaries are compared; anything else is ignored.
      if (msg.tick % STATE_HASH_INTERVAL_TICKS !== 0) return;
      const acks = room.acks.get(msg.tick) ?? new Map<PlayerId, AckRecord>();
      const parts =
        Array.isArray(msg.parts) && msg.parts.length === STATE_HASH_PARTS.length && msg.parts.every((n) => Number.isFinite(n))
          ? msg.parts.map((n) => Number(n) >>> 0)
          : null;
      acks.set(client.id, { checksum: Number(msg.checksum) >>> 0, parts });
      room.acks.set(msg.tick, acks);
      evaluateAcks(room, msg.tick);
      // Bound memory if a client never acks (keys are < nextTick, so this is <= window size).
      for (const t of room.acks.keys()) if (t < room.nextTick - ACK_WINDOW_TICKS) room.acks.delete(t);
      return;
    }
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ port: PORT, maxPayload: MAX_PAYLOAD_BYTES });
const clients = new Set<Client>();

wss.on('error', (err) => {
  console.error('[relay] server error', err);
});

wss.on('connection', (ws) => {
  const client: Client = { id: randomUUID(), ws, room: null, alive: true, chatTimes: [] };
  clients.add(client);
  send(ws, { type: 'WELCOME', playerId: client.id });
  liveFeed.battlesChanged();

  // Malformed frames (bad RSV bits, invalid UTF-8, oversized payload, ...) emit 'error' on the
  // socket; without a listener Node would crash the whole relay. ws closes the socket
  // afterwards, which runs the 'close' handler below (leaveRoom).
  ws.on('error', (err) => {
    console.warn('[relay] socket error', err.message);
  });
  ws.on('pong', () => {
    client.alive = true;
  });

  ws.on('message', (data) => {
    let msg: ClientMessage;
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return fail(ws, 'BAD_MESSAGE', 'Invalid JSON');
    }
    if (typeof msg !== 'object' || msg === null || typeof msg.type !== 'string')
      return fail(ws, 'BAD_MESSAGE', 'Missing type');
    try {
      handle(client, msg);
    } catch (err) {
      console.error('[relay] handler error', err);
      fail(ws, 'BAD_MESSAGE', 'Server error handling message');
    }
  });

  ws.on('close', () => {
    clients.delete(client);
    liveFeed.unsubscribe(ws);
    leaveRoom(client);
  });
});

// Heartbeat: a half-open peer (sleeping laptop, dropped Wi-Fi) never fires 'close', and lockstep
// would wait on it forever. terminate() fires 'close' -> leaveRoom -> the player is no longer waited on.
const heartbeat = setInterval(() => {
  for (const c of clients) {
    if (!c.alive) {
      c.ws.terminate();
      continue;
    }
    c.alive = false;
    try {
      c.ws.ping();
    } catch {
      c.ws.terminate();
    }
  }
}, HEARTBEAT_MS);
wss.on('close', () => clearInterval(heartbeat));

console.log(`[relay] listening on ws://localhost:${PORT} (protocol v${PROTOCOL_VERSION}, ${TICK_RATE_HZ} Hz)`);
