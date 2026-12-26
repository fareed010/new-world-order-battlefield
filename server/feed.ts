/**
 * Public live feed for the homepage: which battles are running and what is happening in them.
 *
 * The relay never simulates, so in-match moments (a structure destroyed, a superweapon fired,
 * the winner) come from the players' clients via REPORT_EVENT. Every client simulates the same
 * deterministic match, so an honest client reports exactly what the others report; the relay
 * publishes a moment only once a strict majority of the nations with a connected seat reported it
 * identically (a nation votes when all of its connected seats agree). Neither one player nor one
 * nation's seats can put a made-up event on the homepage (except in a solo room, where they are the
 * whole match).
 */
import { SOCKET_OPEN, type RelaySocket } from './socket';
import { isBaseStructureId } from '../src/config/structures';
import { PLAYABLE_COUNTRY_IDS } from '../src/config/countries';
import { encodeFeedMessage, feedMessageProblem, negotiateFeedSchema, parseFeedMessage, type FeedServerMsg } from '../src/shared/feedSchema';
import {
  FEED_SCHEMA_VERSION,
  MAX_REPORTED_EVENTS,
  feedEventKey,
  type FeedBattle,
  type FeedEvent,
  type FeedNationTally,
  type FeedPlayer,
  type FeedStats,
  type MatchConfig,
  type PlayerId,
  type ReportedEvent,
} from '../src/shared/types';

/** Events kept for new subscribers. */
const RECENT_EVENTS = 40;
/** Coalesce battle-list updates (joins, ready flags...) into one push per window. */
const BATTLES_DEBOUNCE_MS = 500;
/** Most battles one FEED_SNAPSHOT / FEED_BATTLES carries (the homepage shows 9). */
export const MAX_FEED_BATTLES = 24;
/** Finished matches stay listed this long after their room closes. */
const FINISHED_VISIBLE_MS = 10 * 60_000;
/** Bound on distinct pending report keys per room (a match produces a few hundred at most). */
const MAX_PENDING_KEYS = 4000;
/** Published keys remembered per room for dedup (oldest evicted beyond this; a match makes a few hundred). */
export const MAX_PUBLISHED_KEYS = 2000;
/** Per-room token bucket for reported in-match moments on the public feed: sustained rate and burst. */
export const FEED_EVENTS_PER_S = 5;
export const FEED_EVENT_BURST = 10;
/**
 * Most structures one match adds to the daily razed stat (polish loop 48): agreed reports of a room
 * one person plays from two addresses could inflate the public counter without limit.
 */
export const MAX_RAZED_PER_MATCH = 200;
/** Ignore entity ids / counters outside this range. */
const MAX_ID = 2 ** 31 - 1;

/** Per-room feed bookkeeping, owned by the relay's Room. */
export interface RoomFeed {
  /** Opaque public id (the room code stays private: lobbies can be joined with it). */
  readonly id: string;
  startedAt: number | null;
  finishedAt: number | null;
  winner: FeedPlayer | null;
  /** Every winning nation, winner first (feed schema 2; [] on a draw or while running). */
  winners: FeedPlayer[];
  /** key -> reporter -> canonical JSON of what they reported. */
  readonly reports: Map<string, Map<PlayerId, string>>;
  /** Published keys of in-match moments (bounded: oldest evicted beyond MAX_PUBLISHED_KEYS). */
  readonly published: Set<string>;
  /** Published player_defeated / match_over keys (at most nations + 1): never evicted. */
  readonly publishedFinal: Set<string>;
  /** Pending keys each reporter opened (its share of MAX_PENDING_KEYS). */
  readonly opened: Map<PlayerId, number>;
  /**
   * The nation each reporter voted for when it reported (seats keep their nation for the match). A
   * seat that left still votes on the keys it already reported, so a departure never turns a lone
   * conflicting report into a majority.
   */
  readonly voterNations: Map<PlayerId, string>;
  /** Token bucket for rate-limited feed events (FEED_EVENTS_PER_S, FEED_EVENT_BURST). */
  tokens: number;
  tokensAt: number;
  /** Destroyed structures this match added to the daily razed stat (at most MAX_RAZED_PER_MATCH). */
  razedCounted: number;
}

