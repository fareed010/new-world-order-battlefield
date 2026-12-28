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
 *     With partnerMode 'bonus' (M2.9) a nation's President may SELECT_PARTNER from the nation's
 *     eligible partners (src/config/blocs.ts, non-exclusive); START_MATCH gives every nation its pick
 *     or DOMESTIC_PARTNER as `partnerId`. With 'off' (the default) the config carries no partnerIds.
 *  3. Generate a shared uint32 matchSeed once everyone is ready and send START_MATCH.
 *  4. Lockstep relay: collect each connected client's SUBMIT_COMMANDS for tick N,
 *     then broadcast one TICK N bundle (canonically ordered) to everyone.
 *  5. Flush-time role mirror (M2.7): while flushing tick N the relay walks the sorted bundle and
 *     drops commands none of the issuing seat's roles may send (COMMAND_ROLE_MASK, FORBIDDEN_ROLE),
 *     applying ASSIGN_ROLE / CLAIM_VACANT_ROLE / SEAT_LEFT to its copy of the seats with the sim's
 *     own reducer (reduceRoles). A seat that leaves mid-match gets a `#relay` SEAT_LEFT at the next
 *     tick, so its roles pass to an heir on every client at the same tick.
 *  6. Abuse controls (M2.8): a per-client token bucket on lobby mutations (RATE_LIMITED); chat on
 *     'all' / 'nation' / direct `{to}` channels and render-only map pings; DESYNC sent only to the
 *     seats that disagree with a majority of nations; and a disconnect grace: a seat whose socket
 *     drops mid-match is still waited on for `disconnectGraceMs`, and a REJOIN with its reconnect
 *     token inside the grace takes the seat id back (resending missed ticks) so lockstep resumes.
 *     After the grace the seat leaves as before (`#relay` SEAT_LEFT).
 *  7. Player flows (docs/player-flows.md): LobbyState.minNations tells clients the start floor.
 *     Open-match list, opt-in only: a room appears in MATCH_LIST only while its host set
 *     `settings.listed` (quick-play rooms are listed by default). Entries never carry the room code
 *     or player ids: a per-listing opaque `listingId` (new on every re-list) is what JOIN_LISTED
 *     takes. LIST_MATCHES has its own token bucket (LIST_BUCKET_CAPACITY / LIST_REFILL_MS), at most
 *     MAX_LISTED_MATCHES entries, one per host address. QUICK_PLAY joins the best listed open room
 *     (quick-play rooms first) or creates one, atomically. REGROUP (after the finish) opens a waiting room with the same
 *     settings and sends REGROUP_OFFER to the match's still-connected seats.
 *     The client address used for KICK bans comes from server/address.ts (proxy headers trusted only
 *     on Fly or with TRUST_PROXY=1).
 *
 * The server never simulates the game; it only orders and relays player intent. The one exception
 * the design allows is the role mirror above: seats' roles and active flags, nothing else.
 */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { SOCKET_OPEN, type RelaySocket } from './socket';
import { fieldsOf, isWhole, oneOf, parseInbound, textOf, type Inbound, type InboundOf } from './inbound';
import { SeatBook, type NationSet, type PersonMap, type PersonMaps, type PersonSet, type SeatMap, type SeatSet } from './seatBook';
import { BLOCK_BUDGET_FACTOR, addressBlockKey, addressKey } from './address';
import { MAX_UNITS_PER_COMMAND } from '../src/engine/constants';
import { COUNTRY_IDS, isCountryId, isPartnerId, isPlayableCountryId } from '../src/config/countries';
import { blocOf, isPartnerEligible } from '../src/config/blocs';
import {
  ALL_ROLES,
  CABINET_ROLES,
  MAX_SEATS_PER_NATION,
  ROLE_PRESIDENT,
  commandAllowed,
  effectiveRoles,
  isRoleCommand,
  isRoleMask,
  isSingleRole,
  maxClaimable,
  reduceIdle,
  reduceRoles,
  roleSetOf,
  IDLE_CHECK_TICKS,
  type RoleSeat,
  type RoleSet,
} from '../src/shared/roles';
import { QUICK_TEXT, isQuickId } from '../src/shared/talk';
import { SIM_CONTENT_HASH, matchesContentHash } from '../src/shared/contentHash';
import { aiDisplayName } from '../src/shared/aiNames';
import { JOIN_UNTIL_TICK, SEATS_PER_SIDE, getTheatre, matchConfigFor, validShares, type TheatreDefinition } from '../src/config/theatre';
import { filterWords, isReservedName, nameKey, oneAlphabet } from './wordFilter';
import { CRISIS_GRACE_MS, CRISIS_STALL_MS, crisisGrace, crisisPatience, probationMs, crisisSettings, crisisTheatre, isTheatreMap, settleChairs, sideFor, votesNeeded, CABINET_VOTE_FROM, chargeCredit, failedOften, inheritLine, rejoinLine, spendCredit, newCredit, newOrderBudget, renewCredit, takeOrderBytes, heldTooLong, newTrial, passesTrial, TRIAL_BEHIND, type Credit, type Line, type Pace, type Person, type Trial } from './crisis';
import { DEFAULT_MAP_ID, getMapCatalogEntry, isMapId } from '../src/config/maps/catalog';
import {
  LiveFeed,
  MAX_REPORTED_EVENTS,
  feedPlayer,
  feedWinners,
  nationFeedPlayers,
  newRoomFeed,
  sanitizeReport,
  tallyReport,
  evaluatePending,
  type FeedRoomView,
  type RoomFeed,
} from './feed';
import {
  CHAT_MAX_LENGTH,
  CHAT_MAX_PER_WINDOW,
  CHAT_WINDOW_MS,
  DISCONNECT_GRACE_MS,
  PARKED_HOLD_MS,
  type ChatMessage,
  STATE_HASH_INTERVAL_TICKS,
  ACK_WINDOW_TICKS,
  RESUME_LATE_SLACK_TICKS,
  STOP_WAITING_AFTER_MS,
  CATCH_UP_STOP_WAITING_AFTER_MS,
  STATE_HASH_PARTS,
  type StateHashPart,
  COMMAND_TYPES,
  DIPLOMACY_COMMAND_TYPES,
  RELAY_COMMAND_TYPES,
  ROOM_DIPLOMACY_SETTINGS,
  PARTNER_MODES,
  DOMESTIC_PARTNER,
  DEFAULT_INPUT_DELAY_TICKS,
  SIM_HASH_PART_COUNT,
  aiSeatIdOf,
  hashPartCount,
  isAIDifficultyId,
  MAX_COMMANDS_PER_TICK,
  MAX_COMMAND_BYTES_PER_TICK,
  MAX_COMMAND_IDS_PER_TICK,
  commandIdCount,
  keepLatestHeld,
  PROTOCOL_VERSION,
  TOO_MANY_BATTLES,
  ROOM_MOVE_TYPES,
  RELAY_SEAT_ID,
  TICK_RATE_HZ,
  compareCommands,
  nationIdOf,
  type AINationSetting,
  type BlocPreview,
  type ClientMessage,
  type CodeStatus,
  type CountryId,
  type ErrorCode,
  type GameCommand,
  type GameCommandInput,
  type LobbyPlayer,
  type LobbyState,
  type MatchConfig,
  type MatchSeat,
  type MatchOutcome,
  type OpenMatch,
  type PlayerId,
  type RemovedBy,
  type RelayCommandType,
  type ReportedEvent,
  type RoomSettings,
  type SeatWish,
  type ServerMessage,
  type Tick,
  type TickMsg,
  type ChatChannel,
  MAP_MARKS,
  MAP_PING_MAX_COORD,
} from '../src/shared/types';

/** The relay never plans further ahead than this: beyond it a match slows down rather than answer later still. */
export const MAX_INPUT_DELAY_TICKS = 14;
/**
 * Quick play: how long somebody who is ready waits for a seat that is not. A newcomer is made ready after 3 s by
 * his page, so a minute is for people who choose by hand. Every page shows it counting down (LobbyStateMsg.heldUp).
 */
export const HELD_UP_MS = 60_000;
/** Quick play does not lead back to a room for this long after leaving it... */
export const LEFT_ROOM_MS = 120_000;
/** ...unless it was left sooner than this after sitting down: a search called off and started again. */
const LEFT_SOON_MS = 10_000;
/** On top of the round trip: a frame until the page runs a tick, and a message that comes a little late. */
const INPUT_DELAY_MARGIN_MS = 50;
/** World Crisis: marks on the map in CHAT_WINDOW_MS. Elsewhere one mark is sent once for every allied nation, so there more must fit. */
const CRISIS_MARKS_MAX = 3;

/**
 * How many ticks ahead commands are scheduled, from the round trips the seats reported (null = not yet).
 * A page answers tick N with its commands for N + delay, so a delay shorter than the slowest round trip
 * holds the whole match back: 3 ticks over a 300 ms line gave 9 ticks a second instead of 20.
 */
export function inputDelayFor(pingsMs: readonly (number | null)[]): number {
  const worst = Math.max(0, ...pingsMs.map((ms) => ms ?? 0));
  const ticks = Math.ceil(((worst + INPUT_DELAY_MARGIN_MS) * TICK_RATE_HZ) / 1000);
  return Math.min(MAX_INPUT_DELAY_TICKS, Math.max(DEFAULT_INPUT_DELAY_TICKS, ticks));
}

/** During a match: how often the delay is reviewed, how long lines must be better before it comes down a tick, and how soon the next. */
const DELAY_REVIEW_TICKS = TICK_RATE_HZ / 2;
const DELAY_CALM_MS = 20_000;
const DELAY_STEP_DOWN_MS = 4000;
/** The pace is judged over this many ticks; below this share of real time the seat waited for most is named (TICK.slow). */
const PACE_WINDOW_TICKS = 2 * TICK_RATE_HZ;
const SLOW_PACE = 0.85;
/** Fewer waits than this in a window are one long stop (a page loading, a frozen tab), which WAITING tells of. */
const SLOW_WAITS = 6;

export interface RelayOptions {
  /** Minimum nations (and so players) before a match may start (1..8). */
  minPlayers: number;
  /**
   * Which countries' nations humans may join. Defaults to the config's isPlayableCountryId (backlog
   * M4.1: PLAYABLE_COUNTRY_IDS). Mechanics tests widen it to every defined country.
   */
  isPlayable?: (countryId: CountryId) => boolean;
  /** Diagnostic log lines (FORBIDDEN_ROLE drops). Defaults to console.warn; tests collect them. */
  log?: (line: string) => void;
  /** Clock (ms) for rate limits and the disconnect grace. Defaults to Date.now; tests use a fake. */
  now?: () => number;
  /**
   * How long a seat whose socket dropped mid-match is held for REJOIN (M2.8). 0 = no grace (the seat
   * leaves at once). Defaults to DISCONNECT_GRACE_MS. Expiry is checked on every sweep() (heartbeat() runs one too).
   */
  disconnectGraceMs?: number;
  /**
   * How long a running match may stay blocked on one tick before the seats it waits on (connected,
   * not in their grace, not submitted) are treated like dropped sockets: they enter the disconnect
   * grace (REJOIN still works) and then leave. Catches tabs whose JS is frozen while the browser still
   * answers pings. 0 = off. Defaults to STALL_MS. Checked on every sweep().
   */
  stallMs?: number;
  /**
   * After its disconnect grace runs out mid-match, a seat whose squad still has a connected human is
   * parked instead of leaving (playtest 6: a laptop that slept 50 s lost its seat for good while its
   * nation stayed on the field): lockstep stops waiting on it (connected: false, no SEAT_LEFT yet) and
   * a REJOIN with its token still takes the seat back for this long; then SEAT_LEFT. 0 = off.
   * Defaults to PARKED_HOLD_MS.
   */
  parkedHoldMs?: number;
  /** The same two deadlines in a running World Crisis (server/crisis.ts), where the bots take over at once. */
  crisisGraceMs?: number;
  crisisStallMs?: number;
  /** Admit rooms on the test theatre 'proving' (checks only). */
  testTheatres?: boolean;
  /** Lobby mutation token bucket (M2.8). Defaults to LOBBY_BUCKET_CAPACITY per LOBBY_BUCKET_WINDOW_MS. */
  lobbyRateLimit?: { capacity: number; windowMs: number };
  /** LIST_MATCHES bucket (docs/player-flows.md 4.3): capacity, and ms per refilled token. */
  listRateLimit?: { capacity: number; refillMs: number };
  /**
   * Polish loop 69: LIST_MATCHES and QUICK_PLAY read a memoised view of the listings, rebuilt only
   * once something changed and at most once per this many ms (each request scanned and sorted every
   * listed room, so a few dozen addresses could stall the relay). Defaults to LIST_CACHE_MS; 0 =
   * rebuilt on every change (tests that read the list right after a change).
   */
  listCacheMs?: number;
  /**
   * Inbound budget of every connection (polish loop 62): frames and bytes, each a burst then a
   * per-second refill. A connection past either is terminated before its frame is parsed. Defaults to
   * INBOUND_FRAME_LIMIT / INBOUND_BYTE_LIMIT; null turns it off (offline harnesses that drive whole
   * matches synchronously on a frozen clock).
   */
  inboundLimit?: { frames: { burst: number; perSecond: number }; bytes: { burst: number; perSecond: number } } | null;
  /**
   * Room-lifecycle feed events (match_started, player_left): a bucket per client address and one
   * relay-wide (capacity, ms per refilled token). Defaults to LIFECYCLE_FEED_PER_ADDRESS / _GLOBAL.
   */
  lifecycleFeedLimit?: { perAddress: { capacity: number; refillMs: number }; global: { capacity: number; refillMs: number } };
  /**
   * In-match feed moments of rooms with two voting nations on two addresses: a bucket per voting
   * address and one relay-wide, on top of each room's own. Defaults to FEED_MOMENTS_PER_ADDRESS / _GLOBAL.
   */
  momentFeedLimit?: { perAddress: { capacity: number; refillMs: number }; global: { capacity: number; refillMs: number } };
  /** Room-code lookup misses per client address (capacity, ms per refilled token). Defaults to LOOKUP_MISS_PER_ADDRESS. */
  lookupMissLimit?: { capacity: number; refillMs: number };
  /** The same per IPv6 /48 (addressBlockKey). Defaults to LOOKUP_MISS_PER_BLOCK. */
  lookupMissBlockLimit?: { capacity: number; refillMs: number };
  /** The same relay-wide. Defaults to LOOKUP_MISS_GLOBAL. */
  lookupMissGlobalLimit?: { capacity: number; refillMs: number };
  /**
   * Broadcast TICKs kept per running match for REJOIN (oldest dropped beyond it). A page reload
   * rebuilds the sim from tick 0, so this bounds the match length a reload can still rejoin.
   * Defaults to TICK_HISTORY_CAP.
   */
  tickHistoryCap?: number;
  /**
   * Byte bound of the same per-match tick log (the serialized TICK frames). Defaults to
   * TICK_HISTORY_BYTE_CAP. Whichever of the two caps is hit first trims the oldest ticks.
   */
  tickHistoryByteCap?: number;
  /**
   * Byte bound of the tick log of a match with a single human seat (only that seat's own reload can
   * ever read it). Defaults to SOLO_TICK_HISTORY_BYTE_CAP (never above tickHistoryByteCap).
   */
  soloTickHistoryByteCap?: number;
  /**
   * Relay-wide bound on the bytes of every match's tick log together. Past it, the largest log is
   * trimmed down to TICK_LOG_FLOOR_BYTES (a reload REJOIN into that match then fails; a socket blip
   * still rejoins). Defaults to TICK_LOG_BUDGET_BYTES.
   */
  tickLogBudgetBytes?: number;
  /** Battles one address may have running at once. Defaults to MAX_RUNNING_PER_ADDRESS. */
  maxRunningPerAddress?: number;
  /**
   * Hold fully submitted ticks until the wall-clock pace reaches them (see PACE_SLACK_TICKS). Default true; only offline
   * harnesses that drive whole matches synchronously turn it off.
   */
  tickPacing?: boolean;
  /**
   * Per-seat budget of one SUBMIT_COMMANDS (total id-list entries, serialized bytes). Defaults to
   * MAX_COMMAND_IDS_PER_TICK / MAX_COMMAND_BYTES_PER_TICK; only tick-log tests that flood max-size
   * frames on purpose lift it.
   */
  submitBudget?: { ids: number; bytes: number };
  /**
   * Timer used to resume a paced-out flush (the next tick's due time). Defaults to setTimeout /
   * clearTimeout; tests that drive a fake clock pass their own.
   */
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
  /** Which of the first two starting places the first nation of a room takes. Drawn by default: the host has no better side than his guest. */
  drawStart?: () => 0 | 1;
  /** Timer for the repeating WAITING notice (polish loop 66). Defaults to setTimeout / clearTimeout. */
  waitingTimers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
  /**
   * Shortest match (in ticks) whose agreed result enters the public per-nation tally. Defaults to
   * TALLY_MIN_MATCH_TICKS; tally mechanics tests lower it.
   */
  tallyMinMatchTicks?: number;
}

/**
 * The public per-nation tally ('Nations at war', backlog M5.1) counts a match only once an agreed
 * result arrives after at least this many ticks (polish loop 21: matches started and abandoned at
 * once, or "won" at tick 0, inflated it), and only when at least two nations played it from at least
 * two different client addresses (polish loop 22: the seats recorded at match start that stayed for
 * at least half this length, not only those still connected). Only human-led nations are counted.
 */
export const TALLY_MIN_MATCH_TICKS = 3 * 60 * TICK_RATE_HZ;

/** Lobby mutations a client may send per LOBBY_BUCKET_WINDOW_MS (design (h): 10 per 5 s). */
export const LOBBY_BUCKET_CAPACITY = 10;
export const LOBBY_BUCKET_WINDOW_MS = 5000;
/** Disconnect grace and parked hold live in src/shared/types (the client's resume budget uses them too). */
export { DISCONNECT_GRACE_MS, PARKED_HOLD_MS };
/** Default stall timeout: a match blocked this long on one tick drops the seats it waits on. */
export const STALL_MS = 30_000;
/** LIST_MATCHES: a burst of LIST_BUCKET_CAPACITY, then one per LIST_REFILL_MS (its own bucket). */
export const LIST_BUCKET_CAPACITY = 3;
export const LIST_REFILL_MS = 2000;
/** At most this many entries in one MATCH_LIST (and one per host address). */
export const MAX_LISTED_MATCHES = 24;
/**
 * Room-lifecycle feed events (match_started, player_left) per client address: a burst of 4, then one
 * per 15 s, and relay-wide a burst of 20, then 4 per second. Throwaway solo rooms (create, ready,
 * leave in a loop) cannot flood the public homepage feed or push genuine events out of its recent list.
 */
export const LIFECYCLE_FEED_PER_ADDRESS = { capacity: 4, refillMs: 15_000 };
export const LIFECYCLE_FEED_GLOBAL = { capacity: 20, refillMs: 250 };
/**
 * In-match moments of two-address rooms (polish loop 48): per voting address a burst of 10, then one
 * per 2 s, and relay-wide a burst of 20, then 4 per second. Only each room's own bucket limited them,
 * so one person on two addresses running 40 rooms published 220 fabricated kills a second.
 */
export const FEED_MOMENTS_PER_ADDRESS = { capacity: 10, refillMs: 2000 };
export const FEED_MOMENTS_GLOBAL = { capacity: 20, refillMs: 250 };
/**
 * Room-code lookups that miss (JOIN_ROOM / CHECK_CODE ROOM_NOT_FOUND, a REJOIN to an unknown match)
 * per client address (polish loop 31): a burst of 20, then one per 3 s. Per-connection buckets did
 * not bound guessing, since one address may hold 64 sockets. While an address's bucket is empty its
 * lookups (hit or miss alike, so the answer tells nothing) are answered RATE_LIMITED.
 */
export const LOOKUP_MISS_PER_ADDRESS = { capacity: 20, refillMs: 3_000 };
/**
 * Polish loop 36: the per-address key is an IPv6 /64, and one /48 holds 65536 of them. A /48 also
 * spends from its own bucket (4x the /64 budget), and every miss spends from a relay-wide one (a
 * burst of 200, then 200 per second): past either, unproven lookups are answered RATE_LIMITED.
 */
export const LOOKUP_MISS_PER_BLOCK = { capacity: 80, refillMs: 750 };
export const LOOKUP_MISS_GLOBAL = { capacity: 200, refillMs: 5 };
/** Players a QUICK_PLAY room admits. */
export const QUICK_PLAY_MAX_PLAYERS = 4;
/** Messages that spend a lobby token (LEAVE_ROOM never does: leaving always works). */
const LOBBY_MUTATIONS: ReadonlySet<string> = new Set([
  'CREATE_ROOM',
  'JOIN_ROOM',
  'JOIN_LISTED',
  'QUICK_PLAY',
  'REGROUP',
  'REJOIN',
  'UPDATE_SETTINGS',
  'SELECT_COUNTRY',
  'CLAIM_ROLES',
  'LOCK_NATION',
  'SELECT_PARTNER',
  'KICK',
  'REORDER_SLOTS',
  'SET_READY',
]);
/**
 * Broadcast TICKs kept per running match so a rejoining seat can catch up: the whole match (a page
 * reload REJOINs with lastTick -1 and replays from tick 0), up to one hour at 20 Hz. Most ticks are
 * empty (~50 bytes each), but nothing forces that, so the log is also bounded by bytes
 * (TICK_HISTORY_BYTE_CAP), and SUBMIT_COMMANDS paces the match by the wall clock. Older ticks are
 * dropped in batches; past either cap a reload can no longer rejoin (a plain socket drop still can).
 */
export const TICK_HISTORY_CAP = 72_000;
const TICK_HISTORY_TRIM = 1024;
/**
 * Bytes of serialized TICK frames kept per match. Ticks are not always empty (a tick may carry
 * MAX_COMMANDS_PER_TICK commands per seat), so the count cap alone does not bound memory.
 */
export const TICK_HISTORY_BYTE_CAP = 16 * 1024 * 1024;
/**
 * Byte cap of the tick log of a match with one human seat (solo vs AI): about an hour of ordinary
 * play, and far less than TICK_HISTORY_BYTE_CAP, so one client cannot pin 16 MB per room it starts.
 */
export const SOLO_TICK_HISTORY_BYTE_CAP = 4 * 1024 * 1024;
/**
 * Relay-wide budget for all tick logs together, in memory as it is held (TICK_ENTRY_BYTES included; see
 * RelayOptions.tickLogBudgetBytes). It must fit the machine: server/__checks__/process.ts adds it up with
 * fly.toml and the Dockerfile. An hour of an ordinary battle takes about 8 MB, so a dozen whole hours fit.
 */
export const TICK_LOG_BUDGET_BYTES = 96 * 1024 * 1024;
/** What one logged tick costs beside its text: the entry, its place in the log and the string's header (measured: 69 to 72). */
export const TICK_ENTRY_BYTES = 72;
/**
 * What a log trimmed for the relay-wide budget keeps: the newest ticks up to this many bytes, or 3/4 of an
 * equal share of the budget when so many battles run that even this does not fit.
 */
export const TICK_LOG_FLOOR_BYTES = 512 * 1024;
/**
 * Battles one address may have running at once (each keeps a log, and somebody's machine pays for it). A class
 * of 30 where everybody fights the computer in a room of his own fits, and so do 32 pairs, which is all that
 * the 64 sockets of one address can play. An IPv6 /48 gets BLOCK_BUDGET_FACTOR times as many.
 */
export const MAX_RUNNING_PER_ADDRESS = 32;
/**
 * A REJOIN whose gap is longer than this many ticks (a page reload replaying from tick 0, not a
 * socket blip inside the grace) is a "full replay": each seat gets at most one per
 * REPLAY_COOLDOWN_MS (RATE_LIMITED otherwise), so a tiny REJOIN cannot loop megabytes of egress.
 */
export const REPLAY_FREE_TICKS = 400;
/** A REJOIN with a small gap must submit within this long (plus its per-tick replay allowance). */
export const REJOIN_SUBMIT_MS = 5000;
export { RESUME_LATE_SLACK_TICKS };
/**
 * A parked seat that REJOINs with a gap longer than this many ticks is not waited on at once (polish
 * loop 43: the others froze while it replayed up to ~1200 ticks): it resumes (Room.resuming) and
 * rejoins the lockstep with its first live submission.
 */
export const PARKED_RESUME_GAP_TICKS = 20;
export const REPLAY_COOLDOWN_MS = 10_000;
/**
 * Full replays one seat may take per match (polish loop 27): a seat that submitted one far-ahead
 * tick between REJOINs cleared replayIdle every time, so only the cooldown bounded a loop of up to
 * 16 MB replays. Past the budget a full-replay REJOIN is answered REJOIN_FAILED (short-gap
 * REJOINs, a socket blip inside the grace, stay free).
 */
export const MAX_FULL_REPLAYS_PER_SEAT = 6;
/**
 * A REJOIN past REPLAY_FREE_TICKS is a full replay only when it is a page reload (lastTick -1) or its
 * replayed frames exceed this many bytes (polish loop 38): a parked seat's short catch-up stays free.
 */
export const FULL_REPLAY_BYTES = 1024 * 1024;
/**
 * Stall allowance per replayed tick for a seat that just REJOINed: the client rebuilds its sim by
 * stepping the whole gap in small slices per frame before it can submit again, and only PINGs in
 * the meantime (checkStall counts submissions only).
 */
export const REPLAY_STALL_MS_PER_TICK = 3;
/**
 * A seat replaying a REJOIN reports its replayed tick in PING (playtest 8: a slow device's reload
 * replay outlasted the per-tick allowance and was stall-dropped while still replaying, which ended a
 * 2-player match as 'opponents abandoned'). Each report of a higher tick keeps it catching up for at
 * least this long after the report...
 */
export const REPLAY_PROGRESS_GRACE_MS = 20_000;
/** ...but never past this long after its REJOIN (the others may continue without it after CATCH_UP_STOP_WAITING_AFTER_MS). */
export const MAX_CATCH_UP_MS = 5 * 60_000;
/** A replay is written while the socket's send buffer is under this; above it, it resumes later. */
export const REPLAY_LOW_WATER_BYTES = 1024 * 1024;
const REPLAY_POLL_MS = 25;
/** Most frames that all replays of the relay together write in one poll: the live matches go first. */
const REPLAY_FRAMES_PER_POLL = 1200;
/** See takeJoinReplay. */
export const JOIN_REPLAYS = { capacity: 6, refillMs: 15_000 };
/** Hashes of a tick are compared without the seats that have not sent theirs this many ticks later. */
const ACK_PATIENCE_TICKS = 100;
/** One person's comings and goings are told this often within the window. */
const MOVES_TOLD = 4;
const MOVES_WINDOW_MS = 20_000;
/**
 * A socket running a REJOIN replay whose unsent bytes exceed this is not reading: it is terminated
 * (heartbeat, broadcast, its next frame). It keeps this cap until the replay is done and its buffer
 * has drained below SEND_BUFFER_CAP_IDLE.
 */
export const SEND_BUFFER_CAP = 4 * 1024 * 1024;
/**
 * The same cap for every other socket (polish loop 66): 4 MB per socket times 64 sockets per address
 * let a client that never reads hold about 250 MB of relay memory per address. A reading client stays
 * far below it (a tick frame is at most MAX_COMMAND_BYTES_PER_TICK per seat).
 */
export const SEND_BUFFER_CAP_IDLE = 1024 * 1024;
/** A connection's handler errors are logged at most once per this window (polish loop 58)... */
export const HANDLER_ERROR_LOG_MS = 60_000;
/** ...and the socket is dropped after this many: a well-formed client never makes a handler throw. */
export const HANDLER_ERROR_LIMIT = 20;
/**
 * Inbound frames per connection (polish loop 62): a burst of 160 (a hidden tab's catch-up burst of
 * MAX_LEAD_TICKS submissions plus acks), then 60 a second. Every frame is JSON-parsed on the one relay
 * thread every match shares, so one socket streaming frames could stall them all.
 */
export const INBOUND_FRAME_LIMIT = { burst: 160, perSecond: 60 };
/** Inbound bytes per connection: a burst of 256 KiB, then 64 KiB a second. */
export const INBOUND_BYTE_LIMIT = { burst: 256 * 1024, perSecond: 64 * 1024 };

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
  /**
   * Accept a connection. `address` is the client's remote address as the transport sees it (used to
   * keep KICKed players out of the room after they reconnect); omit it when unknown.
   */
  connect(ws: RelaySocket, address?: string): RelayConnection;
  /** One heartbeat round: terminate sockets that have not ponged since the last round, ping the rest. */
  heartbeat(): void;
  /**
   * Only the timed seat checks (disconnect-grace expiry, stalls). The process runs it every second so
   * a dropped or frozen seat is released on time, not up to one heartbeat late.
   */
  sweep(): void;
  /** Number of open rooms (for tests). */
  readonly roomCount: number;
  /** Clear every timer the relay owns (tests; the process relay lives forever). */
  dispose(): void;
  /**
   * The role mirror of an in-game room (tests): a copy of its seats in id order as the relay
   * last flushed them, or null when the room does not exist or has not started.
   */
  mirrorSeats(matchId: string): RoleSeat[] | null;
  /** Bytes and ticks held in an in-game room's tick log (tests), or null when there is no such room. */
  tickLogStats(matchId: string): { bytes: number; ticks: number; nextTick: number } | null;
  /** How many times the listings view was rebuilt (tests: LIST_MATCHES must not scan every room per request). */
  readonly listingScans: number;
}

