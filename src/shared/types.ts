/**
 * Shared wire protocol for the RTS client (Next.js) and the relay server (/server).
 *
 * Rules:
 * - Pure types + constants only. No runtime deps, no React, no Node APIs.
 * - Deterministic lockstep: clients send player *intent* (commands), never unit
 *   positions or health. Every value in a command must be an integer or string so
 *   all peers simulate identical input.
 *
 * Lockstep contract
 * -----------------
 * 1. On START_MATCH the server immediately broadcasts empty TICKs 0..inputDelayTicks-1.
 * 2. A client may simulate tick N only after receiving TICK N.
 * 3. Right after simulating tick N, the client sends exactly one SUBMIT_COMMANDS for
 *    tick N + inputDelayTicks (an empty `commands` array is valid and required).
 * 4. The server broadcasts TICK N once every *connected* player has submitted for N.
 *    Disconnected players are no longer waited on.
 * 5. Commands inside a TICK are already in canonical order (compareCommands).
 */

export const PROTOCOL_VERSION = 9;

/** Simulation rate shared by server, engine and config (all *Ticks stats assume this). */
export const TICK_RATE_HZ = 20;
/** Longest chat line the relay accepts. */
export const CHAT_MAX_LENGTH = 200;
/** Every client hashes its simulation state on ticks that are multiples of this and acks it. */
export const STATE_HASH_INTERVAL_TICKS = 100;
/** Order of the per-section hashes in TickAckMsg.parts (lets a desync name what diverged). */
export const STATE_HASH_PARTS = ['core', 'players', 'zones', 'entities', 'ore'] as const;
export type StateHashPart = (typeof STATE_HASH_PARTS)[number];
export const DEFAULT_INPUT_DELAY_TICKS = 3;
/**
 * Max commands in one SUBMIT_COMMANDS. The server rejects larger submissions (it then records
 * an empty submission for that tick so the match cannot deadlock); clients must split
 * their pending commands across ticks.
 */
export const MAX_COMMANDS_PER_TICK = 64;

// ---------------------------------------------------------------------------
// Primitive identifiers
// ---------------------------------------------------------------------------

/** Opaque player id assigned by the server on connect. */
export type PlayerId = string;
/** Key into COUNTRIES in /src/config/countries.ts. Kept as string so config stays data-driven. */
export type CountryId = string;
/** Key into unit blueprints in /src/config/units.ts (or a country's exclusive units). */
export type UnitTypeId = string;
/** Key into structure blueprints in /src/config/structures.ts. */
export type StructureTypeId = string;
/** Deterministic entity id allocated by the simulation (integer). */
export type EntityId = number;
/** Simulation tick (integer, starts at 0). */
export type Tick = number;