export function newRoomFeed(id: string): RoomFeed {
  return {
    id,
    startedAt: null,
    finishedAt: null,
    winner: null,
    winners: [],
    reports: new Map(),
    published: new Set(),
    publishedFinal: new Set(),
    opened: new Map(),
    voterNations: new Map(),
    tokens: FEED_EVENT_BURST,
    tokensAt: 0,
    razedCounted: 0,
  };
}

/** Spend one of the room's feed tokens (refilled at FEED_EVENTS_PER_S up to FEED_EVENT_BURST). */
export function takeFeedToken(feed: RoomFeed, now = Date.now()): boolean {
  feed.tokens = Math.min(FEED_EVENT_BURST, feed.tokens + (Math.max(0, now - feed.tokensAt) * FEED_EVENTS_PER_S) / 1000);
  feed.tokensAt = now;
  if (feed.tokens < 1) return false;
  feed.tokens -= 1;
  return true;
}

/** What the feed needs to know about a room (kept separate from the relay's Room type). */
export interface FeedRoomView {
  feed: RoomFeed;
  /** Lobby phase; anything but 'waiting' counts as a match (started or over). */
  phase: 'waiting' | 'in_game' | 'finished';
  mapId: string;
  maxPlayers: number;
  /** Seats (lobby players): counted in stats (commandersInBattle counts seats, not nations). */
  players: Array<{ id: PlayerId; name: string; countryId: string | null; connected: boolean }>;
  /** Once started: the match's nations as the feed shows them (nationFeedPlayers), slot order. */
  nations: FeedPlayer[] | null;
}

const isPlayerId = (v: unknown): v is PlayerId => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isEntityId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= MAX_ID;

/** Validate one untrusted report; returns a normalised copy (fixed key order) or null. */
export function sanitizeReport(raw: unknown, rosterIds: ReadonlySet<PlayerId>): ReportedEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const inRoster = (v: unknown): v is PlayerId => isPlayerId(v) && rosterIds.has(v);
  switch (o.kind) {
    case 'structure_destroyed': {
      if (!isEntityId(o.entityId) || !inRoster(o.ownerId)) return null;
      if (typeof o.structureType !== 'string' || !isBaseStructureId(o.structureType)) return null;
      const byId = o.byId === null || o.byId === undefined ? null : inRoster(o.byId) && o.byId !== o.ownerId ? o.byId : undefined;
      if (byId === undefined) return null;
      return { kind: 'structure_destroyed', entityId: o.entityId, ownerId: o.ownerId, structureType: o.structureType, byId };
    }
    case 'structure_captured':
      if (!isEntityId(o.entityId) || !inRoster(o.byId)) return null;
      if (typeof o.structureType !== 'string' || !isBaseStructureId(o.structureType)) return null;
      if (!Number.isInteger(o.count) || (o.count as number) < 1 || (o.count as number) > 10_000) return null;
      return { kind: 'structure_captured', entityId: o.entityId, byId: o.byId, structureType: o.structureType, count: o.count as number };
    case 'superweapon_fired':
      if (!inRoster(o.playerId) || !Number.isInteger(o.count) || (o.count as number) < 1 || (o.count as number) > 10_000) return null;
      return { kind: 'superweapon_fired', playerId: o.playerId, count: o.count as number };
    case 'player_defeated':
      if (!inRoster(o.playerId)) return null;
      return { kind: 'player_defeated', playerId: o.playerId };
    case 'match_over': {
      const winnerId = o.winnerId === null ? null : inRoster(o.winnerId) ? o.winnerId : undefined;
      if (winnerId === undefined) return null;
      // winnerIds (design (h)): nation ids only, unique, at most the nation count; normalised sorted.
      // Absent (an older client): the single winner, or none on a draw.
      let winnerIds: PlayerId[];
      if (o.winnerIds === undefined) winnerIds = winnerId === null ? [] : [winnerId];
      else {
        if (!Array.isArray(o.winnerIds) || o.winnerIds.length > rosterIds.size) return null;
        if (!o.winnerIds.every(inRoster)) return null;
        winnerIds = [...new Set(o.winnerIds as PlayerId[])].sort();
        if (winnerIds.length !== o.winnerIds.length) return null;
      }
      // Consistent with winnerId: a draw names no winner, a win names winnerId among the winners.
      if (winnerId === null ? winnerIds.length !== 0 : !winnerIds.includes(winnerId)) return null;
      return { kind: 'match_over', winnerId, winnerIds };
    }
    default:
      return null;
  }
}

