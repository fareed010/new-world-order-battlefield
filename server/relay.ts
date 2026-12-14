/**
 * Lockstep relay logic, independent of the transport (server/index.ts wires it to `ws`;
 * server/__checks__/relay.ts drives it with in-process fake sockets).
 *
 * Responsibilities:
 *  1. Create / join rooms (room code == matchId).
 *  2. Broadcast lobby state (nation joins, ready flags) in real time. Seats join NATIONS with
 *     SELECT_COUNTRY (backlog M2.3): a nation (id `n-<country>`) holds its spawn slot while it
 *     has a seat; START_MATCH lists nations in `players` and the seats commanding them in `seats`.
 *     The room's `diplomacy` setting (M2.4) decides whether nations start in blocs (blocId from
 *     src/config/blocs.ts); LobbyState.blocPreview shows who starts solo because of the cap, and the
 *     host can REORDER_SLOTS. With diplomacy 'off' (today's free-for-all) diplomacy commands are dropped.
 *     The host may add AI nations (`aiNations`, M2.5): they take the lowest spawn slots the human
 *     nations leave free and appear in START_MATCH as nations with control 'ai' plus a seat of kind
 *     'ai'. Every client runs those seats itself (LocalAIDriver); the relay never sees their commands.
 *     A nation seats up to `maxSeatsPerNation` humans (M2.6). They split its roles: CLAIM_ROLES claims
 *     (disjoint, anti-hoarding limits), effectiveRoles fills the rest, and the start config's seats
 *     carry the resulting partition. The first seat may LOCK_NATION; the host may KICK a seat.
 *  3. Generate a shared uint32 matchSeed once everyone is ready and send START_MATCH.
 *  4. Lockstep relay: collect each connected client's SUBMIT_COMMANDS for tick N,
 *     then broadcast one TICK N bundle (canonically ordered) to everyone.
 *  5. Flush-time role mirror (M2.7): while flushing tick N the relay walks the sorted bundle and
 *     drops commands none of the issuing seat's roles may send (COMMAND_ROLE_MASK, FORBIDDEN_ROLE),
 *     applying ASSIGN_ROLE / CLAIM_VACANT_ROLE / SEAT_LEFT to its copy of the seats with the sim's
 *     own reducer (reduceRoles). A seat that leaves mid-match gets a `#relay` SEAT_LEFT at the next
 *     tick, so its roles pass to an heir on every client at the same tick.
 *
 * The server never simulates the game; it only orders and relays player intent. The one exception
 * the design allows is the role mirror above: seats' roles and active flags, nothing else.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { SOCKET_OPEN, type RelaySocket } from './socket';
import { isCountryId, isPlayableCountryId } from '../src/config/countries';
import { blocOf } from '../src/config/blocs';
import {
  ALL_ROLES,
  MAX_SEATS_PER_NATION,
  commandAllowed,
  effectiveRoles,
  isRoleMask,
  isSingleRole,
  maxClaimable,
  reduceRoles,
  type RoleCommand,
  type RoleSeat,
} from '../src/shared/roles';
import { SIM_CONTENT_HASH, matchesContentHash } from '../src/shared/contentHash';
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
  DIPLOMACY_COMMAND_TYPES,
  RELAY_COMMAND_TYPES,
  ROOM_DIPLOMACY_SETTINGS,
  DEFAULT_INPUT_DELAY_TICKS,
  SIM_HASH_PART_COUNT,
  aiSeatIdOf,
  hashPartCount,
  isAIDifficultyId,
  MAX_COMMANDS_PER_TICK,
  PROTOCOL_VERSION,
  RELAY_SEAT_ID,
  TICK_RATE_HZ,
  compareCommands,
  nationIdOf,
  type AINationSetting,
  type BlocPreview,
  type ClientMessage,
  type CountryId,
  type ErrorCode,
  type GameCommand,
  type GameCommandInput,
  type LobbyPlayer,
  type LobbyState,
  type MatchConfig,
  type MatchSeat,
  type PlayerId,
  type ReportedEvent,
  type RoomDiplomacy,
  type RoomSettings,
  type ServerMessage,
  type Tick,
} from '../src/shared/types';

export interface RelayOptions {
  /** Minimum nations (and so players) before a match may start (1..8). */
  minPlayers: number;
  /**
   * Which countries' nations may be joined. Defaults to the config's isPlayableCountryId; tests
   * override it to exercise NOT_PLAYABLE before any country is flagged unplayable (backlog M4.1).
   */
  isPlayable?: (countryId: CountryId) => boolean;
  /** Diagnostic log lines (FORBIDDEN_ROLE drops). Defaults to console.warn; tests collect them. */
  log?: (line: string) => void;
}

/** One accepted connection; the transport forwards its socket events here. */
export interface RelayConnection {
  readonly playerId: PlayerId;
  /** A text frame arrived. */
  message(data: string): void;
  /** A heartbeat pong arrived. */
  pong(): void;
  /** The socket closed (or was terminated). */
  close(): void;
}

