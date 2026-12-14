/**
 * Public live-feed schema (backlog M5.2, docs/feed-schema.md): negotiation, validation and
 * down-conversion of FEED_SNAPSHOT / FEED_EVENT / FEED_BATTLES. Shared by the relay (which validates
 * what it is about to publish and down-converts it for older subscribers) and the homepage client
 * (which validates what it receives and normalises any version to the current shape).
 *
 * Pure TypeScript, no runtime deps (used by the Node relay and the browser).
 *
 * Compatibility rules (see the doc):
 * - Changes are additive: a new version only adds optional fields. Readers ignore unknown fields.
 * - A message stamped with a newer schema than the reader knows is still read (its known fields).
 * - A bad item (one battle, one event, one nation row) is dropped on its own; a message whose
 *   envelope is bad (type, serverTime, stats) is refused whole.
 */
import {
  FEED_SCHEMA_VERSION,
  type FeedBattle,
  type FeedBattlesMsg,
  type FeedEvent,
  type FeedEventKind,
  type FeedEventMsg,
  type FeedNationTally,
  type FeedPlayer,
  type FeedSnapshotMsg,
  type FeedStats,
} from './types';

export type FeedServerMsg = FeedSnapshotMsg | FeedEventMsg | FeedBattlesMsg;

/** Bounds every feed field is validated against (generous: the relay stays well inside them). */
export const FEED_LIMITS = {
  /** Nation display name: up to 4 call signs of 24 characters joined with ' & '. */
  name: 128,
  commanderName: 64,
  /** Human seats per nation (maxSeatsPerNation is 4). */
  commanders: 8,
  /** Sides per battle / event. */
  players: 16,
  battles: 64,
  events: 64,
  id: 64,
  countryId: 32,
  mapId: 64,
  structureType: 64,
  nations: 64,
} as const;

const EVENT_KINDS: ReadonlySet<FeedEventKind> = new Set<FeedEventKind>([
  'match_started',
  'structure_destroyed',
  'structure_captured',
  'superweapon_fired',
  'player_defeated',
  'player_left',
  'match_won',
  'match_drawn',
]);

const PHASES: ReadonlySet<FeedBattle['phase']> = new Set<FeedBattle['phase']>(['lobby', 'in_game', 'finished']);

/**
 * The schema the relay speaks to a subscriber that asked for `requested` (SUBSCRIBE_FEED.schema):
 * absent or junk = 1 (a client from before M5.2), newer than ours = ours.
 */
export function negotiateFeedSchema(requested: unknown): number {
  if (typeof requested !== 'number' || !Number.isInteger(requested) || requested < 1) return 1;
  return Math.min(requested, FEED_SCHEMA_VERSION);
}

/** The schema a received message claims (absent = 1). */
export function feedMessageSchema(raw: { schema?: unknown }): number {
  const s = raw.schema;
  return typeof s === 'number' && Number.isInteger(s) && s >= 1 ? s : 1;
}

// ---------------------------------------------------------------------------
// Item validators: a normalised copy (known fields only, fixed key order) or null.
// ---------------------------------------------------------------------------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max: number, min = 1): v is string => typeof v === 'string' && v.length >= min && v.length <= max;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

export function parseFeedPlayer(raw: unknown): FeedPlayer | null {
  if (!isObj(raw) || !isStr(raw.name, FEED_LIMITS.name)) return null;
  const countryId = raw.countryId === null || raw.countryId === undefined ? null : isStr(raw.countryId, FEED_LIMITS.countryId) ? raw.countryId : undefined;
  if (countryId === undefined) return null;
  const p: FeedPlayer = { name: raw.name, countryId };
  if (raw.commanders !== undefined) {
    const c = raw.commanders;
    if (!Array.isArray(c) || c.length > FEED_LIMITS.commanders || !c.every((n) => isStr(n, FEED_LIMITS.commanderName))) return null;
    p.commanders = [...(c as string[])];
  }
  return p;
}

/** A list of sides; null when it is not an array, too long, or any side is invalid. */
function parsePlayers(raw: unknown): FeedPlayer[] | null {
  if (!Array.isArray(raw) || raw.length > FEED_LIMITS.players) return null;
  const out: FeedPlayer[] = [];
  for (const r of raw) {
    const p = parseFeedPlayer(r);
    if (!p) return null;
    out.push(p);
  }
  return out;
}

/** Nullable side: null stays null, a bad side is `undefined` (invalid). */
function parseNullablePlayer(raw: unknown): FeedPlayer | null | undefined {
  if (raw === null) return null;
  return parseFeedPlayer(raw) ?? undefined;
}