/** Kinds whose keys are bounded by the roster (nations + 1): never refused by the pending-key cap. */
const UNCAPPED_KINDS: ReadonlySet<ReportedEvent['kind']> = new Set(['player_defeated', 'match_over']);

/**
 * Count one seat's report (design (h): the tally is per NATION). `connected` maps every voting seat
 * (connected, not inside its disconnect grace) to its nation. A nation votes for a payload only once
 * all of its voting seats reported it identically; an event is published once a strict majority of
 * the nations with a voting seat vote for it, so extra seats (or tabs) in one nation add no weight.
 * structure_destroyed may disagree only on `byId` (clients attribute a kill only when it is
 * unambiguous in the frame they saw it): once every voting seat has reported and no full payload has
 * a majority, nations vote on the payload with byId null.
 *
 * Pending keys are bounded per room (MAX_PENDING_KEYS) and per reporter (an equal share of that
 * bound), so one seat flooding made-up keys cannot stop other seats' reports from being counted;
 * player_defeated / match_over keys (at most nations + 1) are always accepted, and once published
 * they are remembered for the whole match (never evicted from the dedup memory).
 */
export function tallyReport(
  feed: RoomFeed,
  reporter: PlayerId,
  event: ReportedEvent,
  connected: ReadonlyMap<PlayerId, string>,
): ReportedEvent | null {
  const key = recordVote(feed, reporter, event, connected);
  return key === null ? null : evaluateKey(feed, key, connected);
}

/** Whether a key was already published (roster-bounded keys are remembered for the whole match). */
function isPublished(feed: RoomFeed, key: string): boolean {
  return feed.published.has(key) || feed.publishedFinal.has(key);
}

/** Record one seat's report; returns its key, or null when it was refused or already counted. */
export function recordVote(
  feed: RoomFeed,
  reporter: PlayerId,
  event: ReportedEvent,
  connected: ReadonlyMap<PlayerId, string>,
): string | null {
  const key = feedEventKey(event);
  if (isPublished(feed, key)) return null;
  let votes = feed.reports.get(key);
  if (!votes) {
    if (!UNCAPPED_KINDS.has(event.kind)) {
      const quota = Math.max(1, Math.floor(MAX_PENDING_KEYS / Math.max(1, connected.size)));
      if (feed.reports.size >= MAX_PENDING_KEYS || (feed.opened.get(reporter) ?? 0) >= quota) return null;
      feed.opened.set(reporter, (feed.opened.get(reporter) ?? 0) + 1);
    }
    votes = new Map();
    feed.reports.set(key, votes);
  }
  if (votes.has(reporter)) return null;
  votes.set(reporter, JSON.stringify(event));
  const nation = connected.get(reporter);
  if (nation !== undefined) feed.voterNations.set(reporter, nation);
  return key;
}

/**
 * Decide one pending key against the current voters (`connected`, as in tallyReport). Returns the
 * agreed event (and marks the key published) or null while it is still undecided. Also called for
 * every pending key when a voter leaves or goes away (evaluatePending): a decision that only waited
 * on that seat is taken then.
 */