/** Integer grid tile coordinate. Never fractional. */
export interface TilePos {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// Deterministic game commands
// ---------------------------------------------------------------------------

export const COMMAND_TYPES = ['MOVE', 'BUILD_UNIT', 'BUILD_STRUCTURE', 'ATTACK', 'SET_RALLY', 'REPAIR', 'SELL', 'LOAD', 'UNLOAD', 'USE_POWER'] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

interface CommandBase<T extends CommandType> {
  type: T;
  /** Issuing player. Server overwrites this with the socket's real id. */
  playerId: PlayerId;
  /** Tick this command executes on. Server overwrites with the submission tick. */
  tick: Tick;
  /** Per-player monotonically increasing sequence number, used for stable ordering. */
  seq: number;
}

export interface MoveCommand extends CommandBase<'MOVE'> {
  unitIds: EntityId[];
  target: TilePos;
  /** Append to existing waypoints instead of replacing (shift-click). */
  queue?: boolean;
}

export interface BuildUnitCommand extends CommandBase<'BUILD_UNIT'> {
  /** Production structure (barracks, war factory, ...). */
  producerId: EntityId;
  unitTypeId: UnitTypeId;
  /** Integer >= 1. Defaults to 1. */
  count?: number;
}

export interface BuildStructureCommand extends CommandBase<'BUILD_STRUCTURE'> {
  structureTypeId: StructureTypeId;
  /** Top-left anchor tile of the footprint. */
  position: TilePos;
}

export interface AttackCommand extends CommandBase<'ATTACK'> {
  unitIds: EntityId[];
  targetId: EntityId;
}

/**
 * Set (or clear with target: null) the rally point of the player's own production
 * structures (barracks, war factory, airfield). Newly produced units move there.
 */
export interface SetRallyCommand extends CommandBase<'SET_RALLY'> {
  structureIds: EntityId[];
  target: TilePos | null;
}

/** Start (enabled: true) or stop repairing own damaged structures; repair costs credits over time. */
export interface RepairCommand extends CommandBase<'REPAIR'> {
  structureIds: EntityId[];
  enabled: boolean;
}

/** Sell an own structure for a partial refund (cancel with full refund while under construction). */
export interface SellCommand extends CommandBase<'SELL'> {
  structureId: EntityId;
}

/** Ground units board an own transport (they walk to it; it should wait at the shore). */
export interface LoadCommand extends CommandBase<'LOAD'> {
  unitIds: EntityId[];
  transportId: EntityId;
}

/** Transports drop all passengers onto land next to them (only when touching the shore). */
export interface UnloadCommand extends CommandBase<'UNLOAD'> {
  transportIds: EntityId[];
}

/** Fire a ready support power or the country superweapon (by its id) at a tile. */
export interface UsePowerCommand extends CommandBase<'USE_POWER'> {
  powerId: string;
  target: TilePos;
}

export type GameCommand =
  | MoveCommand
  | BuildUnitCommand
  | BuildStructureCommand
  | AttackCommand
  | SetRallyCommand
  | RepairCommand
  | SellCommand
  | LoadCommand
  | UnloadCommand
  | UsePowerCommand;

/** What a client submits: server fills in playerId and tick. */
export type GameCommandInput = DistributiveOmit<GameCommand, 'playerId' | 'tick'>;

// ---------------------------------------------------------------------------
// Lobby state
// ---------------------------------------------------------------------------

export type LobbyPhase = 'waiting' | 'in_game' | 'finished';

export interface RoomSettings {
  /** When true, no two players may lock the same country. */
  uniqueCountries: boolean;
  maxPlayers: number;
  /** Map id from src/config/maps/catalog.ts ('random' = procedural skirmish map). */
  mapId: string;
}

export interface LobbyPlayer {
  id: PlayerId;
  name: string;
  /** Spawn slot index, 0-based. */
  slot: number;
  /** Locked-in country; null until the player locks one. */
  countryId: CountryId | null;
  ready: boolean;
  isHost: boolean;
  connected: boolean;
  /** Round-trip time to the relay in ms as last reported by the client (null = unknown). */
  pingMs: number | null;
}

export interface LobbyState {
  /** Room code; also used as the match id in /play/[matchId]. */
  matchId: string;
  hostId: PlayerId;
  phase: LobbyPhase;
  settings: RoomSettings;
  players: LobbyPlayer[];
}

/** Final, immutable setup every client needs to start an identical simulation. */
export interface MatchConfig {
  matchId: string;
  /** Seed for the deterministic PRNG (uint32). */
  matchSeed: number;
  tickRateHz: number;
  /** Commands are scheduled this many ticks in the future to hide latency. */
  inputDelayTicks: number;
  /** Map id from src/config/maps/catalog.ts ('random' = procedural from matchSeed). */
  mapId: string;
  /** Sorted by slot. */
  players: Array<Pick<LobbyPlayer, 'id' | 'name' | 'slot'> & { countryId: CountryId }>;
}

// ---------------------------------------------------------------------------
// Client -> Server messages
// ---------------------------------------------------------------------------

export interface CreateRoomMsg {
  type: 'CREATE_ROOM';
  protocolVersion: number;
  name: string;
  settings?: Partial<RoomSettings>;
}

export interface JoinRoomMsg {
  type: 'JOIN_ROOM';
  protocolVersion: number;
  matchId: string;
  name: string;
}

export interface LeaveRoomMsg {
  type: 'LEAVE_ROOM';
}

/** Host only, lobby phase only. */
export interface UpdateSettingsMsg {
  type: 'UPDATE_SETTINGS';
  settings: Partial<RoomSettings>;
}

/** Lock in (or change, while not ready) a country. null clears the selection. */
export interface SelectCountryMsg {
  type: 'SELECT_COUNTRY';
  countryId: CountryId | null;
}

/** Match starts automatically once every player is ready. */
export interface SetReadyMsg {
  type: 'SET_READY';
  ready: boolean;
}

/** One per client per tick (see lockstep contract). */
export interface SubmitCommandsMsg {
  type: 'SUBMIT_COMMANDS';
  tick: Tick;
  commands: GameCommandInput[];
}

/** Sent after simulating a tick; lets the server detect desyncs. */
export interface TickAckMsg {
  type: 'TICK_ACK';
  tick: Tick;
  /** Hash of simulation state after `tick` (uint32). */
  checksum: number;
  /** Per-section uint32 hashes in STATE_HASH_PARTS order. */
  parts?: number[];
}

export interface PingMsg {
  type: 'PING';
  clientTime: number;
  /** The client's latest measured round trip (ms), shown to the room. */
  rttMs?: number;
}

/** Room chat line (trimmed to CHAT_MAX_LENGTH, rate limited by the server). */
export interface ChatSendMsg {
  type: 'CHAT';
  text: string;
}

// ---------------------------------------------------------------------------
// Public live feed (homepage)
// ---------------------------------------------------------------------------

/** Most events one REPORT_EVENT may carry. */
export const MAX_REPORTED_EVENTS = 32;

/**
 * A notable moment a client observed in its own simulation. Every client simulates the same
 * match, so the relay publishes an event only once more than half of the connected players
 * reported it identically (keyed by `feedEventKey`). Ids are entity / player ids, never names.
 */
export type ReportedEvent =
  | { kind: 'structure_destroyed'; entityId: number; ownerId: PlayerId; structureType: StructureTypeId; byId: PlayerId | null }
  /** `count` = how many times this structure has changed hands this match (1, 2, ...). */
  | { kind: 'structure_captured'; entityId: number; byId: PlayerId; structureType: StructureTypeId; count: number }
  /** `count` = how many times this player has fired it this match (1, 2, ...). */
  | { kind: 'superweapon_fired'; playerId: PlayerId; count: number }
  | { kind: 'player_defeated'; playerId: PlayerId }
  | { kind: 'match_over'; winnerId: PlayerId | null };

/** Identity of a reported event: reports with the same key describe the same moment. */
export function feedEventKey(e: ReportedEvent): string {
  switch (e.kind) {
    case 'structure_destroyed':
      return `destroyed:${e.entityId}`;
    case 'structure_captured':
      return `captured:${e.entityId}:${e.count}`;
    case 'superweapon_fired':
      return `superweapon:${e.playerId}:${e.count}`;
    case 'player_defeated':
      return `defeated:${e.playerId}`;
    case 'match_over':
      return 'match_over';
  }
}

/** In-game client -> relay: events seen since the last report. */
export interface ReportEventMsg {
  type: 'REPORT_EVENT';
  events: ReportedEvent[];
}

/** Any socket (no room needed) -> relay: start receiving the public live feed. */
export interface SubscribeFeedMsg {
  type: 'SUBSCRIBE_FEED';
}

export type ClientMessage =
  | CreateRoomMsg
  | JoinRoomMsg
  | LeaveRoomMsg
  | UpdateSettingsMsg
  | SelectCountryMsg
  | SetReadyMsg
  | SubmitCommandsMsg
  | TickAckMsg
  | PingMsg
  | ChatSendMsg
  | ReportEventMsg
  | SubscribeFeedMsg;

// ---------------------------------------------------------------------------
// Server -> Client messages
// ---------------------------------------------------------------------------

export interface WelcomeMsg {
  type: 'WELCOME';
  playerId: PlayerId;
}

export interface LobbyStateMsg {
  type: 'LOBBY_STATE';
  lobby: LobbyState;
}

export interface StartMatchMsg {
  type: 'START_MATCH';
  config: MatchConfig;
}

/**
 * Lockstep heartbeat. Clients may simulate tick `tick` once received.
 * `commands` are every command executing on that tick, in canonical order.
 */
export interface TickMsg {
  type: 'TICK';
  tick: Tick;
  commands: GameCommand[];
}

/** Sent when a tick has been blocked for a while, so clients can show "waiting for…". */
export interface WaitingMsg {
  type: 'WAITING';
  tick: Tick;
  waitingFor: PlayerId[];
}

export interface DesyncMsg {
  type: 'DESYNC';
  tick: Tick;
  checksums: Record<PlayerId, number>;
  /** Sections whose hashes differ between players (empty if a client sent no parts). */
  divergedParts: StateHashPart[];
}

export type ErrorCode =
  | 'BAD_MESSAGE'
  | 'PROTOCOL_MISMATCH'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'NOT_HOST'
  | 'NOT_READY'
  | 'WRONG_PHASE'
  | 'NOT_IN_ROOM'
  | 'UNKNOWN_COUNTRY'
  | 'COUNTRY_TAKEN'
  | 'MAP_TOO_SMALL'
  | 'RATE_LIMITED';

export interface ErrorMsg {
  type: 'ERROR';
  code: ErrorCode;
  message: string;
}

export interface PongMsg {
  type: 'PONG';
  clientTime: number;
  serverTime: number;
}

/** A chat line in the current room; fromId null = system notice (joins / leaves). */
export interface ChatMessage {
  type: 'CHAT_MESSAGE';
  /** Per-room increasing id. */
  id: number;
  fromId: PlayerId | null;
  name: string;
  text: string;
  serverTime: number;
}

export interface FeedPlayer {
  name: string;
  countryId: CountryId | null;
}

/** A room as the public feed shows it. `id` is an opaque feed id, never the room code. */
export interface FeedBattle {
  id: string;
  mapId: string;
  phase: 'lobby' | 'in_game' | 'finished';
  players: FeedPlayer[];
  maxPlayers: number;
  /** Server ms; null while in the lobby. */
  startedAt: number | null;
  finishedAt: number | null;
  /** Set when finished; null on a draw or while running. */
  winner: FeedPlayer | null;
}

export type FeedEventKind =
  | 'match_started'
  | 'structure_destroyed'
  | 'structure_captured'
  | 'superweapon_fired'
  | 'player_defeated'
  | 'player_left'
  | 'match_won'
  | 'match_drawn';

export interface FeedEvent {
  /** Increasing per relay process. */
  id: number;
  /** Server ms. */
  at: number;
  battleId: string;
  mapId: string;
  kind: FeedEventKind;
  /** Who did it (attacker, capturer, firer, winner, leaver); null if unknown. */
  actor: FeedPlayer | null;
  /** Who it happened to (owner of a destroyed structure, defeated player). */
  target: FeedPlayer | null;
  structureType?: StructureTypeId;
  /** match_started: everyone in the match. */
  players?: FeedPlayer[];
}

export interface FeedStats {
  battlesInProgress: number;
  openLobbies: number;
  /** Players in an in-progress match (connected). */
  commandersInBattle: number;
  /** Sockets connected to the relay, not counting feed-only viewers. */
  commandersOnline: number;
  /** Structures destroyed since 00:00 UTC (since relay start, if later). */
  structuresRazedToday: number;
}

export interface FeedSnapshotMsg {
  type: 'FEED_SNAPSHOT';
  serverTime: number;
  stats: FeedStats;
  battles: FeedBattle[];
  /** Newest last. */
  events: FeedEvent[];
}

export interface FeedEventMsg {
  type: 'FEED_EVENT';
  event: FeedEvent;
  stats: FeedStats;
}

export interface FeedBattlesMsg {
  type: 'FEED_BATTLES';
  serverTime: number;
  stats: FeedStats;
  battles: FeedBattle[];
}

export type ServerMessage =
  | WelcomeMsg
  | LobbyStateMsg
  | StartMatchMsg
  | TickMsg
  | WaitingMsg
  | DesyncMsg
  | ErrorMsg
  | PongMsg
  | ChatMessage
  | FeedSnapshotMsg
  | FeedEventMsg
  | FeedBattlesMsg;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Omit that distributes over unions, keeping each command variant intact. */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Canonical command order within a tick. Must be identical on every peer. */
export function compareCommands(a: GameCommand, b: GameCommand): number {
  if (a.playerId !== b.playerId) return a.playerId < b.playerId ? -1 : 1;
  return a.seq - b.seq;
}