const sameSide = (a: FeedPlayer, b: FeedPlayer) => a.name === b.name && a.countryId === b.countryId;

/**
 * `winners` normalised against `winner` (the schema 1 field, authoritative): absent or inconsistent
 * winners become [winner] (or [] with no winner).
 */
function normaliseWinners(winner: FeedPlayer | null, raw: unknown): FeedPlayer[] {
  const fallback = winner ? [winner] : [];
  if (raw === undefined) return fallback;
  const list = parsePlayers(raw);
  if (!list) return fallback;
  if (winner === null ? list.length !== 0 : list.length === 0 || !sameSide(list[0], winner)) return fallback;
  return list;
}

export function parseFeedBattle(raw: unknown): FeedBattle | null {
  if (!isObj(raw)) return null;
  if (!isStr(raw.id, FEED_LIMITS.id) || !isStr(raw.mapId, FEED_LIMITS.mapId)) return null;
  if (typeof raw.phase !== 'string' || !PHASES.has(raw.phase as FeedBattle['phase'])) return null;
  const players = parsePlayers(raw.players);
  if (!players || !isCount(raw.maxPlayers)) return null;
  const startedAt = raw.startedAt === null ? null : isTime(raw.startedAt) ? raw.startedAt : undefined;
  const finishedAt = raw.finishedAt === null ? null : isTime(raw.finishedAt) ? raw.finishedAt : undefined;
  const winner = parseNullablePlayer(raw.winner);
  if (startedAt === undefined || finishedAt === undefined || winner === undefined) return null;
  return {
    id: raw.id,
    mapId: raw.mapId,
    phase: raw.phase as FeedBattle['phase'],
    players,
    maxPlayers: raw.maxPlayers,
    startedAt,
    finishedAt,
    winner,
    winners: normaliseWinners(winner, raw.winners),
  };
}

export function parseFeedEvent(raw: unknown): FeedEvent | null {
  if (!isObj(raw)) return null;
  if (!isCount(raw.id) || !isTime(raw.at) || !isStr(raw.battleId, FEED_LIMITS.id) || !isStr(raw.mapId, FEED_LIMITS.mapId)) return null;
  if (typeof raw.kind !== 'string' || !EVENT_KINDS.has(raw.kind as FeedEventKind)) return null;
  const actor = parseNullablePlayer(raw.actor);
  const target = parseNullablePlayer(raw.target);
  if (actor === undefined || target === undefined) return null;
  const e: FeedEvent = { id: raw.id, at: raw.at, battleId: raw.battleId, mapId: raw.mapId, kind: raw.kind as FeedEventKind, actor, target };
  if (raw.structureType !== undefined) {
    if (!isStr(raw.structureType, FEED_LIMITS.structureType)) return null;
    e.structureType = raw.structureType;
  }
  if (raw.players !== undefined) {
    const players = parsePlayers(raw.players);
    if (!players) return null;
    e.players = players;
  }
  if (e.kind === 'match_won') e.winners = normaliseWinners(actor, raw.winners);
  return e;
}

function parseNationTally(raw: unknown): FeedNationTally | null {
  if (!isObj(raw) || !isStr(raw.countryId, FEED_LIMITS.countryId)) return null;
  if (!isCount(raw.battlesToday) || !isCount(raw.winsToday) || !isCount(raw.activeCommanders)) return null;
  return { countryId: raw.countryId, battlesToday: raw.battlesToday, winsToday: raw.winsToday, activeCommanders: raw.activeCommanders };
}

export function parseFeedStats(raw: unknown): FeedStats | null {
  if (!isObj(raw)) return null;
  const { battlesInProgress, openLobbies, commandersInBattle, commandersOnline, structuresRazedToday } = raw;
  if (![battlesInProgress, openLobbies, commandersInBattle, commandersOnline, structuresRazedToday].every(isCount)) return null;
  const stats: FeedStats = {
    battlesInProgress: battlesInProgress as number,
    openLobbies: openLobbies as number,
    commandersInBattle: commandersInBattle as number,
    commandersOnline: commandersOnline as number,
    structuresRazedToday: structuresRazedToday as number,
  };
  // Optional (M5.1); a bad list is left out (the homepage shows dashes), bad rows are dropped.
  if (Array.isArray(raw.nations) && raw.nations.length <= FEED_LIMITS.nations) {
    stats.nations = raw.nations.map(parseNationTally).filter((n): n is FeedNationTally => n !== null);
  }
  return stats;
}

function parseList<T>(raw: unknown, max: number, item: (r: unknown) => T | null): T[] | null {
  if (!Array.isArray(raw)) return null;
  return raw
    .slice(0, max)
    .map(item)
    .filter((x): x is T => x !== null);
}