export function evaluateKey(feed: RoomFeed, key: string, connected: ReadonlyMap<PlayerId, string>): ReportedEvent | null {
  const votes = feed.reports.get(key);
  if (!votes || votes.size === 0 || isPublished(feed, key)) return null;
  const kind = (JSON.parse(votes.values().next().value as string) as ReportedEvent).kind;

  // Voting seats per nation.
  const nations = new Map<string, PlayerId[]>();
  for (const [seat, nation] of connected) {
    const seats = nations.get(nation) ?? [];
    seats.push(seat);
    nations.set(nation, seats);
  }
  // A nation with no voting seat left keeps the votes its departed seats (left, or inside their
  // grace) already cast on this key: otherwise a departure would hand the decision to whoever
  // disagreed with them (a forged match_over, say). A nation that still has a voting seat is
  // represented by its voting seats only, as before.
  const live = new Set(nations.keys());
  for (const seat of votes.keys()) {
    if (connected.has(seat)) continue;
    const nation = feed.voterNations.get(seat);
    if (nation === undefined || live.has(nation)) continue;
    const seats = nations.get(nation) ?? [];
    seats.push(seat);
    nations.set(nation, seats);
  }
  if (nations.size === 0) return null;
  const need = Math.floor(nations.size / 2) + 1;
  /** Each nation's vote (all its voting seats reported the same projected payload), counted. */
  const tally = (project: (json: string) => string): string | null => {
    const count = new Map<string, number>();
    for (const seats of nations.values()) {
      if (!seats.every((s) => votes.has(s))) continue;
      const jsons = new Set(seats.map((s) => project(votes.get(s)!)));
      if (jsons.size !== 1) continue;
      const [json] = jsons;
      count.set(json, (count.get(json) ?? 0) + 1);
    }
    for (const [json, n] of count) if (n >= need) return json;
    return null;
  };

  let winner = tally((json) => json);
  const everyoneReported = [...connected.keys()].every((s) => votes.has(s));
  if (!winner && kind === 'structure_destroyed' && everyoneReported) {
    winner = tally((json) => JSON.stringify({ ...(JSON.parse(json) as ReportedEvent), byId: null }));
  }
  if (!winner) return null;
  const capped = !UNCAPPED_KINDS.has(kind);
  closeKey(feed, key, capped);
  if (!capped) {
    // Roster-bounded (nations + 1 keys per match): never forgotten, so no flood of other keys can
    // make a player_defeated / match_over publishable again.
    feed.publishedFinal.add(key);
  } else {
    feed.published.add(key);
    // Bounded dedup memory: forget the oldest published keys (Sets iterate in insertion order).
    if (feed.published.size > MAX_PUBLISHED_KEYS) {
      for (const old of feed.published) {
        feed.published.delete(old);
        if (feed.published.size <= MAX_PUBLISHED_KEYS) break;
      }
    }
  }
  return JSON.parse(winner) as ReportedEvent;
}

/** Re-decide every pending key against the current voters (a voter left or went away). */
export function evaluatePending(feed: RoomFeed, connected: ReadonlyMap<PlayerId, string>): ReportedEvent[] {
  const agreed: ReportedEvent[] = [];
  for (const key of [...feed.reports.keys()]) {
    const e = evaluateKey(feed, key, connected);
    if (e) agreed.push(e);
  }
  return agreed;
}

/** Forget a pending key, giving its opener's quota back. */
function closeKey(feed: RoomFeed, key: string, quotaCounted: boolean): void {
  const votes = feed.reports.get(key);
  if (!votes) return;
  feed.reports.delete(key);
  if (!quotaCounted) return;
  const [opener] = votes.keys();
  const n = opener === undefined ? 0 : feed.opened.get(opener) ?? 0;
  if (n > 1) feed.opened.set(opener!, n - 1);
  else if (opener !== undefined) feed.opened.delete(opener);
}

export { MAX_REPORTED_EVENTS };

interface FinishedBattle {
  battle: FeedBattle;
  expiresAt: number;
}

/** Subscribers, recent events and stats. One per relay process. */
export class LiveFeed {
  /** Subscriber -> the feed schema it is sent (negotiateFeedSchema). */
  private readonly subscribers = new Map<RelaySocket, number>();
  private readonly recent: FeedEvent[] = [];
  private readonly finished: FinishedBattle[] = [];
  private nextId = 1;
  private razedDay = '';
  private razed = 0;
  /** Per playable nation, since 00:00 UTC (reset with razed): matches started and agreed wins. */
  private nationBattles = new Map<string, number>();
  private nationWins = new Map<string, number>();
  private battlesTimer: NodeJS.Timeout | null = null;
  /**
   * Stats and battles of the last FEED_BATTLES (or null after a new subscription): an unchanged list is
   * not pushed again (polish loop 66: every lobby PING update pushed the same list to every homepage).
   */
  private lastBattlesKey: string | null = null;