export interface Relay {
  connect(ws: RelaySocket): RelayConnection;
  /** One heartbeat round: terminate sockets that have not ponged since the last round, ping the rest. */
  heartbeat(): void;
  /** Number of open rooms (for tests). */
  readonly roomCount: number;
  /** Clear every timer the relay owns (tests; the process relay lives forever). */
  dispose(): void;
  /**
   * The role mirror of an in-game room (tests): a copy of its seats in id order as the relay
   * last flushed them, or null when the room does not exist or has not started.
   */
  mirrorSeats(matchId: string): RoleSeat[] | null;
}

const MAX_PLAYERS_CAP = 8;
/** Number of distinct roles (bits of ALL_ROLES). */
const ALL_ROLES_COUNT = 4;
/** After this long blocked on a tick, tell clients who we're waiting on. */
const WAITING_NOTICE_MS = 1000;
/** Max ticks a client may submit ahead of the last broadcast tick (anti-flood). */
const MAX_LEAD_TICKS = 60;
/** Acks older than this many ticks behind the broadcast frontier are discarded. */
const ACK_WINDOW_TICKS = 600;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Chat: lines kept per room for late joiners, and the per-client rate limit. */
const CHAT_HISTORY = 50;
const CHAT_WINDOW_MS = 5000;
const CHAT_MAX_PER_WINDOW = 5;
/** Ping reports: ignore absurd values; rebroadcast the lobby only on a noticeable change. */
const MAX_REPORTED_PING_MS = 10_000;
const PING_REBROADCAST_DELTA_MS = 5;
/** FORBIDDEN_ROLE: at most one notice (and log line) per seat per this many ms. */
const FORBIDDEN_NOTICE_MS = 1000;
/** Longest string a command payload field may carry (ids, type ids, power ids). */
const MAX_PAYLOAD_STRING = 64;
/** Per command type: the payload fields that must be strings of at most MAX_PAYLOAD_STRING chars. */
const STRING_FIELDS: Readonly<Partial<Record<string, readonly string[]>>> = {
  BUILD_UNIT: ['unitTypeId'],
  BUILD_STRUCTURE: ['structureTypeId'],
  USE_POWER: ['powerId'],
  PROPOSE_ALLIANCE: ['to'],
  RESPOND_ALLIANCE: ['from'],
  CANCEL_PROPOSAL: ['to'],
  VETO_PROPOSAL: ['to'],
  ASSIGN_ROLE: ['seat'],
};

const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 4,
  mapId: DEFAULT_MAP_ID,
  diplomacy: 'off',
  aiNations: [],
  maxSeatsPerNation: MAX_SEATS_PER_NATION,
};

/** Set bits of a role mask (0..4). */
function roleCount(mask: number): number {
  let n = 0;
  for (let m = mask; m !== 0; m &= m - 1) n++;
  return n;
}

interface Client {
  id: PlayerId;
  ws: RelaySocket;
  room: Room | null;
  /** Pong received since the last heartbeat ping. */
  alive: boolean;
  /** Times (ms) of recent chat lines, for rate limiting. */
  chatTimes: number[];
}

interface Room {
  lobby: LobbyState;
  sockets: Map<PlayerId, RelaySocket>;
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
  /** Seat id -> when it joined its current nation (room-local counter): the nation's join order. */
  nationJoinSeq: Map<PlayerId, number>;
  nextJoinSeq: number;
  /** Seats the host kicked: they may not rejoin this room. */
  kicked: Set<PlayerId>;
  /**
   * Role mirror (M2.7), set at match start: every seat of the start config (AI seats included, as
   * static entries) in code-unit id order, keyed to its nation id. Updated only while flushing.
   */
  seatRoles: RoleSeat[] | null;
  /** Nations an agreed `player_defeated` feed event named (the mirror's defeated flag). */
  defeated: Set<PlayerId>;
  /** Seats a `#relay` SEAT_LEFT was injected for (at most once each). */
  seatLeft: Set<PlayerId>;
  /** seq of the next relay-issued command (per room, increasing). */
  relaySeq: number;
  /** Seat id -> time (ms) of its last FORBIDDEN_ROLE notice. */
  forbiddenAt: Map<PlayerId, number>;
}

interface AckRecord {
  checksum: number;
  parts: number[] | null;
}