/** Polish loop 69: least ms between two rebuilds of the listings view while it changes. */
export const LIST_CACHE_MS = 500;
/** The listings view is rebuilt after this long even with no change seen (a missed invalidation heals). */
const LIST_CACHE_MAX_AGE_MS = 5000;

const MAX_PLAYERS_CAP = 8;
/** Number of distinct roles (bits of ALL_ROLES). */
const ALL_ROLES_COUNT = 4;
/** After this long blocked on a tick, tell clients who we're waiting on. */
const WAITING_NOTICE_MS = 1000;
/** Max ticks a client may submit ahead of the last broadcast tick (anti-flood). */
const MAX_LEAD_TICKS = 60;
/**
 * Wall-clock pacing: a tick is not broadcast before the match clock (TICK_RATE_HZ since start, plus
 * the input delay, plus PACE_SLACK_TICKS) reaches it, so seats that all submit at network speed (a
 * hidden tab steps on every TICK) cannot advance the match faster than real time. Early submissions
 * are held (up to MAX_LEAD_TICKS ahead of nextTick) and flushed when their tick is due.
 */
const PACE_SLACK_TICKS = 2;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** A room code as newRoomCode() draws them (CREATE_ROOM's `reopen` must look like one). */
const ROOM_CODE_RE = /^[A-HJ-NP-Z2-9]{5}$/;
/** A listing id as clients may send it (randomBytes(6) in base64url is 8 chars). */
const LISTING_ID_RE = /^[A-Za-z0-9_-]{1,16}$/;

/** Chat: lines kept per room for late joiners, and the per-client rate limit. */
const CHAT_HISTORY = 50;
/** Ping reports: ignore absurd values; rebroadcast the lobby only on a noticeable change. */
const MAX_REPORTED_PING_MS = 10_000;
const PING_REBROADCAST_DELTA_MS = 5;
/** A client's reported RTT is taken at most once per this many ms (clients report every 2 s). */
const PING_REPORT_MIN_MS = 1500;
/** FORBIDDEN_ROLE: at most one notice (and log line) per seat per this many ms. */
const FORBIDDEN_NOTICE_MS = 1000;
/**
 * How long a finished room's regroup stub outlives the room (polish loop 26): a seat whose socket
 * dropped on the results screen can still REGROUP (or get the squad's offer) after the last connected
 * squadmate left or regrouped, which destroys the room.
 */
const FINISHED_STUB_MS = 10 * 60_000;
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

/** How the relay rebuilds one payload field of a client command (anything else is dropped). */
type FieldKind = 'ids' | 'num' | 'int' | 'str' | 'bool' | 'pos' | 'posOrNull' | 'role' | 'heading' | 'throttle' | 'aim' | 'shares';
/**
 * Per command type: the payload fields the sim reads (besides type / seq). SUBMIT_COMMANDS rebuilds
 * every command from this list, so unknown fields never reach the other seats, id lists are bounded
 * like the sim bounds them, and tile positions carry only x / y.
 */
const COMMAND_FIELDS: Readonly<Record<Exclude<GameCommand['type'], RelayCommandType>, Readonly<Record<string, FieldKind>>>> = {
  MOVE: { unitIds: 'ids', target: 'pos', queue: 'bool', attackMove: 'bool' },
  BUILD_UNIT: { producerId: 'num', unitTypeId: 'str', count: 'num' },
  BUILD_STRUCTURE: { structureTypeId: 'str', position: 'pos' },
  ATTACK: { unitIds: 'ids', targetId: 'num' },
  SET_RALLY: { structureIds: 'ids', target: 'posOrNull' },
  REPAIR: { structureIds: 'ids', enabled: 'bool' },
  SELL: { structureId: 'num' },
  LOAD: { unitIds: 'ids', transportId: 'num' },
  UNLOAD: { transportIds: 'ids' },
  USE_POWER: { powerId: 'str', target: 'pos' },
  PROPOSE_ALLIANCE: { to: 'str' },
  RESPOND_ALLIANCE: { from: 'str', accept: 'bool' },
  CANCEL_PROPOSAL: { to: 'str' },
  VETO_PROPOSAL: { to: 'str' },
  LEAVE_ALLIANCE: {},
  ASSIGN_ROLE: { seat: 'str', role: 'role' },
  CLAIM_VACANT_ROLE: { role: 'role' },
  CANCEL_QUEUE_ITEM: { producerId: 'num', index: 'num', unitTypeId: 'str' },
  STOP: { unitIds: 'ids' },
  DRIVE: { unitId: 'num', heading: 'heading', throttle: 'throttle' },
  FIRE_AT: { unitId: 'num', aim: 'aim' },
  RELEASE_UNIT: { unitId: 'num' },
  USE_ABILITY: { unitId: 'num' },
  RELEASE_ROLE: { role: 'role' },
  PRESENT: {},
  ASK_CHAIR: { chair: 'int', ask: 'str', target: 'pos' },
  SET_BUDGET: { shares: 'shares' },
  GRANT_FUNDS: { chair: 'int', amount: 'int' },
  SET_PRIORITY: { chair: 'int' },
  BUY: { item: 'str', count: 'int' },
  LAUNCH: { sourceIds: 'ids', weapon: 'str', count: 'int', target: 'pos', targetId: 'num', via: 'pos', withId: 'num' },
  LAY_MINES: { unitIds: 'ids', target: 'pos' },
  SET_FIRE_POLICY: { policy: 'str' },
  SET_AIM: { aim: 'str' },
  OFFER_PEACE: { terms: 'str' },
  ANSWER_PEACE: { accept: 'bool' },
  ASK_STATE: { stateId: 'str', act: 'str' },
  TRADE_PACT: { stateId: 'str', on: 'bool' },
  SEND_AID: { stateId: 'str', tier: 'int' },
  ACCEPT_DEAL: { dealId: 'int' },
  RUN_OP: { op: 'str', stateId: 'str', targetId: 'num', target: 'pos' },
};

/** One field rebuilt per its kind, or undefined (the field is left out). */
function cleanField(kind: FieldKind, v: unknown): unknown {
  switch (kind) {
    case 'ids': {
      // As the sim reads id lists: integers, first occurrence, at most MAX_UNITS_PER_COMMAND.
      if (!Array.isArray(v)) return undefined;
      const out: number[] = [];
      const seen = new Set<number>();
      for (const id of v) {
        if (!Number.isInteger(id) || seen.has(id as number)) continue;
        seen.add(id as number);
        out.push(id as number);
        if (out.length >= MAX_UNITS_PER_COMMAND) break;
      }
      return out;
    }
    case 'num':
    case 'role':
      return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
    case 'int':
      return Number.isSafeInteger(v) ? v : undefined;
    case 'shares':
      return validShares(v) ? [...v] : undefined;
    case 'str':
      return typeof v === 'string' && v.length <= MAX_PAYLOAD_STRING ? v : undefined;
    case 'bool':
      return typeof v === 'boolean' ? v : undefined;
    case 'heading':
      return v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 255) ? v : undefined;
    case 'throttle':
      return v === -1 || v === 0 || v === 1 ? v : undefined;
    case 'aim': {
      if (v === null || Number.isSafeInteger(v)) return v;
      const p = cleanField('pos', v) as { x: number; y: number } | undefined;
      return p && Number.isSafeInteger(p.x) && Number.isSafeInteger(p.y) ? p : undefined;
    }
    case 'posOrNull':
      if (v === null) return null;
    // falls through
    case 'pos': {
      if (typeof v !== 'object' || v === null) return undefined;
      const { x, y } = v as { x?: unknown; y?: unknown };
      return typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
    }
  }
}

/** A shape-checked client command rebuilt from COMMAND_FIELDS (type, seq and the known fields only). */
function cleanCommand(c: GameCommandInput): GameCommandInput {
  const raw = c as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = { type: raw.type, seq: raw.seq };
  for (const [field, kind] of Object.entries(COMMAND_FIELDS[c.type as keyof typeof COMMAND_FIELDS] ?? {})) {
    const v = cleanField(kind, raw[field]);
    if (v !== undefined) out[field] = v;
  }
  return out as unknown as GameCommandInput;
}

const DEFAULT_SETTINGS: RoomSettings = {
  maxPlayers: 4,
  mapId: DEFAULT_MAP_ID,
  diplomacy: 'off',
  aiNations: [],
  maxSeatsPerNation: MAX_SEATS_PER_NATION,
  partnerMode: 'off',
  mapEvents: true,
  listed: false,
  quickPlay: false,
  theatre: null,
};

/** A remote address in one form (server/address.ts addressKey: IPv6 by its /64); undefined when unknown or junk. */
const normalizeAddress = addressKey;

/** Set bits of a role mask (0..4). */
/**
 * Removes characters that let shown text break lines or render as something else: C0/C1 controls
 * (newlines included; replaced by a space), zero-width, bidi-override and isolate marks, the BOM, and
 * blank-looking format / default-ignorable code points (Hangul fillers, the braille blank). Shared by
 * player names and chat (polish loop 61).
 */
export function stripInvisible(text: string): string {
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/[\p{Default_Ignorable_Code_Point}\p{Cf}\u3164\u115F\u1160\uFFA0\u2800]/gu, '');
}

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
  /** When (ms) the ping that is still unanswered went out, and how long the last one took: the round trip as the relay times it. */
  pingedAt: number | null;
  lineMs: number | null;
  /** When (ms) he sat down in his room, and the waiting rooms he left lately (LEFT_ROOM_MS). */
  seatedAt: number;
  left: Map<string, number>;
  /** When (ms) this client's reported RTT was last taken (PING_REPORT_MIN_MS throttle). */
  rttReportAt: number;
  /** Remote address (from the transport; may be undefined), for KICK bans. */
  address: string | undefined;
  /** Lobby mutation token bucket (M2.8): tokens left and when they were last refilled. */
  lobbyTokens: number;
  lobbyTokensAt: number;
  /** LIST_MATCHES bucket. */
  listTokens: number;
  listTokensAt: number;
  /** Inbound frame and byte budget (INBOUND_*_LIMIT), and when it was last refilled. */
  inFrames: number;
  inBytes: number;
  inAt: number;
  /** Secret for REJOIN (M2.8). */
  token: string;
  /**
   * The token this seat's last REJOIN presented: still valid, because the rotated `token` reaches the
   * client only inside REJOINED and that frame may be lost (the socket drops again before it is read).
   * Replaced by the next REJOIN's token, so a client that proved it has the new one spends the old one.
   */
  prevToken?: string;
  /** The connection's close has been handled (by the transport, or by a REJOIN taking its seat). */
  closed: boolean;
  /** Frames whose handler threw, and when (ms) one was last logged (HANDLER_ERROR_* bounds). */
  handlerErrors: number;
  handlerErrorLoggedAt: number;
}

/** A seat whose socket dropped mid-match, held for REJOIN until `since + grace`. */
interface AwaySeat {
  since: number;
  token: string;
  /** Client.prevToken at the drop: also accepted (a lost REJOINED never costs the seat). */
  prevToken?: string;
  /** Set once the grace ran out and the seat was parked (no longer waited on, still reclaimable). */
  parkedAt?: number;
  /** The dropped socket's client address: a KICK of the away seat bans it (polish loop 30). */
  address?: string;
}

/** A finished seat's tokens (current and, after a REJOIN, the one it presented). */
interface SeatTokens {
  token: string;
  prevToken?: string;
}

/** Whether `token` proves a seat holding `held` (its current token, or the one its last REJOIN used). */
function tokenMatches(held: SeatTokens | undefined, token: string | null): boolean {
  return !!held && token !== null && (token === held.token || (held.prevToken !== undefined && token === held.prevToken));
}

/**
 * What REGROUP needs of a finished room once the room itself is gone (destroyRoom keeps one when the
 * match had finished and some seat can still prove itself with a finishedSeats token).
 */
interface FinishedStub {
  finishedSeats: Map<PlayerId, SeatTokens>;
  /** Each seat's result (see Room.outcomes). */
  outcomes: Map<PlayerId, MatchOutcome>;
  /** The squad's regroup room, once someone regrouped. */
  regroupCode: string | null;
  /** See Room.startsBefore, for that room. */
  starts: ReadonlyMap<string, number>;
  settings: RoomSettings;
  /** Seat id -> player name (the offer's host name when the sender's own seat opens the room). */
  names: Map<PlayerId, string>;
  /** Roomless connections that proved a seat (REGROUP watch, REJOIN matchEnded): they get the offer. */
  watchers: Map<PlayerId, Client>;
  expiresAt: number;
}

interface Room {
  /** Forgets what is kept about a person when somebody else takes his seat (seatBook.ts). */
  book: SeatBook;
  lobby: LobbyState;
  /** A connection leaves with its own end, so nothing of it is left for the next. */
  sockets: SeatMap<RelaySocket>;
  config: MatchConfig | null;
  /** Quick play, waiting and open to all: seats that are not ready, and since when somebody who is waits for them (HELD_UP_MS). */
  heldUp: PersonMap<number>;
  /** Seats whose own page reported the end of the match, agreed or not: they may Regroup. */
  sawEnd: PersonSet;
  /** The host's address when the battle started: it counts against MAX_RUNNING_PER_ADDRESS. */
  startedFrom: string | undefined;
  /** Next tick to broadcast. */
  nextTick: Tick;
  /** Ticks ahead the seats submit now (MatchConfig.inputDelayTicks until TICK.delay changes it). */
  inputDelay: number;
  /** What the last review of the lines asked for, and since when they have needed less than they get. */
  delayAsked: number;
  delayCalmSince: number;
  /** Start of the pace window, and how often each seat's submission was the one a tick waited for in it. */
  paceWindow: { tick: Tick; at: number };
  paceWaits: PersonMap<number>;
  /** tick -> (player -> commands). A player key being present means "submitted". */
  submissions: PersonMaps<Tick, Map<PlayerId, GameCommand[]>>;
  acks: PersonMaps<Tick, Map<PlayerId, AckRecord>>;
  /** First tick a desync was detected at (null = in sync so far). */
  firstDesyncTick: Tick | null;
  desyncCount: number;
  waitingTimer: unknown;
  /** Pending flush of a submitted tick held back by the wall-clock pace (see PACE_SLACK_TICKS). */
  paceTimer: unknown;
  /**
   * Seat id -> stall drops since its last accepted submission. A seat stall-dropped again before it
   * submitted anything leaves at once (SEAT_LEFT) instead of being held for another REJOIN.
   */
  stallDrops: PersonMap<number>;
  /** Recent chat (sent to players who join later). */
  chat: ChatMessage[];
  nextChatId: number;
  /** Public live-feed state (opaque id, timings, pending event reports). */
  feed: RoomFeed;
  /** Seat id -> when it joined its current nation (room-local counter): the nation's join order. */
  nationJoinSeq: PersonMap<number>;
  nextJoinSeq: number;
  /**
   * Seats the host kicked and their remote addresses: they may not join this room again, from this
   * connection or a new one (a reload gets a new seat id, so the address is what keeps them out).
   */
  kicked: PersonSet;
  kickedAddresses: Set<string>;
  /** Addresses from which one person was removed while another stayed (banAddress). */
  removedFrom: Set<string>;
  /**
   * Role mirror (M2.7), set at match start: every seat of the start config (AI seats included, as
   * static entries) in code-unit id order, keyed to its nation id. Updated only while flushing.
   */
  seatRoles: RoleSeat[] | null;
  /**
   * Human seats of the match (set at match start) -> their client address then (updated on a
   * successful REJOIN; undefined when the transport gave none). The tally's anti-farm check reads
   * this, not the live clients: a seat in its disconnect grace has no live client.
   */
  seatAddress: PersonMap<string | undefined>;
  /** Human seats that left the running match -> the room's nextTick when they left. */
  seatLeftAtTick: PersonMap<Tick>;
  /** Nations an agreed `player_defeated` feed event named (the mirror's defeated flag). */
  defeated: NationSet;
  /** Seats out of the running match: a `#relay` SEAT_LEFT was injected (or the seat started vacant), and no SEAT_JOINED since. A newcomer's seat is out until his. */
  seatLeft: SeatSet;
  /**
   * World Crisis: people on a seat that is out of the match and comes in with a `#relay` SEAT_JOINED once they have caught up:
   * newcomers with the chair they asked for, and dropped people with the chairs they held.
   */
  joining: PersonMap<{ roles: number; name: string }>;
  /**
   * Who sits on each seat (server/crisis.ts), and how somebody who comes back under another seat is known again: by his
   * connection, or else as the last one who was here from his address. `credits`: the patience left for each address.
   */
  persons: PersonMap<SeatedPerson>;
  personOfClient: WeakMap<Client, SeatedPerson>;
  lastAtAddress: Map<string, SeatedPerson>;
  credits: Map<string, Credit>;
  /** World Crisis: how long the others have waited for a seat before the next tick, as far as it is counted already (ms). */
  charged: PersonMap<number>;
  /** When each recent tick went out, and how fast each seat answered in this delay review and the one before (ms, the quickest). */
  sentAt: Map<Tick, number>;
  answerMs: PersonMap<{ now: number; before: number }>;
  /** World Crisis: how each seat keeps up, and when each seat's answer to the next tick came if the tick was still waiting for it. */
  paces: PersonMap<Pace>;
  answeredAt: PersonMap<number>;
  /** World Crisis: seats that were too slow and must show that they keep pace before they play again. */
  trials: PersonMap<Trial>;
  /** Strangers could find this room at some time. */
  wasListed: boolean;
  /** World Crisis: who asked to remove a seat (KICK). */
  kickVotes: PersonMap<Set<PlayerId>>;
  /** Seats whose person has submitted a tick. */
  played: PersonSet;
  /** seq of the next relay-issued command (per room, increasing). */
  relaySeq: number;
  /** Seat id -> time (ms) of its last FORBIDDEN_ROLE notice. */
  forbiddenAt: PersonMap<number>;
  /** Seats in their disconnect grace (M2.8): still waited on, reclaimable with REJOIN. */
  away: PersonMap<AwaySeat>;
  /**
   * Human seats whose socket dropped after the match finished, or whose disconnect grace ran out
   * (seat id -> its REJOIN token): their fresh connection is in no room, so REGROUP {matchId, seat,
   * token} re-attaches them for regroup once the match is over.
   */
  /**
   * Each seat's result once the match is over (match_over: its nation among the winners, or a draw),
   * so a seat released while away is told how the battle ended (playtest 11: 'Battle over', no result).
   */
  outcomes: PersonMap<MatchOutcome>;
  finishedSeats: PersonMap<SeatTokens>;
  /**
   * Human seats of a running match whose socket dropped when they could not be held (their nation was
   * defeated, or the seat had already left and was only watching) -> their REJOIN token: a REJOIN
   * with it reattaches the connection as a watcher (in room.sockets, never waited on; polish loop 26).
   * `since`: when it dropped. A room whose last socket was such a watcher stays up for the disconnect
   * grace after it (polish loop 66: one blip destroyed the running battle and its 'Keep watching' view).
   */
  watchSeats: PersonMap<SeatTokens & { since: number }>;
  /**
   * Roomless connections of seats released while away whose REJOIN was answered "the battle ended"
   * (seat id -> its connection): they get this room's REGROUP_OFFER like the seats still connected.
   */
  awayWatchers: PersonMap<Client>;
  /**
   * Broadcast ticks of the match, oldest first, with their serialized frame (resent as is on
   * REJOIN); at most tickHistoryCap ticks and about tickHistoryByteCap bytes.
   */
  tickLog: { tick: Tick; data: string }[];
  /** Sum of the tickLog frames' lengths. */
  tickLogBytes: number;
  /**
   * REJOIN replays still being written (seat id -> its socket and the last tick sent), paced by the
   * socket's bufferedAmount; live TICKs for that seat go through the replay so they stay in order. Ends with the socket.
   */
  replays: SeatMap<{ ws: RelaySocket; sentThrough: Tick; timer: NodeJS.Timeout | null }>;
  /** Seat id -> relay clock of its last full replay (REPLAY_COOLDOWN_MS). */
  replayAt: PersonMap<number>;
  /** Seat id -> full replays it has taken this match (MAX_FULL_REPLAYS_PER_SEAT). */
  replayCount: PersonMap<number>;
  /** Relay clock (now()) when the match started. */
  startedAtClock: number;
  /**
   * Relay clock the wall-clock pace bound counts from: the match start, carried forward whenever the
   * room fell behind the pace (a block), so blocked time is not banked as burst credit.
   */
  paceAnchor: number;
  /** Relay clock (now()) of the last tick broadcast (or the match start): blocked on nextTick since. */
  blockedSince: number;
  /**
   * Relay clock of the last tick broadcast (or the match start), never restarted by the stall timer
   * (checkStall restarts blockedSince). Gates STOP_WAITING and is WAITING.blockedMs: playtest 7, the
   * "Continue without them" offer vanished for 10 s after the relay stall-dropped the frozen seat.
   */
  heldSince: number;
  /** Seat id -> relay clock until which a REJOINed seat is still replaying its gap (not stalled). */
  catchUpUntil: PersonMap<number>;
  /** Seat id -> relay clock of the REJOIN that started its catch-up and the highest replayed tick it reported (PING). */
  catchUpProgress: PersonMap<{ since: number; tick: number }>;
  /**
   * Seats still replaying a REJOIN that the others chose to continue without (STOP_WAITING after
   * CATCH_UP_STOP_WAITING_AFTER_MS; polish loop 39). Not waited on (lobby connected: false) but their
   * socket stays: submissions for ticks already broadcast are dropped silently, and the first one for
   * a tick not yet broadcast makes the seat connected (waited on) again. Value: relay clock it started
   * resuming. checkResuming drops one whose catch-up allowance ran out (polish loop 42).
   */
  resuming: PersonMap<number>;
  /**
   * A resuming seat whose first live submission arrived for a tick the room had just broadcast
   * (playtest 11: it stepped a few ticks behind the seat that paced the room, so every submission was
   * moot, and checkResuming dropped it every ~7 s): it rejoined at nextTick, and its later
   * submissions are re-stamped `shift` ticks later. Each empty one shrinks the shift by a tick until
   * it plays at its own input delay again. `last`: the relay tick it last submitted.
   */
  lateShift: PersonMap<{ shift: number; last: number }>;
  /**
   * Seats whose last full-replay REJOIN has not been followed by an accepted SUBMIT_COMMANDS. Another
   * full replay from such a seat counts as a stall drop (a REJOIN loop that never plays).
   */
  replayIdle: PersonSet;
  /** When the room was made (relay clock), for the listing's age and "oldest first". */
  createdAt: number;
  /** Creation order (ties on createdAt). */
  serial: number;
  /**
   * Opaque public listing id while the room is listed and waiting (docs/player-flows.md D5); null
   * otherwise. A fresh id each time the room is (re-)listed. Never sent in LobbyState.
   */
  listingId: string | null;
  /** REGROUP (phase 2): the code of the room this finished match regrouped into. */
  regroupCode: string | null;
  /** The starting place the room's first nation takes. */
  firstStart: 0 | 1;
  /** Regrouped after a match of two nations: where each commander (by name) started. They change sides. */
  startsBefore: ReadonlyMap<string, number>;
}

/** A Person and the address he plays from. */
type SeatedPerson = Person & { address: string | undefined };

interface AckRecord {
  checksum: number;
  parts: number[] | null;
}


/**
 * Runs relay logic from a timer (pace flush, waiting notice, replay pump, heartbeat, sweep). The
 * message path answers a handler throw with an ERROR; a throw in a timer callback would instead be an
 * uncaught exception that ends the process and every match on it. Logs `[relay] <label> error`.
 */
export function guard(label: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error(`[relay] ${label} error`, err);
  }
}