  /** `canSend`: false for a socket past the relay's send-buffer cap (polish loop 66: feed sends skipped it). */
  constructor(
    private readonly rooms: () => Iterable<FeedRoomView>,
    private readonly onlineCount: () => number,
    private readonly canSend: (ws: RelaySocket) => boolean = () => true,
  ) {}

  get viewerCount(): number {
    return this.subscribers.size;
  }

  /** `requestedSchema`: SUBSCRIBE_FEED.schema, untrusted (absent = a schema 1 client). */
  subscribe(ws: RelaySocket, requestedSchema?: unknown): void {
    // Already subscribed: no second snapshot (each one walks every room and costs a multi-KB reply).
    if (this.subscribers.has(ws)) return;
    const schema = negotiateFeedSchema(requestedSchema);
    this.subscribers.set(ws, schema);
    this.lastBattlesKey = null;
    this.send(ws, schema, { type: 'FEED_SNAPSHOT', serverTime: Date.now(), stats: this.stats(), battles: this.battles(), events: this.recent });
  }

  unsubscribe(ws: RelaySocket): void {
    this.subscribers.delete(ws);
  }

  isSubscriber(ws: RelaySocket): boolean {
    return this.subscribers.has(ws);
  }

  /**
   * Publish a moment. `room` supplies battle id and map. With `rateLimited`, the room's token bucket
   * must have a token or the event is dropped (reported in-match moments); `countRazed: false` keeps a
   * destroyed structure out of the daily stat (rooms with fewer than two voting nations), and one
   * match counts at most MAX_RAZED_PER_MATCH. `gate`, when
   * given, is asked after the room's bucket allowed the event and may still refuse it (rooms with one
   * voting nation spend the relay's per-address and global lifecycle tokens too).
   * Returns whether the event was published.
   */
  publish(
    room: FeedRoomView,
    e: Omit<FeedEvent, 'id' | 'at' | 'battleId' | 'mapId'>,
    opts: { rateLimited?: boolean; countRazed?: boolean; now?: number; gate?: () => boolean } = {},
  ): boolean {
    if (opts.rateLimited && !takeFeedToken(room.feed, opts.now)) return false;
    if (opts.gate && !opts.gate()) return false;
    if (e.kind === 'structure_destroyed' && opts.countRazed !== false && room.feed.razedCounted < MAX_RAZED_PER_MATCH) {
      this.rollDay();
      this.razed++;
      room.feed.razedCounted++;
    }
    const event: FeedEvent = { id: this.nextId++, at: Date.now(), battleId: room.feed.id, mapId: room.mapId, ...e };
    this.recent.push(event);
    if (this.recent.length > RECENT_EVENTS) this.recent.splice(0, this.recent.length - RECENT_EVENTS);
    this.broadcast({ type: 'FEED_EVENT', event, stats: this.stats() });
    return true;
  }

  /**
   * A finished match the relay counts (backlog M5.1; polish loop 21: at its agreed result, not at its
   * start, see the relay's TALLY_MIN_MATCH_TICKS): every playable nation in it fought one more battle
   * today. Each nation counts once per match, however many seats it has. Counts only: nothing names a
   * player.
   */
  battleFought(countryIds: Iterable<string | null>): void {
    this.rollDay();
    for (const id of new Set(countryIds)) {
      if (id !== null && isTallied(id)) this.nationBattles.set(id, (this.nationBattles.get(id) ?? 0) + 1);
    }
  }

  /**
   * An agreed match_over (a strict majority of voting nations; see tallyReport): credit each winning
   * nation once. The caller skips rooms with fewer than two voting nations or client addresses, and
   * short matches, so the public tally cannot be farmed from solo or self-played rooms.
   */
  matchWon(countryIds: Iterable<string | null>): void {
    this.rollDay();
    for (const id of new Set(countryIds)) {
      if (id !== null && isTallied(id)) this.nationWins.set(id, (this.nationWins.get(id) ?? 0) + 1);
    }
  }