/**
 * Validate a received feed message of any schema version and normalise it to the current shape
 * (FEED_SCHEMA_VERSION): known fields only, `winners` always present on battles and match_won
 * events. Returns null for anything that is not a well-formed feed message. Bad battles / events /
 * nation rows are dropped individually.
 */
export function parseFeedMessage(raw: unknown): FeedServerMsg | null {
  if (!isObj(raw)) return null;
  const schema = feedMessageSchema(raw);
  const stamp = schema > 1 ? { schema } : {};
  switch (raw.type) {
    case 'FEED_SNAPSHOT': {
      const stats = parseFeedStats(raw.stats);
      const battles = parseList(raw.battles, FEED_LIMITS.battles, parseFeedBattle);
      const events = parseList(raw.events, FEED_LIMITS.events, parseFeedEvent);
      if (!isTime(raw.serverTime) || !stats || !battles || !events) return null;
      return { type: 'FEED_SNAPSHOT', ...stamp, serverTime: raw.serverTime, stats, battles, events };
    }
    case 'FEED_EVENT': {
      const stats = parseFeedStats(raw.stats);
      const event = parseFeedEvent(raw.event);
      if (!stats || !event) return null;
      return { type: 'FEED_EVENT', ...stamp, event, stats };
    }
    case 'FEED_BATTLES': {
      const stats = parseFeedStats(raw.stats);
      const battles = parseList(raw.battles, FEED_LIMITS.battles, parseFeedBattle);
      if (!isTime(raw.serverTime) || !stats || !battles) return null;
      return { type: 'FEED_BATTLES', ...stamp, serverTime: raw.serverTime, stats, battles };
    }
    default:
      return null;
  }
}

/**
 * Strict check of an outgoing message (the relay, before publishing): null when it is valid as is,
 * else what is wrong. Valid means parseFeedMessage keeps every item.
 */
export function feedMessageProblem(msg: FeedServerMsg): string | null {
  const parsed = parseFeedMessage(msg);
  if (!parsed) return `${msg.type}: malformed envelope`;
  if ('battles' in msg && 'battles' in parsed && parsed.battles.length !== msg.battles.length) return `${msg.type}: invalid battle`;
  if ('events' in msg && 'events' in parsed && parsed.events.length !== msg.events.length) return `${msg.type}: invalid event`;
  if ((msg.stats.nations?.length ?? 0) !== (parsed.stats.nations?.length ?? 0)) return `${msg.type}: invalid nation row`;
  return null;
}

// ---------------------------------------------------------------------------
// Down-conversion for older subscribers
// ---------------------------------------------------------------------------

const v1Player = (p: FeedPlayer): FeedPlayer => ({ name: p.name, countryId: p.countryId });
const v1Nullable = (p: FeedPlayer | null) => (p ? v1Player(p) : null);

function v1Battle(b: FeedBattle): FeedBattle {
  return {
    id: b.id,
    mapId: b.mapId,
    phase: b.phase,
    players: b.players.map(v1Player),
    maxPlayers: b.maxPlayers,
    startedAt: b.startedAt,
    finishedAt: b.finishedAt,
    winner: v1Nullable(b.winner),
  };
}

function v1Event(e: FeedEvent): FeedEvent {
  const out: FeedEvent = { id: e.id, at: e.at, battleId: e.battleId, mapId: e.mapId, kind: e.kind, actor: v1Nullable(e.actor), target: v1Nullable(e.target) };
  if (e.structureType !== undefined) out.structureType = e.structureType;
  if (e.players !== undefined) out.players = e.players.map(v1Player);
  return out;
}

/**
 * A current-schema message as a subscriber of `schema` receives it: stamped with the schema for
 * 2 and later, and for 1 exactly the original shape (no stamp, no commanders, no winners).
 */
export function encodeFeedMessage(msg: FeedServerMsg, schema: number): FeedServerMsg {
  if (schema >= 2) return { ...msg, schema: Math.min(schema, FEED_SCHEMA_VERSION) };
  switch (msg.type) {
    case 'FEED_SNAPSHOT':
      return { type: msg.type, serverTime: msg.serverTime, stats: msg.stats, battles: msg.battles.map(v1Battle), events: msg.events.map(v1Event) };
    case 'FEED_EVENT':
      return { type: msg.type, event: v1Event(msg.event), stats: msg.stats };
    case 'FEED_BATTLES':
      return { type: msg.type, serverTime: msg.serverTime, stats: msg.stats, battles: msg.battles.map(v1Battle) };
  }
}