export function createRelay(options: RelayOptions): Relay {
  const MIN_NATIONS = options.minPlayers;
  const isPlayable = options.isPlayable ?? isPlayableCountryId;
  const log = options.log ?? ((line: string) => console.warn(line));
  const clients = new Set<Client>();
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

  function send(ws: RelaySocket, msg: ServerMessage) {
    if (ws.readyState === SOCKET_OPEN) ws.send(JSON.stringify(msg));
  }

  function broadcast(room: Room, msg: ServerMessage) {
    const data = JSON.stringify(msg);
    for (const ws of room.sockets.values()) if (ws.readyState === SOCKET_OPEN) ws.send(data);
  }

  function fail(ws: RelaySocket, code: ErrorCode, message: string) {
    send(ws, { type: 'ERROR', code, message });
  }

  function broadcastLobby(room: Room) {
    if (room.lobby.phase === 'waiting') refreshRoles(room);
    room.lobby.blocPreview = blocPreview(room);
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
    const next: RoomSettings = {
      maxPlayers: base.maxPlayers,
      mapId: base.mapId,
      diplomacy: base.diplomacy,
      aiNations: base.aiNations,
      maxSeatsPerNation: base.maxSeatsPerNation,
    };
    if (patch && Number.isInteger(patch.maxPlayers)) {
      next.maxPlayers = Math.min(MAX_PLAYERS_CAP, Math.max(1, patch.maxPlayers!));
    }
    if (patch && isMapId(patch.mapId)) next.mapId = patch.mapId;
    if (patch && (ROOM_DIPLOMACY_SETTINGS as readonly unknown[]).includes(patch.diplomacy)) {
      next.diplomacy = patch.diplomacy as RoomDiplomacy;
    }
    if (patch && Array.isArray(patch.aiNations)) next.aiNations = sanitizeAINations(patch.aiNations);
    if (patch && Number.isInteger(patch.maxSeatsPerNation)) {
      next.maxSeatsPerNation = Math.min(MAX_SEATS_PER_NATION, Math.max(1, patch.maxSeatsPerNation!));
    }
    if (!isMapId(next.mapId)) next.mapId = DEFAULT_MAP_ID;
    // A map has a fixed number of spawns, each seating one nation of up to maxSeatsPerNation humans.
    next.maxPlayers = Math.min(next.maxPlayers, getMapCatalogEntry(next.mapId).maxPlayers * next.maxSeatsPerNation);
    return next;
  }

  /**
   * AI nations (M2.5): known countries, each at most once (first entry wins), difficulty
   * one of AI_DIFFICULTY_IDS (default 'normal'); malformed entries are dropped. At most
   * MAX_PLAYERS_CAP - 1, so a human nation always fits. Conflicts with joined nations and the map's
   * spawns are checked by the caller. `playable` only limits what humans may join: a non-playable
   * country (e.g. a partner) may still be added as a whole AI nation (design (e), "Role 2").
   */
  function sanitizeAINations(raw: unknown[]): AINationSetting[] {
    const out: AINationSetting[] = [];
    for (const e of raw) {
      if (out.length >= MAX_PLAYERS_CAP - 1) break;
      if (e === null || typeof e !== 'object') continue;
      const { countryId, difficulty } = e as Record<string, unknown>;
      if (typeof countryId !== 'string' || !isCountryId(countryId)) continue;
      if (out.some((n) => n.countryId === countryId)) continue;
      out.push({ countryId, difficulty: isAIDifficultyId(difficulty) ? difficulty : 'normal' });
    }
    return out;
  }

  /** The room's AI nation entry for a country, if it is one. */
  function aiNationOf(room: Room, countryId: CountryId): AINationSetting | undefined {
    return room.lobby.settings.aiNations.find((n) => n.countryId === countryId);
  }

  /** A new room's settings: AI nations beyond the map's spawns (one kept for the host) are dropped. */
  function createSettings(patch: Partial<RoomSettings> | undefined): RoomSettings {
    const settings = sanitizeSettings(DEFAULT_SETTINGS, patch);
    const spawns = getMapCatalogEntry(settings.mapId).maxPlayers;
    settings.aiNations = settings.aiNations.slice(0, Math.max(0, spawns - 1));
    return settings;
  }

  function sanitizeName(name: unknown): string {
    return (typeof name === 'string' ? name.trim().slice(0, 24) : '') || 'Commander';
  }

  function addPlayer(room: Room, client: Client, name: string) {
    room.lobby.players.push({
      id: client.id,
      name,
      slot: -1,
      countryId: null,
      claimedRoles: 0,
      roles: 0,
      order: -1,
      ready: false,
      isHost: room.lobby.hostId === client.id,
      connected: true,
      pingMs: null,
    });
    room.sockets.set(client.id, client.ws);
    client.room = room;
  }

  // ---------------------------------------------------------------------------
  // Nations (backlog M2.3). A nation exists while at least one seat has joined it; all of its seats
  // share its spawn slot, so the lobby roster is the single source of truth.
  // ---------------------------------------------------------------------------

  /** Joined nations: countryId -> slot (seats of one nation always share the slot). */
  function nationSlots(room: Room): Map<CountryId, number> {
    const out = new Map<CountryId, number>();
    for (const p of room.lobby.players) if (p.countryId !== null && !out.has(p.countryId)) out.set(p.countryId, p.slot);
    return out;
  }

  /**
   * Every nation the start config would list, by slot: the joined (human) nations at their slots,
   * then the AI nations (settings order) in the lowest slots the human nations leave free.
   */
  function matchNations(room: Room): Array<{ countryId: CountryId; slot: number; ai: AINationSetting | null }> {
    const human = nationSlots(room);
    const used = new Set(human.values());
    const out = [...human].map(([countryId, slot]) => ({ countryId, slot, ai: null as AINationSetting | null }));
    let slot = 0;
    for (const ai of room.lobby.settings.aiNations) {
      if (human.has(ai.countryId)) continue; // never both (joins and settings refuse it); defensive
      while (used.has(slot)) slot++;
      used.add(slot);
      out.push({ countryId: ai.countryId, slot, ai });
    }
    return out.sort((a, b) => a.slot - b.slot);
  }

  /**
   * Starting-bloc preview (backlog M2.4) for 'blocs' / 'locked' rooms. Mirrors Simulation.initAlliances
   * on the nations the start config would list: in slot order a nation joins its bloc's group while
   * the group is below cap = (nations + 1) >> 1, otherwise it starts solo.
   */
  function blocPreview(room: Room): BlocPreview | null {
    const mode = room.lobby.settings.diplomacy;
    if (mode !== 'blocs' && mode !== 'locked') return null;
    // AI nations included: they start in their blocs and count toward the cap like any nation.
    const nations = matchNations(room).map(({ countryId, slot }) => ({ countryId, slot, blocId: blocOf(countryId) }));
    const cap = (nations.length + 1) >> 1;
    const members = new Map<string, number>();
    const solo: CountryId[] = [];
    for (const n of nations) {
      if (n.blocId === null) continue;
      const size = members.get(n.blocId) ?? 0;
      if (size < cap) members.set(n.blocId, size + 1);
      else solo.push(n.countryId);
    }
    return { cap, nations, solo };
  }

  /** Detach a seat from its nation; the nation (and its slot) is freed when its last seat leaves. */
  function leaveNation(room: Room, p: LobbyPlayer) {
    p.countryId = null;
    p.slot = -1;
    p.claimedRoles = 0;
    room.nationJoinSeq.delete(p.id);
  }

  /** A nation's seats in join order (the order effectiveRoles and MatchSeat.order use). */
  function nationSeats(room: Room, countryId: CountryId, players = room.lobby.players): LobbyPlayer[] {
    const seq = (p: LobbyPlayer) => room.nationJoinSeq.get(p.id) ?? Number.MAX_SAFE_INTEGER;
    return players.filter((p) => p.countryId === countryId).sort((a, b) => seq(a) - seq(b) || (a.id < b.id ? -1 : 1));
  }

  /**
   * Recompute every seat's join order and effective roles (backlog M2.6), after any lobby change.
   * - Claims that no longer fit the nation's seat count are dropped first (anti-hoarding: a seat that
   *   claimed every role while alone cannot keep them once others join): claims over
   *   maxClaimable(seats), then the latest claims until every seat without a claim has a role left.
   * - Seats whose effective roles changed are unreadied: they agreed to other roles.
   * - Locks of nations without seats are cleared.
   */
  function refreshRoles(room: Room) {
    const players = room.lobby.players;
    for (const p of players) {
      if (p.countryId !== null) continue;
      p.claimedRoles = 0;
      p.order = -1;
      if (p.roles !== 0) {
        p.roles = 0;
        p.ready = false;
      }
    }
    const nations = nationSlots(room);
    for (const countryId of Object.keys(room.lobby.nationLocked) as CountryId[]) {
      if (!nations.has(countryId)) delete room.lobby.nationLocked[countryId];
    }
    for (const countryId of nations.keys()) {
      const seats = nationSeats(room, countryId).slice(0, MAX_SEATS_PER_NATION);
      const cap = maxClaimable(seats.length);
      for (const p of seats) if (!isRoleMask(p.claimedRoles) || roleCount(p.claimedRoles) > cap) p.claimedRoles = 0;
      for (let i = seats.length - 1; i >= 0 && !claimsLeaveRoles(seats); i--) seats[i].claimedRoles = 0;
      const roles = effectiveRoles(seats.map((p) => p.claimedRoles));
      seats.forEach((p, i) => {
        p.order = i;
        if (p.roles !== roles[i]) {
          p.roles = roles[i];
          p.ready = false;
        }
      });
    }
  }

  /** True when the claims leave at least one unclaimed role per seat that claimed none. */
  function claimsLeaveRoles(seats: readonly LobbyPlayer[]): boolean {
    let claimed = 0;
    let unclaimedSeats = 0;
    for (const p of seats) {
      claimed |= p.claimedRoles;
      if (p.claimedRoles === 0) unclaimedSeats++;
    }
    return roleCount(claimed) + unclaimedSeats <= ALL_ROLES_COUNT;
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
      room.nationJoinSeq.delete(client.id);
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
      injectSeatLeft(room, client.id);
      // Pending ack comparisons may now be complete (or only waiting on the leaver).
      for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
      flushTicks(room);
    }
  }

  // ---------------------------------------------------------------------------
  // Match start
  // ---------------------------------------------------------------------------

  /**
   * Start once every seat is ready and in a nation and at least MIN_NATIONS nations were joined.
   * `readier` (the seat whose SET_READY completed the room) hears NOT_ENOUGH_NATIONS otherwise.
   */
  function maybeStartMatch(room: Room, readier?: Client) {
    const players = room.lobby.players;
    if (players.length === 0 || !players.every((p) => p.ready && p.countryId)) return;
    const nations = matchNations(room); // AI nations count toward MIN_NATIONS
    if (nations.length < MIN_NATIONS) {
      if (readier) {
        const n = MIN_NATIONS;
        fail(readier.ws, 'NOT_ENOUGH_NATIONS', `At least ${n} nation${n === 1 ? '' : 's'} must be joined to start`);
      }
      return;
    }

    // Nations sorted by slot; each lists its seats in join order with their effective roles (a
    // partition of ALL_ROLES per nation, M2.6). An AI nation has one all-roles seat of kind 'ai'
    // (static: the relay never sees its commands).
    const diplomacy = room.lobby.settings.diplomacy;
    const seats: MatchSeat[] = [];
    let aiCount = 0;
    const nationList: MatchConfig['players'] = nations.map(({ countryId, slot, ai }) => {
      const id = nationIdOf(countryId);
      let name: string;
      if (ai) {
        name = `AI ${++aiCount} (${ai.difficulty})`;
        seats.push({ id: aiSeatIdOf(countryId), name, nationId: id, roles: ALL_ROLES, order: 0, kind: 'ai' });
      } else {
        const members = nationSeats(room, countryId);
        const roles = effectiveRoles(members.map((p) => p.claimedRoles));
        members.forEach((p, order) =>
          seats.push({ id: p.id, name: p.name, nationId: id, roles: roles[order], order, kind: 'human' }),
        );
        name = members.map((p) => p.name).join(' & ');
      }
      // Starting blocs only when the room plays with diplomacy; 'off' keeps today's config shape.
      const control = ai ? { control: 'ai' as const, aiDifficulty: ai.difficulty } : {};
      return diplomacy === 'off'
        ? { id, name, slot, countryId, ...control }
        : { id, name, slot, countryId, blocId: blocOf(countryId), ...control };
    });

    room.lobby.phase = 'in_game';
    room.config = {
      matchId: room.lobby.matchId,
      matchSeed: randomInt(0, 2 ** 32 - 1) >>> 0,
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: DEFAULT_INPUT_DELAY_TICKS,
      mapId: room.lobby.settings.mapId,
      contentHash: SIM_CONTENT_HASH,
      players: nationList,
      seats,
      ...(diplomacy === 'off' ? {} : { diplomacy }),
    };
    // The role mirror starts from the seats exactly as every sim validates them (the relay built
    // them: unique ids, partitioned roles), in the sim's id order.
    room.seatRoles = seats
      .map((s) => ({ id: s.id, nation: s.nationId, roles: s.roles, order: s.order, active: true, kind: s.kind, lastCommandTick: 0 }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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

      const sorted = subs ? [...subs.values()].flat().sort(compareCommands) : [];
      const commands = filterTick(room, room.nextTick, sorted);
      room.submissions.delete(room.nextTick);
      broadcast(room, { type: 'TICK', tick: room.nextTick, commands });
      room.nextTick += 1;
      advanced = true;
    }
    if (advanced) armWaitingNotice(room);
  }

  /**
   * Flush-time role mirror (design (h), M2.7). Walks tick `tick`'s commands in canonical order (the
   * order every sim applies them) and returns the ones to broadcast:
   * - `#relay` SEAT_LEFT always passes and runs reduceRoles (any other `#relay` command is dropped);
   * - a command from a seat the mirror does not know, or an inactive seat, is dropped (the sim drops
   *   it at step 1);
   * - a command none of the seat's roles may issue (commandAllowed, the sim's step 3 gate) is dropped
   *   with a rate-limited FORBIDDEN_ROLE notice and log line naming the type;
   * - otherwise it passes; the seat's lastCommandTick becomes `tick` (sim step 4, skipped when an
   *   agreed feed event says the nation is defeated) and ASSIGN_ROLE / CLAIM_VACANT_ROLE run reduceRoles.
   * The mirror only ever drops what the sim would drop too, so a relay/sim divergence (e.g. a defeat
   * the relay hears of late) can only drop commands, never desync the clients.
   */
  function filterTick(room: Room, tick: Tick, sorted: GameCommand[]): GameCommand[] {
    if (!room.seatRoles) return sorted;
    const out: GameCommand[] = [];
    for (const cmd of sorted) {
      if (cmd.playerId === RELAY_SEAT_ID) {
        if (cmd.type !== 'SEAT_LEFT') continue;
        room.seatRoles = reduceRoles(room.seatRoles, cmd as RoleCommand, false, tick).seats;
        out.push(cmd);
        continue;
      }
      const seat = room.seatRoles.find((s) => s.id === cmd.playerId);
      if (!seat || !seat.active) continue;
      if (!commandAllowed(cmd.type, seat.roles)) {
        forbidden(room, seat, cmd);
        continue;
      }
      const defeated = room.defeated.has(String(seat.nation));
      if (!defeated) seat.lastCommandTick = tick;
      if (cmd.type === 'ASSIGN_ROLE' || cmd.type === 'CLAIM_VACANT_ROLE') {
        room.seatRoles = reduceRoles(room.seatRoles, cmd as RoleCommand, defeated, tick).seats;
      }
      out.push(cmd);
    }
    return out;
  }

  /** A role-forbidden command was dropped: tell its seat and log the type, at most once per window. */
  function forbidden(room: Room, seat: RoleSeat, cmd: GameCommand) {
    const now = Date.now();
    const last = room.forbiddenAt.get(seat.id);
    if (last !== undefined && now - last < FORBIDDEN_NOTICE_MS) return;
    room.forbiddenAt.set(seat.id, now);
    log(`[relay] FORBIDDEN_ROLE room=${room.lobby.matchId} seat=${seat.id} type=${cmd.type} roles=${seat.roles} tick=${cmd.tick}`);
    const ws = room.sockets.get(seat.id);
    if (ws) fail(ws, 'FORBIDDEN_ROLE', `Your roles do not allow ${cmd.type}; command dropped`);
  }

  /**
   * A seat left the running match (design (h) leaveRoom): append a `#relay` SEAT_LEFT to the
   * submissions of the next tick to broadcast (creating that tick's map if missing). `#relay` is a
   * submissions key only: never a seat, a connected id, a roster id or a feed voter.
   */
  function injectSeatLeft(room: Room, seatId: PlayerId) {
    const seat = room.seatRoles?.find((s) => s.id === seatId);
    if (!seat || seat.kind !== 'human' || room.seatLeft.has(seatId)) return;
    room.seatLeft.add(seatId);
    const tick = room.nextTick;
    const subs = room.submissions.get(tick) ?? new Map<PlayerId, GameCommand[]>();
    room.submissions.set(tick, subs);
    const relayCmds = subs.get(RELAY_SEAT_ID) ?? [];
    subs.set(RELAY_SEAT_ID, relayCmds);
    relayCmds.push({ type: 'SEAT_LEFT', playerId: RELAY_SEAT_ID, tick, seq: room.relaySeq++, seat: seatId });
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

  function hex32(n: number): string {
    return (n >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Compare checksums for `tick` once every currently connected player has acked it.
   * Acks from players who have since disconnected are ignored.
   */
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
    const n = partLists[0]?.length ?? 0;
    if (partLists.every((p) => p && p.length === n)) {
      STATE_HASH_PARTS.slice(0, n).forEach((name, i) => {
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
  function publishAgreed(room: Room, e: ReportedEvent, roster: Map<PlayerId, MatchConfig['players'][number]>) {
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
    if (
      typeof o.type !== 'string' ||
      !(COMMAND_TYPES as readonly string[]).includes(o.type) ||
      (RELAY_COMMAND_TYPES as readonly string[]).includes(o.type) ||
      !Number.isInteger(o.seq)
    ) {
      return false;
    }
    // Payload shape (M2.7): bounded id strings, `accept` a boolean, `role` a single role bit.
    for (const f of STRING_FIELDS[o.type] ?? []) {
      const v = o[f];
      if (typeof v !== 'string' || v.length > MAX_PAYLOAD_STRING) return false;
    }
    if (o.type === 'RESPOND_ALLIANCE' && typeof o.accept !== 'boolean') return false;
    if ((o.type === 'ASSIGN_ROLE' || o.type === 'CLAIM_VACANT_ROLE') && !isSingleRole(o.role)) return false;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Message handling
  // ---------------------------------------------------------------------------

  /**
   * Content gate (backlog M2.1): every client in every room simulates with the relay's
   * SIM_CONTENT_HASH, so all peers of a match share the same rules and data. (The relay itself
   * reads that data: countries now, blocs and role tables in later steps.)
   */
  function failContent(ws: RelaySocket) {
    return fail(ws, 'VERSION_MISMATCH', `Game data differs from the server (${SIM_CONTENT_HASH}); reload to update`);
  }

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
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        if (client.room) leaveRoom(client);
        const matchId = newRoomCode();
        const room: Room = {
          lobby: {
            matchId,
            hostId: client.id,
            phase: 'waiting',
            settings: createSettings(msg.settings),
            players: [],
            blocPreview: null,
            nationLocked: {},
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
          nationJoinSeq: new Map(),
          nextJoinSeq: 0,
          kicked: new Set(),
          seatRoles: null,
          defeated: new Set(),
          seatLeft: new Set(),
          relaySeq: 0,
          forbiddenAt: new Map(),
        };
        rooms.set(matchId, room);
        addPlayer(room, client, sanitizeName(msg.name));
        return broadcastLobby(room);
      }

      case 'JOIN_ROOM': {
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        const code = String(msg.matchId ?? '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) return fail(ws, 'ROOM_NOT_FOUND', `No room ${code}`);
        if (client.room === room) return broadcastLobby(room);
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
        if (room.kicked.has(client.id)) return fail(ws, 'KICKED', 'The host removed you from this room');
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
        // Spawns seat nations: the map needs one per joined nation.
        const nations = nationSlots(room);
        const spawns = getMapCatalogEntry(next.mapId).maxPlayers;
        if (nations.size > spawns) return fail(ws, 'MAP_TOO_SMALL', 'More nations in the room than that map has spawns');
        // Seats per nation (M2.6): never below a nation's current seat count.
        if ([...nations.keys()].some((c) => nationSeats(room, c).length > next.maxSeatsPerNation))
          return fail(ws, 'NATION_FULL', 'A nation has more seats than that');
        // AI nations (M2.5): never a nation a human joined, and humans + AI fit the map's spawns.
        const aiChanged = JSON.stringify(next.aiNations) !== JSON.stringify(room.lobby.settings.aiNations);
        const clash = next.aiNations.find((n) => nations.has(n.countryId));
        if (clash) return fail(ws, 'NATION_FULL', `A commander already joined ${clash.countryId}; it cannot be an AI nation`);
        if (nations.size + next.aiNations.length > spawns) {
          return aiChanged
            ? fail(ws, 'NO_SPAWN', 'The map has no spawn left for another AI nation')
            : fail(ws, 'MAP_TOO_SMALL', 'More nations (incl. AI) in the room than that map has spawns');
        }
        if (next.maxPlayers < room.lobby.players.length) next.maxPlayers = room.lobby.players.length;
        // A slot past the new map's spawns: renumber the nations 0..n-1, keeping their order.
        if ([...nations.values()].some((slot) => slot >= spawns)) {
          const renumbered = new Map([...nations].sort((x, y) => x[1] - y[1]).map(([c], i) => [c, i] as const));
          for (const p of room.lobby.players) if (p.countryId !== null) p.slot = renumbered.get(p.countryId)!;
        }
        // Seats readied under another diplomacy mode never agreed to this one (starting blocs, or
        // alliances at all): a mode change unreadies everyone, so it cannot slip in at the last moment.
        // The same holds for the AI opponents: a changed AI line-up unreadies everyone.
        if (next.diplomacy !== room.lobby.settings.diplomacy || aiChanged) for (const p of room.lobby.players) p.ready = false;
        room.lobby.settings = next;
        return broadcastLobby(room);
      }

      case 'SELECT_COUNTRY': {
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Countries are locked');
        if (me.ready) return fail(ws, 'WRONG_PHASE', 'Un-ready before changing country');
        const countryId = msg.countryId;
        if (countryId === null) {
          if (me.countryId === null) return;
          leaveNation(room, me);
          return broadcastLobby(room);
        }
        if (!isCountryId(countryId)) return fail(ws, 'UNKNOWN_COUNTRY', `Unknown country ${String(countryId)}`);
        if (!isPlayable(countryId)) return fail(ws, 'NOT_PLAYABLE', 'That nation cannot be joined');
        if (me.countryId === countryId) return;
        if (aiNationOf(room, countryId)) return fail(ws, 'NATION_FULL', 'That nation is AI-controlled');

        // The nations as they would be after this seat leaves its current one (a switch).
        const others = room.lobby.players.filter((p) => p.id !== me.id);
        const otherSlots = new Map<CountryId, number>();
        for (const p of others) if (p.countryId !== null && !otherSlots.has(p.countryId)) otherSlots.set(p.countryId, p.slot);
        let slot = otherSlots.get(countryId);
        if (slot !== undefined) {
          if (room.lobby.nationLocked[countryId]) return fail(ws, 'NATION_LOCKED', 'That nation is closed to new seats');
          if (others.filter((p) => p.countryId === countryId).length >= room.lobby.settings.maxSeatsPerNation)
            return fail(ws, 'NATION_FULL', 'That nation has no free seat');
        } else {
          // A new nation takes the lowest free spawn slot, if the map has one left.
          const used = new Set(otherSlots.values());
          const spawns = getMapCatalogEntry(room.lobby.settings.mapId).maxPlayers;
          slot = 0;
          while (used.has(slot)) slot++;
          // AI nations hold spawns too (they take the free slots at start).
          if (slot >= spawns || used.size + 1 + room.lobby.settings.aiNations.length > spawns)
            return fail(ws, 'NO_SPAWN', 'The map has no spawn left for another nation');
        }
        if (me.countryId !== null) leaveNation(room, me);
        me.countryId = countryId;
        me.slot = slot;
        me.claimedRoles = 0;
        room.nationJoinSeq.set(me.id, room.nextJoinSeq++);
        return broadcastLobby(room);
      }

      case 'CLAIM_ROLES': {
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Roles are fixed once the match starts');
        if (me.ready) return fail(ws, 'WRONG_PHASE', 'Un-ready before claiming roles');
        if (me.countryId === null) return fail(ws, 'NOT_READY', 'Join a nation first');
        const roles: unknown = msg.roles;
        if (!isRoleMask(roles)) return fail(ws, 'BAD_MESSAGE', 'CLAIM_ROLES needs a role mask (0..15)');
        const others = nationSeats(room, me.countryId).filter((p) => p.id !== me.id);
        const othersClaimed = others.reduce((m, p) => m | p.claimedRoles, 0);
        if ((roles & othersClaimed) !== 0) return fail(ws, 'ROLE_TAKEN', 'Another seat of your nation claimed that role');
        if (roles !== 0) {
          const cap = maxClaimable(others.length + 1);
          const unclaimedOthers = others.filter((p) => p.claimedRoles === 0).length;
          if (roleCount(roles) > cap || roleCount(roles | othersClaimed) + unclaimedOthers > ALL_ROLES_COUNT)
            return fail(ws, 'ROLE_LIMIT', `Claim at most ${cap} role${cap === 1 ? '' : 's'} and leave one for each other seat`);
        }
        if (roles === me.claimedRoles) return;
        me.claimedRoles = roles;
        return broadcastLobby(room);
      }

      case 'LOCK_NATION': {
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
        if (me.countryId === null) return fail(ws, 'NOT_READY', 'Join a nation first');
        if (nationSeats(room, me.countryId)[0]?.id !== me.id)
          return fail(ws, 'NOT_HOST', "Only the nation's first seat can lock it");
        if (typeof msg.locked !== 'boolean') return fail(ws, 'BAD_MESSAGE', 'LOCK_NATION needs locked: boolean');
        if (msg.locked) room.lobby.nationLocked[me.countryId] = true;
        else delete room.lobby.nationLocked[me.countryId];
        return broadcastLobby(room);
      }

      case 'KICK': {
        if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can remove seats');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
        const target = typeof msg.seat === 'string' && msg.seat !== client.id ? clientById(msg.seat) : undefined;
        if (!target || target.room !== room) return fail(ws, 'BAD_MESSAGE', 'KICK needs another seat of this room');
        room.kicked.add(target.id);
        fail(target.ws, 'KICKED', 'The host removed you from this room');
        return leaveRoom(target);
      }

      case 'REORDER_SLOTS': {
        if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can reorder slots');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
        const nations = nationSlots(room);
        const order: unknown = msg.order;
        if (
          !Array.isArray(order) ||
          order.length !== nations.size ||
          new Set(order).size !== order.length ||
          !order.every((c) => typeof c === 'string' && nations.has(c))
        ) {
          return fail(ws, 'BAD_MESSAGE', 'REORDER_SLOTS needs every joined nation exactly once');
        }
        // Hand the slots in use (ascending) to the nations in the requested order.
        const slots = [...nations.values()].sort((a, b) => a - b);
        const next = new Map((order as CountryId[]).map((c, i) => [c, slots[i]] as const));
        for (const p of room.lobby.players) {
          if (p.countryId === null) continue;
          const slot = next.get(p.countryId)!;
          if (slot === p.slot) continue;
          p.slot = slot;
          p.ready = false; // the seat agreed to a different spawn
        }
        return broadcastLobby(room);
      }

      case 'SET_READY': {
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Match already started');
        if (msg.ready && !me.countryId) return fail(ws, 'NOT_READY', 'Lock in a country first');
        me.ready = msg.ready === true;
        broadcastLobby(room);
        return maybeStartMatch(room, me.ready ? client : undefined);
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

        // Diplomacy 'off' (today's free-for-all): no alliances, whatever the client sends.
        let commands = msg.commands as GameCommandInput[];
        if (room.config?.diplomacy === undefined) {
          const kept = commands.filter((c) => !(DIPLOMACY_COMMAND_TYPES as readonly string[]).includes(c.type));
          if (kept.length !== commands.length) fail(ws, 'BAD_MESSAGE', 'Diplomacy is off in this room; diplomacy commands dropped');
          commands = kept;
        }
        subs.set(
          client.id,
          commands.map((c) => ({ ...c, playerId: client.id, tick }) as GameCommand),
        );
        room.submissions.set(tick, subs);
        return flushTicks(room);
      }

      case 'REPORT_EVENT': {
        if (room.lobby.phase !== 'in_game' || !Array.isArray(msg.events) || !room.config) return;
        // Sim events name nations (the sim's player ids), not seats.
        const roster = new Map(room.config.players.map((n) => [n.id, n]));
        const rosterIds = new Set(roster.keys());
        const connected = connectedIds(room);
        for (const raw of msg.events.slice(0, MAX_REPORTED_EVENTS)) {
          const report = sanitizeReport(raw, rosterIds);
          if (!report) continue;
          const agreed = tallyReport(room.feed, client.id, report, connected);
          if (!agreed) continue;
          // The role mirror's defeated flag comes from agreed reports only (design (h)).
          if (agreed.kind === 'player_defeated') room.defeated.add(agreed.playerId);
          publishAgreed(room, agreed, roster);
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
        // SIM_HASH_PART_COUNT parts, plus the trailing 'ai' part in matches with AI seats (M2.5).
        const partCount = room.config ? hashPartCount(room.config) : SIM_HASH_PART_COUNT;
        const parts =
          Array.isArray(msg.parts) && msg.parts.length === partCount && msg.parts.every((n) => Number.isFinite(n))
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

  // -------------------------------------------------------------------------
  // Transport-facing API
  // -------------------------------------------------------------------------

  function clientById(id: PlayerId): Client | undefined {
    for (const c of clients) if (c.id === id) return c;
    return undefined;
  }

  function connect(ws: RelaySocket): RelayConnection {
    const client: Client = { id: randomUUID(), ws, room: null, alive: true, chatTimes: [] };
    clients.add(client);
    send(ws, { type: 'WELCOME', playerId: client.id });
    liveFeed.battlesChanged();
    let closed = false;

    return {
      playerId: client.id,
      message(data: string) {
        if (closed) return;
        let msg: ClientMessage;
        try {
          msg = JSON.parse(data);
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
      },
      pong() {
        client.alive = true;
      },
      close() {
        if (closed) return;
        closed = true;
        clients.delete(client);
        liveFeed.unsubscribe(ws);
        leaveRoom(client);
      },
    };
  }

  // A half-open peer (sleeping laptop, dropped Wi-Fi) never fires 'close', and lockstep
  // would wait on it forever. terminate() fires 'close' -> leaveRoom -> the player is no longer waited on.
  function heartbeat() {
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
  }

  function dispose() {
    for (const room of rooms.values()) if (room.waitingTimer) clearTimeout(room.waitingTimer);
    liveFeed.dispose();
  }

  function mirrorSeats(matchId: string): RoleSeat[] | null {
    const seats = rooms.get(matchId)?.seatRoles;
    return seats ? seats.map((s) => ({ ...s })) : null;
  }

  return {
    connect,
    heartbeat,
    get roomCount() {
      return rooms.size;
    },
    dispose,
    mirrorSeats,
  };
}