  /** A room was created / changed / started / finished: push the battle list soon. */
  battlesChanged(): void {
    if (this.battlesTimer || this.subscribers.size === 0) return;
    this.battlesTimer = setTimeout(() => {
      this.battlesTimer = null;
      // A timer callback: an uncaught throw would end the relay process and every match on it.
      try {
        const stats = this.stats();
        const battles = this.battles();
        const key = JSON.stringify([stats, battles]);
        if (key === this.lastBattlesKey) return;
        this.lastBattlesKey = key;
        this.broadcast({ type: 'FEED_BATTLES', serverTime: Date.now(), stats, battles });
      } catch (err) {
        console.error('[relay] feed battles error', err);
      }
    }, BATTLES_DEBOUNCE_MS);
  }

  /** Last commandersOnline seen by onlineTick(). */
  private lastOnline = -1;

  /**
   * Called on the relay heartbeat (every few seconds): when the number of commanders online changed
   * since the last tick, push fresh stats (debounced like any battle change). Connections themselves
   * never push (a connect loop must not fan out), so Home's ONLINE count is at most a heartbeat stale.
   */
  onlineTick(): void {
    const online = Math.max(0, this.onlineCount() - this.subscribers.size);
    if (online === this.lastOnline) return;
    const first = this.lastOnline < 0;
    this.lastOnline = online;
    if (!first) this.battlesChanged();
  }

  /** A room is closing: keep a finished match visible for a while. */
  roomClosed(room: FeedRoomView): void {
    if (room.feed.finishedAt !== null) {
      this.finished.push({ battle: toBattle(room), expiresAt: Date.now() + FINISHED_VISIBLE_MS });
      if (this.finished.length > 10) this.finished.shift();
    }
    this.battlesChanged();
  }

  /** Cancel the pending battle-list push (tests dispose the relay between cases). */
  dispose(): void {
    if (this.battlesTimer) clearTimeout(this.battlesTimer);
    this.battlesTimer = null;
  }

  stats(): FeedStats {
    this.rollDay();
    let battlesInProgress = 0;
    let openLobbies = 0;
    let commandersInBattle = 0;
    const active = new Map<string, number>();
    for (const r of this.rooms()) {
      if (r.phase === 'waiting') openLobbies++;
      else if (r.feed.finishedAt === null) {
        battlesInProgress++;
        for (const p of r.players) {
          if (!p.connected) continue;
          commandersInBattle++;
          if (p.countryId !== null && isTallied(p.countryId)) active.set(p.countryId, (active.get(p.countryId) ?? 0) + 1);
        }
      }
    }
    const nations: FeedNationTally[] = PLAYABLE_COUNTRY_IDS.map((countryId) => ({
      countryId,
      battlesToday: this.nationBattles.get(countryId) ?? 0,
      winsToday: this.nationWins.get(countryId) ?? 0,
      activeCommanders: active.get(countryId) ?? 0,
    }));
    return {
      battlesInProgress,
      openLobbies,
      commandersInBattle,
      commandersOnline: Math.max(0, this.onlineCount() - this.subscribers.size),
      structuresRazedToday: this.razed,
      nations,
    };
  }

  /**
   * Running and recently finished matches, at most MAX_FEED_BATTLES. Waiting rooms are left out:
   * they are private unless listed (the lobby browser lists those) and only counted in
   * stats().openLobbies, so a lobby's player names never reach the public feed.
   */
  battles(): FeedBattle[] {
    const now = Date.now();
    for (let i = this.finished.length - 1; i >= 0; i--) if (this.finished[i].expiresAt <= now) this.finished.splice(i, 1);
    const order = { in_game: 0, lobby: 1, finished: 2 } as const;
    const live = [...this.rooms()].filter((r) => r.phase !== 'waiting').map(toBattle);
    return [...live, ...this.finished.map((f) => f.battle)]
      .sort((a, b) => order[a.phase] - order[b.phase] || (a.startedAt ?? 0) - (b.startedAt ?? 0))
      .slice(0, MAX_FEED_BATTLES);
  }