export function createRelay(options: RelayOptions): Relay {
  const MIN_NATIONS = options.minPlayers;
  const drawStart = options.drawStart ?? (() => (randomInt(2) === 0 ? 0 : 1));
  const isPlayable = options.isPlayable ?? isPlayableCountryId;
  const log = options.log ?? ((line: string) => console.warn(line));
  const now = options.now ?? (() => Date.now());
  const graceMs = Math.max(0, options.disconnectGraceMs ?? DISCONNECT_GRACE_MS);
  const stallMs = Math.max(0, options.stallMs ?? STALL_MS);
  const parkedHoldMs = Math.max(0, options.parkedHoldMs ?? PARKED_HOLD_MS);
  const crisisGraceMs = Math.max(0, options.crisisGraceMs ?? CRISIS_GRACE_MS);
  const crisisStallMs = Math.max(1, options.crisisStallMs ?? CRISIS_STALL_MS);
  const testTheatres = options.testTheatres ?? false;
  /** The theatre of a World Crisis room, null for any other. */
  const crisisOf = (room: Room): TheatreDefinition | null => (room.lobby.settings.theatre === null ? null : getTheatre(room.lobby.settings.theatre));
  const runningCrisis = (room: Room): boolean => room.lobby.settings.theatre !== null && room.lobby.phase === 'in_game' && room.feed.finishedAt === null;
  /** How long this seat is waited on after its socket dropped, and how long it may stay silent. */
  const graceOf = (room: Room, id: PlayerId): number =>
    !runningCrisis(room) ? graceMs : crisisGrace(lineOf(room, id), crisisGraceMs);
  const stallOf = (room: Room, id: PlayerId): number => (runningCrisis(room) && room.played.has(id) ? crisisPatience(lineOf(room, id), crisisStallMs) : stallMs);
  const lineOf = (room: Room, id: PlayerId): Line | undefined => room.persons.get(id)?.line;
  /** A seat of a crisis that broke off too often: until then the bots keep its chairs and the clock does not wait for it. */
  const onProbation = (room: Room, id: PlayerId): boolean => runningCrisis(room) && (lineOf(room, id)?.freeAt ?? 0) > now();
  const tickHistoryCap = Math.max(1, Math.floor(options.tickHistoryCap ?? TICK_HISTORY_CAP));
  const tickHistoryTrim = Math.min(TICK_HISTORY_TRIM, tickHistoryCap);
  const tickPacing = options.tickPacing ?? true;
  const submitBudget = options.submitBudget ?? { ids: MAX_COMMAND_IDS_PER_TICK, bytes: MAX_COMMAND_BYTES_PER_TICK };
  const tallyMinMatchTicks = Math.max(0, Math.floor(options.tallyMinMatchTicks ?? TALLY_MIN_MATCH_TICKS));
  const timers = options.timers ?? {
    set: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clear: (h: unknown) => clearTimeout(h as NodeJS.Timeout),
  };
  const waitingTimers = options.waitingTimers ?? {
    set: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clear: (h: unknown) => clearTimeout(h as NodeJS.Timeout),
  };
  const tickHistoryByteCap = Math.max(1, Math.floor(options.tickHistoryByteCap ?? TICK_HISTORY_BYTE_CAP));
  const soloTickHistoryByteCap = Math.min(tickHistoryByteCap, Math.max(1, Math.floor(options.soloTickHistoryByteCap ?? SOLO_TICK_HISTORY_BYTE_CAP)));
  const tickLogBudgetBytes = Math.max(1, Math.floor(options.tickLogBudgetBytes ?? TICK_LOG_BUDGET_BYTES));
  const maxRunningPerAddress = Math.max(1, Math.floor(options.maxRunningPerAddress ?? MAX_RUNNING_PER_ADDRESS));
  /** What every room's tick log takes together (the relay-wide budget). */
  let totalTickLogBytes = 0;
  const bucket = options.lobbyRateLimit ?? { capacity: LOBBY_BUCKET_CAPACITY, windowMs: LOBBY_BUCKET_WINDOW_MS };
  const listBucket = options.listRateLimit ?? { capacity: LIST_BUCKET_CAPACITY, refillMs: LIST_REFILL_MS };
  const listCacheMs = options.listCacheMs ?? LIST_CACHE_MS;
  const inboundLimit = options.inboundLimit === undefined ? { frames: INBOUND_FRAME_LIMIT, bytes: INBOUND_BYTE_LIMIT } : options.inboundLimit;
  /** When an inbound-budget termination was last logged (one line per HANDLER_ERROR_LOG_MS). */
  let inboundLoggedAt = Number.NEGATIVE_INFINITY;
  /** Refill the client's inbound budget and spend one frame of `bytes`; false when it is exhausted. */
  function takeInbound(client: Client, bytes: number): boolean {
    if (!inboundLimit) return true;
    const t = now();
    const dt = Math.max(0, t - client.inAt) / 1000;
    client.inAt = t;
    client.inFrames = Math.min(inboundLimit.frames.burst, client.inFrames + dt * inboundLimit.frames.perSecond);
    client.inBytes = Math.min(inboundLimit.bytes.burst, client.inBytes + dt * inboundLimit.bytes.perSecond);
    client.inFrames -= 1;
    client.inBytes -= bytes;
    return client.inFrames >= 0 && client.inBytes >= 0;
  }
  const lifecycleLimit = options.lifecycleFeedLimit ?? { perAddress: LIFECYCLE_FEED_PER_ADDRESS, global: LIFECYCLE_FEED_GLOBAL };
  const momentLimit = options.momentFeedLimit ?? { perAddress: FEED_MOMENTS_PER_ADDRESS, global: FEED_MOMENTS_GLOBAL };
  /** Lifecycle feed buckets: '' is the relay-wide one, otherwise a client address. */
  const lifecycleBuckets = new Map<string, { tokens: number; at: number }>();
  /** Two-address rooms' in-match moment buckets, keyed the same way. */
  const momentBuckets = new Map<string, { tokens: number; at: number }>();
  const clients = new Set<Client>();
  /** Live clients by their current id (a REJOIN re-keys the connection to the reclaimed seat). */
  const clientsById = new Map<PlayerId, Client>();
  const rooms = new Map<string, Room>();
  /** Finished rooms that are gone, by match id, while a seat may still regroup from them (FINISHED_STUB_MS). */
  const finishedStubs = new Map<string, FinishedStub>();
  /**
   * Unfinished matches destroyed after their last seat was released (polish loop 67), by match id, for
   * FINISHED_STUB_MS: a late REJOIN with the seat's kept token is told it was away too long (dropped),
   * not that the server restarted (gone).
   */
  const abandonedStubs = new Map<string, { seats: Map<PlayerId, SeatTokens>; expiresAt: number }>();
  /** Listed waiting rooms by listing id (docs/player-flows.md 4.3). */
  const listings = new Map<string, Room>();
  let roomSerial = 0;

  /**
   * Spend a token from the relay-wide bucket ('') and from each of `addresses`' buckets in `buckets`.
   * All must have one, or nothing is spent and the event is not published.
   */
  function takeFeedTokens(
    buckets: Map<string, { tokens: number; at: number }>,
    limit: { perAddress: { capacity: number; refillMs: number }; global: { capacity: number; refillMs: number } },
    addresses: Iterable<string>,
  ): boolean {
    const t = now();
    const level = (key: string, cfg: { capacity: number; refillMs: number }) => {
      const b = buckets.get(key) ?? { tokens: cfg.capacity, at: t };
      b.tokens = Math.min(cfg.capacity, b.tokens + Math.max(0, t - b.at) / Math.max(1, cfg.refillMs));
      b.at = t;
      buckets.set(key, b);
      return b;
    };
    // Full buckets carry no state: drop them so the map stays small.
    for (const [key, b] of buckets) {
      const cfg = key === '' ? limit.global : limit.perAddress;
      if (b.tokens + Math.max(0, t - b.at) / Math.max(1, cfg.refillMs) >= cfg.capacity) buckets.delete(key);
    }
    const all = [level('', limit.global), ...[...new Set(addresses)].map((a) => level(a, limit.perAddress))];
    if (all.some((b) => b.tokens < 1)) return false;
    for (const b of all) b.tokens -= 1;
    return true;
  }

  /**
   * Spend a lifecycle feed token from the relay-wide bucket and (when known) `address`'s bucket.
   * Both must have one, or the event is not published (the room still shows in the battle list).
   */
  function takeLifecycleToken(address: string | undefined): boolean {
    return takeFeedTokens(lifecycleBuckets, lifecycleLimit, address === undefined ? [] : [address]);
  }

  const missLimit = options.lookupMissLimit ?? LOOKUP_MISS_PER_ADDRESS;
  const missBlockLimit = options.lookupMissBlockLimit ?? LOOKUP_MISS_PER_BLOCK;
  const missGlobalLimit = options.lookupMissGlobalLimit ?? LOOKUP_MISS_GLOBAL;
  type MissBucket = { tokens: number; at: number; cfg: { capacity: number; refillMs: number } };
  /**
   * Room-code lookup-miss buckets: by client address (by connection when the address is unknown), by
   * IPv6 /48 ('…::/48' keys) and one relay-wide ('' key). Full ones are pruned by heartbeat().
   */
  const missBuckets = new Map<string, MissBucket>();
  function missLevel(key: string, cfg: { capacity: number; refillMs: number }): MissBucket {
    const t = now();
    const b = missBuckets.get(key) ?? { tokens: cfg.capacity, at: t, cfg };
    b.tokens = Math.min(cfg.capacity, b.tokens + Math.max(0, t - b.at) / Math.max(1, cfg.refillMs));
    b.at = t;
    missBuckets.set(key, b);
    return b;
  }
  /** The buckets a lookup by this client spends from (its address, its /48, relay-wide). */
  function missBucketsOf(client: Client): MissBucket[] {
    const out = [missLevel('', missGlobalLimit), missLevel(client.address ?? `client:${client.id}`, missLimit)];
    const block = addressBlockKey(client.address);
    if (block !== undefined) out.push(missLevel(block, missBlockLimit));
    return out;
  }
  /** true when this address (or its /48, or the relay) spent its lookup misses: refuse before it reveals anything. */
  function lookupBlocked(client: Client): boolean {
    return missBucketsOf(client).some((b) => b.tokens < 1);
  }
  /** A lookup missed (no such room): spend one token from each bucket. */
  function spendLookupMiss(client: Client): void {
    for (const b of missBucketsOf(client)) b.tokens -= 1;
  }
  /** Full miss buckets carry no state: drop them so the map stays small (heartbeat, not every miss). */
  /**
   * Joining a running match sends all of it: one address may do so JOIN_REPLAYS.capacity times at once and then every refillMs,
   * whatever rooms, seats and connections it uses.
   */
  const joinBuckets = new Map<string | Client, { tokens: number; at: number }>();
  function takeJoinReplay(client: Client): boolean {
    const key = client.address ?? client;
    const t = now();
    const b = joinBuckets.get(key) ?? { tokens: JOIN_REPLAYS.capacity, at: t };
    b.tokens = Math.min(JOIN_REPLAYS.capacity, b.tokens + Math.max(0, t - b.at) / JOIN_REPLAYS.refillMs);
    b.at = t;
    joinBuckets.set(key, b);
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    return true;
  }
  /** Frames the replays of all rooms together may still write in this poll (REPLAY_FRAMES_PER_POLL). */
  let replayFrames = 0;
  let replayFramesAt = Number.NEGATIVE_INFINITY;
  function replayFramesLeft(): number {
    const t = now();
    if (t - replayFramesAt >= REPLAY_POLL_MS || t < replayFramesAt) {
      replayFramesAt = t;
      replayFrames = REPLAY_FRAMES_PER_POLL;
    }
    return replayFrames;
  }

  function pruneMissBuckets(): void {
    const t = now();
    for (const [key, b] of joinBuckets) if (b.tokens + (t - b.at) / JOIN_REPLAYS.refillMs >= JOIN_REPLAYS.capacity) joinBuckets.delete(key);
    for (const [key, b] of missBuckets) {
      if (b.tokens + Math.max(0, t - b.at) / Math.max(1, b.cfg.refillMs) >= b.cfg.capacity) missBuckets.delete(key);
    }
  }
  const LOOKUP_RATE_LIMITED = 'Slow down: too many unknown room codes';
  // Polish loop 59: no restart guess: a match whose players were all away too long ends the same way.
  const REJOIN_GONE_MESSAGE = 'This battle is no longer running on the server';

  function feedView(room: Room): FeedRoomView {
    return {
      feed: room.feed,
      phase: room.lobby.phase,
      mapId: room.config?.mapId ?? room.lobby.settings.mapId,
      maxPlayers: room.lobby.settings.maxPlayers,
      players: [...room.lobby.players].sort((a, b) => a.slot - b.slot),
      nations: room.config ? [...nationFeedPlayers(room.config).values()] : null,
    };
  }

  const liveFeed = new LiveFeed(
    () => [...rooms.values()].map(feedView),
    () => clients.size,
    (ws) => !overCap(ws),
  );

  // ---------------------------------------------------------------------------
  // I/O helpers
  // ---------------------------------------------------------------------------

  /**
   * Backpressure (polish loop 27): nothing more is queued to a socket whose unsent bytes exceed
   * SEND_BUFFER_CAP (a peer that never reads); its next frame or the heartbeat terminates it. Not
   * terminated here: send() runs mid-handler, and terminate() may close the seat synchronously.
   */
  function send(ws: RelaySocket, msg: ServerMessage) {
    if (ws.readyState === SOCKET_OPEN && !overCap(ws)) ws.send(JSON.stringify(msg));
  }

  function broadcast(room: Room, msg: ServerMessage) {
    const data = JSON.stringify(msg);
    for (const ws of room.sockets.values()) if (ws.readyState === SOCKET_OPEN && !overCap(ws)) ws.send(data);
  }

  /** Sockets with a REJOIN replay running (room.replays), and those still draining one (SEND_BUFFER_CAP). */
  const replaying = new WeakSet<RelaySocket>();
  const replayCap = new WeakSet<RelaySocket>();

  /** Whether `ws` holds more unsent bytes than its cap (SEND_BUFFER_CAP while replaying, else SEND_BUFFER_CAP_IDLE). */
  function overCap(ws: RelaySocket): boolean {
    const n = unsent(ws);
    if (n <= SEND_BUFFER_CAP_IDLE) {
      if (!replaying.has(ws)) replayCap.delete(ws);
      return false;
    }
    return n > (replayCap.has(ws) ? SEND_BUFFER_CAP : SEND_BUFFER_CAP_IDLE);
  }

  /** The room move being handled (protocol 30): every refusal sent to its socket meanwhile answers it. */
  let moveInFlight: { ws: RelaySocket; type: ClientMessage['type'] } | null = null;

  /** `re`: the request this refuses, when a client waits on that answer (polish loop 46: REGROUP; 49: every room move). */
  function fail(ws: RelaySocket, code: ErrorCode, message: string, re?: ClientMessage['type']) {
    re ??= moveInFlight?.ws === ws ? moveInFlight.type : undefined;
    send(ws, re ? { type: 'ERROR', code, message, re } : { type: 'ERROR', code, message });
  }

  /** Who is waited for in a quick-play room, and since when. A ready host who closes it waits for a friend; one who is not ready keeps the others. A seat whose line is down has its own grace. */
  function noteHeldUp(room: Room) {
    const ready = (p: LobbyPlayer) => p.ready && p.countryId !== null;
    const { players, phase, settings } = room.lobby;
    const waits = phase === 'waiting' && settings.quickPlay && (settings.listed || !players.some((p) => p.id === room.lobby.hostId && ready(p))) && players.some((p) => p.connected && ready(p));
    for (const p of players) {
      if (!waits || !p.connected || ready(p)) room.heldUp.delete(p.id);
      else if (!room.heldUp.has(p.id)) room.heldUp.set(p.id, now());
    }
    for (const id of [...room.heldUp.keys()]) if (!players.some((p) => p.id === id)) room.heldUp.delete(id);
  }

  /** The wait is over: the room goes on without them. The host's place passes on, and the match starts if enough are left. */
  function endHeldUp(room: Room) {
    if (room.lobby.phase !== 'waiting') return;
    const over = [...room.heldUp].filter(([, since]) => now() - since >= HELD_UP_MS).map(([id]) => id);
    for (const id of over) {
      const client = clientById(id);
      if (!client || client.room !== room || room.lobby.phase !== 'waiting') continue;
      log(`[relay] HELD_UP room=${room.lobby.matchId} seat=${id}: not ready after ${HELD_UP_MS} ms, going on without it`);
      send(client.ws, { type: 'ERROR', code: 'KICKED', message: 'The others were ready and went on without you', removedBy: 'wait' });
      leaveRoom(client);
      // He did not walk away from them: his next Quick battle may lead back here.
      client.left.delete(room.lobby.matchId);
    }
  }

  function broadcastLobby(room: Room) {
    syncListing(room);
    if (room.lobby.phase === 'waiting') refreshRoles(room);
    room.lobby.blocPreview = blocPreview(room);
    const parked: { id: PlayerId; rejoinMsLeft: number }[] = [];
    if (room.lobby.phase === 'in_game' && room.feed.finishedAt === null)
      for (const [id, away] of room.away)
        if (away.parkedAt !== undefined) parked.push({ id, rejoinMsLeft: Math.max(0, parkedHoldMs - (now() - away.parkedAt)) });
    noteHeldUp(room);
    const heldUp = [...room.heldUp].map(([id, since]) => ({ id, msLeft: Math.max(0, HELD_UP_MS - (now() - since)) }));
    broadcast(room, { type: 'LOBBY_STATE', lobby: room.lobby, ...(parked.length > 0 ? { parked } : {}), ...(heldUp.length > 0 ? { heldUp } : {}) });
    liveFeed.battlesChanged();
  }

  // ---------------------------------------------------------------------------
  // Rooms
  // ---------------------------------------------------------------------------

  /**
   * CREATE_ROOM `reopen` (polish loop 62): a room lost to a relay restart comes back under the code its
   * guests already hold. Honoured only for a well-formed code that names no room and no finished stub.
   * Every attempt spends a lookup-miss token, so it is no better a code oracle than CHECK_CODE; the
   * code is the capability (anyone holding it could join), so it needs no further proof.
   */
  function reopenCode(client: Client, reopen: unknown): string | undefined {
    if (reopen === undefined) return undefined;
    if (lookupBlocked(client)) return undefined;
    spendLookupMiss(client);
    const code = typeof reopen === 'string' ? reopen.trim().toUpperCase() : '';
    if (!ROOM_CODE_RE.test(code) || rooms.has(code) || finishedStubs.has(code)) return undefined;
    return code;
  }

  function newRoomCode(): string {
    for (;;) {
      let code = '';
      for (let i = 0; i < 5; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
      if (!rooms.has(code)) return code;
    }
  }

  function sanitizeSettings(base: RoomSettings, sent: unknown): RoomSettings {
    const patch = fieldsOf<keyof RoomSettings>(sent);
    if (base.theatre !== null) return { ...base, listed: typeof patch.listed === 'boolean' ? patch.listed : base.listed };
    const next: RoomSettings = {
      maxPlayers: base.maxPlayers,
      mapId: base.mapId,
      diplomacy: base.diplomacy,
      aiNations: base.aiNations,
      maxSeatsPerNation: base.maxSeatsPerNation,
      partnerMode: base.partnerMode,
      mapEvents: base.mapEvents,
      listed: base.listed,
      // Read-only: only QUICK_PLAY sets it (newRoom), never a client patch.
      quickPlay: base.quickPlay,
      theatre: base.theatre,
    };
    if (typeof patch.listed === 'boolean') next.listed = patch.listed;
    if (typeof patch.mapEvents === 'boolean') next.mapEvents = patch.mapEvents;
    if (isWhole(patch.maxPlayers)) {
      next.maxPlayers = Math.min(MAX_PLAYERS_CAP, Math.max(1, patch.maxPlayers));
    }
    if (isMapId(patch.mapId) && !isTheatreMap(patch.mapId)) next.mapId = patch.mapId;
    if (oneOf(ROOM_DIPLOMACY_SETTINGS, patch.diplomacy)) next.diplomacy = patch.diplomacy;
    if (Array.isArray(patch.aiNations)) next.aiNations = sanitizeAINations(patch.aiNations);
    if (isWhole(patch.maxSeatsPerNation)) {
      next.maxSeatsPerNation = Math.min(MAX_SEATS_PER_NATION, Math.max(1, patch.maxSeatsPerNation));
    }
    if (oneOf(PARTNER_MODES, patch.partnerMode)) next.partnerMode = patch.partnerMode;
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

  /** A new room's settings. The theatre is chosen here for good: its sides, seats and chairs fit no other kind of room. */
  function createSettings(sent: unknown, base: RoomSettings = DEFAULT_SETTINGS): RoomSettings {
    const def = crisisTheatre(fieldsOf<'theatre'>(sent).theatre ?? base.theatre, testTheatres);
    return def ? crisisSettings(def, sanitizeSettings(base, sent)) : battleSettings(sent, base);
  }

  /** AI nations beyond the map's spawns (one kept for the host) are dropped. */
  function battleSettings(sent: unknown, base: RoomSettings): RoomSettings {
    const settings = sanitizeSettings(base, sent);
    const spawns = getMapCatalogEntry(settings.mapId).maxPlayers;
    settings.aiNations = settings.aiNations.slice(0, Math.max(0, spawns - 1));
    return settings;
  }

  /**
   * Display names reach other seats, system chat lines and the public feed: control characters
   * (newlines included), zero-width and bidi-override / isolate characters are removed so a name
   * cannot break lines or render as someone else's. Blank-looking characters (format and default-
   * ignorable code points, Hangul fillers, the braille blank) go too, and a name with no visible
   * letter, digit, punctuation or symbol left falls back to 'Commander' (polish loop 53).
   */
  function sanitizeName(name: unknown): string {
    if (typeof name !== 'string') return 'Commander';
    const clean = oneAlphabet(tidy(name, 24));
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(clean) && !isReservedName(clean) ? clean : 'Commander';
  }

  /** Nobody in a room has a name that looks like somebody else's there: "WOLF-11 (2)". */
  function nameIn(room: Room, id: PlayerId, name: string): string {
    const taken = new Set(room.lobby.players.filter((p) => p.id !== id).map((p) => nameKey(p.name)));
    for (let n = 2; ; n++) {
      if (!taken.has(nameKey(name))) return name;
      const more = ` (${n})`;
      name = `${name.replace(/ \(\d+\)$/, '').slice(0, 24 - more.length).trim()}${more}`;
    }
  }

  /** Who this connection is in this room: somebody who was here before, or somebody new. He sits on `seat` now. */
  function seatPerson(room: Room, seat: PlayerId, client: Client): SeatedPerson {
    const { address } = client;
    const known = room.personOfClient.get(client);
    if (known) {
      rejoinLine(known.line, now());
      return takeSeat(room, seat, client, known);
    }
    const credit = (address === undefined ? undefined : room.credits.get(address)) ?? newCredit(now());
    if (address !== undefined) room.credits.set(address, credit);
    // While somebody else from his address is here, he is another one of that house, not the one who left.
    const last = address === undefined || room.lobby.players.some((p) => p.id !== seat && room.persons.get(p.id)?.address === address) ? undefined : room.lastAtAddress.get(address);
    const { tag, chat, marks, moves, orders } = last ?? { tag: randomBytes(6).toString('hex'), chat: [], marks: [], moves: [], orders: newOrderBudget(now()) };
    // An address is no proof that he is the same: the time its people cost the others is shared, what one of them did is not.
    return takeSeat(room, seat, client, { tag, chat, marks, moves, orders, line: inheritLine(credit, now()), address });
  }
  function takeSeat(room: Room, seat: PlayerId, client: Client, person: SeatedPerson): SeatedPerson {
    person.address = client.address;
    room.persons.set(seat, person);
    room.personOfClient.set(client, person);
    if (client.address !== undefined) room.lastAtAddress.set(client.address, person);
    return person;
  }

  /** The voices of these people: one for each address, so that extra tabs count for nothing. In a room of one house everybody has his own. */
  function voicesOf(room: Room, ids: readonly PlayerId[]): number {
    const at = (id: PlayerId) => room.persons.get(id)?.address ?? id;
    const oneHouse = new Set(room.lobby.players.map((p) => at(p.id))).size === 1;
    return new Set(oneHouse ? ids : ids.map(at)).size;
  }

  /** The name he has there. */
  function addPlayer(room: Room, client: Client, wanted: string): string {
    const name = nameIn(room, client.id, wanted);
    const person = seatPerson(room, client.id, client);
    room.lobby.players.push({
      id: client.id,
      person: person.tag,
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
    client.seatedAt = now();
    return name;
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
    const crisis = crisisOf(room);
    if (crisis) return crisis.sides.map((side, slot) => ({ countryId: side.countryId, slot, ai: null }));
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

  /** Where he asks to sit, as far as it makes sense; the rest counts as no wish. */
  const wishOf = (msg: InboundOf<'JOIN_ROOM' | 'JOIN_LISTED' | 'QUICK_PLAY'>): SeatWish => ({
    countryId: isCountryId(msg.countryId) ? msg.countryId : undefined,
    chair: isSingleRole(msg.chair, CABINET_ROLES) ? msg.chair : undefined,
  });

  /** A person in the briefing of a crisis always has a side: the wished one, else the one with fewer people. */
  function seatInCrisis(room: Room, id: PlayerId, wish: SeatWish) {
    const def = crisisOf(room);
    const me = room.lobby.players.find((p) => p.id === id);
    if (!def || !me) return;
    const hasRoom = (c: CountryId) => nationSeats(room, c).length < room.lobby.settings.maxSeatsPerNation;
    me.countryId = sideFor(def, room.lobby.players, wish.countryId, hasRoom) ?? sideFor(def, room.lobby.players, undefined, hasRoom);
    if (me.countryId === null) return;
    me.slot = def.sides.findIndex((s) => s.countryId === me.countryId);
    room.nationJoinSeq.set(id, room.nextJoinSeq++);
    const { chair } = wish;
    if (isSingleRole(chair, CABINET_ROLES) && !nationSeats(room, me.countryId).some((p) => (p.claimedRoles & chair) !== 0)) me.claimedRoles = chair;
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
    // Partner picks (M2.9) end with the nation, and while partners are off.
    for (const countryId of Object.keys(room.lobby.partners) as CountryId[]) {
      if (!nations.has(countryId) || room.lobby.settings.partnerMode === 'off') delete room.lobby.partners[countryId];
    }
    if (crisisOf(room)) {
      // Nobody is unreadied: a chair he chose himself is only taken off him while another would have none.
      for (const countryId of nations.keys()) {
        const seats = nationSeats(room, countryId);
        const chairs = settleChairs(seats);
        seats.forEach((p, i) => {
          p.order = i;
          p.roles = chairs[i];
        });
      }
      return;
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

  /** Untrusted text: cut before anything looks at it, so that its length costs nothing; then filtered. */
  function tidy(text: string, most: number): string {
    const short = stripInvisible(text.slice(0, most * 4)).replace(/\s+/g, ' ').trim().slice(0, most);
    return filterWords(short).slice(0, most).trim();
  }

  /**
   * Chat goes to every seat and into the replayed history: the same characters as sanitizeName go
   * (polish loop 61: bidi overrides, isolates and zero-width padding reached other seats), whitespace
   * collapses, and a line with nothing visible left is dropped ('').
   */
  function sanitizeChat(text: unknown): string {
    if (typeof text !== 'string') return '';
    const clean = tidy(text, CHAT_MAX_LENGTH);
    return /[\p{L}\p{N}\p{P}\p{S}]/u.test(clean) ? clean : '';
  }

  /**
   * Post a chat line. fromId null = system notice. Without `to` (channel 'all') it joins the room's
   * history and goes to everyone; otherwise it goes only to the seats in `to` (not kept in history).
   */
  function postChat(
    room: Room,
    fromId: PlayerId | null,
    text: string,
    name = '',
    channel?: ChatChannel,
    to?: readonly PlayerId[],
    aboutId?: PlayerId,
    you?: { youIds: PlayerId[]; youText: string },
    kept = true,
  ) {
    const msg: ChatMessage = { type: 'CHAT_MESSAGE', id: room.nextChatId++, fromId, ...(fromId !== null ? { person: room.persons.get(fromId)?.tag } : {}), name, text, serverTime: now(), ...(aboutId !== undefined ? { aboutId } : {}), ...(you ?? {}) };
    if (!to) {
      if (kept) room.chat.push(msg);
      if (room.chat.length > CHAT_HISTORY) room.chat.splice(0, room.chat.length - CHAT_HISTORY);
      return broadcast(room, msg);
    }
    msg.channel = channel;
    sendTo(room, to, msg);
  }

  /** A system line about one seat (ChatMessage.aboutId): that seat's own client leaves it out. */
  function postAbout(room: Room, aboutId: PlayerId, text: string, you?: { youIds: PlayerId[]; youText: string }) {
    postChat(room, null, text, '', undefined, undefined, aboutId, you);
  }

  /**
   * A line about somebody who comes or goes. It carries his name and nobody can mute it, so one person gets only a few of them,
   * and they push nothing that people said out of the history.
   */
  function postMove(room: Room, aboutId: PlayerId, text: string, you?: { youIds: PlayerId[]; youText: string }) {
    const person = room.persons.get(aboutId);
    if (person && !withinRate(person.moves, now(), MOVES_TOLD, MOVES_WINDOW_MS)) return;
    postChat(room, null, text, '', undefined, undefined, aboutId, you, false);
  }

  /** Send to the given seats of a room (those with an open socket), once each. */
  function sendTo(room: Room, ids: readonly PlayerId[], msg: ServerMessage) {
    const data = JSON.stringify(msg);
    for (const id of new Set(ids)) {
      const ws = room.sockets.get(id);
      if (ws && ws.readyState === SOCKET_OPEN && !overCap(ws)) ws.send(data);
    }
  }

  /**
   * Resolve a chat / map ping channel (M2.8; design (h)): 'all' (null recipients = everyone),
   * 'nation' (the seats of the sender's nation) or `{to}` (the seats of nation `to` plus the sender's
   * own nation). Returns an error message for a malformed channel, a sender without a nation, or a
   * target that is not a nation of this room.
   */
  function resolveChannel(
    room: Room,
    me: LobbyPlayer,
    raw: unknown,
    fallback: 'all' | 'nation',
  ): { channel: ChatChannel; to: PlayerId[] | null } | string {
    const channel = raw === undefined ? fallback : raw;
    if (channel === 'all') return { channel: 'all', to: null };
    const own = me.countryId;
    const seatsOf = (countries: CountryId[]) =>
      room.lobby.players.filter((p) => p.countryId !== null && countries.includes(p.countryId)).map((p) => p.id);
    if (channel === 'nation') {
      if (own === null) return 'Join a nation first';
      return { channel: 'nation', to: seatsOf([own]) };
    }
    if (channel === 'presidents' || (typeof channel === 'object' && channel !== null && 'chair' in channel)) {
      const def = crisisOf(room);
      if (!def || own === null) return 'That channel exists only in a crisis';
      // A chair a bot holds has nobody to read the line: only the sender gets it back.
      if (channel === 'presidents') {
        if (chairHolder(room, own, ROLE_PRESIDENT) !== me.id) return 'Only a President can write to the other President';
        return { channel, to: def.sides.flatMap((s) => chairHolder(room, s.countryId, ROLE_PRESIDENT) ?? []) };
      }
      const chair: unknown = (channel as { chair: unknown }).chair;
      if (!isSingleRole(chair, CABINET_ROLES)) return 'chair must be one chair';
      return { channel: { chair }, to: [me.id, ...[chairHolder(room, own, chair) ?? []].flat()] };
    }
    if (typeof channel === 'object' && channel !== null && typeof (channel as { to?: unknown }).to === 'string') {
      const target = (channel as { to: string }).to;
      if (own === null) return 'Join a nation first';
      const isNation =
        isCountryId(target) &&
        (room.lobby.players.some((p) => p.countryId === target) ||
          aiNationOf(room, target) !== undefined ||
          (room.config?.players.some((n) => n.countryId === target) ?? false));
      if (!isNation) return `No nation ${target.slice(0, MAX_PAYLOAD_STRING)} in this room`;
      return { channel: { to: target }, to: seatsOf([own, target]) };
    }
    return "channel must be 'all', 'nation', 'presidents', {to: countryId} or {chair}";
  }

  /** The person in a chair now, or null when the bots hold it. */
  function chairHolder(room: Room, countryId: CountryId, chair: number): PlayerId | null {
    if (room.lobby.phase === 'waiting') return room.lobby.players.find((p) => p.countryId === countryId && (p.roles & chair) !== 0)?.id ?? null;
    return room.seatRoles?.find((s) => s.kind === 'human' && s.active && s.nation === nationIdOf(countryId) && (s.roles & chair) !== 0)?.id ?? null;
  }

  /** Sliding-window limiter shared by chat and map pings: true when one more fits. */
  function withinRate(times: number[], at: number, most = CHAT_MAX_PER_WINDOW, windowMs = CHAT_WINDOW_MS): boolean {
    while (times.length > 0 && at - times[0] >= windowMs) times.shift();
    if (times.length >= most) return false;
    times.push(at);
    return true;
  }

  /** Lobby token bucket (M2.8): refills continuously to `capacity` per `windowMs`. */
  function takeLobbyToken(client: Client): boolean {
    const at = now();
    const refill = ((at - client.lobbyTokensAt) * bucket.capacity) / bucket.windowMs;
    client.lobbyTokens = Math.min(bucket.capacity, client.lobbyTokens + Math.max(0, refill));
    client.lobbyTokensAt = at;
    if (client.lobbyTokens < 1) return false;
    client.lobbyTokens -= 1;
    return true;
  }

  function destroyRoom(room: Room) {
    if (room.lobby.phase === 'in_game' && room.feed.finishedAt !== null && room.finishedSeats.size > 0) {
      finishedStubs.set(room.lobby.matchId, {
        finishedSeats: room.finishedSeats,
        outcomes: room.outcomes,
        regroupCode: room.regroupCode,
        starts: startsOf(room),
        settings: room.lobby.settings,
        names: new Map(room.lobby.players.map((p) => [p.id, p.name] as const)),
        watchers: room.awayWatchers,
        expiresAt: now() + FINISHED_STUB_MS,
      });
    } else if (room.lobby.phase === 'in_game' && room.feed.finishedAt === null && room.finishedSeats.size > 0) {
      abandonedStubs.set(room.lobby.matchId, { seats: room.finishedSeats, expiresAt: now() + FINISHED_STUB_MS });
    }
    if (room.waitingTimer) waitingTimers.clear(room.waitingTimer);
    clearTickLog(room);
    clearPaceTimer(room);
    unlist(room);
    rooms.delete(room.lobby.matchId);
    liveFeed.roomClosed(feedView(room));
  }

  /** `surrender`: the player chose to leave (LEAVE_ROOM), not a dropped or timed-out socket. */
  function leaveRoom(client: Client, surrender = false) {
    const room = client.room;
    if (!room) return;
    const seat = client.id;
    chargeHold(room, seat);
    if (room.lobby.phase === 'waiting' && now() - client.seatedAt >= LEFT_SOON_MS) {
      for (const [code, at] of client.left) if (now() - at >= LEFT_ROOM_MS) client.left.delete(code);
      client.left.set(room.lobby.matchId, now());
    }
    client.room = null;
    room.sockets.delete(seat);
    // Somebody else may take the seat of a running crisis next, and a seat id names one connection.
    if (runningCrisis(room) && !client.closed) {
      rename(client, randomUUID());
      send(client.ws, { type: 'WELCOME', playerId: client.id, reconnectToken: client.token });
    }
    seatGone(room, seat, surrender);
  }

  /** The connection is known by another id from now on, with a new token. */
  function rename(client: Client, id: PlayerId) {
    if (clientsById.get(client.id) === client) clientsById.delete(client.id);
    client.id = id;
    clientsById.set(id, client);
    client.token = randomBytes(16).toString('hex');
    client.prevToken = undefined;
  }

  /**
   * The socket of a seat in a running match dropped (not LEAVE_ROOM). With a disconnect grace the seat
   * is held (M2.8): it stays connected for lockstep, so the room waits on it, and a REJOIN with its
   * token inside the grace takes it back. Otherwise, or in the lobby, it leaves as before.
   */
  function dropRoom(client: Client) {
    const room = client.room;
    if (!room) return;
    // A waiting briefing holds the seat for the grace too (polish loop 28): a Wi-Fi or mobile blip
    // used to remove it at once, which destroyed a lone host's room and its invite code (or cost the
    // host its rights and nation). The lobby entry stays (connected: false; the match cannot start
    // until it is back), a REJOIN with the seat's token takes it back, expireAway removes it after.
    const lobbyEntry = room.lobby.phase === 'waiting' ? room.lobby.players.find((p) => p.id === client.id) : undefined;
    if (graceMs > 0 && lobbyEntry) {
      client.room = null;
      room.sockets.delete(client.id);
      room.away.set(client.id, { since: now(), token: client.token, prevToken: client.prevToken, address: client.address });
      lobbyEntry.connected = false;
      broadcastLobby(room);
      return;
    }
    const seat = room.seatRoles?.find((s) => s.id === client.id);
    // A defeated nation's seat, or any seat once the match is over, has nothing to come back to:
    // holding it would only stall the survivors' lockstep for the whole grace.
    const holdable =
      (runningCrisis(room)
        ? seat?.kind === 'human' && (room.joining.has(client.id) || !room.seatLeft.has(client.id))
        : graceMs > 0 && seat?.kind === 'human' && seat.active && !room.seatLeft.has(client.id)) &&
      room.lobby.phase === 'in_game' &&
      seat !== undefined &&
      !room.defeated.has(String(seat.nation)) &&
      room.feed.finishedAt === null;
    if (!holdable) {
      // After the match: remember the seat so its reconnected socket can still REGROUP the squad.
      if (room.lobby.phase === 'in_game' && room.feed.finishedAt !== null && seat?.kind === 'human') {
        room.finishedSeats.set(client.id, { token: client.token, prevToken: client.prevToken });
      }
      // A defeated (or already released) seat watching the rest of the match: a REJOIN may bring the
      // view back after a blip, as a watcher the lockstep never waits on.
      if (room.lobby.phase === 'in_game' && room.feed.finishedAt === null && seat?.kind === 'human' && (room.seatLeft.has(client.id) || room.defeated.has(String(seat.nation)))) {
        room.watchSeats.set(client.id, { token: client.token, prevToken: client.prevToken, since: now() });
      }
      return leaveRoom(client);
    }
    chargeHold(room, client.id);
    client.room = null;
    room.sockets.delete(client.id);
    // Even the last socket's seat is held (e.g. one human against AI nations); if nobody comes back,
    // the grace expiry leaves the seat and destroys the room.
    room.away.set(client.id, { since: now(), token: client.token, prevToken: client.prevToken, address: client.address });
    const name = room.lobby.players.find((pl) => pl.id === client.id)?.name ?? 'A player';
    postMove(room, client.id, `${name} lost connection`);
    noteBreak(room, client);
    // Pending ack comparisons may have been waiting only on this seat.
    for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
    if (graceOf(room, client.id) === 0) expireAway(room);
  }

  /** This person's line failed the others once more. */
  function noteBreak(room: Room, client: Client): void {
    const line = lineOf(room, client.id);
    if (!line) return;
    line.breaks++;
    line.freeAt = now() + probationMs(line);
  }

  /** A watcher seat (see watchSeats) of the running match that dropped less than the grace ago. */
  function watcherInGrace(room: Room): boolean {
    if (graceMs <= 0 || room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null) return false;
    for (const w of room.watchSeats.values()) if (now() - w.since < graceMs) return true;
    return false;
  }

  /** Seats whose disconnect grace ran out leave (heartbeat; also checked before a REJOIN). */
  function expireAway(room: Room) {
    // Polish loop 66: a room kept up only for a dropped watcher's grace goes once that grace is over.
    if (room.sockets.size === 0 && room.away.size === 0 && room.lobby.phase === 'in_game' && !watcherInGrace(room)) {
      destroyRoom(room);
      return;
    }
    for (const [id, away] of [...room.away]) {
      if (away.parkedAt !== undefined) {
        // Once the battle is over a parked seat has nothing to rejoin: it is released (Regroup instead).
        if (room.feed.finishedAt === null && now() - away.parkedAt < parkedHoldMs) continue;
      } else {
        if (now() - away.since < graceOf(room, id)) continue;
        // Every human of a multi-human match dropped at once (one router blip, laptops asleep): hold the
        // seats in grace (lockstep frozen) for the parked hold as well, instead of destroying the room
        // when the grace ends. Parking would let paced empty ticks run the match with nobody there.
        if (allHumansAway(room) && now() - away.since < graceOf(room, id) + parkedHoldMs) continue;
        if (canPark(room, id)) {
          parkSeat(room, id, away);
          if (rooms.get(room.lobby.matchId) !== room) return;
          continue;
        }
      }
      if (!rooms.has(room.lobby.matchId)) return;
      releaseSeat(room, id, away);
    }
  }

  /**
   * An away seat leaves the match for good (grace or parked hold over, or a REJOIN loop). Its token is
   * kept in finishedSeats so its fresh connection can still REGROUP the squad and REJOIN learns how the
   * battle ended (playtest 5: a seat dropped for being away had no way back to its squad; polish loop 68:
   * the stall-loop paths skipped this, so their seat got 'away too long', no Regroup and no stub).
   */
  function releaseSeat(room: Room, id: PlayerId, away: AwaySeat | undefined) {
    room.away.delete(id);
    if (room.lobby.phase === 'in_game' && away) {
      room.finishedSeats.set(id, { token: away.token, prevToken: away.prevToken });
      if (room.feed.finishedAt !== null && room.replays.size === 0 && room.away.size === 0) clearTickLog(room);
    }
    seatGone(room, id);
  }

  /**
   * A seat whose grace ran out mid-match is parked (see parkedHoldMs) only while the battle is still
   * on, another human seat is connected and playing (a defeated watcher does not count: polish loop 67,
   * the AI ran over the last active player's base with only a spectator there), and the seat is not a
   * REJOIN loop (stall-dropped twice, or idle since a full replay).
   */
  function canPark(room: Room, id: PlayerId): boolean {
    if (parkedHoldMs <= 0 || room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null) return false;
    if ((room.stallDrops.get(id) ?? 0) >= 2 || room.replayIdle.has(id)) return false;
    // The bots play on in a crisis, also while the only person left is still loading.
    if (runningCrisis(room)) return room.sockets.size > 0;
    if (room.seatLeft.has(id)) return false;
    return lockstepIds(room).some((other) => other !== id && !room.away.has(other) && room.sockets.has(other));
  }

  /**
   * A running, unfinished match whose human seats still in it (not left, not defeated) are all inside
   * their disconnect grace (polish loop 59). Polish loop 67: one such seat is enough (a lone human
   * against AI, or the last active player beside watchers): nobody waits on the frozen lockstep, and
   * its room was destroyed after the plain grace while the client kept redialling for grace + hold.
   */
  function allHumansAway(room: Room): boolean {
    if (room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null) return false;
    if (runningCrisis(room)) return room.sockets.size === 0;
    const humans = (room.seatRoles ?? []).filter((s) => s.kind === 'human' && s.active && !room.seatLeft.has(s.id) && !room.defeated.has(String(s.nation)));
    return humans.length >= 1 && humans.every((s) => room.away.has(s.id));
  }

  function parkSeat(room: Room, id: PlayerId, away: AwaySeat) {
    chargeHold(room, id);
    away.parkedAt = now();
    const p = room.lobby.players.find((pl) => pl.id === id);
    if (p) p.connected = false;
    if (runningCrisis(room)) benchSeat(room, id);
    broadcastLobby(room);
    const secs = Math.round(parkedHoldMs / 1000);
    postAbout(room, id, `${p?.name ?? 'A player'} is out of contact: the battle goes on, and they can still rejoin for ${secs} s`);
    for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
    reevaluateFeed(room);
    flushTicks(room);
  }

  /**
   * A seat left its room (its socket is already removed from room.sockets). `surrender` marks a
   * deliberate leave: its SEAT_LEFT carries surrender: true, so a nation left with no active seat is
   * defeated at once instead of after the sim's ABANDON_GRACE.
   */
  function seatGone(room: Room, seatId: PlayerId, surrender = false) {
    room.away.delete(seatId);
    room.resuming.delete(seatId);
    room.lateShift.delete(seatId);
    room.joining.delete(seatId);
    const leaverName = room.lobby.players.find((pl) => pl.id === seatId)?.name ?? 'A player';

    if (room.lobby.phase === 'in_game') {
      // Keep the player in the roster (their units stay in the sim) but stop waiting on them.
      const p = room.lobby.players.find((pl) => pl.id === seatId);
      if (p) p.connected = false;
      if (!room.seatLeftAtTick.has(seatId)) room.seatLeftAtTick.set(seatId, room.nextTick);
    } else {
      room.lobby.players = room.lobby.players.filter((pl) => pl.id !== seatId);
      room.nationJoinSeq.delete(seatId);
    }

    if (room.lobby.hostId === seatId) {
      // Every other seat in its reconnect grace (polish loop 30): the first remaining seat still takes
      // the host, or the room was left with a hostId nobody holds (NOT_HOST for everyone, for good).
      const nextHost = room.lobby.players.find((p) => p.connected) ?? room.lobby.players.find((p) => p.id !== seatId);
      if (nextHost) {
        room.lobby.hostId = nextHost.id;
        for (const p of room.lobby.players) p.isHost = p.id === nextHost.id;
      }
    }

    // Once per seat: a watcher (see watchSeats) leaving again is not news.
    // Nor is somebody who leaves after the end that he saw.
    if (room.lobby.phase === 'in_game' && room.feed.finishedAt === null && !room.seatLeft.has(seatId) && !room.sawEnd.has(seatId)) {
      const p = room.lobby.players.find((pl) => pl.id === seatId);
      if (p && takeLifecycleToken(room.seatAddress.get(seatId))) {
        liveFeed.publish(feedView(room), { kind: 'player_left', actor: feedPlayer(p), target: null });
      }
    }
    // Seats still inside their reconnect grace keep the room alive (expireAway destroys it after
    // the last one expires: that seatGone call reaches here with `away` empty).
    // A watcher seat that just dropped keeps it for its grace too (polish loop 66), so a REJOIN brings
    // its view back; expireAway destroys the room after.
    if (room.sockets.size === 0 && room.away.size === 0 && !watcherInGrace(room)) return destroyRoom(room);
    // The seat of a crisis is free for somebody else now.
    if (runningCrisis(room)) room.lobby.players = room.lobby.players.filter((pl) => pl.id !== seatId);
    broadcastLobby(room);
    const leaver = room.lobby.players.find((pl) => pl.id === seatId)?.name ?? leaverName;
    postMove(room, seatId, `${leaver} left`);

    if (room.lobby.phase === 'waiting') maybeStartMatch(room);
    else if (room.lobby.phase === 'in_game') {
      injectSeatLeft(room, seatId, surrender);
      // Pending ack comparisons (and feed reports) may now be complete (or only waiting on the leaver).
      for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
      reevaluateFeed(room);
      flushTicks(room);
    }
  }

  // ---------------------------------------------------------------------------
  // Match start
  // ---------------------------------------------------------------------------

  /** As many battles started from this address, or from its IPv6 /48, are running as one may have (MAX_RUNNING_PER_ADDRESS). */
  function tooManyRunning(address: string | undefined): boolean {
    if (address === undefined) return false;
    const block = addressBlockKey(address);
    let here = 0;
    let inBlock = 0;
    for (const r of rooms.values()) {
      if (r.startedFrom === undefined || r.feed.finishedAt !== null) continue;
      if (r.startedFrom === address) here++;
      if (block !== undefined && addressBlockKey(r.startedFrom) === block) inBlock++;
    }
    return here >= maxRunningPerAddress || inBlock >= maxRunningPerAddress * BLOCK_BUDGET_FACTOR;
  }

  /**
   * Start once every seat is ready and in a nation and at least MIN_NATIONS nations were joined.
   * `readier` (the seat whose SET_READY completed the room) hears NOT_ENOUGH_NATIONS otherwise (not in
   * a quick-play room, where readying up alone is the normal flow).
   */
  function maybeStartMatch(room: Room, readier?: Client) {
    const players = room.lobby.players;
    // A seat inside its waiting-room grace (connected: false) holds the start until it is back or gone.
    if (players.length === 0 || !players.every((p) => p.ready && p.countryId && p.connected)) return;
    const nations = matchNations(room); // AI nations count toward MIN_NATIONS
    const crisis = crisisOf(room);
    if (!crisis && nations.length < MIN_NATIONS) {
      // Quick play: a lone commander readies up on arrival and waits for company; that is expected,
      // so no error (the client would only discard it).
      if (readier && !room.lobby.settings.quickPlay) {
        const n = MIN_NATIONS;
        fail(readier.ws, 'NOT_ENOUGH_NATIONS', `At least ${n} nation${n === 1 ? '' : 's'} must be joined to start`);
      }
      return;
    }
    if (tooManyRunning(hostAddress(room))) {
      // He stands down, so that pressing Ready again asks again.
      const asker = readier ?? clientById(room.lobby.hostId);
      const seat = players.find((p) => p.id === asker?.id);
      if (!asker || !seat) return;
      seat.ready = false;
      broadcastLobby(room);
      return fail(asker.ws, 'RATE_LIMITED', `${TOO_MANY_BATTLES}: wait for one to end`);
    }

    // Nations sorted by slot; each lists its seats in join order with their effective roles (a
    // partition of ALL_ROLES per nation, M2.6). An AI nation has one all-roles seat of kind 'ai'
    // (static: the relay never sees its commands).
    const diplomacy = room.lobby.settings.diplomacy;
    const partnerMode = room.lobby.settings.partnerMode;
    let seats: MatchSeat[] = [];
    let aiCount = 0;
    const nationList: MatchConfig['players'] = (crisis ? [] : nations).map(({ countryId, slot, ai }) => {
      const id = nationIdOf(countryId);
      let name: string;
      if (ai) {
        name = aiDisplayName(++aiCount, ai.difficulty);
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
      // Partners (M2.9) likewise only in 'bonus' rooms: the President's pick, else the domestic grant.
      const control = ai ? { control: 'ai' as const, aiDifficulty: ai.difficulty } : {};
      const partner = partnerMode === 'bonus' ? { partnerId: room.lobby.partners[countryId] ?? DOMESTIC_PARTNER } : {};
      return diplomacy === 'off'
        ? { id, name, slot, countryId, ...partner, ...control }
        : { id, name, slot, countryId, blocId: blocOf(countryId), ...partner, ...control };
    });

    room.lobby.phase = 'in_game';
    room.startedFrom = hostAddress(room);
    const common = {
      matchId: room.lobby.matchId,
      matchSeed: randomInt(0, 2 ** 32 - 1) >>> 0,
      tickRateHz: TICK_RATE_HZ,
      // What the relay has timed itself, and less if his page says so: his word alone delayed everybody's orders.
      // A line that was not timed yet counts as a short one; reviewDelay corrects that within a second or two.
      inputDelayTicks: inputDelayFor(room.lobby.players.map((p) => {
        const line = clientById(p.id)?.lineMs ?? null;
        return line === null ? null : Math.min(p.pingMs ?? line, line);
      })),
      contentHash: SIM_CONTENT_HASH,
    };
    room.config = crisis ? crisisConfig(room, crisis, common) : {
      ...common,
      mapId: room.lobby.settings.mapId,
      players: nationList,
      seats,
      ...(diplomacy === 'off' ? {} : { diplomacy }),
      ...(room.lobby.settings.mapEvents ? { mapEvents: true } : {}),
      airlift: true,
      raids: true,
      navies: true,
      steadyWar: true,
      longGuns: true,
      spacing: true,
      lastingOre: true,
      bigFights: true,
      finalRules: true,
    };
    seats = room.config.seats!;
    // The role mirror starts from the seats exactly as every sim validates them (the relay built
    // them: unique ids, partitioned roles), in the sim's id order.
    room.seatRoles = seats
      .map((s) => ({ id: s.id, nation: s.nationId, roles: s.roles, order: s.order, active: !s.vacant, kind: s.kind, lastCommandTick: 0 }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    room.seatAddress.clear();
    for (const s of seats) if (s.kind === 'human' && !s.vacant) room.seatAddress.set(s.id, clientById(s.id)?.address);
    room.seatLeftAtTick.clear();
    room.seatLeft = new Set(seats.filter((s) => s.vacant).map((s) => s.id));
    room.feed.startedAt = Date.now();
    room.startedAtClock = now();
    room.paceAnchor = room.startedAtClock;
    room.blockedSince = room.startedAtClock;
    room.heldSince = room.startedAtClock;
    broadcastLobby(room);
    // Per seat: each START_MATCH carries that seat's own reconnect token (M2.8).
    for (const [id, ws] of room.sockets) {
      send(ws, { type: 'START_MATCH', config: room.config, reconnectToken: clientById(id)?.token });
    }
    if (takeLifecycleToken(hostAddress(room))) {
      liveFeed.publish(feedView(room), {
        kind: 'match_started',
        actor: null,
        target: null,
        players: [...nationFeedPlayers(room.config).values()],
      });
    }

    // Pre-fill the input-delay window with empty ticks so the clients can start simulating.
    for (let t = 0; t < room.config.inputDelayTicks; t++) broadcastTick(room, { type: 'TICK', tick: t, commands: [] });
    room.nextTick = room.config.inputDelayTicks;
    room.inputDelay = room.delayAsked = room.config.inputDelayTicks;
    room.delayCalmSince = room.startedAtClock;
    room.paceWindow = { tick: room.nextTick, at: room.startedAtClock };
    room.paceWaits.clear();
    armWaitingNotice(room);
  }

  /** The match of a crisis room: its people, and empty seats up to a full side with ids no connection has. */
  function crisisConfig(room: Room, def: TheatreDefinition, common: Pick<MatchConfig, 'matchId' | 'matchSeed' | 'tickRateHz' | 'inputDelayTicks'> & { contentHash: string }): MatchConfig {
    const sides = def.sides.map((side) => nationSeats(room, side.countryId));
    const vacant = (i: number) => Array.from({ length: SEATS_PER_SIDE - 1 - sides[i].length }, () => randomUUID());
    return matchConfigFor({
      ...common,
      def,
      people: sides.flat().map((p) => ({ id: p.id, name: p.name, countryId: p.countryId!, chairs: p.claimedRoles })),
      vacantIds: [vacant(0), vacant(1)],
    });
  }

  // ---------------------------------------------------------------------------
  // Joining a running crisis (docs/theatre-design.md, section 4)
  // ---------------------------------------------------------------------------

  /** The empty seat somebody could take in a running crisis, or null. `client`: he may take the id he already has. */
  function crisisSeat(room: Room, wish: SeatWish, client?: Client): { id: PlayerId; order: number; countryId: CountryId; slot: number } | null {
    const def = crisisOf(room);
    if (!def || !runningCrisis(room) || !room.seatRoles || room.nextTick >= JOIN_UNTIL_TICK) return null;
    // Whoever joins replays the match from its first tick.
    if (room.tickLog[0]?.tick !== 0 || room.lobby.players.length >= room.lobby.settings.maxPlayers) return null;
    const taken = new Set(room.lobby.players.map((p) => p.id));
    const free = (countryId: CountryId) =>
      room
        .seatRoles!.filter((s) => s.nation === nationIdOf(countryId) && s.kind === 'human' && !s.active && !taken.has(s.id) && (clientsById.get(s.id) ?? client) === client)
        .sort((a, b) => a.order - b.order)[0];
    const countryId = sideFor(def, room.lobby.players, wish.countryId, (c) => free(c) !== undefined);
    if (countryId === null) return null;
    const { id, order } = free(countryId);
    return { id, order, countryId, slot: def.sides.findIndex((s) => s.countryId === countryId) };
  }

  /** Seat `client` in a running crisis: he gets the whole match to replay and comes in once he has caught up, or hears why not yet. False when there is no seat. */
  function joinRunning(room: Room, client: Client, wanted: string, wish: SeatWish): boolean {
    if (!crisisSeat(room, wish, client)) return false;
    if (!takeJoinReplay(client)) {
      fail(client.ws, 'RATE_LIMITED', 'Slow down: you have joined running battles too often. Try again in a few seconds');
      return true;
    }
    if (client.room) leaveRoom(client);
    const seat = crisisSeat(room, wish, client);
    if (!seat || rooms.get(room.lobby.matchId) !== room) return false;
    const { id } = seat;
    const name = nameIn(room, id, wanted);
    room.book.newPerson(id);
    rename(client, id);
    const person = seatPerson(room, id, client);
    room.seatAddress.set(id, client.address);
    room.joining.set(id, { roles: wish.chair ?? 0, name });
    room.resuming.set(id, now());
    room.nationJoinSeq.set(id, room.nextJoinSeq++);
    room.lobby.players.push({
      id, person: person.tag, name, slot: seat.slot, countryId: seat.countryId, claimedRoles: 0, roles: 0, order: seat.order,
      ready: true, isHost: false, connected: false, pingMs: null,
    });
    room.replayAt.set(id, now());
    room.replayCount.set(id, 1);
    replayTo(room, client, { lastTick: -1, heldThrough: room.nextTick - 1, full: true, joined: true });
    broadcastLobby(room);
    sendChatHistory(room, client);
    postMove(room, id, `${name} is on the way`);
    // With everybody else gone the match stood still: it goes on for him.
    flushTicks(room);
    return true;
  }

  /**
   * KICK in a running crisis. The host alone may remove somebody of his own side, or a line that failed again and again;
   * anybody else goes when more than half of the other people ask for it, so that no host throws out the side that is winning.
   * Where strangers meet, a cabinet of three or more is not the host's alone: a second one of them must ask too.
   */
  function voteOut(room: Room, client: Client, seat: unknown): void {
    const people = room.lobby.players;
    const me = people.find((p) => p.id === client.id);
    const target = people.find((p) => p.id === seat && p.id !== client.id);
    if (!me || !target) return fail(client.ws, 'BAD_MESSAGE', 'There is nobody in that seat');
    const votes = room.kickVotes.get(target.id) ?? new Set<PlayerId>();
    const others = people.filter((p) => p.id !== target.id);
    const voices = (list: readonly LobbyPlayer[]) => voicesOf(room, list.map((p) => p.id));
    const asking = () => voices(others.filter((p) => votes.has(p.id)));
    const before = asking();
    room.kickVotes.set(target.id, votes.add(me.id));
    const have = asking();
    const line = lineOf(room, target.id);
    const bad = failedOften(line) || (line?.inherited === 0 && line.slow === true && room.resuming.has(target.id));
    const need = votesNeeded(voices(others), bad);
    const side = people.filter((p) => p.countryId === target.countryId);
    const sideAsks = side.filter((p) => votes.has(p.id));
    const hostOfSide = side.find((p) => p.isHost && votes.has(p.id));
    const wantsSecond = room.wasListed && side.length >= CABINET_VOTE_FROM;
    const by: RemovedBy | null =
      hostOfSide && !wantsSecond ? 'host' : hostOfSide && voices(sideAsks) >= 2 ? 'side' : bad && have > 0 && (me.isHost || have >= need) ? 'line' : have >= need ? 'others' : null;
    if (by === null) {
      if (need > voices(others)) return fail(client.ws, 'BAD_MESSAGE', others.length === 1 ? 'With two people in a war, only somebody who holds it up can be removed' : 'The people of one connection have one voice: only somebody who holds the war up can be removed');
      // Said once: asking again, or from another tab, adds nothing but noise.
      if (have > before) postChat(room, null, `${me.name} asks to remove ${target.name}: ${hostOfSide ? `one more of the ${side.length} on that side must ask` : `${have} of ${need}`}`);
      return;
    }
    const away = room.away.get(target.id);
    const gone = clientById(target.id);
    const address = gone?.address ?? away?.address;
    banAddress(room, target.id, address);
    postChat(room, null, `${target.name} was removed`);
    if (gone && gone.room === room) {
      send(gone.ws, { type: 'ERROR', code: 'KICKED', message: 'You were removed from this room', removedBy: by });
      leaveRoom(gone);
      // He has another id now: the seat's belongs to whoever takes it next.
      room.kicked.add(gone.id);
    } else seatGone(room, target.id);
  }

  /**
   * A removed person's address takes no part in this room again, unless somebody else plays from it: one removal is no reason
   * to lock out a household, a second one from the same address is. Whoever is inside stays, and may reconnect.
   */
  function banAddress(room: Room, seat: PlayerId, address: string | undefined): void {
    if (address === undefined) return;
    const shared = [...room.sockets.keys()].some((id) => id !== seat && clientById(id)?.address === address);
    if (shared && !room.removedFrom.has(address)) room.removedFrom.add(address);
    else room.kickedAddresses.add(address);
  }

  /** The bots take this person's chairs until he has caught up (resumeSeat), when he gets back those they still hold. */
  function benchSeat(room: Room, id: PlayerId) {
    if (!room.joining.has(id)) {
      // He may have come back a moment ago, with his SEAT_JOINED still waiting for the next tick.
      const back = room.submissions.get(room.nextTick)?.get(RELAY_SEAT_ID)?.filter((c) => c.type === 'SEAT_JOINED' && c.seat === id).at(-1);
      const roles = back?.type === 'SEAT_JOINED' ? back.roles : (room.seatRoles?.find((s) => s.id === id)?.roles ?? 0);
      room.joining.set(id, { roles, name: room.lobby.players.find((p) => p.id === id)?.name ?? 'Commander' });
    }
    injectSeatLeft(room, id);
  }

  /** Since when the others wait before the next tick: it is due and half of them have answered. Infinity while they do not. */
  function waitingSince(room: Room, ids: readonly PlayerId[]): number {
    if (ids.length < 2) return Infinity;
    const subs = room.submissions.get(room.nextTick);
    const half = ids.map((id) => (subs?.has(id) ? (room.answeredAt.get(id) ?? 0) : Infinity)).sort((a, b) => a - b)[Math.ceil(ids.length / 2) - 1];
    return Math.max(half, dueAt(room), room.heldSince);
  }

  /**
   * Counts how long the others have waited for this seat so far, however that wait ends: he answers, drops, leaves, comes back
   * or is put aside. True when it has used up their patience (Credit).
   */
  function chargeHold(room: Room, id: PlayerId, until = now(), from?: number): boolean {
    const line = lineOf(room, id);
    if (!tickPacing || !line || !runningCrisis(room) || !room.played.has(id)) return false;
    if (from === undefined) {
      const ids = lockstepIds(room);
      if (!ids.includes(id) || room.submissions.get(room.nextTick)?.has(id)) return false;
      from = waitingSince(room, ids);
    }
    const total = until - from;
    const before = room.charged.get(id) ?? 0;
    if (!(total > before)) return false;
    room.charged.set(id, total);
    return chargeCredit(line, now(), total, before);
  }

  /** The next tick goes out: counts the waits for each of these seats. Returns those that have held the match up for too long. */
  function noteWaits(room: Room, ids: readonly PlayerId[]): PlayerId[] {
    const slow: PlayerId[] = [];
    if (room.answeredAt.size > 0) {
      const from = waitingSince(room, ids);
      for (const id of ids) {
        const at = room.answeredAt.get(id) ?? 0;
        if (at <= from) continue;
        const spent = chargeHold(room, id, at, from);
        const pace = room.paces.get(id);
        if (pace && (heldTooLong(pace, lineOf(room, id), now(), at - from) || spent)) slow.push(id);
      }
    }
    room.answeredAt.clear();
    room.charged.clear();
    return slow;
  }

  /** Nobody waits for this person any more, the bots have his chairs; he comes back with his first answer in time (resumeSeat). */
  function putAside(room: Room, entry: LobbyPlayer): void {
    room.paces.delete(entry.id);
    entry.connected = false;
    room.resuming.set(entry.id, now());
    benchSeat(room, entry.id);
    broadcastLobby(room);
  }

  /** The match goes on without a person whose page is too slow. He keeps his connection and plays again once he keeps pace. */
  function benchSlow(room: Room, id: PlayerId): void {
    const client = clientsById.get(id);
    const entry = room.lobby.players.find((p) => p.id === id);
    if (!client || client.room !== room || !entry?.connected) return;
    log(`[relay] SLOW room=${room.lobby.matchId} seat=${id} tick=${room.nextTick}: the others waited too long for it, going on without it`);
    noteBreak(room, client);
    lineOf(room, id)!.slow = true;
    room.catchUpUntil.set(id, now() + REPLAY_PROGRESS_GRACE_MS);
    putAside(room, entry);
    postAbout(room, id, `${entry.name} cannot keep up: the bots take over until the line is better`, { youIds: [id], youText: 'Your page or line is too slow for the others: the bots keep your chairs until you keep up' });
    for (const t of [...room.acks.keys()]) evaluateAcks(room, t);
    reevaluateFeed(room);
  }

  /** A page too slow for the others still runs: it may watch from behind, though not forever (MAX_CATCH_UP_MS). */
  function noteAlive(room: Room, id: PlayerId): void {
    if (room.resuming.has(id) && lineOf(room, id)?.slow) room.catchUpUntil.set(id, Math.max(room.catchUpUntil.get(id) ?? 0, now() + REPLAY_PROGRESS_GRACE_MS));
  }

  /** Whether a seat nobody waits for may play again with its answer to `tick`: not on probation, and a slow one only once it keeps pace. */
  function mayReturn(room: Room, id: PlayerId, tick: number): boolean {
    if (!runningCrisis(room)) return true;
    if (lineOf(room, id)?.slow) {
      const t = now();
      const trial = room.trials.get(id) ?? newTrial(t);
      room.trials.set(id, trial);
      const behind = room.nextTick - tick;
      // Up to date: its time to catch up starts afresh.
      if (behind <= TRIAL_BEHIND) room.resuming.set(id, t);
      noteAlive(room, id);
      if (!passesTrial(trial, t, behind)) return false;
    }
    if (onProbation(room, id)) return false;
    room.trials.delete(id);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Lockstep
  // ---------------------------------------------------------------------------

  function connectedIds(room: Room): PlayerId[] {
    return room.lobby.players.filter((p) => p.connected).map((p) => p.id);
  }

  /** A seat of a nation an agreed player_defeated named: it only watches, it gives no orders. */
  function isWatcherSeat(room: Room, id: PlayerId): boolean {
    const seat = room.seatRoles?.find((s) => s.id === id);
    return !!seat && room.defeated.has(String(seat.nation));
  }

  /**
   * The connected seats the lockstep waits on (tick flush, WAITING, stall drops, STOP_WAITING, acks).
   * Playtest 8: a defeated player on 'Keep watching' whose tab froze held the survivors' battle; a
   * watcher has nothing to submit, so it trails the ticks like a returned watcher instead.
   */
  function lockstepIds(room: Room): PlayerId[] {
    return connectedIds(room).filter((id) => !isWatcherSeat(room, id));
  }

  function clearPaceTimer(room: Room) {
    if (room.paceTimer !== null) timers.clear(room.paceTimer);
    room.paceTimer = null;
  }

  /** The newest tick that may be broadcast now: the wall-clock pace plus PACE_SLACK_TICKS. */
  function pacedBroadcastBound(room: Room): number {
    const delay = room.inputDelay;
    const elapsed = Math.max(0, now() - room.paceAnchor);
    return delay + Math.floor((elapsed * TICK_RATE_HZ) / 1000) + PACE_SLACK_TICKS;
  }

  /** When nextTick may be broadcast by that pace. */
  const dueAt = (room: Room): number => room.paceAnchor + Math.ceil(((room.nextTick - room.inputDelay - PACE_SLACK_TICKS) * 1000) / TICK_RATE_HZ);

  /** nextTick is fully submitted but not yet due: flush again when it is. */
  function armPaceTimer(room: Room) {
    if (room.paceTimer !== null) return;
    room.paceTimer = timers.set(
      () =>
        guard('pace timer', () => {
          room.paceTimer = null;
          if (rooms.get(room.lobby.matchId) !== room || room.lobby.phase !== 'in_game') return;
          flushTicks(room);
        }),
      Math.max(1, dueAt(room) - now()),
    );
  }

  /**
   * The new input delay when the lines have changed since the last review, or undefined. A line that got worse is met
   * as soon as two reviews agree on it (one late PING is no trend), one that got better a tick at a time.
   */
  function reviewDelay(room: Room): number | undefined {
    if (room.nextTick % DELAY_REVIEW_TICKS !== 0) return undefined;
    const active = new Set(lockstepIds(room));
    const asked = inputDelayFor(
      room.lobby.players
        .filter((p) => active.has(p.id))
        .map((p) => {
          // His own word for it, but never more than it takes him to answer.
          const a = room.answerMs.get(p.id);
          const quickest = a ? Math.max(a.now, a.before) : Infinity;
          return p.pingMs === null ? null : Math.min(p.pingMs, quickest);
        }),
    );
    for (const a of room.answerMs.values()) Object.assign(a, { before: a.now, now: Infinity });
    const agreed = Math.min(asked, room.delayAsked);
    room.delayAsked = asked;
    const t = now();
    if (asked >= room.inputDelay) room.delayCalmSince = t;
    if (agreed > room.inputDelay) return (room.inputDelay = agreed);
    // One tick of difference is no reason to change anything.
    if (asked >= room.inputDelay - 1 || t - room.delayCalmSince < DELAY_CALM_MS) return undefined;
    room.delayCalmSince = t - DELAY_CALM_MS + DELAY_STEP_DOWN_MS;
    return --room.inputDelay;
  }

  /** At the end of a pace window that ran clearly below real time: the seat it mostly waited for. */
  function reviewPace(room: Room): PlayerId | undefined {
    const w = room.paceWindow;
    const ticks = room.nextTick - w.tick;
    if (ticks < PACE_WINDOW_TICKS) return undefined;
    const real = ((now() - w.at) * TICK_RATE_HZ) / 1000;
    const [worst] = [...room.paceWaits].sort((a, b) => b[1] - a[1]);
    room.paceWindow = { tick: room.nextTick, at: now() };
    room.paceWaits.clear();
    return worst && worst[1] >= SLOW_WAITS && ticks < real * SLOW_PACE ? worst[0] : undefined;
  }

  /** Broadcast every consecutive tick that all connected players have submitted and that is due. `by` = the seat that just submitted. */
  function flushTicks(room: Room, by?: PlayerId) {
    let advanced = false;
    const slowSeats: PlayerId[] = [];
    for (;;) {
      // A crisis with nobody connected stands still until somebody is.
      if (runningCrisis(room) && room.sockets.size === 0) break;
      const subs = room.submissions.get(room.nextTick);
      const ids = lockstepIds(room);
      // Unpaced (offline harness) room with no active seat left, only watchers: nothing bounds the
      // loop, so stop instead of broadcasting empty ticks forever.
      if (!tickPacing && ids.length === 0) break;
      const waiting = ids.filter((id) => !subs?.has(id));
      if (waiting.length > 0) break;
      // Submitted but ahead of the wall clock: held, and flushed by a timer when it is due.
      if (tickPacing && room.config && room.nextTick > pacedBroadcastBound(room)) {
        armPaceTimer(room);
        break;
      }

      if (tickPacing && runningCrisis(room)) slowSeats.push(...noteWaits(room, ids));
      const sorted = subs ? [...subs.values()].flat().sort(compareCommands) : [];
      const commands = filterTick(room, room.nextTick, sorted);
      room.submissions.delete(room.nextTick);
      if (by !== undefined && !advanced) room.paceWaits.set(by, (room.paceWaits.get(by) ?? 0) + 1);
      const delay = tickPacing ? reviewDelay(room) : undefined;
      const slow = tickPacing ? reviewPace(room) : undefined;
      broadcastTick(room, { type: 'TICK', tick: room.nextTick, commands, ...(delay !== undefined ? { delay } : {}), ...(slow !== undefined ? { slow } : {}) });
      // Polish loop 66: broadcastTick may terminate an over-cap socket and so destroy the room.
      if (rooms.get(room.lobby.matchId) !== room) return;
      room.nextTick += 1;
      advanced = true;
      // A room that fell behind the pace (blocked on a seat, a slow loader) gets at most
      // PACE_SLACK_TICKS of catch-up, not every tick it missed: carry the anchor forward.
      const minAnchor = now() - Math.floor(((room.nextTick - room.inputDelay) * 1000) / TICK_RATE_HZ);
      if (room.paceAnchor < minAnchor) room.paceAnchor = minAnchor;
    }
    if (advanced) {
      room.blockedSince = now();
      room.heldSince = room.blockedSince;
      for (const id of slowSeats) benchSlow(room, id);
      if (slowSeats.length > 0) return flushTicks(room);
      armWaitingNotice(room);
    }
  }

  /**
   * Stall timeout (heartbeat): a running match blocked on one tick for stallMs drops every seat it
   * waits on that is connected, not in its grace and has not submitted the tick, like a dead socket
   * (closeClient + terminate): the seat enters the normal disconnect grace, REJOIN still works, and
   * the grace expiry releases it. A tab whose JS is frozen still answers WS pings in the browser's
   * network stack, so the pong check alone never releases it.
   */
  function checkStall(room: Room) {
    if (stallMs <= 0 || room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null) return;
    const blocked = now() - room.blockedSince;
    if (blocked < Math.min(stallMs, ...(runningCrisis(room) ? lockstepIds(room).map((id) => stallOf(room, id)) : []))) return;
    const subs = room.submissions.get(room.nextTick);
    const t = now();
    for (const [id, until] of [...room.catchUpUntil])
      if (until <= t) {
        room.catchUpUntil.delete(id);
        room.catchUpProgress.delete(id);
      }
    // A seat still replaying its REJOIN gap is busy, not frozen; one still loading has more time (stallOf).
    const silent = lockstepIds(room).filter((id) => !subs?.has(id));
    const crisis = runningCrisis(room);
    const busy = (id: PlayerId) => (!crisis && room.catchUpUntil.has(id)) || blocked < stallOf(room, id);
    const stalled = silent.filter((id) => !busy(id) && !room.away.has(id) && room.sockets.has(id));
    // While a seat is busy, the clock is not restarted: once its allowance ends, the next heartbeat checks it at once.
    if (!silent.some(busy)) room.blockedSince = now();
    let aside = false;
    for (const id of stalled) {
      const client = clientsById.get(id);
      if (!client || client.room !== room) continue;
      const entry = room.lobby.players.find((p) => p.id === id);
      if (crisis && entry && room.catchUpUntil.has(id)) {
        // Back after a short gap and still catching up, or so his page says: he may take his time, but the others do not wait for it.
        log(`[relay] STALL room=${room.lobby.matchId} seat=${id} tick=${room.nextTick}: still catching up, going on without it`);
        chargeHold(room, id);
        const line = lineOf(room, id);
        if (line && line.credit.ms > 0) spendCredit(line);
        putAside(room, entry);
        aside = true;
        continue;
      }
      const drops = room.stallDrops.get(id) ?? 0;
      room.stallDrops.set(id, drops + 1);
      log(`[relay] STALL room=${room.lobby.matchId} seat=${id} tick=${room.nextTick}: no submission for ${stallOf(room, id)} ms, dropping the socket`);
      const line = lineOf(room, id);
      chargeHold(room, id);
      if (line) line.stalled = true;
      if (line && crisis && line.credit.ms > 0) spendCredit(line);
      closeClient(client);
      client.ws.terminate();
      // Stall-dropped before and has not submitted since (a REJOIN loop that never plays): it is
      // not held for another REJOIN, it leaves now.
      if (drops >= 1 && room.away.has(id) && rooms.get(room.lobby.matchId) === room) {
        log(`[relay] STALL room=${room.lobby.matchId} seat=${id}: stalled again without submitting, seat left`);
        releaseSeat(room, id, room.away.get(id));
      }
    }
    if (aside && rooms.get(room.lobby.matchId) === room) flushTicks(room);
  }

  /**
   * A resuming seat (STOP_WAITING went on without it while it replayed) has no stall check: the
   * lockstep does not wait on it. Polish loop 42: one whose tab froze kept its socket on pongs, never
   * got SEAT_LEFT, and its nation's vote held match_over forever. Once its catch-up allowance runs
   * out (no PING.replayedTick progress for REPLAY_PROGRESS_GRACE_MS) or it has resumed for
   * MAX_CATCH_UP_MS, it is dropped like a stall: grace, then park, then SEAT_LEFT.
   */
  function checkResuming(room: Room) {
    if (stallMs <= 0 || room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null) return;
    const t = now();
    for (const [id, since] of [...room.resuming]) {
      // Nobody waits for it, and what it submits is not taken yet: its time to catch up starts afterwards.
      if (onProbation(room, id)) {
        room.resuming.set(id, t);
        room.catchUpUntil.set(id, Math.max(room.catchUpUntil.get(id) ?? 0, lineOf(room, id)!.freeAt + REJOIN_SUBMIT_MS));
        continue;
      }
      const until = room.catchUpUntil.get(id);
      if (until !== undefined && until > t && t - since < MAX_CATCH_UP_MS) continue;
      const client = clientsById.get(id);
      if (!client || client.room !== room || !room.sockets.has(id)) continue;
      room.stallDrops.set(id, (room.stallDrops.get(id) ?? 0) + 1);
      // Its spent allowance goes with the socket (as in checkStall): a REJOIN that follows gets a
      // fresh one instead of the expired deadline (polish loop 43). stallDrops still bounds a loop.
      room.catchUpUntil.delete(id);
      room.catchUpProgress.delete(id);
      log(`[relay] STALL room=${room.lobby.matchId} seat=${id}: resuming seat stopped catching up, dropping the socket`);
      closeClient(client);
      client.ws.terminate();
      if (rooms.get(room.lobby.matchId) !== room) return;
    }
  }

  /**
   * A seat replaying its REJOIN reported (PING.replayedTick) that its replay moved on: it is busy, not
   * frozen, so its catch-up allowance runs at least REPLAY_PROGRESS_GRACE_MS from now (at most
   * MAX_CATCH_UP_MS after its REJOIN). Only a higher tick below the room's next tick counts.
   */
  function noteReplayProgress(room: Room, id: PlayerId, tick: number) {
    if (room.lobby.phase !== 'in_game' || !Number.isInteger(tick)) return;
    const until = room.catchUpUntil.get(id);
    const prog = room.catchUpProgress.get(id);
    if (until === undefined || !prog || tick <= prog.tick || tick >= room.nextTick) return;
    prog.tick = tick;
    const t = now();
    if (until <= t) return; // already expired: checkStall handles it
    room.catchUpUntil.set(id, Math.max(until, Math.min(prog.since + MAX_CATCH_UP_MS, t + REPLAY_PROGRESS_GRACE_MS)));
  }

  /**
   * A resuming seat (see Room.resuming) submitted `tick`, not yet broadcast: it has caught up. Empty
   * submissions fill the ticks before it, and the lockstep waits on it again.
   */
  function resumeSeat(room: Room, id: PlayerId, tick: number) {
    room.resuming.delete(id);
    for (let t = room.nextTick; t < tick; t++) {
      const subs = room.submissions.get(t) ?? new Map<PlayerId, GameCommand[]>();
      if (!subs.has(id)) subs.set(id, []);
      room.submissions.set(t, subs);
    }
    const entry = room.lobby.players.find((p) => p.id === id);
    if (entry) entry.connected = true;
    const seat = room.joining.get(id);
    const line = lineOf(room, id);
    if (line && runningCrisis(room)) renewCredit(line);
    if (seat) {
      room.joining.delete(id);
      room.seatLeft.delete(id);
      room.seatLeftAtTick.delete(id);
      injectRelay(room, { type: 'SEAT_JOINED', seat: id, ...seat });
    }
    broadcastLobby(room);
    postAbout(room, id, `${entry?.name ?? 'A player'} ${seat && !room.played.has(id) ? 'joined' : 'caught up and is back in the battle'}`);
  }

  /**
   * STOP_WAITING (playtest 6: a frozen opponent held the battle for up to 45 s with nothing to do):
   * once the room has been blocked on `tick` for STOP_WAITING_AFTER_MS, release the waited-on seats
   * that are silent or inside their reconnect grace, as if their grace had run out (expireAway parks
   * them when it can, so a REJOIN still takes a seat back). Seats still replaying a REJOIN are busy.
   */
  function stopWaiting(room: Room, client: Client, name: string, tick: unknown) {
    if (room.lobby.phase !== 'in_game' || room.feed.finishedAt !== null || tick !== room.nextTick) return;
    // Only a seat the lockstep waits on may release others (polish loop 33: a defeated watcher could
    // STOP_WAITING the last active human out of the match after a 10 s hiccup).
    const me = room.lobby.players.find((p) => p.id === client.id);
    if (!me?.connected || room.seatLeft.has(client.id) || room.away.has(client.id) || isWatcherSeat(room, client.id)) return;
    if (now() - room.heldSince < STOP_WAITING_AFTER_MS) return;
    const subs = room.submissions.get(room.nextTick);
    const t = now();
    const silent = (id: PlayerId) => id !== client.id && !subs?.has(id);
    const isCatching = (id: PlayerId) => !room.away.has(id) && room.sockets.has(id) && (room.catchUpUntil.get(id) ?? 0) > t;
    const waited = lockstepIds(room).filter((id) => silent(id) && !isCatching(id));
    // Polish loop 39: a seat replaying a long match (a page reload on a slow device) held everyone for
    // its whole allowance (minutes). After CATCH_UP_STOP_WAITING_AFTER_MS the others may go on without
    // it; it keeps its socket and replay, and rejoins the lockstep once it submits a live tick.
    const catching =
      now() - room.heldSince >= CATCH_UP_STOP_WAITING_AFTER_MS ? lockstepIds(room).filter((id) => silent(id) && isCatching(id)) : [];
    if (!waited.length && !catching.length) return;
    const released = [...waited, ...catching];
    const names = released.map((id) => room.lobby.players.find((p) => p.id === id)?.name ?? 'a player');
    const others = names.length - 1;
    postAbout(room, client.id, `${name} chose to continue without ${names.join(', ')}`, {
      youIds: released,
      youText: `${name} chose to continue without you${others > 0 ? ` and ${others} other${others > 1 ? 's' : ''}` : ''}`,
    });
    for (const id of catching) {
      const entry = room.lobby.players.find((p) => p.id === id);
      if (entry) entry.connected = false;
      room.resuming.set(id, t);
      log(`[relay] STOP_WAITING room=${room.lobby.matchId} seat=${id} tick=${room.nextTick}: still catching up, continuing without it`);
    }
    if (catching.length) {
      broadcastLobby(room);
      for (const tk of [...room.acks.keys()]) evaluateAcks(room, tk);
    }
    for (const id of waited) {
      if (!room.away.has(id)) {
        const other = clientsById.get(id);
        if (!other || other.room !== room) continue;
        log(`[relay] STOP_WAITING room=${room.lobby.matchId} seat=${id} tick=${room.nextTick}: released by ${client.id}`);
        closeClient(other);
        other.ws.terminate();
      }
      // The grace ends now (closeClient may already have released the seat when the grace is off).
      const away = room.away.get(id);
      if (away && away.parkedAt === undefined) away.since = now() - graceOf(room, id);
    }
    if (rooms.get(room.lobby.matchId) !== room) return;
    expireAway(room);
    if (rooms.get(room.lobby.matchId) === room) flushTicks(room);
  }

  /** Broadcast a TICK and keep it in the room's recent history (resent to a rejoining seat). */
  function broadcastTick(room: Room, msg: TickMsg) {
    const data = JSON.stringify(msg);
    room.sentAt.set(msg.tick, now());
    room.sentAt.delete(msg.tick - MAX_LEAD_TICKS);
    // After the agreed match_over no new seat is held, so the log is dead weight; it is kept only
    // while a replay still reads from it or a seat that dropped before the finish may still REJOIN.
    if (room.feed.finishedAt === null || room.replays.size > 0 || room.away.size > 0) {
      room.tickLog.push({ tick: msg.tick, data });
      room.tickLogBytes += data.length;
      totalTickLogBytes += data.length + TICK_ENTRY_BYTES;
    }
    // Trim in batches (an O(n) splice per tick would be quadratic over a long match).
    const byteCap = roomByteCap(room);
    if (room.tickLog.length >= tickHistoryCap + tickHistoryTrim || room.tickLogBytes > byteCap) {
      let drop = Math.max(0, room.tickLog.length - tickHistoryCap);
      let bytes = room.tickLogBytes;
      for (let i = 0; i < drop; i++) bytes -= room.tickLog[i].data.length;
      // Past the byte cap: drop down to 3/4 of it, so the next trim is a batch away too.
      if (bytes > byteCap) {
        const target = Math.floor((byteCap * 3) / 4);
        while (drop < room.tickLog.length - 1 && bytes > target) bytes -= room.tickLog[drop++].data.length;
      }
      dropTicks(room, drop, bytes);
    }
    if (totalTickLogBytes > tickLogBudgetBytes) enforceTickLogBudget();
    const stuck: RelaySocket[] = [];
    for (const [seat, ws] of [...room.sockets]) {
      if (room.replays.get(seat)?.ws === ws) {
        pumpReplay(room, seat);
        continue;
      }
      if (ws.readyState !== SOCKET_OPEN) continue;
      if (overCap(ws)) stuck.push(ws);
      else ws.send(data);
    }
    // After the loop: terminate() closes the seat (dropRoom), which may flush and broadcast again.
    for (const ws of stuck) ws.terminate();
  }

  function unsent(ws: RelaySocket): number {
    return ws.bufferedAmount ?? 0;
  }

  function clearTickLog(room: Room) {
    dropTicks(room, room.tickLog.length, 0);
  }

  /** Bytes of the logged TICK frames after `lastTick` (what a REJOIN from there replays). */
  function replayBytesAfter(room: Room, lastTick: number): number {
    let bytes = 0;
    for (let i = room.tickLog.length - 1; i >= 0 && room.tickLog[i].tick > lastTick; i--) bytes += room.tickLog[i].data.length;
    return bytes;
  }

  /** Take the oldest `drop` ticks off a room's log, which leaves `bytes` of text, keeping the relay-wide total in step. */
  function dropTicks(room: Room, drop: number, bytes: number) {
    totalTickLogBytes += bytes - room.tickLogBytes - drop * TICK_ENTRY_BYTES;
    room.tickLogBytes = bytes;
    room.tickLog.splice(0, drop);
  }

  /** What a room's log takes in memory. */
  const logCost = (room: Room) => room.tickLogBytes + room.tickLog.length * TICK_ENTRY_BYTES;

  /** A match with a single human seat keeps a much smaller log (only that seat's reload reads it). */
  function roomByteCap(room: Room): number {
    const humans = room.config?.seats?.filter((s) => s.kind === 'human').length ?? 2;
    return humans <= 1 ? soloTickHistoryByteCap : tickHistoryByteCap;
  }

  /**
   * Over the relay-wide budget: trim the largest logs down to TICK_LOG_FLOOR_BYTES (their newest
   * ticks) until the total fits again, or every log is already at its floor. A log down to its newest
   * tick cannot shrink further (even when that one tick is over the floor), so it is skipped: picking
   * it again would drop nothing and loop forever.
   * Polish loop 38: rooms whose human seats all share one known address (solo vs AI, or one address
   * holding every seat) are trimmed first, so one address flooding its own rooms cannot push the
   * logs of real multi-address matches down to the floor (their reloads would fail to rejoin).
   */
  function enforceTickLogBudget() {
    const logs = [...rooms.values()].filter((r) => r.tickLog.length > 1);
    // Below an equal share, so that every log at its floor is always under the budget, with room for the next ticks.
    const floor = Math.min(TICK_LOG_FLOOR_BYTES, Math.floor((tickLogBudgetBytes * 3) / 4 / Math.max(1, logs.length)));
    while (totalTickLogBytes > tickLogBudgetBytes) {
      let largest: Room | null = null;
      let largestShared = false;
      for (const r of logs) {
        if (logCost(r) <= floor || r.tickLog.length <= 1) continue;
        const shared = knownAddresses(r, r.seatAddress.keys()) >= 2;
        if (!largest || (largestShared && !shared) || (largestShared === shared && logCost(r) > logCost(largest))) {
          largest = r;
          largestShared = shared;
        }
      }
      if (!largest) return;
      const before = logCost(largest);
      let bytes = largest.tickLogBytes;
      let drop = 0;
      while (drop < largest.tickLog.length - 1 && bytes + (largest.tickLog.length - drop) * TICK_ENTRY_BYTES > floor) bytes -= largest.tickLog[drop++].data.length;
      if (drop === 0) return; // no progress possible (defensive: never spin)
      dropTicks(largest, drop, bytes);
      log(`[relay] tick log budget: trimmed room=${largest.lobby.matchId} from ${before} to ${logCost(largest)} bytes`);
    }
  }

  /**
   * Write the seat's REJOIN replay (every logged tick after `sentThrough`) while its socket's send
   * buffer is under REPLAY_LOW_WATER_BYTES, then poll until it drains. Ends once the replay has
   * caught up with the log (live TICKs then go out directly), or when the socket is gone.
   */
  function pumpReplay(room: Room, seat: PlayerId) {
    const r = room.replays.get(seat);
    if (!r) return;
    if (r.timer) clearTimeout(r.timer);
    r.timer = null;
    const { ws } = r;
    const done = () => {
      room.replays.delete(seat);
      replaying.delete(r.ws); // keeps SEND_BUFFER_CAP until its buffer drains (overCap)
      if (room.feed.finishedAt !== null && room.replays.size === 0 && room.away.size === 0) clearTickLog(room);
    };
    if (rooms.get(room.lobby.matchId) !== room || room.sockets.get(seat) !== ws || ws.readyState !== SOCKET_OPEN) return done();
    const log = room.tickLog;
    const first = log.length > 0 ? log[0].tick : room.nextTick;
    if (r.sentThrough + 1 < first) {
      // The history it still needed was trimmed under the replay: the seat cannot catch up.
      done();
      return ws.terminate();
    }
    let i = r.sentThrough + 1 - first;
    const end = Math.min(log.length, i + replayFramesLeft());
    while (i < end && unsent(ws) < REPLAY_LOW_WATER_BYTES) {
      ws.send(log[i].data);
      r.sentThrough = log[i].tick;
      replayFrames--;
      i++;
    }
    if (i >= log.length) return done();
    r.timer = setTimeout(() => guard('replay', () => pumpReplay(room, seat)), REPLAY_POLL_MS);
  }

  /**
   * Flush-time role mirror (design (h), M2.7). Walks tick `tick`'s commands in canonical order (the
   * order every sim applies them) and returns the ones to broadcast:
   * - `#relay` SEAT_LEFT / SEAT_JOINED always pass and run reduceRoles (any other `#relay` command is dropped);
   * - a command from a seat the mirror does not know, or an inactive seat, is dropped (the sim drops
   *   it at step 1);
   * - a command none of the seat's roles may issue (commandAllowed, the sim's step 3 gate) is dropped
   *   with a rate-limited FORBIDDEN_ROLE notice and log line naming the type;
   * - otherwise it passes; the seat's lastCommandTick becomes `tick` (sim step 4, skipped when an
   *   agreed feed event says the nation is defeated) and every role command runs reduceRoles;
   * - in a crisis the chairs of idle people go to the bots after the commands (reduceIdle), as in the sim.
   * The mirror only ever drops what the sim would drop too, so a relay/sim divergence (e.g. a defeat
   * the relay hears of late) can only drop commands, never desync the clients.
   */
  function filterTick(room: Room, tick: Tick, sorted: GameCommand[]): GameCommand[] {
    if (!room.seatRoles) return sorted;
    const set = roleSetOf(room.lobby.settings);
    const out: GameCommand[] = [];
    for (const cmd of sorted) {
      if (cmd.playerId === RELAY_SEAT_ID) {
        if (cmd.type !== 'SEAT_LEFT' && cmd.type !== 'SEAT_JOINED') continue;
        room.seatRoles = reduceRoles(room.seatRoles, cmd, false, tick, set).seats;
        out.push(cmd);
        continue;
      }
      const seat = room.seatRoles.find((s) => s.id === cmd.playerId);
      if (!seat || !seat.active) continue;
      if (!commandAllowed(cmd.type, seat.roles, set)) {
        forbidden(room, seat, cmd);
        continue;
      }
      const defeated = room.defeated.has(String(seat.nation));
      if (!defeated) seat.lastCommandTick = tick;
      if (isRoleCommand(cmd)) room.seatRoles = reduceRoles(room.seatRoles, cmd, defeated, tick, set).seats;
      out.push(cmd);
    }
    if (set.botHeir && tick % IDLE_CHECK_TICKS === 0) room.seatRoles = reduceIdle(room.seatRoles, tick).seats;
    return out;
  }

  /** A role-forbidden command was dropped: tell its seat and log the type, at most once per window. */
  function forbidden(room: Room, seat: RoleSeat, cmd: GameCommand) {
    const at = now();
    const last = room.forbiddenAt.get(seat.id);
    if (last !== undefined && at - last < FORBIDDEN_NOTICE_MS) return;
    room.forbiddenAt.set(seat.id, at);
    log(`[relay] FORBIDDEN_ROLE room=${room.lobby.matchId} seat=${seat.id} type=${cmd.type} roles=${seat.roles} tick=${cmd.tick}`);
    const ws = room.sockets.get(seat.id);
    if (ws) fail(ws, 'FORBIDDEN_ROLE', `Your roles do not allow ${cmd.type}; command dropped`);
  }

  /**
   * A seat left the running match (design (h) leaveRoom): append a `#relay` SEAT_LEFT to the
   * submissions of the next tick to broadcast (creating that tick's map if missing). `#relay` is a
   * submissions key only: never a seat, a connected id, a roster id or a feed voter.
   */
  function injectSeatLeft(room: Room, seatId: PlayerId, surrender = false) {
    const seat = room.seatRoles?.find((s) => s.id === seatId);
    if (!seat || seat.kind !== 'human' || room.seatLeft.has(seatId)) return;
    room.seatLeft.add(seatId);
    injectRelay(room, { type: 'SEAT_LEFT', seat: seatId, ...(surrender ? { surrender: true } : {}) });
  }

  /** Append a relay-issued command to the next tick to broadcast. */
  function injectRelay(room: Room, cmd: { type: 'SEAT_LEFT'; seat: PlayerId; surrender?: true } | { type: 'SEAT_JOINED'; seat: PlayerId; roles: number; name: string }) {
    const tick = room.nextTick;
    const subs = room.submissions.get(tick) ?? new Map<PlayerId, GameCommand[]>();
    room.submissions.set(tick, subs);
    const relayCmds = subs.get(RELAY_SEAT_ID) ?? [];
    subs.set(RELAY_SEAT_ID, relayCmds);
    const { type, ...payload } = cmd;
    relayCmds.push({ type, playerId: RELAY_SEAT_ID, tick, seq: room.relaySeq++, ...payload } as GameCommand);
  }

  function armWaitingNotice(room: Room) {
    if (room.waitingTimer) waitingTimers.clear(room.waitingTimer);
    room.waitingTimer = null;
    // Polish loop 66: a room destroyed meanwhile (e.g. during a flush) re-armed this forever.
    if (rooms.get(room.lobby.matchId) !== room) return;
    const tick = room.nextTick;
    room.waitingTimer = waitingTimers.set(() => {
      room.waitingTimer = null;
      if (rooms.get(room.lobby.matchId) !== room || room.lobby.phase !== 'in_game' || room.nextTick !== tick) return;
      guard('waiting notice', () => notifyWaiting(room, tick));
      // A crisis counts in single seconds: the sweep alone could add one to every wait.
      if (runningCrisis(room)) {
        guard('grace', () => expireAway(room));
        if (rooms.get(room.lobby.matchId) === room) guard('stall', () => checkStall(room));
        if (rooms.get(room.lobby.matchId) !== room || room.nextTick !== tick) return;
      }
      armWaitingNotice(room);
    }, WAITING_NOTICE_MS);
  }

  /** One WAITING notice for `tick` (armWaitingNotice repeats it while the tick stays blocked). */
  function notifyWaiting(room: Room, tick: number) {
    const subs = room.submissions.get(tick);
    const waitingFor = lockstepIds(room).filter((id) => !subs?.has(id));
    // Seats in their disconnect grace, with the time left: only these will be released on a timer.
    const away = waitingFor
      .filter((id) => room.away.has(id))
      .map((id) => ({ id, graceMsLeft: Math.max(0, room.away.get(id)!.since + graceOf(room, id) - now()) }));
    const blockedMs = Math.max(0, now() - room.heldSince);
    const stallLimit = Math.min(...waitingFor.map((id) => stallOf(room, id)));
    const stall = stallMs > 0 && waitingFor.length > 0 && room.feed.finishedAt === null ? { stallMsLeft: Math.max(0, stallLimit - Math.max(0, now() - room.blockedSince)) } : {};
    // Reconnected seats still replaying their gap (REJOIN allowance): shown as "catching up", not
    // as frozen (playtest 6: the banner said "Not responding" right under "X reconnected").
    const t = now();
    const catchingUp = waitingFor.filter((id) => !room.away.has(id) && (room.catchUpUntil.get(id) ?? 0) > t);
    if (waitingFor.length)
      broadcast(room, { type: 'WAITING', tick, waitingFor, away, blockedMs, ...stall, ...(catchingUp.length ? { catchingUp } : {}) });
  }

  function hex32(n: number): string {
    return (n >>> 0).toString(16).padStart(8, '0');
  }

  /**
   * Compare checksums for `tick` once every currently connected player has acked it.
   * Acks from players who have since disconnected are ignored, and so are seats in their disconnect
   * grace: the acks they send while their socket is down are lost (a REJOIN does not replay them), so
   * waiting on them would skip the comparison entirely.
   */
  function evaluateAcks(room: Room, tick: Tick) {
    const acks = room.acks.get(tick);
    if (!acks) return;
    // Whoever sends no hash for long is left out: his silence must not hide that another is out of step.
    const late = tick < room.nextTick - ACK_PATIENCE_TICKS;
    const live = lockstepIds(room).filter((id) => !room.away.has(id) && (!late || acks.has(id)));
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
    const msg: ServerMessage = { type: 'DESYNC', tick, checksums, divergedParts };
    const majority = majorityChecksum(room, live, checksums) ?? commonChecksum(room, live, checksums);
    if (majority === null) return broadcast(room, msg);
    // Targeted (M2.8): only the seats that disagree with the majority of nations hear of it.
    sendTo(room, live.filter((id) => checksums[id] !== majority), msg);
  }

  /** Without such nations (two sides, and one person of one of them differs): what more than half of the people have, by voices and then by seats. */
  function commonChecksum(room: Room, live: PlayerId[], checksums: Record<PlayerId, number>): number | null {
    for (const count of [(ids: PlayerId[]) => voicesOf(room, ids), (ids: PlayerId[]) => ids.length]) {
      for (const c of new Set(Object.values(checksums))) if (count(live.filter((id) => checksums[id] === c)) * 2 > count(live)) return c;
    }
    return null;
  }

  /**
   * The checksum a strict majority of nations agree on, or null (design (h) DESYNC). Each nation with
   * a connected seat counts; it votes only if all its connected seats reported the same checksum.
   */
  function majorityChecksum(room: Room, live: PlayerId[], checksums: Record<PlayerId, number>): number | null {
    const byNation = new Map<string, Set<number>>();
    for (const id of live) {
      const nation = room.lobby.players.find((p) => p.id === id)?.countryId ?? `seat:${id}`;
      const set = byNation.get(nation) ?? new Set<number>();
      set.add(checksums[id]);
      byNation.set(nation, set);
    }
    const votes = new Map<number, number>();
    for (const set of byNation.values()) {
      if (set.size !== 1) continue;
      const [c] = set;
      votes.set(c, (votes.get(c) ?? 0) + 1);
    }
    for (const [c, n] of votes) if (n * 2 > byNation.size) return c;
    return null;
  }

  /**
   * Feed voters (design (h)): connected seats, grouped by nation. A seat inside its disconnect grace
   * still votes (it may come back and report; otherwise one player could decide alone whenever the
   * other side's link blips); once it leaves (grace expiry, LEAVE_ROOM), seatGone re-decides the
   * pending reports without it. A parked seat (parkSeat) still votes too (polish loop 33: its
   * connected flag drops, and one client could then report match_over / player_defeated alone for a
   * sleeping opponent); its reports wait until it comes back or seatGone releases it. Only while no
   * seat of its nation is connected, though (polish loop 37): a connected squadmate votes for it.
   *
   * A defeated nation's seats (watchers) do not vote while a nation still in the fight has a voter
   * (polish loop 42): their own defeat is already agreed, the lockstep never stall-drops them, and a
   * watcher's frozen tab held the winner's match_over (and Regroup) forever. `withWatchers` keeps
   * them, for publishAgreed's count of voting nations and addresses (public-feed gating only).
   */
  function feedVoters(room: Room, withWatchers = false): Map<PlayerId, string> {
    const nationOf = (p: (typeof room.lobby.players)[number]) => (p.countryId === null ? `seat:${p.id}` : nationIdOf(p.countryId));
    // A parked seat counts only while its nation has no connected seat (polish loop 37): it cannot
    // report, so counting it beside a connected squadmate kept its nation from ever voting, and
    // match_over could not be agreed until the parked hold ran out. A parked nation with nobody
    // connected still counts (polish 33: a lone report must not let the other side win).
    const live = new Set(room.lobby.players.filter((p) => p.connected).map(nationOf));
    const all = room.lobby.players.filter(
      (p) => p.connected || ((room.away.get(p.id)?.parkedAt !== undefined || room.resuming.has(p.id)) && !live.has(nationOf(p))),
    );
    const fighting = all.filter((p) => !isWatcherSeat(room, p.id));
    const voters = withWatchers || fighting.length === 0 ? all : fighting;
    return new Map(voters.map((p) => [p.id, nationOf(p)] as const));
  }

  /** Act on an agreed report: the role mirror's defeated flag, then the public feed. */
  function applyAgreed(room: Room, agreed: ReportedEvent) {
    if (!room.config) return;
    // The role mirror's defeated flag comes from agreed reports only (design (h)): a strict
    // majority of nations, so no single nation's seats can mark another nation defeated.
    if (agreed.kind === 'player_defeated') {
      // A side of a crisis falls together with the war (match_over). One person alone in it could otherwise shut the other side
      // for everybody who still wants to join.
      if (room.lobby.settings.theatre !== null) return;
      if (room.defeated.has(agreed.playerId)) return; // a nation is defeated (and announced) once
      room.defeated.add(agreed.playerId);
    }
    publishAgreed(room, agreed, feedVoters(room, true));
    // Its seats now only watch: a tick that waited on them alone goes out now.
    if (agreed.kind === 'player_defeated' && room.lobby.phase === 'in_game' && rooms.get(room.lobby.matchId) === room) {
      flushTicks(room);
      // Its seats no longer vote (feedVoters): reports that waited only on them are decided now.
      reevaluateFeed(room);
    }
  }

  /** A voter left: pending reports that only waited on it are decided now. */
  function reevaluateFeed(room: Room) {
    if (room.lobby.phase !== 'in_game' || !room.config || room.feed.reports.size === 0) return;
    const connected = feedVoters(room);
    for (const agreed of evaluatePending(room.feed, connected)) applyAgreed(room, agreed);
  }

  /** Turn an agreed client report into a public feed event (names come from the roster, not the report). */
  /**
   * Publish an agreed report. In-match moments are rate limited per room; fewer than 2 voting nations
   * or fewer than 2 known voting addresses (a solo human, possibly with AI nations, or one host on
   * both sides) keeps them out of the daily razed stat and behind the lifecycle tokens.
   * `voters`: the voting seats and their nations (feedVoters).
   */
  function publishAgreed(room: Room, e: ReportedEvent, voters: ReadonlyMap<PlayerId, string>) {
    if (!room.config) return;
    const roster = new Map(room.config.players.map((n) => [n.id, n]));
    const nations = nationFeedPlayers(room.config);
    const votingNations = new Set(voters.values()).size;
    // Distinct known client addresses of the voting seats (polish loop 26): two sockets from one
    // address joining two nations agree with themselves, so they are a solo room too.
    const addresses = seatAddresses(room, voters.keys());
    const multi = votingNations >= 2 && addresses.size >= 2;
    // One voting nation or one address decides alone (a solo human, possibly with AI nations, or one
    // host playing both sides): its moments also spend the host address's and the relay-wide
    // lifecycle tokens and never count razed structures, so throwaway rooms cannot flood the public
    // feed with made-up events (the room's own bucket is per room).
    // Two-address rooms spend a token of each voting address and a relay-wide one (polish loop 48):
    // one person on two addresses could run 64 such rooms, each limited only by its own bucket.
    const moment = {
      rateLimited: true,
      countRazed: multi,
      now: now(),
      gate: multi ? () => takeFeedTokens(momentBuckets, momentLimit, addresses) : () => takeLifecycleToken(hostAddress(room)),
    };
    // Lifecycle lines (a defeat, the win / draw) of a solo room spend the same tokens (polish loop 30:
    // a solo room's instant match_over published a forged match_won under a free-text call sign, and
    // 30 throwaway rooms filled the recent list). The room's state (finishedAt, winners) still updates.
    const lifecycle = { gate: multi ? undefined : () => takeLifecycleToken(hostAddress(room)) };
    const who = (id: PlayerId | null) => (id === null ? null : nations.get(id) ?? null);
    const view = feedView(room);
    switch (e.kind) {
      case 'structure_destroyed':
        liveFeed.publish(view, { kind: e.kind, actor: who(e.byId), target: who(e.ownerId), structureType: e.structureType }, moment);
        return;
      case 'structure_captured':
        liveFeed.publish(view, { kind: e.kind, actor: who(e.byId), target: null, structureType: e.structureType }, moment);
        return;
      case 'superweapon_fired':
        liveFeed.publish(view, { kind: e.kind, actor: who(e.playerId), target: null }, moment);
        return;
      case 'player_defeated':
        liveFeed.publish(view, { kind: e.kind, actor: null, target: who(e.playerId) }, lifecycle);
        return;
      case 'match_over': {
        if (room.feed.finishedAt !== null) return;
        room.feed.finishedAt = Date.now();
        // Watchers that lost their socket mid-match (a defeated seat whose phone locked) are finished
        // seats now: their token proves them for REJOIN (matchEnded) and REGROUP like any other seat's
        // (polish loop 28: they got the plain REJOIN_FAILED and REGROUP answered NOT_IN_ROOM).
        for (const [id, tokens] of room.watchSeats) if (!room.finishedSeats.has(id)) room.finishedSeats.set(id, tokens);
        room.watchSeats.clear();
        // No new seat is held once the match is finished: drop its tick history, unless a replay in
        // flight reads it or a seat still inside its grace may REJOIN (and see the end).
        if (room.replays.size === 0 && room.away.size === 0) clearTickLog(room);
        room.feed.winners = feedWinners(nations, e.winnerId, e.winnerIds ?? []);
        {
          const won = new Set<PlayerId>(e.winnerId === null ? [] : [e.winnerId, ...(e.winnerIds ?? [])]);
          const seats = room.config?.seats ?? room.config?.players.map((p) => ({ id: p.id, nationId: p.id })) ?? [];
          for (const seat of seats) room.outcomes.set(seat.id, e.winnerId === null ? 'draw' : won.has(seat.nationId) ? 'win' : 'loss');
        }
        room.feed.winner = room.feed.winners[0] ?? null;
        // Per-nation tally (M5.1; polish loop 21): a battle for every human-led nation and a win for
        // every human-led agreed winner, only for a match that ran TALLY_MIN_MATCH_TICKS and that
        // at least two nations played from at least two client addresses (no farming from one host).
        // Who played counts, not who is still connected: a win by surrender or quit is tallied too.
        if (tallyCounts(room)) {
          const human = (n: MatchConfig['players'][number] | undefined) => (n && n.control !== 'ai' ? n.countryId : null);
          liveFeed.battleFought(room.config ? room.config.players.map(human) : []);
          liveFeed.matchWon((e.winnerIds ?? []).map((id) => human(roster.get(id))));
        }
        const finished = feedView(room);
        liveFeed.publish(
          finished,
          room.feed.winner
            ? { kind: 'match_won', actor: room.feed.winner, target: null, winners: room.feed.winners }
            : { kind: 'match_drawn', actor: null, target: null },
          lifecycle,
        );
        return liveFeed.battlesChanged();
      }
    }
  }

  /**
   * Whether an agreed match_over enters the public per-nation tally (see TALLY_MIN_MATCH_TICKS): the
   * match ran long enough, and its participants (human seats that stayed in it for at least half the
   * minimum length; a seat still present or in its grace counts) are at least two nations on at
   * least two known client addresses. An unknown address never stands in for a second player.
   */
  /** The distinct known client addresses of the given seats (room.seatAddress; unknown never counts). */
  function seatAddresses(room: Room, seats: Iterable<PlayerId>): Set<string> {
    const addresses = new Set<string>();
    for (const id of seats) {
      const address = room.seatAddress.get(id);
      if (address !== undefined) addresses.add(address);
    }
    return addresses;
  }

  /** How many distinct known client addresses the given seats have. */
  function knownAddresses(room: Room, seats: Iterable<PlayerId>): number {
    return seatAddresses(room, seats).size;
  }

  function tallyCounts(room: Room): boolean {
    if (room.nextTick < tallyMinMatchTicks || !room.seatRoles) return false;
    const stayed = Math.floor(tallyMinMatchTicks / 2);
    const nations = new Set<string>();
    const played: PlayerId[] = [];
    for (const seat of room.seatRoles) {
      if (seat.kind !== 'human' || !room.seatAddress.has(seat.id)) continue;
      const leftAt = room.seatLeftAtTick.get(seat.id);
      if (leftAt !== undefined && leftAt < stayed) continue;
      nations.add(String(seat.nation));
      played.push(seat.id);
    }
    return nations.size >= 2 && knownAddresses(room, played) >= 2;
  }

  function isCommandShape(c: unknown, set: RoleSet): boolean {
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
    // Direct control: every field present and well formed (they are sent at up to 20 Hz per seat).
    if (o.type === 'DRIVE' || o.type === 'FIRE_AT' || o.type === 'RELEASE_UNIT' || o.type === 'USE_ABILITY') {
      if (!Number.isSafeInteger(o.unitId)) return false;
      for (const [field, kind] of Object.entries(COMMAND_FIELDS[o.type])) if (cleanField(kind, o[field]) === undefined) return false;
    }
    if (o.type === 'RESPOND_ALLIANCE' && typeof o.accept !== 'boolean') return false;
    if ((o.type === 'ASSIGN_ROLE' || o.type === 'CLAIM_VACANT_ROLE' || o.type === 'RELEASE_ROLE') && !isSingleRole(o.role, set)) return false;
    return true;
  }

  // ---------------------------------------------------------------------------
  // Message handling
  // ---------------------------------------------------------------------------

  /**
   * Content gate (backlog M2.1): every client in every room simulates with the relay's
   * SIM_CONTENT_HASH, so all peers of a match share the same rules and data. (The relay itself
   * reads that data too: countries, blocs, partner eligibility and the role tables.)
   */
  function failContent(ws: RelaySocket) {
    return fail(ws, 'VERSION_MISMATCH', `Game data differs from the server (${SIM_CONTENT_HASH}); reload to update`);
  }

  // ---------------------------------------------------------------------------
  // Room creation and the public listing (docs/player-flows.md 4.3)
  // ---------------------------------------------------------------------------

  /** A fresh waiting room hosted by `client` (CREATE_ROOM, QUICK_PLAY's create path, REGROUP). */
  function newRoom(client: Client, name: string, settings: RoomSettings, wish: SeatWish = {}, code?: string): Room {
    if (client.room) leaveRoom(client);
    const matchId = code !== undefined && !rooms.has(code) ? code : newRoomCode();
    const book = new SeatBook();
    const room: Room = {
      book,
      lobby: {
        matchId,
        minNations: MIN_NATIONS,
        hostId: client.id,
        phase: 'waiting',
        settings,
        players: [],
        blocPreview: null,
        nationLocked: {},
        partners: {},
      },
      sockets: new Map(),
      config: null,
      nextTick: 0,
      inputDelay: DEFAULT_INPUT_DELAY_TICKS,
      delayAsked: 0,
      delayCalmSince: 0,
      paceWindow: { tick: 0, at: 0 },
      paceWaits: book.map(),
      submissions: book.maps(),
      acks: book.maps(),
      firstDesyncTick: null,
      desyncCount: 0,
      waitingTimer: null,
      paceTimer: null,
      stallDrops: book.map(),
      chat: [],
      nextChatId: 1,
      feed: newRoomFeed(randomBytes(4).toString('hex')),
      nationJoinSeq: book.map(),
      nextJoinSeq: 0,
      kicked: book.set(),
      kickedAddresses: new Set(),
      removedFrom: new Set(),
      seatRoles: null,
      seatAddress: book.map(),
      seatLeftAtTick: book.map(),
      defeated: new Set(),
      seatLeft: new Set(),
      joining: book.map(),
      persons: book.map(),
      personOfClient: new WeakMap(),
      lastAtAddress: new Map(),
      credits: new Map(),
      charged: book.map(),
      sentAt: new Map(),
      answerMs: book.map(),
      paces: book.map(),
      answeredAt: book.map(),
      trials: book.map(),
      wasListed: false,
      kickVotes: book.pairs(),
      played: book.set(),
      relaySeq: 0,
      forbiddenAt: book.map(),
      away: book.map(),
      finishedSeats: book.map(),
      outcomes: book.map(),
      watchSeats: book.map(),
      awayWatchers: book.map(),
      heldUp: book.map(),
      sawEnd: book.set(),
      startedFrom: undefined,
      tickLog: [],
      tickLogBytes: 0,
      replays: new Map(),
      replayAt: book.map(),
      replayCount: book.map(),
      startedAtClock: 0,
      paceAnchor: 0,
      blockedSince: 0,
      heldSince: 0,
      catchUpUntil: book.map(),
      catchUpProgress: book.map(),
      resuming: book.map(),
      lateShift: book.map(),
      replayIdle: book.set(),
      createdAt: now(),
      serial: roomSerial++,
      listingId: null,
      regroupCode: null,
      firstStart: drawStart(),
      startsBefore: new Map(),
    };
    rooms.set(matchId, room);
    addPlayer(room, client, name);
    seatInCrisis(room, client.id, wish);
    return room;
  }

  /** Keep the listing map in step with the room: listed while `listed` and waiting (a crisis also while it can be joined). */
  function syncListing(room: Room) {
    // Any change to a listed room (seats, host, nations, connection) can change the public list.
    if (room.listingId !== null) listingsDirty = true;
    const open = room.lobby.phase === 'waiting' || (runningCrisis(room) && room.nextTick < JOIN_UNTIL_TICK);
    const want = open && room.lobby.settings.listed && rooms.has(room.lobby.matchId);
    if (want) room.wasListed = true;
    if (want && room.listingId === null) {
      let id: string;
      do id = randomBytes(6).toString('base64url');
      while (listings.has(id));
      room.listingId = id;
      room.lobby.listingId = id;
      listings.set(id, room);
      listingsDirty = true;
      listedSinceView.push(room);
    } else if (!want) unlist(room);
  }

  function unlist(room: Room) {
    if (room.listingId === null) return;
    listings.delete(room.listingId);
    room.listingId = null;
    room.lobby.listingId = null;
    listingsDirty = true;
  }

  /** Seated humans (connected or not; a waiting room drops leavers at once). */
  const humans = (room: Room) => room.lobby.players.length;
  const isKicked = (room: Room, client: Client) =>
    room.kicked.has(client.id) || (client.address !== undefined && room.kickedAddresses.has(client.address));
  // A host in its reconnect grace (socket closed, seat parked in room.away) still answers for its
  // address, so the one-listing-per-address cap holds for its room (polish loop 32).
  const hostAddress = (room: Room) => clientById(room.lobby.hostId)?.address ?? room.away.get(room.lobby.hostId)?.address;

  /**
   * True when one more human could still join a nation: a free seat in an unlocked human nation, or
   * a spawn left for a new nation with a playable country nobody joined and no AI holds. Seats that
   * have not picked a nation yet need one of those places too. maxPlayers alone ignores AI nations,
   * locks and the playable list (a stranger could be admitted to a room where every SELECT_COUNTRY
   * fails, blocking the host's start).
   */
  function hasJoinableSeat(room: Room): boolean {
    const { settings } = room.lobby;
    if (crisisOf(room)) return room.lobby.players.length < settings.maxPlayers;
    const joined = nationSlots(room);
    let places = 0;
    for (const countryId of joined.keys()) {
      if (room.lobby.nationLocked[countryId]) continue;
      places += Math.max(0, settings.maxSeatsPerNation - nationSeats(room, countryId).length);
    }
    const spawns = getMapCatalogEntry(settings.mapId).maxPlayers;
    const freeSpawns = Math.max(0, spawns - joined.size - settings.aiNations.length);
    const freeCountries = COUNTRY_IDS.filter((c) => isPlayable(c) && !joined.has(c) && !aiNationOf(room, c)).length;
    places += Math.min(freeSpawns, freeCountries) * settings.maxSeatsPerNation;
    const undecided = room.lobby.players.filter((p) => p.countryId === null).length;
    return places > undecided;
  }

  /** A listed room a joiner could take a seat in right now (`client`, `wish`: this one, there). */
  function openListing(room: Room, wish: SeatWish = {}, client?: Client): boolean {
    return (
      (room.lobby.phase === 'waiting' || crisisSeat(room, wish, client) !== null) &&
      room.lobby.settings.listed &&
      room.listingId !== null &&
      humans(room) < room.lobby.settings.maxPlayers &&
      hasJoinableSeat(room) &&
      // Someone is at the table: a room whose only seats are offline ghosts in their grace is not
      // offered to strangers (polish loop 32).
      room.lobby.players.some((p) => p.connected)
    );
  }

  /** The room's host has picked a nation (a custom room is set up and attended). */
  function hostPicked(room: Room): boolean {
    return room.lobby.players.some((p) => p.id === room.lobby.hostId && p.countryId !== null);
  }

  /** Quick play first, then most humans, then oldest. */
  function byListingOrder(a: Room, b: Room): number {
    return (
      Number(b.lobby.settings.quickPlay) - Number(a.lobby.settings.quickPlay) ||
      humans(b) - humans(a) ||
      a.createdAt - b.createdAt ||
      a.serial - b.serial
    );
  }

  function crisisListing(room: Room): Pick<OpenMatch, 'theatre' | 'running' | 'people'> {
    const def = crisisOf(room);
    if (!def) return {};
    const people = Object.fromEntries(def.sides.map((s) => [s.countryId, room.lobby.players.filter((p) => p.countryId === s.countryId).length]));
    return { theatre: def.id, ...(runningCrisis(room) ? { running: true as const } : {}), people };
  }

  function openMatch(room: Room): OpenMatch {
    const pings = room.lobby.players.map((p) => p.pingMs).filter((v): v is number => typeof v === 'number').sort((x, y) => x - y);
    const mid = pings.length >> 1;
    const median = pings.length === 0 ? null : pings.length % 2 ? pings[mid] : (pings[mid - 1] + pings[mid]) / 2;
    const host = room.lobby.players.find((p) => p.id === room.lobby.hostId);
    return {
      listingId: room.listingId!,
      mapId: room.lobby.settings.mapId,
      diplomacy: room.lobby.settings.diplomacy,
      quickPlay: room.lobby.settings.quickPlay,
      humans: humans(room),
      maxPlayers: room.lobby.settings.maxPlayers,
      nations: matchNations(room).sort((a, b) => Number(a.ai !== null) - Number(b.ai !== null) || a.slot - b.slot).map((n) => n.countryId),
      aiNations: room.lobby.settings.aiNations.length,
      hostName: host?.name ?? 'Commander',
      pingMs: median === null ? null : Math.round(median / 10) * 10,
      ageS: Math.max(0, Math.floor((now() - room.createdAt) / 1000)),
      ...crisisListing(room),
    };
  }

  /**
   * Polish loop 69: the open listings, memoised. `matches` is the public list (one per host address, at
   * most MAX_LISTED_MATCHES); `quick` every open room QUICK_PLAY may seat a stranger in, best first.
   * Rebuilt only when a listed room changed (listingsDirty), and then at most once per listCacheMs.
   */
  let listingsDirty = true;
  let listView: { at: number; matches: OpenMatch[]; quick: Room[] } | null = null;
  /** Rooms listed since the view was built: QUICK_PLAY considers them too (a new quick room fills at once). */
  let listedSinceView: Room[] = [];
  let listingScans = 0;
  function listingView(): { matches: OpenMatch[]; quick: Room[] } {
    const t = now();
    const age = listView ? t - listView.at : -1;
    if (listView && age >= 0 && age < LIST_CACHE_MAX_AGE_MS && (!listingsDirty || age < listCacheMs)) return listView;
    listingScans++;
    listingsDirty = false;
    listedSinceView = [];
    const open = [...listings.values()].filter((r) => openListing(r)).sort(byListingOrder);
    const matches: OpenMatch[] = [];
    const hosts = new Set<string>();
    for (const room of open) {
      const addr = hostAddress(room);
      if (addr !== undefined) {
        if (hosts.has(addr)) continue;
        hosts.add(addr);
      }
      matches.push(openMatch(room));
      if (matches.length >= MAX_LISTED_MATCHES) break;
    }
    listView = { at: t, matches, quick: open.filter((r) => r.lobby.settings.quickPlay || hostPicked(r)) };
    return listView;
  }

  /** The public list: open listed rooms with this content, one per host address, at most MAX_LISTED_MATCHES. */
  function listMatches(): OpenMatch[] {
    return listingView().matches;
  }

  /** LIST_MATCHES bucket: refills one token per refillMs up to capacity. */
  function takeListToken(client: Client): boolean {
    const at = now();
    const refill = (at - client.listTokensAt) / listBucket.refillMs;
    client.listTokens = Math.min(listBucket.capacity, client.listTokens + Math.max(0, refill));
    client.listTokensAt = at;
    if (client.listTokens < 1) return false;
    client.listTokens -= 1;
    return true;
  }

  /** Seat `client` in `room` (JOIN_ROOM, JOIN_LISTED, QUICK_PLAY): roster, chat history, join notice. */
  function admit(room: Room, client: Client, wanted: string, wish: SeatWish) {
    if (client.room) leaveRoom(client);
    const name = addPlayer(room, client, wanted);
    seatInCrisis(room, client.id, wish);
    broadcastLobby(room);
    // History first (to the joiner only), then announce them to everyone. Earlier comers' join/leave
    // lines are not in it (postMove; playtest 6: a stranger saw a list of other strangers coming and going).
    sendChatHistory(room, client);
    postMove(room, client.id, `${name} joined`);
  }

  function sendChatHistory(room: Room, client: Client) {
    for (const c of room.chat) send(client.ws, c);
  }

  /** REGROUP (phase 2): after the finish, one fresh waiting room per finished room, offered to its humans. */
  /**
   * REGROUP from a connection in no room: a seat of a finished match whose socket dropped after the
   * end (its client reconnected plainly) proves the seat with its old token and regroups from there.
   */
  function regroupFinishedSeat(client: Client, msg: InboundOf<'REGROUP'>) {
    const matchId = typeof msg.matchId === 'string' ? msg.matchId : '';
    const room = rooms.get(matchId);
    const stub = room ? undefined : liveStub(matchId);
    const seat = typeof msg.seat === 'string' ? msg.seat : null;
    const token = typeof msg.token === 'string' ? msg.token : null;
    const seats = room ? room.finishedSeats : stub?.finishedSeats;
    const proven = seat !== null && tokenMatches(seats?.get(seat), token) && (stub !== undefined || (room !== undefined && room.feed.finishedAt !== null));
    if (msg.watch === true) {
      // Only registers the roomless connection for the squad's offer (sent now if there is one); never answered otherwise.
      if (!proven) return;
      (room ? room.awayWatchers : stub!.watchers).set(seat, client);
      const code = room ? room.regroupCode : stub!.regroupCode;
      const existing = code === null ? undefined : rooms.get(code);
      if (existing && existing.lobby.phase === 'waiting') {
        send(client.ws, { type: 'REGROUP_OFFER', code: existing.lobby.matchId, name: existing.lobby.players.find((p) => p.isHost)?.name ?? 'Commander' });
      }
      return;
    }
    if (seat === null || !tokenMatches(seats?.get(seat), token)) {
      return fail(client.ws, 'NOT_IN_ROOM', 'Create or join a room first', 'REGROUP');
    }
    if (stub) return regroupFromStub(client, stub, seat);
    return regroup(client, room!, seat);
  }

  /** The finished stub for `matchId` unless it has expired (then it is dropped). */
  function liveStub(matchId: string): FinishedStub | undefined {
    const stub = finishedStubs.get(matchId);
    if (stub && now() >= stub.expiresAt) {
      finishedStubs.delete(matchId);
      return undefined;
    }
    return stub;
  }

  /** The abandoned-match marker for `matchId` unless it has expired (then it is dropped). */
  function liveAbandoned(matchId: string): { seats: Map<PlayerId, SeatTokens>; expiresAt: number } | undefined {
    const a = abandonedStubs.get(matchId);
    if (a && now() >= a.expiresAt) {
      abandonedStubs.delete(matchId);
      return undefined;
    }
    return a;
  }

  /** Who started where, by name, in a match of two nations; empty after any other. */
  function startsOf(room: Room): Map<string, number> {
    const nations = room.config?.players ?? [];
    if (nations.length !== 2) return new Map();
    const slot = new Map(nations.map((n) => [n.id, n.slot] as const));
    return new Map((room.config?.seats ?? []).filter((s) => s.kind === 'human').map((s) => [s.name, slot.get(s.nationId) ?? 0] as const));
  }

  /** A fresh private briefing with a finished match's settings, opened by `client`. */
  function openRegroupRoom(client: Client, name: string, settings: RoomSettings, starts: ReadonlyMap<string, number>, wish: SeatWish = {}): Room {
    // The squad's briefing is private (a quick-play match's settings say listed + quickPlay, which would
    // hand its seats to the next QUICK_PLAY stranger); the host can still list it from the lobby.
    const fresh = newRoom(
      client,
      name,
      createSettings({ ...settings, aiNations: settings.aiNations, listed: false }, { ...settings, listed: false, quickPlay: false }),
      wish,
    );
    fresh.startsBefore = starts;
    broadcastLobby(fresh);
    return fresh;
  }

  /** REGROUP_OFFER to the roomless watchers of a finished match (not `client`, not ones that moved on). */
  function offerWatchers(watchers: Map<PlayerId, Client>, client: Client, code: string, name: string) {
    for (const [seat, w] of watchers) {
      if (w === client || w.closed || w.room !== null) {
        watchers.delete(seat);
        continue;
      }
      send(w.ws, { type: 'REGROUP_OFFER', code, name });
    }
  }

  /** REGROUP from a seat of a finished room that is gone: its squad's room if still waiting, else a fresh one. */
  function regroupFromStub(client: Client, stub: FinishedStub, seatId: PlayerId) {
    const name = stub.names.get(seatId) ?? 'Commander';
    const existing = stub.regroupCode === null ? undefined : rooms.get(stub.regroupCode);
    if (existing && existing.lobby.phase === 'waiting') {
      return send(client.ws, { type: 'REGROUP_OFFER', code: existing.lobby.matchId, name: existing.lobby.players.find((p) => p.isHost)?.name ?? name });
    }
    const fresh = openRegroupRoom(client, name, stub.settings, stub.starts);
    stub.regroupCode = fresh.lobby.matchId;
    offerWatchers(stub.watchers, client, fresh.lobby.matchId, name);
  }

  function regroup(client: Client, room: Room, seatId: PlayerId = client.id) {
    // Whoever has seen the end himself may go, and those who have too: one silent page does not keep them.
    // It decides nothing: the result still needs its majority, and his vote for it stays (evaluateKey), so the
    // silent one cannot claim the win once he is alone. Whoever made the end up has only left the battle.
    const over = room.feed.finishedAt !== null;
    const mayGo = over || room.sawEnd.has(seatId);
    if (room.lobby.phase !== 'in_game' || !mayGo) return fail(client.ws, 'WRONG_PHASE', 'Regroup after the battle ends', 'REGROUP');
    const me = room.lobby.players.find((p) => p.id === seatId);
    const name = me?.name ?? 'Commander';
    const existing = room.regroupCode === null ? undefined : rooms.get(room.regroupCode);
    if (existing && existing.lobby.phase === 'waiting') {
      return send(client.ws, { type: 'REGROUP_OFFER', code: existing.lobby.matchId, name: existing.lobby.players.find((p) => p.isHost)?.name ?? name });
    }
    const others = [...room.sockets.keys()].filter((id) => id !== client.id && (over || room.sawEnd.has(id)));
    // Leaving may destroy the finished room (the sender was its last socket): its stub then takes the code.
    const fresh = openRegroupRoom(client, name, room.lobby.settings, startsOf(room), { countryId: me?.countryId ?? undefined });
    room.regroupCode = fresh.lobby.matchId;
    const stub = finishedStubs.get(room.lobby.matchId);
    if (stub) stub.regroupCode = fresh.lobby.matchId;
    // Still-connected human seats of the finished match (the sender moved to the new room).
    sendTo(room, others, { type: 'REGROUP_OFFER', code: fresh.lobby.matchId, name });
    // Roomless seats that proved themselves (released while away, or dropped after the finish).
    offerWatchers(room.awayWatchers, client, fresh.lobby.matchId, name);
  }

  function handle(client: Client, msg: Inbound) {
    const { ws } = client;
    if (LOBBY_MUTATIONS.has(msg.type) && !takeLobbyToken(client))
      return fail(ws, 'RATE_LIMITED', 'Slow down: too many lobby actions', msg.type);

    switch (msg.type) {
      case 'PING': {
        // Echo only a finite number (polish loop 27): a 64 KiB string came back in every PONG.
        const ct: unknown = msg.clientTime;
        send(ws, { type: 'PONG', clientTime: typeof ct === 'number' && Number.isFinite(ct) ? ct : 0, serverTime: now() });
        if (client.room) noteAlive(client.room, client.id);
        if (client.room && typeof msg.replayedTick === 'number') noteReplayProgress(client.room, client.id, msg.replayedTick);
        // Type-checked before use (polish loop 58): an object whose toString throws made every PING a
        // logged handler error.
        const rtt = typeof msg.rttMs === 'number' ? msg.rttMs : NaN;
        const me = client.room?.lobby.players.find((p) => p.id === client.id);
        if (!me || !Number.isFinite(rtt) || rtt < 0 || rtt > MAX_REPORTED_PING_MS) return;
        // PING is not a lobby mutation (it never spends a token), so throttle what it may trigger.
        const at = now();
        if (at - client.rttReportAt < PING_REPORT_MIN_MS) return;
        client.rttReportAt = at;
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
        const theatre = fieldsOf<'theatre'>(msg.settings).theatre ?? null;
        if (theatre !== null && !crisisTheatre(theatre, testTheatres)) return fail(ws, 'BAD_MESSAGE', 'Unknown theatre');
        const room = newRoom(client, sanitizeName(msg.name), createSettings(msg.settings), {}, reopenCode(client, msg.reopen));
        return broadcastLobby(room);
      }

      case 'JOIN_ROOM': {
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        const code = (typeof msg.matchId === 'string' ? msg.matchId : '').trim().toUpperCase();
        if (lookupBlocked(client)) return fail(ws, 'RATE_LIMITED', LOOKUP_RATE_LIMITED);
        const room = rooms.get(code);
        if (!room) {
          spendLookupMiss(client);
          return fail(ws, 'ROOM_NOT_FOUND', `No room ${code}`);
        }
        if (client.room === room) return broadcastLobby(room);
        if (runningCrisis(room) && !isKicked(room, client) && joinRunning(room, client, sanitizeName(msg.name), wishOf(msg))) return;
        if (runningCrisis(room) && isKicked(room, client)) return fail(ws, 'KICKED', 'You were removed from this room');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        if (isKicked(room, client)) return fail(ws, 'KICKED', 'The host removed you from this room');
        if (room.lobby.players.length >= room.lobby.settings.maxPlayers || !hasJoinableSeat(room)) return fail(ws, 'ROOM_FULL', 'Room is full');
        return admit(room, client, sanitizeName(msg.name), wishOf(msg));
      }

      case 'LIST_MATCHES': {
        // Not a lobby mutation: its own bucket, and no room needed.
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!takeListToken(client)) return fail(ws, 'RATE_LIMITED', 'Slow down: too many battle list requests');
        // Every room on this relay runs SIM_CONTENT_HASH: another build sees no compatible rooms.
        const matches = matchesContentHash(msg.contentHash) ? listMatches() : [];
        return send(ws, { type: 'MATCH_LIST', serverTime: Date.now(), matches });
      }

      case 'CHECK_CODE': {
        // Invite landing (playtest 6): report an unknown or closed code before the player is asked
        // to join. The same checks as JOIN_ROOM, without seating; the LIST_MATCHES bucket bounds it.
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        if (!takeListToken(client)) return fail(ws, 'RATE_LIMITED', 'Slow down: too many lookups');
        const code = (typeof msg.code === 'string' ? msg.code : '').trim().toUpperCase().slice(0, 16);
        if (lookupBlocked(client)) return fail(ws, 'RATE_LIMITED', LOOKUP_RATE_LIMITED);
        const room = rooms.get(code);
        if (!room) spendLookupMiss(client);
        const status: CodeStatus = !room
          ? 'ROOM_NOT_FOUND'
          : client.room === room
            ? 'OPEN'
            : room.lobby.phase !== 'waiting' && !(crisisSeat(room, {}, client) && !isKicked(room, client))
              ? 'WRONG_PHASE'
              : isKicked(room, client)
                ? 'KICKED'
                : room.lobby.players.length >= room.lobby.settings.maxPlayers || !hasJoinableSeat(room)
                  ? 'ROOM_FULL'
                  : 'OPEN';
        if (status === 'OPEN' && room && (room.lobby.phase === 'waiting' || runningCrisis(room))) {
          const host = room.lobby.players.find((p) => p.id === room.lobby.hostId);
          const briefing = {
            hostName: host?.name ?? 'Commander',
            mapId: room.lobby.settings.mapId,
            humans: humans(room),
            maxPlayers: room.lobby.settings.maxPlayers,
            aiNations: room.lobby.settings.aiNations.length,
          };
          return send(ws, { type: 'CODE_STATUS', code, status, briefing });
        }
        return send(ws, { type: 'CODE_STATUS', code, status });
      }

      case 'JOIN_LISTED': {
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        if (typeof msg.listingId !== 'string' || !LISTING_ID_RE.test(msg.listingId))
          return fail(ws, 'BAD_MESSAGE', 'JOIN_LISTED needs a listingId');
        const room = listings.get(msg.listingId);
        const gone = () => fail(ws, 'LISTING_GONE', 'That room just filled or closed');
        if (!room || !openListing(room, wishOf(msg), client)) return gone();
        if (client.room === room) return broadcastLobby(room);
        if (isKicked(room, client)) return fail(ws, 'KICKED', 'The host removed you from this room');
        if (runningCrisis(room)) return joinRunning(room, client, sanitizeName(msg.name), wishOf(msg)) ? undefined : gone();
        return admit(room, client, sanitizeName(msg.name), wishOf(msg));
      }

      case 'QUICK_PLAY': {
        if (msg.protocolVersion !== PROTOCOL_VERSION)
          return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
        if (!matchesContentHash(msg.contentHash)) return failContent(ws);
        const name = sanitizeName(msg.name);
        const wish = wishOf(msg);
        const theatre = crisisTheatre(msg.theatre, testTheatres)?.id ?? null;
        if (theatre === null && (msg.theatre ?? null) !== null) return fail(ws, 'BAD_MESSAGE', 'Unknown theatre');
        // A seat this connection held before a page reload (playtest 6): hand it back while the room
        // still holds it, instead of seating a second copy next to the offline ghost. Only a quick-play
        // room: a private (Play with friends / custom) room the player walked away from is not what PLAY
        // promises (playtest 7: PLAY put the player back in an empty invite-only room nobody can find).
        const { matchId: heldId, seat: heldSeat, token: heldToken } = fieldsOf<'matchId' | 'seat' | 'token'>(msg.held);
        const held = { matchId: textOf(heldId), seat: textOf(heldSeat), token: textOf(heldToken) };
        if (held.matchId && held.seat && held.token) {
          const heldRoom = rooms.get(held.matchId.trim().toUpperCase());
          if (heldRoom && heldRoom !== client.room && heldRoom.lobby.phase === 'waiting' && heldRoom.lobby.settings.quickPlay && heldRoom.lobby.settings.theatre === theatre) {
            expireAway(heldRoom);
            if (rooms.get(heldRoom.lobby.matchId) === heldRoom && !heldRoom.kicked.has(held.seat) && tokenMatches(heldRoom.away.get(held.seat), held.token)) {
              const rejoinMsg = {
                type: 'REJOIN' as const,
                protocolVersion: PROTOCOL_VERSION,
                contentHash: msg.contentHash,
                matchId: heldRoom.lobby.matchId,
                seat: held.seat,
                token: held.token,
                lastTick: -1,
                submittedThrough: -1,
              } satisfies InboundOf<'REJOIN'>;
              return rejoinLobby(client, heldRoom, rejoinMsg, () => fail(ws, 'REJOIN_FAILED', 'That room seat is gone: press PLAY again'));
            }
          }
        }
        // Never a room whose held (away) seat carries this player's own call sign: that seat is most
        // likely this player before a reload or in another tab (playtest 6: "X is offline" next to X).
        const ownGhost = (r: Room) => [...r.away.keys()].some((id) => r.lobby.players.find((p) => p.id === id)?.name === name);
        // Never a briefing whose seats are all offline (held in their grace): a stranger would sit next
        // to a ghost host with no way to start (playtest 6), until the grace removes it.
        const anyoneHome = (r: Room) => r.lobby.players.some((p) => p.connected);
        // Atomic in the single-threaded relay: pick and seat in one step, so two quick players never race.
        // Listed open rooms qualify (their hosts opted in to strangers); quick-play rooms come first
        // (byListingOrder), so PLAY never leaves a player alone while a listed briefing has a free seat.
        // A custom room qualifies only once its host has picked a nation: an idle host who never sets
        // up would park quick players in a briefing that never starts.
        // Polish loop 69: the memoised candidates (re-checked, as the view may be up to listCacheMs old)
        // plus the rooms listed since it was built, never a scan of every listed room per request.
        const fits = (r: Room) =>
          r.lobby.settings.theatre === theatre && openListing(r, wish, client) && r !== client.room && now() - (client.left.get(r.lobby.matchId) ?? -Infinity) >= LEFT_ROOM_MS && !isKicked(r, client) && !ownGhost(r) && anyoneHome(r) && (r.lobby.settings.quickPlay || hostPicked(r));
        const fromView = listingView().quick.find(fits);
        const best = [...(fromView ? [fromView] : []), ...listedSinceView.filter(fits)].sort(byListingOrder)[0];
        if (best && runningCrisis(best)) {
          if (joinRunning(best, client, name, wish)) return;
        } else if (best) return admit(best, client, name, wish);
        const room = newRoom(
          client,
          name,
          createSettings({ maxPlayers: QUICK_PLAY_MAX_PLAYERS, mapId: 'random', diplomacy: 'off', theatre }, { ...DEFAULT_SETTINGS, listed: true, quickPlay: true }),
          wish,
        );
        return broadcastLobby(room);
      }

      case 'LEAVE_ROOM':
        return leaveRoom(client, true);

      case 'REJOIN':
        return rejoin(client, msg);

      case 'SUBSCRIBE_FEED':
        return liveFeed.subscribe(ws, msg.schema);

      case 'REGROUP':
        if (!client.room) return regroupFinishedSeat(client, msg);
        if (msg.watch === true) return; // a watch only ever comes from a roomless connection
        break;
    }

    const room = client.room;
    if (!room) return fail(ws, 'NOT_IN_ROOM', 'Create or join a room first');
    const me = room.lobby.players.find((p) => p.id === client.id)!;

    switch (msg.type) {
      case 'CHAT': {
        if (msg.quick !== undefined && !isQuickId(msg.quick)) return fail(ws, 'BAD_MESSAGE', 'Unknown phrase');
        const person = room.persons.get(client.id);
        const route = resolveChannel(room, me, msg.channel, crisisOf(room) && me.countryId !== null ? 'nation' : 'all');
        if (typeof route === 'string') return fail(ws, 'BAD_MESSAGE', route);
        const text = msg.quick !== undefined ? QUICK_TEXT[msg.quick] : sanitizeChat(msg.text);
        if (!text) return;
        if (person && !withinRate(person.chat, now())) return fail(ws, 'RATE_LIMITED', 'Slow down: too many chat messages');
        return route.to === null ? postChat(room, me.id, text, me.name) : postChat(room, me.id, text, me.name, route.channel, route.to);
      }

      case 'MAP_PING': {
        // Render-only (design (c)): forwarded like chat, never part of a TICK.
        if (room.lobby.phase !== 'in_game') return fail(ws, 'WRONG_PHASE', 'Map pings are for running battles');
        const { x, y } = msg;
        const inRange = (v: unknown): v is number => isWhole(v) && v >= 0 && v <= MAP_PING_MAX_COORD;
        if (!inRange(x) || !inRange(y)) return fail(ws, 'BAD_MESSAGE', `MAP_PING needs integer x, y in 0..${MAP_PING_MAX_COORD}`);
        const { mark } = msg;
        if (mark !== undefined && !oneOf(MAP_MARKS, mark)) return fail(ws, 'BAD_MESSAGE', 'Unknown mark');
        const route = resolveChannel(room, me, msg.channel, 'nation');
        if (typeof route === 'string') return fail(ws, 'BAD_MESSAGE', route);
        const person = room.persons.get(client.id);
        if (person && !withinRate(person.marks, now(), crisisOf(room) ? CRISIS_MARKS_MAX : CHAT_MAX_PER_WINDOW)) return fail(ws, 'RATE_LIMITED', 'Slow down: too many map pings');
        const ping: ServerMessage = { type: 'MAP_PING', fromId: me.id, person: me.person, name: me.name, x, y, channel: route.channel, serverTime: now(), ...(mark !== undefined ? { mark } : {}) };
        return route.to === null ? broadcast(room, ping) : sendTo(room, route.to, ping);
      }

      case 'REGROUP':
        return regroup(client, room);

      case 'UPDATE_SETTINGS': {
        if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can change settings');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        const { listed, theatre } = fieldsOf<'listed' | 'theatre'>(msg.settings);
        if (listed !== undefined && typeof listed !== 'boolean') return fail(ws, 'BAD_MESSAGE', 'listed must be a boolean');
        if (theatre !== undefined && theatre !== room.lobby.settings.theatre) return fail(ws, 'BAD_MESSAGE', 'A room keeps the kind it was made with');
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
          for (const p of room.lobby.players) {
            if (p.countryId === null) continue;
            const slot = renumbered.get(p.countryId)!;
            if (slot !== p.slot) p.ready = false; // the seat agreed to a different spawn (as REORDER_SLOTS)
            p.slot = slot;
          }
        }
        // Seats readied under another diplomacy mode never agreed to this one (starting blocs, or
        // alliances at all): a mode change unreadies everyone, so it cannot slip in at the last moment.
        // The same holds for the AI opponents: a changed AI line-up unreadies everyone.
        // Partner grants on or off change every nation's tech tree: unready everyone as well.
        // So does another map (other spawns and terrain) or another seats-per-nation limit.
        const prev = room.lobby.settings;
        if (
          next.diplomacy !== prev.diplomacy ||
          next.partnerMode !== prev.partnerMode ||
          next.mapEvents !== prev.mapEvents ||
          aiChanged ||
          next.mapId !== prev.mapId ||
          next.maxSeatsPerNation !== prev.maxSeatsPerNation
        )
          for (const p of room.lobby.players) p.ready = false;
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
        if (!isCountryId(countryId)) return fail(ws, 'UNKNOWN_COUNTRY', 'Unknown country');
        const side = crisisOf(room)?.sides.findIndex((s) => s.countryId === countryId);
        if (side === undefined ? !isPlayable(countryId) : side < 0) return fail(ws, 'NOT_PLAYABLE', 'That nation cannot be joined');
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
        } else if (side !== undefined) {
          slot = side;
        } else {
          // A new nation takes the lowest free spawn slot, if the map has one left; the first one a drawn side, or the other side than last time.
          const used = new Set(otherSlots.values());
          const spawns = getMapCatalogEntry(room.lobby.settings.mapId).maxPlayers;
          const before = room.startsBefore.get(me.name);
          slot = used.size > 0 ? 0 : before === 0 ? 1 : before === 1 ? 0 : room.firstStart;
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
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Roles are fixed once the battle starts');
        if (me.ready) return fail(ws, 'WRONG_PHASE', 'Un-ready before claiming roles');
        if (me.countryId === null) return fail(ws, 'NOT_READY', 'Join a nation first');
        const roles: unknown = msg.roles;
        const set = roleSetOf(room.lobby.settings);
        if (!isRoleMask(roles, set)) return fail(ws, 'BAD_MESSAGE', `CLAIM_ROLES needs a role mask (0..${set.all})`);
        const others = nationSeats(room, me.countryId).filter((p) => p.id !== me.id);
        const othersClaimed = others.reduce((m, p) => m | p.claimedRoles, 0);
        if ((roles & othersClaimed) !== 0) return fail(ws, 'ROLE_TAKEN', 'Another seat of your nation claimed that role');
        if (roles !== 0 && !set.botHeir) {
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
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        if (crisisOf(room)) return fail(ws, 'BAD_MESSAGE', 'The sides of a crisis stay open');
        if (me.countryId === null) return fail(ws, 'NOT_READY', 'Join a nation first');
        if (nationSeats(room, me.countryId)[0]?.id !== me.id)
          return fail(ws, 'NOT_HOST', "Only the nation's first seat can lock it");
        if (typeof msg.locked !== 'boolean') return fail(ws, 'BAD_MESSAGE', 'LOCK_NATION needs locked: boolean');
        if (msg.locked) room.lobby.nationLocked[me.countryId] = true;
        else delete room.lobby.nationLocked[me.countryId];
        return broadcastLobby(room);
      }

      case 'SELECT_PARTNER': {
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Partners are fixed once the battle starts');
        if (me.ready) return fail(ws, 'WRONG_PHASE', 'Un-ready before picking a partner');
        if (me.countryId === null) return fail(ws, 'NOT_READY', 'Join a nation first');
        if ((me.roles & ROLE_PRESIDENT) === 0) return fail(ws, 'FORBIDDEN_ROLE', "Only the nation's President picks its partner");
        if (room.lobby.settings.partnerMode !== 'bonus') return fail(ws, 'PARTNER_INELIGIBLE', 'Partners are off in this room');
        const partnerId: unknown = msg.partnerId;
        if (partnerId !== null && typeof partnerId !== 'string') return fail(ws, 'BAD_MESSAGE', 'SELECT_PARTNER needs a partnerId or null');
        if (partnerId !== null && (!isPartnerId(partnerId) || !isPartnerEligible(me.countryId, partnerId)))
          return fail(ws, 'PARTNER_INELIGIBLE', `${partnerId} is not an eligible partner for ${me.countryId}`);
        if ((room.lobby.partners[me.countryId] ?? null) === partnerId) return;
        if (partnerId === null) delete room.lobby.partners[me.countryId];
        else room.lobby.partners[me.countryId] = partnerId;
        // The nation's other seats agreed to another grant.
        for (const p of nationSeats(room, me.countryId)) p.ready = false;
        return broadcastLobby(room);
      }

      case 'KICK': {
        if (runningCrisis(room)) return voteOut(room, client, msg.seat);
        if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can remove seats');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        // A seat inside its waiting-room grace has no connection: it is removed now and may not come back.
        if (typeof msg.seat === 'string' && msg.seat !== client.id && room.away.has(msg.seat)) {
          // Its address is banned too (polish loop 30: the reloaded tab's JOIN_ROOM on a new id got
          // in), with the same shared-address exception as an online seat.
          const address = room.away.get(msg.seat)!.address;
          banAddress(room, msg.seat, address);
          room.kicked.add(msg.seat);
          room.away.delete(msg.seat);
          return seatGone(room, msg.seat);
        }
        const target = typeof msg.seat === 'string' && msg.seat !== client.id ? clientById(msg.seat) : undefined;
        if (!target || target.room !== room) return fail(ws, 'BAD_MESSAGE', 'KICK needs another seat of this room');
        room.kicked.add(target.id);
        // The address ban keeps a reloaded tab out, but never when the host or another seat of the
        // room shares the address (a household NAT, a LAN party): it would lock them out too.
        banAddress(room, target.id, target.address);
        fail(target.ws, 'KICKED', 'The host removed you from this room');
        return leaveRoom(target);
      }

      case 'REORDER_SLOTS': {
        if (room.lobby.hostId !== client.id) return fail(ws, 'NOT_HOST', 'Only the host can reorder slots');
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        if (crisisOf(room)) return fail(ws, 'BAD_MESSAGE', 'The sides of a crisis have fixed places');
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
        if (room.lobby.phase !== 'waiting') return fail(ws, 'WRONG_PHASE', 'Battle already started');
        if (msg.ready && !me.countryId) return fail(ws, 'NOT_READY', 'Lock in a country first');
        me.ready = msg.ready === true;
        broadcastLobby(room);
        return maybeStartMatch(room, me.ready ? client : undefined);
      }

      case 'SUBMIT_COMMANDS': {
        if (room.lobby.phase !== 'in_game') return fail(ws, 'WRONG_PHASE', 'Battle not running');
        const sentTick = msg.tick;
        if (!isWhole(sentTick) || !Array.isArray(msg.commands))
          return fail(ws, 'BAD_MESSAGE', 'SUBMIT_COMMANDS needs integer tick and commands[]');
        let tick = sentTick;
        const late = room.lateShift.get(client.id);
        if (late) {
          // Back from a late resume (Room.lateShift): an empty submission right after the previous
          // one is skipped and the shift shrinks, so the next one fills its slot.
          if (msg.commands.length === 0 && late.last === tick + late.shift - 1) {
            late.shift -= 1;
            if (late.shift <= 0) room.lateShift.delete(client.id);
            return;
          }
          tick += late.shift;
          late.last = tick;
        }
        if (room.resuming.has(client.id) && !mayReturn(room, client.id, tick)) return;
        // A resuming seat playing live a few ticks behind the room: it is caught up, so its
        // submission (commands included) goes to the next tick and later ones follow it.
        if (room.resuming.has(client.id) && tick < room.nextTick && tick >= room.nextTick - RESUME_LATE_SLACK_TICKS) {
          // Relative to the client's own tick (a seat that kept its shift through a REJOIN may resume late again).
          room.lateShift.set(client.id, { shift: room.nextTick - sentTick, last: room.nextTick });
          tick = room.nextTick;
        }
        // Still replaying after the others went on without it: the past it replays is moot. So is a
        // defeated watcher's late tick (the lockstep no longer waits on it).
        if (tick < room.nextTick && (room.resuming.has(client.id) || isWatcherSeat(room, client.id))) return;
        if (tick < room.nextTick) return fail(ws, 'BAD_MESSAGE', `Tick ${tick} already broadcast`);
        if (tick > room.nextTick + MAX_LEAD_TICKS) return fail(ws, 'BAD_MESSAGE', `Tick ${tick} too far ahead`);
        if (room.resuming.has(client.id)) resumeSeat(room, client.id, tick);
        const subs = room.submissions.get(tick) ?? new Map<PlayerId, GameCommand[]>();
        if (subs.has(client.id)) return fail(ws, 'BAD_MESSAGE', `Already submitted tick ${tick}`);

        // Ahead of the wall clock is fine (a hidden tab steps on every TICK): flushTicks holds the
        // tick until it is due, so the match never runs faster than real time.
        // How long after the tick this answers it came: what the line of this seat really needs (reviewDelay).
        const askedAt = late ? undefined : room.sentAt.get(tick - room.inputDelay);
        if (askedAt !== undefined) {
          const a = room.answerMs.get(client.id) ?? { now: Infinity, before: Infinity };
          a.now = Math.min(a.now, now() - askedAt);
          room.answerMs.set(client.id, a);
        }
        room.stallDrops.delete(client.id);
        // Playing again: a later REJOIN gets a fresh catch-up allowance.
        room.catchUpUntil.delete(client.id);
        room.catchUpProgress.delete(client.id);
        room.replayIdle.delete(client.id);
        // How long its page took to load is no measure of its pace.
        if (tick === room.nextTick && room.paces.has(client.id)) room.answeredAt.set(client.id, now());
        if (!room.paces.has(client.id)) room.paces.set(client.id, { since: now(), held: [] });
        room.played.add(client.id);

        // Record an empty submission so this tick can still be broadcast (otherwise every
        // player would wait on it forever), then report the dropped commands.
        const submitEmpty = (problem: string) => {
          subs.set(client.id, []);
          room.submissions.set(tick, subs);
          fail(ws, 'BAD_MESSAGE', `${problem}; tick ${tick} submitted empty`);
          return flushTicks(room);
        };
        const problem =
          msg.commands.length > MAX_COMMANDS_PER_TICK
            ? 'Too many commands'
            : !msg.commands.every((c) => isCommandShape(c, roleSetOf(room.lobby.settings)))
              ? 'Malformed command'
              : null;
        if (problem) return submitEmpty(problem);

        // Diplomacy 'off' (today's free-for-all): no alliances, whatever the client sends.
        let commands = msg.commands as GameCommandInput[];
        if (room.config?.diplomacy === undefined) {
          const kept = commands.filter((c) => !(DIPLOMACY_COMMAND_TYPES as readonly string[]).includes(c.type));
          if (kept.length !== commands.length) fail(ws, 'BAD_MESSAGE', 'Diplomacy is off in this room; diplomacy commands dropped');
          commands = kept;
        }
        // At most one DRIVE and one FIRE_AT per seat and tick go on: the last ones.
        const cleaned = keepLatestHeld(commands.map(cleanCommand));
        // Per-seat budget (polish loop 31): every peer receives these bytes at 20 Hz, so the ids
        // and serialized size of one seat's tick are bounded, not only the command count.
        if (cleaned.reduce((n, c) => n + commandIdCount(c), 0) > submitBudget.ids) return submitEmpty('Too many unit ids');
        if (JSON.stringify(cleaned).length > submitBudget.bytes) return submitEmpty('Commands too large');
        const orders = cleaned.map((c) => ({ ...c, playerId: client.id, tick }) as GameCommand);
        const budget = orders.length > 0 && runningCrisis(room) ? room.persons.get(client.id)?.orders : undefined;
        if (budget && !takeOrderBytes(budget, now(), JSON.stringify(orders).length)) return submitEmpty('Too many orders in a short time');
        subs.set(client.id, orders);
        room.submissions.set(tick, subs);
        return flushTicks(room, client.id);
      }

      case 'REPORT_EVENT': {
        if (room.lobby.phase !== 'in_game' || !Array.isArray(msg.events) || !room.config) return;
        // Sim events name nations (the sim's player ids), not seats.
        const rosterIds = new Set(room.config.players.map((n) => n.id));
        let connected = feedVoters(room);
        // Kept for watchers too, who have no vote: they may follow into the next room.
        if (msg.events.slice(0, MAX_REPORTED_EVENTS).some((raw) => sanitizeReport(raw, rosterIds)?.kind === 'match_over')) room.sawEnd.add(client.id);
        // Only voting seats may report (polish loop 47): a watcher's, parked or resuming seat's
        // votes are never counted, so its keys never close, yet each still got a full share of the
        // room's pending-key cap and could fill it, silencing every later feed moment.
        if (!connected.has(client.id)) return;
        for (const raw of msg.events.slice(0, MAX_REPORTED_EVENTS)) {
          if (!connected.has(client.id)) return;
          const report = sanitizeReport(raw, rosterIds);
          if (!report) continue;
          const agreed = tallyReport(room.feed, client.id, report, connected);
          if (!agreed) continue;
          applyAgreed(room, agreed);
          // An agreed defeat changes who votes (feedVoters).
          if (agreed.kind === 'player_defeated') connected = feedVoters(room);
        }
        return;
      }

      case 'STOP_WAITING':
        return stopWaiting(room, client, me.name, msg.tick);

      case 'TICK_ACK': {
        const { tick } = msg;
        if (room.lobby.phase !== 'in_game' || !isWhole(tick)) return;
        // Only ticks that were actually broadcast and are recent: bounds room.acks to
        // ACK_WINDOW_TICKS entries no matter what clients send.
        if (tick >= room.nextTick || tick < room.nextTick - ACK_WINDOW_TICKS) return;
        // Only state-hash boundaries are compared; anything else is ignored.
        if (tick % STATE_HASH_INTERVAL_TICKS !== 0) return;
        const acks = room.acks.get(tick) ?? new Map<PlayerId, AckRecord>();
        // SIM_HASH_PART_COUNT parts, plus the trailing 'ai' part in matches with AI seats (M2.5).
        const partCount = room.config ? hashPartCount(room.config) : SIM_HASH_PART_COUNT;
        const parts =
          Array.isArray(msg.parts) && msg.parts.length === partCount && msg.parts.every((n) => Number.isFinite(n))
            ? msg.parts.map((n) => Number(n) >>> 0)
            : null;
        acks.set(client.id, { checksum: typeof msg.checksum === 'number' ? msg.checksum >>> 0 : 0, parts });
        room.acks.set(tick, acks);
        for (const t of [...room.acks.keys()]) if (t === tick || t < room.nextTick - ACK_PATIENCE_TICKS) evaluateAcks(room, t);
        // Bound memory if a client never acks (keys are < nextTick, so this is <= window size).
        for (const t of room.acks.keys()) if (t < room.nextTick - ACK_WINDOW_TICKS) room.acks.delete(t);
        return;
      }
    }
  }

  /**
   * REJOIN (M2.8, design (h) Rejoin): a fresh connection reclaims a seat held in its disconnect grace.
   * On success the connection takes the seat's id, gets REJOINED (new token, config, lobby) and every
   * TICK after `lastTick`, ticks the seat believes it submitted but the relay never got count as empty
   * submissions, and lockstep resumes.
   */
  function rejoin(client: Client, msg: InboundOf<'REJOIN'>) {
    const { ws } = client;
    if (msg.protocolVersion !== PROTOCOL_VERSION) return fail(ws, 'PROTOCOL_MISMATCH', `Server speaks protocol v${PROTOCOL_VERSION}`);
    if (!matchesContentHash(msg.contentHash)) return failContent(ws);
    const refuse = () => fail(ws, 'REJOIN_FAILED', 'You were away too long, so the battle went on without you');
    const matchId = (typeof msg.matchId === 'string' ? msg.matchId : '').trim().toUpperCase();
    const room = rooms.get(matchId);
    const stub = room ? undefined : liveStub(matchId);
    const abandoned = room || stub ? undefined : liveAbandoned(matchId);
    // The room-code miss gate (keyed by address, so shared by a household, school or LAN) only
    // applies when the token does not prove a seat (polish loop 34): a co-located guesser must not
    // be able to keep a real player out of their own seat. Without a valid token the answer is the
    // same for a known and an unknown room, so letting proven seats through leaks nothing.
    const provenSeat = (() => {
      const seat = typeof msg.seat === 'string' ? msg.seat : '';
      const token = typeof msg.token === 'string' ? msg.token : null;
      if (token === null || seat === '') return false;
      if (stub) return tokenMatches(stub.finishedSeats.get(seat), token);
      if (abandoned) return tokenMatches(abandoned.seats.get(seat), token);
      if (!room) return false;
      const live = clientById(seat);
      return (
        tokenMatches(room.away.get(seat), token) ||
        tokenMatches(room.watchSeats.get(seat), token) ||
        tokenMatches(room.finishedSeats.get(seat), token) ||
        (!!live && live.room === room && !live.closed && tokenMatches(live, token))
      );
    })();
    if (!provenSeat && lookupBlocked(client)) return fail(ws, 'RATE_LIMITED', LOOKUP_RATE_LIMITED);
    if (abandoned && provenSeat) {
      // Polish loop 67: every seat was away past its grace and hold, so the match was closed: say so
      // (away too long), not 'no longer running' (which reads as a server restart).
      return send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: 'You were away too long, so the battle was closed', dropped: true });
    }
    if (!room && !stub) {
      spendLookupMiss(client);
      // Polish loop 56: no such match on this relay (a restart or redeploy ended it for everyone). It
      // was told 'away too long', blaming the player. CHECK_CODE already tells unknown from started
      // behind the same miss gate, so this reveals nothing new.
      return send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: REJOIN_GONE_MESSAGE, gone: true });
    }
    if (stub) {
      // The finished room is gone (its last connected seat left or regrouped): the seat's token still
      // proves it, so answer as the matchEnded branch below does and keep the connection for the offer.
      const seat = typeof msg.seat === 'string' ? msg.seat : '';
      if (!tokenMatches(stub.finishedSeats.get(seat), typeof msg.token === 'string' ? msg.token : null)) return refuse();
      send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: 'The battle ended while you were away', matchEnded: true, outcome: stub.outcomes.get(seat) });
      if (client.room === null) stub.watchers.set(seat, client);
      const existing = stub.regroupCode === null ? undefined : rooms.get(stub.regroupCode);
      if (existing && existing.lobby.phase === 'waiting') {
        send(ws, { type: 'REGROUP_OFFER', code: existing.lobby.matchId, name: existing.lobby.players.find((p) => p.isHost)?.name ?? 'Commander' });
      }
      return;
    }
    if (room && room.lobby.phase === 'waiting') return rejoinLobby(client, room, msg, refuse);
    if (!room || room.lobby.phase !== 'in_game' || !room.config) return refuse();
    expireAway(room);
    if (!rooms.has(room.lobby.matchId)) return refuse();
    const seat = typeof msg.seat === 'string' ? msg.seat : '';
    // A seat of this room cannot take over another seat of it (leaving its own seat could even
    // destroy the room under the REJOIN).
    if (client.room === room) return refuse();
    const token = typeof msg.token === 'string' ? msg.token : null;
    /** The battle ended while the seat was away: say so, so the client offers Regroup. */
    const answerMatchEnded = () => {
      send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: 'The battle ended while you were away', matchEnded: true, outcome: room.outcomes.get(seat) });
      // A squadmate's regroup reaches this connection too, now or later (it stays roomless meanwhile).
      // awayWatchers is shared with the finished stub if the room is destroyed.
      if (client.room === null) room.awayWatchers.set(seat, client);
      const existing = room.regroupCode === null ? undefined : rooms.get(room.regroupCode);
      if (existing && existing.lobby.phase === 'waiting') {
        send(ws, { type: 'REGROUP_OFFER', code: existing.lobby.matchId, name: existing.lobby.players.find((p) => p.isHost)?.name ?? 'Commander' });
      }
    };
    // The seat's grace ran out and the battle has since ended: say so, so the client offers Regroup
    // (REGROUP with this seat and token) instead of only "the battle went on without you".
    if (room.feed.finishedAt !== null && !room.away.has(seat) && tokenMatches(room.finishedSeats.get(seat), token)) return answerMatchEnded();
    // The seat may still have a live connection: a half-open socket the relay has not noticed yet, or
    // a healthy one (a duplicated tab copies the rejoin token). Only one that missed the current
    // heartbeat round is taken over; a healthy one keeps the seat (SEAT_IN_USE, the caller may retry).
    const old = clientById(seat);
    const live = old && old !== client && old.room === room && !old.closed ? old : null;
    // A defeated seat watching the rest of the match that lost its socket (watchSeats): it comes back
    // as a watcher. Its lobby entry stays connected: false, so lockstep, acks and feed votes never wait
    // on it, and its submissions are dropped (inactive seat).
    const watcherToken = () => !room.away.has(seat) && tokenMatches(room.watchSeats.get(seat), token);
    if (live) {
      if (!tokenMatches(live, token)) return refuse();
      if (live.alive) return fail(ws, 'SEAT_IN_USE', 'This seat is still connected');
      // Polish loop 41: the match ended before the half-open old socket was noticed. Closing it records
      // the seat as finished (not away), so answer 'battle ended' (Regroup), not "away too long".
      if (room.feed.finishedAt !== null) {
        closeClient(live);
        live.ws.terminate();
        if (tokenMatches(room.finishedSeats.get(seat), token)) return answerMatchEnded();
        return refuse();
      }
    } else {
      const away = room.away.get(seat);
      if (!tokenMatches(away, token) && !watcherToken()) {
        // Playtest 10: a seat released mid-match (grace / parking over) proves itself with its kept
        // token: say plainly that it was dropped and the battle goes on, not a vague refusal.
        if (room.feed.finishedAt === null && tokenMatches(room.finishedSeats.get(seat), token)) {
          return send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: 'You were dropped from the battle: it went on without you', dropped: true });
        }
        return refuse();
      }
    }
    // Validate everything before touching the old connection: a refused REJOIN never costs a seat.
    const { lastTick, submittedThrough: submitted } = msg;
    if (!isWhole(lastTick) || lastTick < -1 || lastTick >= room.nextTick) return fail(ws, 'BAD_MESSAGE', 'REJOIN needs lastTick in -1..nextTick-1');
    if (!isWhole(submitted) || submitted < -1) return fail(ws, 'BAD_MESSAGE', 'REJOIN needs an integer submittedThrough');
    const gapHeld = () => room.tickLog.filter((m) => m.tick > lastTick).length === room.nextTick - (lastTick + 1);
    if (!gapHeld()) return refuse(); // the gap is older than the tick history
    // Polish loop 38: only the expensive kind counts against the budget (a page reload, or a long gap
    // of busy ticks). A parked seat back after 20-60 s replays a few hundred KB at most, and counting
    // those refused the 7th return of a seat that played between every drop.
    const fullReplay = lastTick === -1 || (room.nextTick - (lastTick + 1) > REPLAY_FREE_TICKS && replayBytesAfter(room, lastTick) > FULL_REPLAY_BYTES);
    const lastReplay = room.replayAt.get(seat);
    const replays = room.replayCount.get(seat) ?? 0;
    if (fullReplay && replays >= MAX_FULL_REPLAYS_PER_SEAT) {
      log(`[relay] REJOIN room=${room.lobby.matchId} seat=${seat}: full replay budget spent`);
      return refuse();
    }
    if (fullReplay && lastReplay !== undefined && now() - lastReplay < REPLAY_COOLDOWN_MS)
      return fail(ws, 'RATE_LIMITED', 'Slow down: reconnecting again too soon');
    // A full replay with no submission since the seat's previous one is a REJOIN loop that never
    // plays (each would otherwise renew its catch-up allowance and freeze the match forever): it
    // counts as a stall drop, and once the seat has one already it leaves instead of rejoining.
    if (fullReplay && room.replayIdle.has(seat)) {
      const drops = room.stallDrops.get(seat) ?? 0;
      room.stallDrops.set(seat, drops + 1);
      if (drops >= 1) {
        log(`[relay] REJOIN room=${room.lobby.matchId} seat=${seat}: replayed again without submitting, seat left`);
        if (live) {
          closeClient(live);
          live.ws.terminate();
        }
        if (rooms.get(room.lobby.matchId) === room && room.away.has(seat)) {
          releaseSeat(room, seat, room.away.get(seat));
        }
        return refuse();
      }
    }
    if (live) {
      // A half-open old socket: the token proves the seat, so close it now (its seat enters the
      // grace) and take the seat over.
      closeClient(live);
      live.ws.terminate();
      const away = room.away.get(seat);
      if (!rooms.has(room.lobby.matchId) || !(tokenMatches(away, token) || watcherToken()) || !gapHeld()) return refuse();
    }
    if (fullReplay) {
      room.replayAt.set(seat, now());
      room.replayCount.set(seat, replays + 1);
    }

    if (client.room) leaveRoom(client);
    chargeHold(room, seat);
    const person = room.persons.get(seat);
    if (person) takeSeat(room, seat, client, person);
    // A parked seat (grace over, no longer waited on) is waited on again from here, unless it has a
    // real gap to replay: then it resumes (not waited on until its first live submission), as does a
    // seat that was already resuming. Each REJOIN starts a fresh MAX_CATCH_UP_MS window.
    const wasParked = room.away.get(seat)?.parkedAt !== undefined;
    const gap = room.nextTick - (lastTick + 1);
    const long = gap > PARKED_RESUME_GAP_TICKS;
    // Fifteen others wait for nobody's reload: in a crisis the bots play his chairs until he has caught up.
    if (runningCrisis(room) && long) benchSeat(room, seat);
    const resume = room.resuming.has(seat) || room.joining.has(seat) || (wasParked && long);
    room.away.delete(seat);
    room.watchSeats.delete(seat); // a later drop records the new token
    // A late-shifted seat keeps its shift (polish loop 64): the client numbers its submissions as
    // before, so dropping the mapping made its next few ticks 'already broadcast' and the client
    // skipped them (REJOINED.heldThrough was in relay numbering), losing their orders.
    const shift = room.lateShift.get(seat)?.shift ?? 0;
    const entry = room.lobby.players.find((p) => p.id === seat);
    if (resume) room.resuming.set(seat, now());
    if (entry && (resume || wasParked)) entry.connected = !resume;
    rename(client, seat);
    if (room.seatAddress.has(seat)) room.seatAddress.set(seat, client.address);
    // The new token reaches the client only inside REJOINED: keep the one it presented valid until a
    // later REJOIN proves it has the new one (a lost REJOINED must not cost the seat).
    client.prevToken = token ?? undefined;
    // Submissions lost with the old socket: empty, so the tick can flush (in relay numbering).
    const through = Math.min(submitted < 0 ? submitted : submitted + shift, room.nextTick + MAX_LEAD_TICKS);
    for (let t = room.nextTick; t <= through; t++) {
      const subs = room.submissions.get(t) ?? new Map<PlayerId, GameCommand[]>();
      if (!subs.has(seat)) subs.set(seat, []);
      room.submissions.set(t, subs);
    }
    // The seat's submissions the relay holds (contiguous from nextTick): a client that rebuilt its
    // sim (page reload, lastTick -1) must not submit these again while replaying.
    let heldThrough = room.nextTick - 1;
    while (room.submissions.get(heldThrough + 1)?.has(seat)) heldThrough++;
    const late = room.lateShift.get(seat);
    if (late) late.last = Math.max(late.last, heldThrough);
    // In the client's own numbering (a late-shifted seat's relay tick t is its tick t - shift).
    replayTo(room, client, { lastTick, heldThrough: heldThrough - shift, full: fullReplay });
    if (wasParked || resume) broadcastLobby(room);
    const name = room.lobby.players.find((p) => p.id === seat)?.name ?? 'A player';
    if (resume && onProbation(room, seat)) {
      const s = Math.ceil((lineOf(room, seat)!.freeAt - now()) / 1000);
      postAbout(room, seat, `${name} is back; the bots keep their chairs until the line has held for ${s} s`, { youIds: [seat], youText: `Your line broke off too often: the bots keep your chairs for ${s} s` });
    } else postMove(room, seat, resume ? `${name} is back and catching up` : `${name} reconnected`);
    flushTicks(room);
  }

  /** Answer REJOINED on a seat the connection has just taken, and resend every logged tick after `lastTick`. */
  function replayTo(room: Room, client: Client, r: { lastTick: number; heldThrough: number; full: boolean; joined?: true }) {
    const { ws, id: seat } = client;
    const gap = room.nextTick - (r.lastTick + 1);
    send(ws, {
      type: 'REJOINED',
      playerId: seat,
      reconnectToken: client.token,
      config: room.config!,
      lobby: room.lobby,
      nextTick: room.nextTick,
      heldThrough: r.heldThrough,
      ...(r.joined ? { joined: true } : {}),
    });
    room.sockets.set(seat, ws);
    client.room = room;
    // Written as the socket drains (not 16 MB in one go).
    const prev = room.replays.get(seat);
    if (prev?.timer) clearTimeout(prev.timer);
    room.replays.set(seat, { ws, sentThrough: r.lastTick, timer: null });
    replaying.add(ws);
    replayCap.add(ws);
    // A real replay (a reload rebuilds the whole match) gives the client time to replay its gap before
    // it must submit again; a small gap gets only a short allowance.
    // The room's stall clock is left alone (the seat itself is exempt while it catches up), and a
    // seat that has not submitted since its previous REJOIN keeps the allowance it had: a REJOIN loop
    // cannot keep renewing it.
    const until = now() + (gap > REPLAY_FREE_TICKS ? stallMs : REJOIN_SUBMIT_MS) + gap * REPLAY_STALL_MS_PER_TICK;
    const prevUntil = room.catchUpUntil.get(seat);
    room.catchUpUntil.set(seat, prevUntil !== undefined ? Math.min(prevUntil, until) : until);
    if (prevUntil === undefined || !room.catchUpProgress.has(seat)) room.catchUpProgress.set(seat, { since: now(), tick: r.lastTick });
    if (r.full) room.replayIdle.add(seat);
    pumpReplay(room, seat);
  }

  /**
   * REJOIN into a waiting briefing (polish loop 28): the seat dropped and is inside its grace
   * (room.away). No ticks to replay: the connection takes the seat's id again (WELCOME with the seat
   * id and a fresh token), gets the lobby and its chat, and everyone sees it connected again.
   */
  /** A returning seat takes the host when the room's hostId names no seat of the roster any more. */
  function claimOrphanedHost(room: Room, seat: PlayerId) {
    if (room.lobby.players.some((p) => p.id === room.lobby.hostId)) return;
    room.lobby.hostId = seat;
    for (const p of room.lobby.players) p.isHost = p.id === seat;
  }

  function rejoinLobby(client: Client, room: Room, msg: InboundOf<'REJOIN'>, refuse: () => void) {
    const { ws } = client;
    expireAway(room);
    if (rooms.get(room.lobby.matchId) !== room || room.lobby.phase !== 'waiting') return refuse();
    const seat = typeof msg.seat === 'string' ? msg.seat : '';
    const token = typeof msg.token === 'string' ? msg.token : null;
    if (client.room === room) return refuse();
    // A half-open old socket the relay has not noticed yet: the token proves the seat, so close it
    // (its seat enters the grace) and take the seat over. A healthy one keeps it.
    const old = clientById(seat);
    const live = old && old !== client && old.room === room && !old.closed ? old : null;
    if (live) {
      if (!tokenMatches(live, token)) return refuse();
      if (live.alive) return fail(ws, 'SEAT_IN_USE', 'This seat is still connected');
      closeClient(live);
      live.ws.terminate();
      if (rooms.get(room.lobby.matchId) !== room) return refuse();
    }
    const entry = room.lobby.players.find((p) => p.id === seat);
    // Polish loop 67: no trace of the seat here. The code now names a briefing (a host reopened a room
    // lost to a relay restart under its old code), not the match this seat played: answer as for a lost
    // match (gone), so the client runs the void / reopen flow and finds the reopened room.
    if (!entry && !room.away.has(seat)) return send(ws, { type: 'ERROR', code: 'REJOIN_FAILED', message: REJOIN_GONE_MESSAGE, gone: true });
    if (!entry || room.kicked.has(seat) || !tokenMatches(room.away.get(seat), token)) return refuse();
    if (client.room) leaveRoom(client);
    if (rooms.get(room.lobby.matchId) !== room) return refuse();
    room.away.delete(seat);
    const person = room.persons.get(seat);
    if (person) takeSeat(room, seat, client, person);
    rename(client, seat);
    client.prevToken = token ?? undefined;
    entry.connected = true;
    room.sockets.set(seat, ws);
    client.room = room;
    claimOrphanedHost(room, seat);
    send(ws, { type: 'WELCOME', playerId: seat, reconnectToken: client.token });
    broadcastLobby(room);
    for (const c of room.chat) send(ws, c);
    postMove(room, seat, `${entry.name} reconnected`);
    maybeStartMatch(room);
  }

  // -------------------------------------------------------------------------
  // Transport-facing API
  // -------------------------------------------------------------------------

  function clientById(id: PlayerId): Client | undefined {
    return clientsById.get(id);
  }

  function connect(ws: RelaySocket, address?: string): RelayConnection {
    const client: Client = {
      id: randomUUID(),
      ws,
      room: null,
      alive: true,
      pingedAt: null,
      lineMs: null,
      rttReportAt: Number.NEGATIVE_INFINITY,
      address: normalizeAddress(address),
      lobbyTokens: bucket.capacity,
      lobbyTokensAt: now(),
      listTokens: listBucket.capacity,
      listTokensAt: now(),
      inFrames: inboundLimit ? inboundLimit.frames.burst : 0,
      inBytes: inboundLimit ? inboundLimit.bytes.burst : 0,
      inAt: now(),
      seatedAt: 0,
      left: new Map(),
      token: randomBytes(16).toString('hex'),
      closed: false,
      handlerErrors: 0,
      handlerErrorLoggedAt: Number.NEGATIVE_INFINITY,
    };
    clients.add(client);
    clientsById.set(client.id, client);
    send(ws, { type: 'WELCOME', playerId: client.id, reconnectToken: client.token });
    pingLine(client); // his line is known before he can press Ready
    // No battlesChanged() here: a new connection changes no battle (online counts ride on the next
    // real change), and a connect loop must not fan an O(rooms) FEED_BATTLES out to every viewer.

    return {
      // A REJOIN switches the connection to the reclaimed seat's id.
      get playerId() {
        return client.id;
      },
      message(data: string) {
        if (client.closed) return;
        // A peer that sends but never reads (its send buffer is past the cap) is dropped before its
        // frame is handled (polish loop 27: a PING flood queued megabytes of PONGs).
        if (overCap(ws)) return ws.terminate();
        // Inbound budget (polish loop 62): checked before JSON.parse, so a frame flood costs no parse.
        if (!takeInbound(client, data.length)) {
          const t = now();
          if (t - inboundLoggedAt >= HANDLER_ERROR_LOG_MS) {
            inboundLoggedAt = t;
            log(`[relay] inbound budget exceeded; terminating ${client.address ?? 'unknown address'}`);
          }
          return ws.terminate();
        }
        // Any frame proves the peer is there (as a pong does).
        client.alive = true;
        const msg = parseInbound(data);
        if (!msg) return fail(ws, 'BAD_MESSAGE', 'Not a message');
        moveInFlight = ROOM_MOVE_TYPES.has(msg.type) ? { ws, type: msg.type } : null;
        try {
          handle(client, msg);
        } catch (err) {
          // Bounded (polish loop 58): one peer's malformed frames must not flood the shared log.
          client.handlerErrors++;
          const t = now();
          if (t - client.handlerErrorLoggedAt >= HANDLER_ERROR_LOG_MS) {
            client.handlerErrorLoggedAt = t;
            console.error('[relay] handler error', err);
          }
          if (client.handlerErrors >= HANDLER_ERROR_LIMIT) return ws.terminate();
          fail(ws, 'BAD_MESSAGE', 'Server error handling message');
        } finally {
          moveInFlight = null;
        }
      },
      pong() {
        client.alive = true;
        if (client.pingedAt === null) return;
        client.lineMs = now() - client.pingedAt;
        client.pingedAt = null;
      },
      // Fail-safe like message(): under ws this runs from a socket 'close' listener, where a throw would
      // be an uncaught exception that ends the process and every match on it.
      close() {
        guard('close', () => closeClient(client));
      },
    };
  }

  /** The connection is gone: forget it; a seat in a running match enters its disconnect grace. */
  function closeClient(client: Client) {
    if (client.closed) return;
    client.closed = true;
    clients.delete(client);
    if (clientsById.get(client.id) === client) clientsById.delete(client.id);
    liveFeed.unsubscribe(client.ws);
    dropRoom(client);
  }

  // A half-open peer (sleeping laptop, dropped Wi-Fi) never fires 'close', and lockstep
  // would wait on it forever. terminate() fires 'close' -> dropRoom: a seat in a running match is held for
  // the disconnect grace (then leaves), otherwise it leaves at once.
  /** Ping a connection and time the answer, which the browser gives by itself. */
  function pingLine(c: Client) {
    c.pingedAt ??= now();
    try {
      c.ws.ping();
    } catch {
      c.ws.terminate();
    }
  }

  function heartbeat() {
    liveFeed.onlineTick();
    pruneMissBuckets();
    sweep();
    for (const c of clients) {
      // A peer that does not read (its send buffer only grows) is dropped like a silent one.
      if (!c.alive || overCap(c.ws)) {
        c.ws.terminate();
        continue;
      }
      c.alive = false;
      pingLine(c);
    }
  }

  /** Disconnect-grace expiry and stall checks (also run by heartbeat()). */
  function sweep() {
    // Per room, so one room that throws cannot skip the others.
    for (const id of [...finishedStubs.keys()]) guard('sweep', () => liveStub(id));
    for (const id of [...abandonedStubs.keys()]) guard('sweep', () => liveAbandoned(id));
    for (const room of [...rooms.values()]) guard('sweep', () => expireAway(room));
    for (const room of [...rooms.values()]) guard('sweep', () => endHeldUp(room));
    for (const room of [...rooms.values()]) guard('sweep', () => checkStall(room));
    for (const room of [...rooms.values()]) guard('sweep', () => checkResuming(room));
  }

  function dispose() {
    for (const room of rooms.values()) {
      if (room.waitingTimer) waitingTimers.clear(room.waitingTimer);
      clearPaceTimer(room);
      for (const r of room.replays.values()) if (r.timer) clearTimeout(r.timer);
    }
    liveFeed.dispose();
  }

  function mirrorSeats(matchId: string): RoleSeat[] | null {
    const seats = rooms.get(matchId)?.seatRoles;
    return seats ? seats.map((s) => ({ ...s })) : null;
  }

  function tickLogStats(matchId: string) {
    const room = rooms.get(matchId);
    return room && room.config ? { bytes: room.tickLogBytes, ticks: room.tickLog.length, nextTick: room.nextTick } : null;
  }

  return {
    connect,
    heartbeat,
    sweep,
    tickLogStats,
    get listingScans() {
      return listingScans;
    },
    get roomCount() {
      return rooms.size;
    },
    dispose,
    mirrorSeats,
  };
}