  private rollDay(): void {
    const day = new Date().toISOString().slice(0, 10);
    if (day !== this.razedDay) {
      this.razedDay = day;
      this.razed = 0;
      this.nationBattles.clear();
      this.nationWins.clear();
    }
  }

  private send(ws: RelaySocket, schema: number, msg: FeedServerMsg): void {
    const valid = ws.readyState === SOCKET_OPEN && this.canSend(ws) ? checked(msg) : null;
    if (valid) ws.send(JSON.stringify(encodeFeedMessage(valid, schema)));
  }

  private broadcast(msg: FeedServerMsg): void {
    if (this.subscribers.size === 0) return;
    const valid = checked(msg);
    if (!valid) return;
    // Encode once per schema version in use.
    const data = new Map<number, string>();
    for (const [ws, schema] of this.subscribers) {
      if (ws.readyState !== SOCKET_OPEN || !this.canSend(ws)) continue;
      let json = data.get(schema);
      if (json === undefined) data.set(schema, (json = JSON.stringify(encodeFeedMessage(valid, schema))));
      ws.send(json);
    }
  }
}

/**
 * Validate an outgoing feed message against the public schema (docs/feed-schema.md) before it is
 * sent. The relay builds it from sanitised data, so a problem is a relay bug: it is logged and the
 * offending items are dropped (parseFeedMessage) rather than sent to every homepage; a message whose
 * envelope is broken is not sent at all.
 */
function checked(msg: FeedServerMsg): FeedServerMsg | null {
  const problem = feedMessageProblem(msg);
  if (problem === null) return msg;
  console.error(`[feed] schema v${FEED_SCHEMA_VERSION}: ${problem}; dropping the invalid items`);
  return parseFeedMessage(msg);
}

/** Nations the public per-nation tally covers: the playable ones (src/config), never free text. */
const TALLIED: ReadonlySet<string> = new Set(PLAYABLE_COUNTRY_IDS);
function isTallied(countryId: string): boolean {
  return TALLIED.has(countryId);
}

export function feedPlayer(p: { name: string; countryId: string | null }): FeedPlayer {
  return { name: p.name, countryId: p.countryId };
}

/**
 * The match's nations as the public feed shows them (feed schema 2): name, country and the call
 * signs of the nation's human seats in join order ([] for an AI nation). Keyed by nation id, in slot
 * order. Seat ids never leave the relay.
 */
export function nationFeedPlayers(config: Pick<MatchConfig, 'players' | 'seats'>): Map<PlayerId, FeedPlayer> {
  const out = new Map<PlayerId, FeedPlayer>();
  for (const n of [...config.players].sort((a, b) => a.slot - b.slot)) {
    let commanders: string[];
    if (config.seats) {
      commanders = config.seats
        .filter((s) => s.nationId === n.id && s.kind === 'human' && !s.vacant)
        .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((s) => s.name);
    } else commanders = n.control === 'ai' ? [] : [n.name];
    out.set(n.id, { name: n.name, countryId: n.countryId, commanders });
  }
  return out;
}

/**
 * Every winning nation for the feed, `winnerId` (the sim's lowest-index winner) first, then the rest
 * in slot order, so winner = winners[0].
 */
export function feedWinners(nations: ReadonlyMap<PlayerId, FeedPlayer>, winnerId: PlayerId | null, winnerIds: readonly PlayerId[]): FeedPlayer[] {
  if (winnerId === null) return [];
  const ids = new Set(winnerIds);
  ids.add(winnerId);
  const out: FeedPlayer[] = [];
  const first = nations.get(winnerId);
  if (first) out.push(first);
  for (const [id, p] of nations) if (id !== winnerId && ids.has(id)) out.push(p);
  return out;
}

function toBattle(r: FeedRoomView): FeedBattle {
  const phase = r.phase === 'waiting' ? 'lobby' : r.feed.finishedAt !== null ? 'finished' : 'in_game';
  return {
    id: r.feed.id,
    mapId: r.mapId,
    phase,
    players: r.nations ?? r.players.map(feedPlayer),
    maxPlayers: r.maxPlayers,
    startedAt: r.feed.startedAt,
    finishedAt: r.feed.finishedAt,
    winner: r.feed.winner,
    winners: r.feed.winners,
  };
}
