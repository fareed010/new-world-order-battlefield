/**
 * Browser-side singleton connection to the lockstep relay (/server).
 *
 * Framework-agnostic (no React import) so both the lobby UI and the game loop can use it.
 * The socket survives client-side navigation from /lobby to /play/[matchId], and every
 * TICK received after START_MATCH is buffered until the game drains it, so no tick is
 * lost while the play page and engine are mounting.
 *
 * If the socket drops during a match, the client reconnects and sends REJOIN with the seat's reconnect
 * token (M2.8); inside the relay's disconnect grace it gets its seat back, the relay resends the missed
 * TICKs and lockstep resumes. Meanwhile the status is 'connecting'.
 *
 * A page reload loses the socket and every in-memory field, so the seat's reconnect token and match id
 * are also kept in sessionStorage (this tab only; cleared on a deliberate leave, the end of the match,
 * or a refused REJOIN). The reloaded /play/[matchId] calls restoreSeat(): it REJOINs with lastTick -1,
 * the relay resends the whole tick history, and the play page rebuilds the simulation from the start
 * config and replays it (fast-forward) before play resumes. Submissions and acks for the replayed past
 * are not sent again (REJOINED.heldThrough / nextTick).
 *
 * React usage: useSyncExternalStore(relay.subscribe, relay.getSnapshot, relay.getServerSnapshot)
 */
import {
  ACK_WINDOW_TICKS,
  CHAT_MAX_PER_WINDOW,
  CHAT_WINDOW_MS,
  DISCONNECT_GRACE_MS,
  MAX_REPORTED_EVENTS,
  PARKED_HOLD_MS,
  PROTOCOL_VERSION,
  RESUME_LATE_SLACK_TICKS,
  ROOM_MOVE_TYPES,
  type ChatChannel,
  type ChatMessage,
  type ClientMessage,
  type CodeStatus,
  type CodeBriefing,
  type CountryId,
  type ErrorCode,
  type ErrorMsg,
  type GameCommandInput,
  type LobbyState,
  type MapMark,
  type MapPingMessage,
  type MatchConfig,
  type OpenMatch,
  type PlayerId,
  type RoomSettings,
  type SeatWish,
  type ServerMessage,
  type TheatreId,
  type TickMsg,
  type WaitingMsg,
} from '@/shared/types';
import { MARK_TEXT, type QuickId } from '@/shared/talk';
import { SIM_CONTENT_HASH, matchesContentHash } from '@/shared/contentHash';
import { isMuted, mutedStore, mutesInRoom } from './muted';

export type RelayStatus = 'idle' | 'connecting' | 'open' | 'closed';

export interface RelaySnapshot {
  status: RelayStatus;
  playerId: PlayerId | null;
  lobby: LobbyState | null;
  match: MatchConfig | null;
  lastError: ErrorMsg | null;
  waiting: WaitingMsg | null;
  desyncTick: number | null;
  /** Smoothed round trip to the relay (ms); null until measured. */
  pingMs: number | null;
  /** Chat lines of the current room (oldest first, capped). Map pings add a system line (negative id, fromId null). */
  chat: ChatLine[];
  /** Recent in-game map pings (oldest first; at most MAX_PINGS, each kept PING_TTL_MS). Render-only. */
  pings: MapPingEntry[];
  /** The last public open-match list (LIST_MATCHES), null until one arrives. */
  matchList: OpenMatch[] | null;
  /** When (Date.now) matchList arrived. */
  matchListAt: number | null;
  /** Who waits in a new room after a finished match (`matchId`), for the report's button. Cleared once this client moves on. */
  regroupWaiting: { code: string; name: string; matchId: string | null } | null;
  /** After a page reload: the match whose stored seat is being reclaimed (REJOIN in flight), else null. */
  restoring: string | null;
  /** The match this client deliberately left last (leaveMatch), so its URL says so instead of "Connection lost". */
  leftMatchId: string | null;
  /**
   * The match whose seat was released while this client was away and that has since ended (REJOIN_FAILED
   * with matchEnded): the play page shows "The battle ended while you were away" with Regroup. Else null.
   */
  endedAway: string | null;
  /**
   * endedAway came from a reload after this tab had already seen the end (markFinished stored the seat
   * as finished): the play page says how the battle ended, not "while you were away" (playtest 12).
   */
  endedSeen: boolean;
  /**
   * Seats of the running match the relay parked (out of contact; the battle goes on without them), with
   * when (Date.now) their rejoin window closes. From each LOBBY_STATE; empty when none.
   */
  parked: { id: PlayerId; untilMs: number }[];
  /** Seats of the quick-play room that the others wait for, with the local time they go on without them. */
  heldUp: { id: PlayerId; untilMs: number }[];
}

/**
 * A chat line, stamped with when it was said in this browser's clock (Date.now): the relay's
 * serverTime corrected by the measured clock offset, so a skewed local clock does not hide or pin it.
 */
export type ChatLine = ChatMessage & {
  receivedAt: number;
  /** A map ping's system line: the pinged tile, so the line can take the player there. */
  pingAt?: { x: number; y: number };
  /** Who marked the map, the words for it, how often, and when last (receivedAt stays that of the first). */
  pingBy?: PlayerId;
  pingSays?: string;
  pingTimes?: number;
  pingLast?: number;
};

/** A received map ping, stamped with the local receive time (performance.now) for fading. */
export interface MapPingEntry extends MapPingMessage {
  receivedAt: number;
}

/** Map pings kept for drawing, and for how long. */
export const MAX_PINGS = 8;
export const PING_TTL_MS = 6000;
/** Identical pings (same sender and tile) this close together are one ping sent on several channels. */
const PING_DEDUPE_MS = 1500;
/** Marks of one person with one meaning, this close together, are one line of the talk. */
const PING_LINE_MS = 15_000;
/** Marks of one person on the map at once: the newest. */
const PINGS_A_PERSON = 2;
/** Extra window on the mirrored chat limit: lines sent just over 5 s apart can arrive closer together. */
const CHAT_JITTER_MS = 600;

export const RELAY_URL = process.env.NEXT_PUBLIC_RELAY_URL ?? 'ws://localhost:8080';

const SESSION_KEY = 'rts.match';
/** The seat to reclaim after a page reload (this tab only): see StoredRejoin. */
const REJOIN_KEY = 'rts.rejoin';
/**
 * A stored seat older than this (since the page last saved it, normally at pagehide) is not offered
 * outside the play page: the relay's grace (15 s) is surely over. The play page always just tries.
 */
export const REJOIN_OFFER_MS = 20_000;
/** The room code of the last lobby this tab sat in (for auto-rejoin after a dropped link). */
const LAST_ROOM_KEY = 'rts.lastRoom';
/**
 * A waiting-briefing seat this tab held when the page went away (pagehide; playtest 6): a reload of
 * /lobby takes it back (REJOIN), and quick play offers it to the relay so PLAY never seats this tab
 * next to its own offline ghost. Same shape as StoredRejoin; only fresh entries (REJOIN_OFFER_MS) count.
 */
/** Messages that ask the relay for a seat. */
const JOINS: ReadonlySet<ClientMessage['type']> = new Set(['CREATE_ROOM', 'JOIN_ROOM', 'QUICK_PLAY', 'REJOIN', 'REGROUP']);
const LOBBY_SEAT_KEY = 'rts.lobbySeat';

/** What the lobby stores for /play so a page can at least identify the match after a reload. */
export interface StoredMatchSession {
  matchId: string;
  playerId: PlayerId;
  matchSeed: number;
  config: MatchConfig;
}

/** The running match's seat secret, kept so a reloaded page can REJOIN within the relay's grace. */
export interface StoredRejoin {
  matchId: string;
  seat: PlayerId;
  token: string;
  /** Date.now() of the last save (START_MATCH, REJOINED, pagehide). */
  savedAt: number;
  /**
   * The match is over (markFinished, or the relay said it ended): a reload still REJOINs with it, and the
   * relay answers 'battle ended' with this seat's result, so the page shows the outcome and Regroup
   * (playtest 12: it was cleared, and a reload said 'Could not reconnect'). Never offered as a running seat.
   */
  finished?: true;
  /** World Crisis: who sat there. Once the seat is given up the person joins the running match again under this name, on this side. */
  again?: CrisisReturn;
}

interface CrisisReturn {
  name: string;
  countryId: CountryId;
}

const EMPTY: RelaySnapshot = {
  status: 'idle',
  playerId: null,
  lobby: null,
  match: null,
  lastError: null,
  waiting: null,
  desyncTick: null,
  pingMs: null,
  chat: [],
  pings: [],
  matchList: null,
  matchListAt: null,
  regroupWaiting: null,
  restoring: null,
  leftMatchId: null,
  endedAway: null,
  endedSeen: false,
  parked: [],
  heldUp: [],
};

/** How often the client measures its round trip to the relay. */
const PING_INTERVAL_MS = 2000;
/**
 * In a match, no message at all for this long (3 missed PONGs) means the link is dead even if the
 * browser has not fired onclose (half-open TCP): drop the socket and REJOIN inside the relay's grace.
 */
const DEAD_LINK_MS = 6500;
const MAX_CHAT_LINES = 100;
/**
 * REJOIN attempts after a post-finish drop, this far apart. A mid-match drop and a page-reload restore
 * are time-based instead (RESUME_BUDGET_MS): resumeLeft then only marks the resume as running.
 */
const RESUME_ATTEMPTS = 6;
const RESUME_DELAY_MS = 2000;
/**
 * A briefing REJOIN refused with SEAT_IN_USE / RATE_LIMITED (the relay still counts the half-open old
 * socket as alive) is re-sent this many times, resumeDelayMs apart (~12 s: two heartbeat rounds), before
 * the refusal is passed on (polish loop 52: it joined as a second seat beside the player's own ghost).
 */
const LOBBY_REJOIN_RETRIES = 6;
/**
 * A mid-match drop keeps redialling (2 s, then 4 s, then every RESUME_MAX_DELAY_FACTOR x 2 s) for as long
 * as the relay may still hold the seat: the disconnect grace plus the parked hold (polish loop 36: it
 * gave up after 5 instant failures, about 10 s, while the relay held the seat for 60 s). Only
 * REJOIN_FAILED or a fatal code ends it sooner.
 */
const RESUME_BUDGET_MS = DISCONNECT_GRACE_MS + PARKED_HOLD_MS;
const RESUME_MAX_DELAY_FACTOR = 2.5;
/**
 * A reconnect socket still CONNECTING after this long (an unanswered SYN after a network switch;
 * the browser's own connect timeout is tens of seconds) is dropped and the next attempt starts, so
 * one hung attempt cannot outlive the relay's ~15 s grace.
 */
const CONNECT_TIMEOUT_MS = 4000;
/** REPORT_EVENT messages kept while the link is down (oldest dropped beyond this). */
const MAX_PENDING_REPORTS = 4 * MAX_REPORTED_EVENTS;
/**
 * keepUplink (hub pages): while the relay is unreachable, probe it this often, doubling from MIN to
 * MAX, so the header leaves "Offline" within seconds of the relay coming back (playtest 5: the only
 * redial was the open-match poll, backing off to 20-60 s).
 */
const UPLINK_RETRY_MIN_MS = 2000;
const UPLINK_RETRY_MAX_MS = 8000;
/**
 * Playtest 9: a page left open with the relay down logged a failed-WebSocket console error every ~6 s
 * (636 in 70 min). After this long down the probe keeps doubling up to UPLINK_SLOW_MAX_MS; going
 * online, showing the tab again or Retry still probes at once.
 */
const UPLINK_SLOW_AFTER_MS = 120_000;
const UPLINK_SLOW_MAX_MS = 60_000;
/** Regroup gives up waiting for the relay's answer after this long. */
const REGROUP_TIMEOUT_MS = 5000;
/** While a REJOIN is in flight only these errors mean the seat is lost (others are ordinary errors). */
const REJOIN_FATAL: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['REJOIN_FAILED', 'PROTOCOL_MISMATCH', 'VERSION_MISMATCH', 'BAD_MESSAGE']);
/** Errors that still land in lastError during a running match (they end or move the seat); others are one-shot. */
const MATCH_STICKY_ERRORS: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['REJOIN_FAILED', 'PROTOCOL_MISMATCH', 'VERSION_MISMATCH', 'SEAT_IN_USE', 'KICKED']);
/** Whether this page load may reclaim a stored seat on its own: a reload or Back/Forward, not a duplicated or new tab. */
export function navigationAllowsRestore(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return !nav || nav.type === 'reload' || nav.type === 'back_forward';
  } catch {
    return true;
  }
}

/** Messages that only mean something inside a running match. */
const IN_MATCH_ONLY: ReadonlySet<ClientMessage['type']> = new Set<ClientMessage['type']>(['SUBMIT_COMMANDS', 'TICK_ACK', 'MAP_PING']);
/** Requests that move this socket into another room (see RelayClient.leavingMatch). */
const ROOM_MOVES = ROOM_MOVE_TYPES;

/** checkCode(): what the relay says of a room code, or that this page is too old to ask. */
export interface CodeAnswer {
  status: CodeStatus | 'PROTOCOL_MISMATCH' | 'VERSION_MISMATCH';
  briefing: CodeBriefing | null;
}

/** How long people who are asked to a new room get to come: the offer stays that long on their report. */
const REGROUP_ASKED_MS = 60_000;

/** The other people who are still connected in this room. */
const othersHere = (lobby: LobbyState | null, me: PlayerId | null): string[] => (lobby?.players ?? []).filter((p) => p.id !== me && p.connected).map((p) => p.name);

/**
 * The people of a private battle who are still at its report: the ones to play with again. Nobody after a battle that
 * strangers could join.
 */
export function friendsStillHere(lobby: LobbyState | null, matchId: string, me: PlayerId | null): string[] {
  return lobby?.matchId === matchId && !lobby.settings.listed && !lobby.settings.quickPlay ? othersHere(lobby, me) : [];
}

/** How the relay answered REGROUP: this socket moved to a new briefing, or a squadmate's briefing is offered. */
export type RegroupResult = { kind: 'moved' } | { kind: 'offer'; code: string; name: string };
/** Why REGROUP did not move this client (rejects regroup()). */
export interface RegroupFailure {
  code: ErrorCode | 'TIMEOUT' | 'OFFLINE';
  message: string;
}

export class RelayClient {
  private ws: WebSocket | null = null;
  private snapshot: RelaySnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private messageHandlers = new Set<(msg: ServerMessage) => void>();
  private tickBuffer: TickMsg[] = [];
  private openWaiters: Array<() => void> = [];
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Ids of local system chat lines (map pings) count down from -1, so they never clash with the relay's. */
  private localLineId = 0;
  private url: string = RELAY_URL;
  /** This seat's REJOIN secret (WELCOME / START_MATCH / REJOINED). */
  private reconnectToken: string | null = null;
  /** Highest TICK received and highest tick submitted in the current match (for REJOIN). */
  private lastTickSeen = -1;
  private lastSubmitTick = -1;
  /**
   * Playtest 8: when recent chat lines went out (this browser's clock), mirroring the relay's chat
   * limit so the match input can hold a line back (and keep it for retry) instead of the relay
   * dropping it with only a generic toast. The window is padded for network jitter.
   */
  private chatSentAt: number[] = [];
  /** Reconnecting after a mid-match drop: attempts left (0 = not resuming). */
  private resumeLeft = 0;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  /** A time-based (mid-match) resume: clock() deadline, 0 = count-based. */
  private resumeUntil = 0;
  /** Failed sockets in the current time-based resume (for the backoff). */
  private resumeTries = 0;
  /** The 'online' / 'visibilitychange' listeners of a time-based resume are installed. */
  private resumeListening = false;
  /**
   * 'rejoin': reclaim the held seat of a running match. 'plain': the local match has finished, so the
   * relay no longer holds the seat; just get a fresh connection (for Regroup / Play again).
   */
  private resumeMode: 'rejoin' | 'plain' = 'rejoin';
  /** The seat being resumed (kept even if leaveMatch() clears snapshot.match meanwhile). */
  private resumeSeat: { matchId: string; seat: PlayerId } | null = null;
  /** REJOIN sent on the current socket, answer (REJOINED / ERROR) not yet received. */
  private rejoinPending = false;
  /** A waiting-briefing REJOIN (rejoinLobby) awaits its answer: a refusal is not a lost match. */
  private lobbyRejoinPending = false;
  /** joinRoom() tried the seat held before a reload first: a refusal joins the room as a new seat. */
  private lobbyJoinFallback: ({ matchId: string; name: string } & SeatWish) | null = null;
  /** See StoredRejoin.again; null outside a crisis and once it was tried. */
  private again: CrisisReturn | null = null;
  /** The refused REJOIN whose player is joining the crisis again: shown when that is refused too. */
  private refusedRejoin: ErrorMsg | null = null;
  /** The pending briefing REJOIN (re-sent on SEAT_IN_USE / RATE_LIMITED), its retries left and timer. */
  private lobbyRejoin: { matchId: string; seat: PlayerId; token: string } | null = null;
  private lobbyRejoinLeft = 0;
  private lobbyRejoinTimer: ReturnType<typeof setTimeout> | null = null;
  /** This resume already asked the other tabs whether one of them plays the seat (SEAT_IN_USE). */
  private askedOtherTabs = false;
  /** leaveMatch() during a resume: finish the REJOIN, then LEAVE_ROOM so the relay frees the seat now. */
  private leaveAfterRejoin = false;
  /** The local simulation reported the end of the match (markFinished). */
  private matchFinished = false;
  /** The id of a post-finish fresh connection, adopted once this client moves off the finished match. */
  private freshPlayerId: PlayerId | null = null;
  /** A regroup() is waiting for its answer (its REGROUP_OFFER is not shown as a squadmate's offer). */
  private regroupPending = false;
  /** Rooms this client opened with Regroup (see isSquadBriefing). */
  private readonly squadBriefings = new Map<string, { names: readonly string[]; untilMs: number }>();
  /**
   * A room-moving request (Regroup / join / create / quick play) went out while a match was still set:
   * the relay moves the socket at once, before its LOBBY_STATE clears `match` here, so lockstep traffic
   * the old play page still sends in between would land in the new briefing (WRONG_PHASE toast).
   */
  private leavingMatch = false;
  /** The last join was given up (giveUpJoin): a seat it still gets is left at once, until the next join goes out. */
  private gaveUpJoin = false;
  /**
   * Lockstep traffic (SUBMIT_COMMANDS / TICK_ACK) sent while leavingMatch: held, not dropped, because
   * the move may be refused (WRONG_PHASE, ROOM_FULL, RATE_LIMITED) or answered with a REGROUP_OFFER,
   * and then the socket is still a seat of the match and the relay waits on those ticks. Sent in
   * order when the move did not happen (releaseHeldLockstep); discarded once `match` changes.
   */
  private heldLockstep: ClientMessage[] = [];
  /**
   * The finished match's seat and its last REJOIN token, kept when the socket dropped after the end
   * (the plain reconnect's WELCOME token replaces reconnectToken): REGROUP sends it so the relay can
   * re-attach this roomless connection to the finished match.
   */
  private finishedSeat: { matchId: string; seat: PlayerId; token: string; ended?: true; offer?: { code: string; name: string } } | null = null;
  /** WELCOME of the connection a REJOIN went out on (its id and token, adopted if the battle ended meanwhile). */
  private rejoinWelcome: { id: PlayerId; token: string | null } | null = null;
  /**
   * REPORT_EVENT messages sent while the socket was down or resuming: the game reports each moment
   * once, so they are resent after REJOINED (capped; dropped when the match is left or replaced).
   */
  private pendingReports: Array<Extract<ClientMessage, { type: 'REPORT_EVENT' }>> = [];
  private readonly resumeDelayMs: number;
  private readonly connectTimeoutMs: number;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pingIntervalMs: number;
  private readonly deadLinkMs: number;
  /** performance.now() of the last message (or open) on the current socket. */
  private lastInboundAt = 0;
  /** PINGs sent since that last message (a throttled background tab pings rarely: never "dead" on time alone). */
  private pingsUnanswered = 0;
  /** Relay clock minus local clock (ms), from PONG; null until measured. */
  private clockOffsetMs: number | null = null;
  /**
   * Page-reload rejoin: the client rebuilds its sim and replays ticks 0..replayThrough. Submissions for
   * ticks <= skipSubmitThrough are already held by the relay and acks below skipAckBefore were already
   * compared, so neither is sent again. -1 / 0 when not replaying.
   */
  private replayThroughTick = -1;
  private skipSubmitThrough = -1;
  private skipAckBefore = 0;

  /** keepUplink(): holders, the next probe, the probe socket in flight and the current back-off. */
  private uplinkHolds = 0;
  private uplinkTimer: ReturnType<typeof setTimeout> | null = null;
  private uplinkProbe: WebSocket | null = null;
  private uplinkDelayMs = UPLINK_RETRY_MIN_MS;
  private uplinkOff: (() => void) | null = null;
  private readonly uplinkRetryMinMs: number;
  private readonly uplinkRetryMaxMs: number;
  private readonly uplinkSlowAfterMs: number;
  private readonly uplinkSlowMaxMs: number;
  /** clock() of the first failed probe in the current outage; 0 = none. */
  private uplinkDownSince = 0;
  private readonly resumeBudgetMs: number;
  private readonly clock: () => number;

  constructor(
    opts: {
      resumeDelayMs?: number;
      pingIntervalMs?: number;
      deadLinkMs?: number;
      connectTimeoutMs?: number;
      uplinkRetryMinMs?: number;
      uplinkRetryMaxMs?: number;
      uplinkSlowAfterMs?: number;
      uplinkSlowMaxMs?: number;
      resumeBudgetMs?: number;
      /** Wall clock for the resume budget (tests). */
      now?: () => number;
    } = {},
  ) {
    this.resumeDelayMs = opts.resumeDelayMs ?? RESUME_DELAY_MS;
    this.resumeBudgetMs = opts.resumeBudgetMs ?? RESUME_BUDGET_MS;
    this.clock = opts.now ?? (() => Date.now());
    this.connectTimeoutMs = opts.connectTimeoutMs ?? CONNECT_TIMEOUT_MS;
    this.pingIntervalMs = opts.pingIntervalMs ?? PING_INTERVAL_MS;
    this.deadLinkMs = opts.deadLinkMs ?? DEAD_LINK_MS;
    this.uplinkRetryMinMs = opts.uplinkRetryMinMs ?? UPLINK_RETRY_MIN_MS;
    this.uplinkRetryMaxMs = opts.uplinkRetryMaxMs ?? UPLINK_RETRY_MAX_MS;
    this.uplinkSlowAfterMs = opts.uplinkSlowAfterMs ?? UPLINK_SLOW_AFTER_MS;
    this.uplinkSlowMaxMs = opts.uplinkSlowMaxMs ?? UPLINK_SLOW_MAX_MS;
    this.uplinkDelayMs = this.uplinkRetryMinMs;
    // Whoever is muted now is silent at once: what he said and marked goes as well.
    mutedStore.subscribe(() => {
      const { chat, pings } = this.snapshot;
      const heard = { chat: chat.filter((l) => !this.silenced(l.pingBy ?? l.fromId, l.name, l.person)), pings: pings.filter((p) => !this.silenced(p.fromId, p.name, p.person)) };
      if (heard.chat.length < chat.length || heard.pings.length < pings.length) this.update(heard);
    });
  }

  // --- keep the uplink (hub pages) ---

  /**
   * A hub screen wants a live relay link. While it is closed (and not resuming a match), probe the
   * relay with a throwaway socket every 2 s, backing off to 8 s, and connect() once a probe opens. The
   * probe leaves the snapshot alone, so "Offline" and PLAY vs AI do not flicker to "Linking" on every
   * failed attempt. Going online / becoming visible probes at once; a hidden tab does not probe.
   * Ref-counted: returns the release.
   */
  keepUplink(): () => void {
    if (++this.uplinkHolds === 1) {
      this.uplinkOff = this.subscribe(() => this.scheduleUplink());
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', this.uplinkNow);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.uplinkNow);
      this.scheduleUplink();
    }
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      if (--this.uplinkHolds > 0) return;
      this.uplinkOff?.();
      this.uplinkOff = null;
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('online', this.uplinkNow);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.uplinkNow);
      this.stopUplinkProbe();
    };
  }

  /**
   * keepUplink's probe has failed since the relay was last reachable: a page mounting now should leave
   * the redial to that backoff instead of dialling at once (playtest 12: each page change added a
   * failed-socket console error).
   */
  uplinkBackingOff(): boolean {
    return this.uplinkDownSince > 0 && this.snapshot.status === 'closed';
  }

  private uplinkDown(): boolean {
    return this.uplinkHolds > 0 && this.snapshot.status === 'closed' && !this.snapshot.match && this.resumeLeft === 0 && !this.ws;
  }

  private uplinkNow = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    this.uplinkDelayMs = this.uplinkRetryMinMs;
    if (this.uplinkTimer) clearTimeout(this.uplinkTimer);
    this.uplinkTimer = null;
    this.scheduleUplink(0);
  };

  private stopUplinkProbe() {
    if (this.uplinkTimer) clearTimeout(this.uplinkTimer);
    this.uplinkTimer = null;
    const probe = this.uplinkProbe;
    this.uplinkProbe = null;
    if (probe) {
      probe.onopen = probe.onclose = probe.onerror = probe.onmessage = null;
      try {
        probe.close();
      } catch {
        /* already closing */
      }
    }
  }

  /**
   * Playtest 12: the backoff outlives a page change. Every hub page releases and re-holds the uplink,
   * and the reset sent each page back to the 2 s probe, so a session with the relay down logged a
   * failed-socket console error every 2-8 s on every page. Reset once the relay answers instead
   * (scheduleUplink) or on the player's own signals (uplinkNow: online, tab shown, Retry).
   */
  private resetUplinkBackoff() {
    this.uplinkDelayMs = this.uplinkRetryMinMs;
    this.uplinkDownSince = 0;
  }

  private scheduleUplink(delayMs: number = this.uplinkDelayMs) {
    if (!this.uplinkDown()) {
      if (this.uplinkTimer || this.uplinkProbe) this.stopUplinkProbe();
      // Only a reachable relay ends the outage's backoff (see stopUplinkProbe).
      if (this.snapshot.status === 'open') this.resetUplinkBackoff();
      return;
    }
    if (this.uplinkTimer || this.uplinkProbe) return;
    this.uplinkTimer = setTimeout(() => {
      this.uplinkTimer = null;
      if (!this.uplinkDown()) return;
      // Hidden tab: wait for visibilitychange (uplinkNow) instead of dialling in the background.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      this.probeUplink();
    }, delayMs);
  }

  private probeUplink() {
    let probe: WebSocket;
    try {
      probe = new WebSocket(this.url);
    } catch {
      return;
    }
    this.uplinkProbe = probe;
    probe.onopen = () => {
      if (this.uplinkProbe !== probe) return;
      this.stopUplinkProbe();
      probe.onopen = probe.onclose = probe.onerror = probe.onmessage = null;
      try {
        probe.close();
      } catch {
        /* already closing */
      }
      if (this.uplinkDown()) void this.connect();
    };
    probe.onerror = () => {
      /* onclose follows */
    };
    probe.onclose = () => {
      if (this.uplinkProbe !== probe) return;
      this.uplinkProbe = null;
      const now = this.clock();
      if (!this.uplinkDownSince) this.uplinkDownSince = now;
      const cap = now - this.uplinkDownSince >= this.uplinkSlowAfterMs ? this.uplinkSlowMaxMs : this.uplinkRetryMaxMs;
      this.uplinkDelayMs = Math.min(cap, this.uplinkDelayMs * 2);
      this.scheduleUplink();
    };
  }

  // --- store API (arrow fns so they can be passed unbound to useSyncExternalStore) ---

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): RelaySnapshot => this.snapshot;

  getServerSnapshot = (): RelaySnapshot => EMPTY;

  /** Somebody this player does not want to hear: nothing of him reaches the snapshot, so no list, marker, count or sound knows of it. */
  private silenced(id: PlayerId | null, name: string, person?: string): boolean {
    return id !== null && id !== this.snapshot.playerId && isMuted(name, person ?? id);
  }

  private update(patch: Partial<RelaySnapshot>) {
    if ('match' in patch) {
      this.leavingMatch = false;
      this.heldLockstep = []; // the socket moved (or the match changed): the old match's traffic is moot
    }
    this.snapshot = { ...this.snapshot, ...patch };
    for (const l of this.listeners) l();
  }

  // --- connection ---

  /** Idempotent. Resolves once the socket is open and WELCOME has assigned a player id. */
  connect(url: string = RELAY_URL): Promise<void> {
    if (this.ws && this.snapshot.status === 'open' && this.snapshot.playerId) return Promise.resolve();
    const ready = new Promise<void>((resolve) => this.openWaiters.push(resolve));
    if (this.ws && this.snapshot.status === 'connecting') return ready;
    // A live socket without an id yet (opened, WELCOME still on its way): wait for it. Opening another
    // here leaked this one, still feeding the store (polish loop 48).
    if (this.ws && this.ws.readyState <= WebSocket.OPEN && !this.snapshot.playerId) return ready;
    // Replacing a socket: detach it first, so it can neither feed the store nor drop the new one.
    if (this.ws) {
      const old = this.ws;
      old.onopen = old.onclose = old.onerror = old.onmessage = null;
      this.ws = null;
      this.clearConnectTimer();
      this.stopPing();
      try {
        old.close();
      } catch {
        /* already closing */
      }
    }
    // Already reconnecting on its own (between attempts): wait for that instead of starting over.
    if (this.resumeLeft > 0 || this.resumeTimer !== null) return ready;

    this.stopResume();
    this.tickBuffer = [];
    this.reconnectToken = null;
    this.matchFinished = false;
    this.freshPlayerId = null;
    this.finishedSeat = null;
    this.resetReplay();
    this.url = url;
    this.update({ ...EMPTY, status: 'connecting' });
    this.openSocket();
    return ready;
  }

  private openSocket() {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    this.clearConnectTimer();
    if (this.resumeLeft > 0) {
      this.connectTimer = setTimeout(() => {
        this.connectTimer = null;
        if (this.ws === ws && ws.readyState === WebSocket.CONNECTING) this.dropDeadSocket(ws);
      }, this.connectTimeoutMs);
    }

    ws.onopen = () => {
      this.clearConnectTimer();
      if (this.resumeLeft === 0) this.update({ status: 'open' });
      this.lastInboundAt = performance.now();
      this.pingsUnanswered = 0;
      this.startPing(ws);
    };
    ws.onclose = () => this.handleDrop(ws);
    ws.onerror = () => {
      /* onclose follows */
    };
    ws.onmessage = (ev) => {
      // A replaced socket's messages are not this client's any more.
      if (this.ws !== ws) return;
      this.lastInboundAt = performance.now();
      this.pingsUnanswered = 0;
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      this.handle(msg);
    };
  }

  private clearConnectTimer() {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  /** The socket `ws` is gone (onclose, or found dead by the ping check): resume or report closed. */
  private handleDrop(ws: WebSocket) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.clearConnectTimer();
    this.stopPing();
    this.rejoinPending = false;
    // A SEAT_IN_USE retry pending on the old socket is replaced by the reconnect below.
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    // Mid-match drop: try to reclaim the seat while the relay holds it. After the local match finished
    // the relay does not hold it, so just reconnect plainly (Regroup / Play again need a socket).
    if (this.resumeLeft === 0 && this.snapshot.match && this.snapshot.playerId && (this.matchFinished || this.reconnectToken)) {
      this.resumeMode = this.matchFinished ? 'plain' : 'rejoin';
      this.resumeSeat = { matchId: this.snapshot.match.matchId, seat: this.snapshot.playerId };
      // Only the first post-finish drop: later ones would hold the fresh connection's token.
      if (this.matchFinished && this.reconnectToken && this.finishedSeat?.matchId !== this.resumeSeat.matchId) {
        this.finishedSeat = { ...this.resumeSeat, token: this.reconnectToken };
      }
      this.resumeLeft = RESUME_ATTEMPTS;
      if (this.resumeMode === 'rejoin') this.startTimedResume();
    }
    if (this.resumeLeft > 0) {
      const timed = this.resumeUntil > 0;
      const left = timed ? this.resumeUntil - this.clock() : 0;
      if (timed ? left > 0 : --this.resumeLeft > 0) {
        this.update({ status: 'connecting', pingMs: null });
        let delay = this.resumeDelayMs;
        if (timed) {
          delay = Math.min(this.resumeDelayMs * 2 ** this.resumeTries, this.resumeDelayMs * RESUME_MAX_DELAY_FACTOR, left);
          this.resumeTries++;
        }
        this.resumeTimer = setTimeout(() => {
          this.resumeTimer = null;
          this.openSocket();
        }, delay);
        return;
      }
      this.stopResume();
      this.refusedRejoin = null;
      // A page-reload restore that never reached the relay for the whole hold: the seat is released.
      if (this.snapshot.restoring) {
        clearRejoin();
        this.update({ restoring: null });
      }
    }
    if (this.refusedRejoin) {
      this.update({ restoring: null, lastError: this.refusedRejoin });
      this.refusedRejoin = null;
    }
    this.update({ status: 'closed', pingMs: null });
  }

  /**
   * A silent link (half-open TCP: Wi-Fi switch, NAT timeout) where the browser has not fired onclose:
   * detach the socket and take the same path onclose would, so the REJOIN lands inside the grace.
   */
  private dropDeadSocket(ws: WebSocket) {
    ws.onopen = null;
    ws.onclose = null;
    ws.onmessage = null;
    ws.onerror = null;
    this.handleDrop(ws);
    try {
      ws.close();
    } catch {
      /* already closing */
    }
  }

  /**
   * SEAT_IN_USE for good: the seat is in use elsewhere. This tab stops trying (its copy of the seat is
   * forgotten); the other connection keeps playing. Mid-match this is a lost link (as REJOIN_FAILED);
   * after a reload the idle socket stays open for the lobby.
   */
  private giveUpSeatInUse(msg: ErrorMsg) {
    this.stopResume();
    this.pendingReports = [];
    clearRejoin();
    if (this.snapshot.match) {
      this.reconnectToken = null;
      this.update({ status: 'closed', lastError: msg, restoring: null });
      this.ws?.close();
    } else {
      // The restore's socket stays up for the lobby as its own connection (polish loop 48): adopt the id
      // and token its WELCOME gave, else playerId stayed null and the next connect() opened a second
      // socket beside it.
      const w = this.rejoinWelcome;
      this.rejoinWelcome = null;
      this.reconnectToken = w?.token ?? null;
      this.update({ status: this.ws ? 'open' : 'closed', playerId: w?.id ?? this.snapshot.playerId, lastError: msg, restoring: null });
      if (this.ws && this.snapshot.playerId) for (const wt of this.openWaiters.splice(0)) wt();
    }
  }

  /** This tab is playing `matchId` right now (answers another tab's askSeatLiveElsewhere). */
  holdsLiveSeat(matchId: string): boolean {
    return this.snapshot.match?.matchId === matchId && !this.matchFinished && this.resumeLeft === 0 && this.snapshot.status === 'open';
  }

  /** The match this tab is playing right now, if any (answers another tab's askLiveMatchElsewhere). */
  liveMatchId(): string | null {
    const id = this.snapshot.match?.matchId;
    return id && this.holdsLiveSeat(id) ? id : null;
  }

  /**
   * Start a time-based resume: redial until the relay's hold is over (`budgetMs`, default the whole
   * hold); going online redials at once.
   */
  private startTimedResume(budgetMs = this.resumeBudgetMs) {
    this.resumeUntil = this.clock() + Math.max(budgetMs, 1);
    this.resumeTries = 0;
    if (this.resumeListening) return;
    this.resumeListening = true;
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('online', this.resumeNow);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') document.addEventListener('visibilitychange', this.resumeNow);
  }

  private stopResumeListening() {
    if (!this.resumeListening) return;
    this.resumeListening = false;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') window.removeEventListener('online', this.resumeNow);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') document.removeEventListener('visibilitychange', this.resumeNow);
  }

  /** The network came back (or the tab became visible) while waiting to redial: redial now. */
  private resumeNow = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.resumeLeft === 0 || this.ws || this.resumeTimer === null) return;
    clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.resumeTries = 0;
    this.openSocket();
  };

  /**
   * The mid-match resume ran out of time (status 'closed', match still on screen, no error) but the
   * seat's secret is still here: try again (the connection-lost card's Reconnect). Returns false when
   * there is nothing to reclaim.
   */
  reconnectMatch(): boolean {
    const match = this.snapshot.match;
    if (!match || !this.snapshot.playerId || !this.reconnectToken || this.matchFinished) return false;
    if (this.ws || this.resumeLeft > 0 || this.resumeTimer !== null) return false;
    this.resumeMode = 'rejoin';
    this.resumeSeat = { matchId: match.matchId, seat: this.snapshot.playerId };
    this.resumeLeft = RESUME_ATTEMPTS;
    this.startTimedResume();
    this.update({ status: 'connecting', lastError: null, pingMs: null });
    this.openSocket();
    return true;
  }

  /** Whether reconnectMatch() can try again (the card offers Reconnect). */
  canReconnectMatch(): boolean {
    const match = this.snapshot.match;
    return !!match && !!this.snapshot.playerId && !!this.reconnectToken && !this.matchFinished && !this.ws && this.resumeLeft === 0 && this.resumeTimer === null;
  }

  private stopResume() {
    this.askedOtherTabs = false;
    this.resumeLeft = 0;
    this.resumeUntil = 0;
    this.resumeTries = 0;
    this.stopResumeListening();
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = null;
    this.resumeSeat = null;
    this.rejoinPending = false;
    this.leaveAfterRejoin = false;
    this.clearConnectTimer();
  }

  /** The game reports that its local simulation reached the end of match `matchId`. */
  markFinished(matchId: string) {
    if (this.snapshot.match?.matchId === matchId) {
      this.matchFinished = true;
      // Nothing to resume after a reload, but the seat's token still proves it to the relay, which then
      // answers with the result (REJOIN_FAILED matchEnded + outcome) so the reloaded page can show it.
      const seat = this.resumeSeat?.seat ?? this.snapshot.playerId;
      const stored = loadRejoin(matchId);
      if (seat && this.reconnectToken) saveRejoin({ matchId, seat, token: this.reconnectToken, savedAt: Date.now(), finished: true });
      else if (stored) saveRejoin({ ...stored, finished: true });
    }
  }

  /** restoreSeat() is reclaiming a seat whose match this tab already saw end (StoredRejoin.finished). */
  private restoringFinished = false;

  /** The rebuilt sim's tick while replaying (noteReplayProgress); -1 when not replaying. */
  private replayedTick = -1;

  /** The play page's rebuilt sim stepped to `tick` while replaying: reported in PING (the relay keeps a slow replay connected). */
  noteReplayProgress(tick: number): void {
    this.replayedTick = tick;
  }

  private resetReplay() {
    this.replayedTick = -1;
    this.replayThroughTick = -1;
    this.skipSubmitThrough = -1;
    this.skipAckBefore = 0;
  }

  /**
   * After a page reload: the last tick of the history being replayed (the rebuilt sim is catching up
   * while its tick is below this); -1 when not replaying.
   */
  get replayThrough(): number {
    return this.replayThroughTick;
  }

  /**
   * Page reload during an online match (playtest fix): reclaim the seat this tab stored for `matchId`.
   * Returns false when there is nothing to restore (no stored seat for that match, or the match is
   * already live here). Otherwise snapshot.restoring is set until REJOINED (snapshot.match is the
   * running match again; the relay resends every tick from 0) or a refusal (lastError REJOIN_FAILED,
   * the stored seat is forgotten).
   */
  restoreSeat(matchId: string): boolean {
    const stored = loadRejoin(matchId);
    if (!stored) return false;
    if (this.snapshot.match) return false;
    if (this.snapshot.restoring === matchId) return true;
    this.stopResume();
    this.tickBuffer = [];
    this.pendingReports = [];
    this.matchFinished = false;
    this.restoringFinished = stored.finished === true;
    this.freshPlayerId = null;
    this.finishedSeat = null;
    this.resetReplay();
    const ws = this.ws;
    const idleOpen = !!ws && ws.readyState === WebSocket.OPEN && this.snapshot.status === 'open' && !!this.snapshot.playerId;
    // The REJOIN goes out on an idle open connection with no new WELCOME: remember that connection's
    // own id and token now, so a 'battle ended' answer adopts them (polish loop 32: it adopted null or
    // a dead earlier socket's id, and Regroup then opened a second socket). Else WELCOME sets it.
    this.rejoinWelcome = idleOpen ? { id: this.snapshot.playerId!, token: this.reconnectToken } : null;
    this.reconnectToken = stored.token;
    this.again = stored.again ?? null;
    this.refusedRejoin = null;
    this.lastTickSeen = -1;
    this.lastSubmitTick = -1;
    this.resumeMode = 'rejoin';
    this.resumeSeat = { matchId: stored.matchId, seat: stored.seat };
    this.resumeLeft = RESUME_ATTEMPTS;
    // Playtest 9: a reload during a network blip gave up after 6 quick attempts (~11 s) and forgot the
    // seat while the relay still held it. Redial for the rest of the relay's hold, counted from when
    // the old page stored the seat (its drop), like a mid-match drop does.
    // Polish loop 46: at least the relay's reconnect grace, though. savedAt is refreshed only on
    // pagehide / hidden, so a discarded or crashed tab kept the match start: the budget came out <= 0,
    // one failed first dial forgot a seat the relay still held. A released seat answers REJOIN_FAILED
    // at once, so the floor costs nothing.
    const age = Math.max(0, Date.now() - stored.savedAt);
    this.startTimedResume(Math.max(this.resumeBudgetMs - age, Math.min(this.resumeBudgetMs, DISCONNECT_GRACE_MS)));
    if (idleOpen) {
      // An idle connection is already up (another component connected first): REJOIN on it.
      this.update({ restoring: matchId, lastError: null, lobby: null, chat: [], pings: [], endedAway: null, endedSeen: false });
      this.sendRejoin();
    } else {
      this.update({ restoring: matchId, lastError: null, status: 'connecting', endedAway: null, endedSeen: false });
      // Not connected yet: open the socket; one still connecting REJOINs on its WELCOME.
      if (!ws) this.openSocket();
    }
    return true;
  }

  /** Keep the seat for a reload (pagehide): refreshes the stored secret's timestamp. */
  persistSeat() {
    const m = this.snapshot.match;
    const seat = this.resumeSeat?.seat ?? this.snapshot.playerId;
    if (!m || !seat || !this.reconnectToken || this.matchFinished) return;
    this.rememberSeat(m.matchId, seat, this.reconnectToken);
  }

  /** The running match is lost for this client: `error` says why. */
  private loseMatch(error: ErrorMsg) {
    this.stopResume();
    this.refusedRejoin = null;
    this.pendingReports = [];
    this.reconnectToken = null;
    clearRejoin();
    this.update({ status: 'closed', lastError: error, restoring: null });
    this.ws?.close();
  }

  private rememberSeat(matchId: string, seat: PlayerId, token: string) {
    saveRejoin({ matchId, seat, token, savedAt: Date.now(), ...(this.again ? { again: this.again } : {}) });
  }

  private crisisReturn(config: MatchConfig, lobby: LobbyState | null, seat: PlayerId | null): CrisisReturn | null {
    const me = config.theatre === undefined ? undefined : lobby?.players.find((p) => p.id === seat);
    return me?.countryId ? { name: me.name, countryId: me.countryId } : null;
  }

  private sendRejoin() {
    if (!this.resumeSeat || !this.reconnectToken) return;
    this.rejoinPending = true;
    this.send({
      type: 'REJOIN',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: SIM_CONTENT_HASH,
      matchId: this.resumeSeat.matchId,
      seat: this.resumeSeat.seat,
      token: this.reconnectToken,
      lastTick: this.lastTickSeen,
      submittedThrough: this.lastSubmitTick,
    });
  }

  /** Moving off the finished match: a post-finish fresh connection's id becomes this client's id. */
  private adoptFreshId(): Partial<RelaySnapshot> {
    const id = this.freshPlayerId;
    this.freshPlayerId = null;
    this.finishedSeat = null;
    this.matchFinished = false;
    return id ? { playerId: id, endedAway: null, endedSeen: false } : { endedAway: null, endedSeen: false };
  }

  disconnect() {
    this.stopResume();
    this.stopLobbyRejoinRetry();
    this.lobbyRejoin = null;
    this.resetReplay();
    clearRejoin();
    this.pendingReports = [];
    this.reconnectToken = null;
    this.matchFinished = false;
    this.freshPlayerId = null;
    this.finishedSeat = null;
    const ws = this.ws;
    this.ws = null;
    this.stopPing();
    ws?.close();
    this.tickBuffer = [];
    this.update({ ...EMPTY, status: 'closed' });
  }

  /**
   * Send one lockstep submission. False when it is dropped here as already held or moot (see send):
   * the caller keeps its commands for the next submission instead of losing them (polish loop 64).
   */
  submitCommands(tick: number, commands: GameCommandInput[]): boolean {
    const moot = tick <= this.skipSubmitThrough || (this.lastTickSeen >= 0 && tick < this.lastTickSeen - RESUME_LATE_SLACK_TICKS);
    this.send({ type: 'SUBMIT_COMMANDS', tick, commands });
    return !moot;
  }

  send(msg: ClientMessage) {
    if (JOINS.has(msg.type)) this.gaveUpJoin = false;
    // Counted even when the socket is down: on REJOIN the relay treats lost submissions as empty.
    if (msg.type === 'SUBMIT_COMMANDS') this.lastSubmitTick = Math.max(this.lastSubmitTick, msg.tick);
    // Replaying after a reload: the relay already holds these submissions / compared these acks.
    if (msg.type === 'SUBMIT_COMMANDS' && msg.tick <= this.skipSubmitThrough) return;
    if (msg.type === 'TICK_ACK' && msg.tick < this.skipAckBefore) return;
    // Stepping a backlog the relay did not wait for (resuming after the others went on, a defeated
    // watcher whose tab was frozen): those ticks are long broadcast, so the relay would drop the
    // submissions and acks anyway, and at up to 600 a second they tripped its inbound frame budget.
    // A seat in lockstep never submits for a tick it already received, so live play is unchanged.
    if (msg.type === 'SUBMIT_COMMANDS' && this.lastTickSeen >= 0 && msg.tick < this.lastTickSeen - RESUME_LATE_SLACK_TICKS) return;
    if (msg.type === 'TICK_ACK' && this.lastTickSeen >= 0 && msg.tick < this.lastTickSeen - ACK_WINDOW_TICKS) return;
    // Resuming, before the REJOIN went out: the new connection is in no room, so anything else would
    // only earn NOT_IN_ROOM errors (lost submissions count as empty through REJOIN's submittedThrough).
    const open = this.ws?.readyState === WebSocket.OPEN;
    if (msg.type === 'REPORT_EVENT' && this.snapshot.match && (this.resumeLeft > 0 || this.resumeTimer !== null || !open)) {
      // Not deliverable now: keep it for the REJOINED flush (the reporter will not report it again).
      this.pendingReports.push(msg);
      if (this.pendingReports.length > MAX_PENDING_REPORTS) this.pendingReports.splice(0, this.pendingReports.length - MAX_PENDING_REPORTS);
      return;
    }
    if (this.resumeLeft > 0 && !this.rejoinPending && msg.type !== 'PING' && msg.type !== 'REJOIN') return;
    // Lockstep traffic of a match this socket already left (Regroup / Play again moved it to a waiting
    // briefing while the old play page still steps a few frames): the relay would answer WRONG_PHASE
    // in the new room ("Briefing closed" toast).
    if (!this.snapshot.match && IN_MATCH_ONLY.has(msg.type)) return;
    // The seat was released while away (the battle ended): this connection plays no part in it.
    if (this.finishedSeat?.ended && IN_MATCH_ONLY.has(msg.type)) return;
    if (this.leavingMatch && IN_MATCH_ONLY.has(msg.type)) {
      // Held until the move is confirmed (dropped) or refused (sent): see heldLockstep. Pings are
      // cosmetic and simply dropped.
      if (msg.type !== 'MAP_PING') this.heldLockstep.push(msg);
      return;
    }
    // A REGROUP watch moves nothing (it only registers for the squad's offer).
    if (this.snapshot.match && ROOM_MOVES.has(msg.type) && !(msg.type === 'REGROUP' && msg.watch)) this.leavingMatch = true;
    if (open) this.ws!.send(JSON.stringify(msg));
  }

  /** The room move did not happen (refused, answered with an offer, or unanswered): resume lockstep. */
  private releaseHeldLockstep() {
    if (!this.leavingMatch) return;
    this.leavingMatch = false;
    const held = this.heldLockstep;
    this.heldLockstep = [];
    for (const m of held) this.send(m);
  }

  /**
   * Connect if needed and wait at most `timeoutMs` for WELCOME. Resolves false on timeout or a closed
   * socket (quick play's offline fallback, docs/player-flows.md D9); never rejects.
   */
  ensureConnected(timeoutMs = 4000): Promise<boolean> {
    const s = this.snapshot;
    if (this.ws && s.status === 'open' && s.playerId) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
        resolve(ok);
      };
      const timer = setTimeout(() => finish(false), timeoutMs);
      const off = this.subscribe(() => {
        if (this.snapshot.status === 'closed') finish(false);
      });
      void this.connect().then(() => finish(true));
    });
  }

  /** Raw message stream (e.g. for ERROR toasts). Returns unsubscribe. */
  onMessage(handler: (msg: ServerMessage) => void): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  // --- lobby helpers ---

  /** Open a room; `settings` (optional) are the room's initial settings (the relay sanitizes them). */
  /** `reopen`: a room lost to a relay restart, asked back under its old code (the relay may refuse it). */
  createRoom(name: string, settings?: Partial<RoomSettings>, reopen?: string) {
    this.send({
      type: 'CREATE_ROOM',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: SIM_CONTENT_HASH,
      name,
      ...(settings && Object.keys(settings).length ? { settings } : {}),
      ...(reopen ? { reopen } : {}),
    });
  }

  /** This connection's seat token (WELCOME / REJOINED): a lobby relink presents it with rejoinLobby. */
  seatToken(): string | null {
    return this.reconnectToken;
  }

  /**
   * Take a waiting-briefing seat back after a link blip (polish loop 28): the relay holds it for its
   * grace and answers WELCOME with the seat id plus the lobby, or REJOIN_FAILED (then join as new).
   */
  rejoinLobby(matchId: string, seat: PlayerId, token: string) {
    this.stopLobbyRejoinRetry();
    this.lobbyRejoin = { matchId: matchId.trim().toUpperCase(), seat, token };
    this.lobbyRejoinLeft = LOBBY_REJOIN_RETRIES;
    this.sendLobbyRejoin();
  }

  private sendLobbyRejoin() {
    const r = this.lobbyRejoin;
    if (!r) return;
    this.lobbyRejoinPending = true;
    this.send({ type: 'REJOIN', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: r.matchId, seat: r.seat, token: r.token, lastTick: -1, submittedThrough: -1 });
  }

  private stopLobbyRejoinRetry() {
    if (this.lobbyRejoinTimer) clearTimeout(this.lobbyRejoinTimer);
    this.lobbyRejoinTimer = null;
  }

  /**
   * Join a room by code. If this tab held a seat in that very room before a page reload (pagehide kept
   * it, playtest 6), take that seat back first (same id, nation and host rights); a refusal falls back
   * to joining as a new seat.
   */
  joinRoom(matchId: string, name: string, wish: SeatWish = {}) {
    const code = matchId.trim().toUpperCase();
    const held = peekLobbySeat();
    if (held && held.matchId === code && !this.snapshot.lobby) {
      takeLobbySeat();
      this.lobbyJoinFallback = { matchId: code, name, ...wish };
      this.rejoinLobby(code, held.seat, held.token);
      return;
    }
    this.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId: code, name, ...wish });
  }

  /**
   * Join the best open quick-play room, or open a listed one (atomic on the relay, D13). A briefing seat
   * this tab held before a reload goes along: the relay hands it back instead of seating a second copy.
   */
  quickPlay(name: string, wish: SeatWish & { theatre?: TheatreId } = {}) {
    const held = takeLobbySeat();
    this.send({
      type: 'QUICK_PLAY',
      protocolVersion: PROTOCOL_VERSION,
      contentHash: SIM_CONTENT_HASH,
      name,
      ...wish,
      ...(held ? { held: { matchId: held.matchId, seat: held.seat, token: held.token } } : {}),
    });
  }

  /** Keep a waiting-briefing seat for a reload (pagehide on the lobby): see LOBBY_SEAT_KEY. */
  persistLobbySeat() {
    const l = this.snapshot.lobby;
    const seat = this.snapshot.playerId;
    if (!l || l.phase !== 'waiting' || this.snapshot.match || !seat || !this.reconnectToken) return;
    if (!l.players.some((p) => p.id === seat)) return;
    try {
      const s: StoredRejoin = { matchId: l.matchId, seat, token: this.reconnectToken, savedAt: Date.now() };
      sessionStorage.setItem(LOBBY_SEAT_KEY, JSON.stringify(s));
    } catch {
      /* storage unavailable */
    }
  }

  /** Ask for the public open-match list (MATCH_LIST lands in snapshot.matchList). Rate limited by the relay. */
  listMatches() {
    this.send({ type: 'LIST_MATCHES', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH });
  }

  /**
   * Invite landing (playtest 6): would a JOIN_ROOM with `code` seat this connection? Resolves with the
   * relay's CODE_STATUS, or null when there is no connection, RATE_LIMITED or no answer in time; the caller
   * then simply offers the join. PROTOCOL_MISMATCH / VERSION_MISMATCH: this page is older than the relay, and
   * every join would fail until it is reloaded. Takes no seat.
   */
  async checkCode(code: string, timeoutMs = 3000): Promise<CodeAnswer | null> {
    if (!(await this.ensureConnected(4000))) return null;
    const want = code.trim().toUpperCase();
    return new Promise<CodeAnswer | null>((resolve) => {
      const done = (v: CodeAnswer | null) => {
        clearTimeout(timer);
        off();
        resolve(v);
      };
      const ask = () => this.send({ type: 'CHECK_CODE', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, code: want });
      const off = this.onMessage((m) => {
        // The socket was replaced meanwhile (the lobby relinks on load): ask again on the new one.
        if (m.type === 'WELCOME') ask();
        else if (m.type === 'CODE_STATUS' && m.code === want) done({ status: m.status, briefing: m.briefing ?? null });
        else if (m.type === 'ERROR' && (m.code === 'PROTOCOL_MISMATCH' || m.code === 'VERSION_MISMATCH')) done({ status: m.code, briefing: null });
        else if (m.type === 'ERROR' && m.code === 'RATE_LIMITED') done(null);
      });
      const timer = setTimeout(() => done(null), timeoutMs);
      ask();
    });
  }

  /** Join a listed room by its opaque listing id. */
  joinListed(listingId: string, name: string, wish: SeatWish = {}) {
    this.send({ type: 'JOIN_LISTED', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, listingId, name, ...wish });
  }

  /** Host: list or unlist the room in Matches (sugar for UPDATE_SETTINGS). */
  setListed(listed: boolean) {
    this.send({ type: 'UPDATE_SETTINGS', settings: { listed } });
  }

  /**
   * After the match finished: open (or reuse) the next room for the squad (phase 2). Resolves with
   * how the relay answered ('moved': LOBBY_STATE of the new briefing; 'offer': a squadmate already
   * regrouped, join that code). Rejects with a RegroupFailure on an ERROR (e.g. WRONG_PHASE while the
   * result is not yet confirmed), no connection, or no answer in time.
   */
  async regroup(timeoutMs = REGROUP_TIMEOUT_MS): Promise<RegroupResult> {
    if (!(await this.ensureConnected())) throw { code: 'OFFLINE', message: 'No connection to the relay' } satisfies RegroupFailure;
    const kept = this.finishedSeat?.ended ? this.finishedSeat.offer : undefined;
    if (kept) return { kind: 'offer', code: kept.code, name: kept.name };
    const names = othersHere(this.snapshot.lobby, this.snapshot.playerId);
    return new Promise<RegroupResult>((resolve, reject) => {
      this.regroupPending = true;
      const done = () => {
        clearTimeout(timer);
        off();
        this.regroupPending = false;
      };
      const off = this.onMessage((m) => {
        if (m.type === 'LOBBY_STATE' && m.lobby.phase === 'waiting') {
          done();
          this.squadBriefings.set(m.lobby.matchId, { names, untilMs: Date.now() + REGROUP_ASKED_MS });
          resolve({ kind: 'moved' });
        } else if (m.type === 'REGROUP_OFFER') {
          done();
          // Offered a squadmate's briefing instead: this socket is still in the match.
          this.releaseHeldLockstep();
          resolve({ kind: 'offer', code: m.code, name: m.name });
        } else if (m.type === 'ERROR' && m.re === 'REGROUP') {
          // Only REGROUP's own refusal (polish loop 46): an earlier request's answer (a 6th 'gg' chat
          // line's RATE_LIMITED) failed Regroup though the socket then moved to the new briefing.
          done();
          reject({ code: m.code, message: m.message } satisfies RegroupFailure);
        }
      });
      const timer = setTimeout(() => {
        done();
        this.releaseHeldLockstep();
        reject({ code: 'TIMEOUT', message: 'The relay did not answer' } satisfies RegroupFailure);
      }, timeoutMs);
      // A roomless post-finish connection proves its old seat so the relay can regroup from there.
      // A seat released while away (finishedSeat.ended) proves itself the same way from its fresh connection.
      const fs =
        this.finishedSeat?.ended || (this.freshPlayerId !== null && this.snapshot.match?.matchId === this.finishedSeat?.matchId) ? this.finishedSeat : null;
      this.send(fs ? { type: 'REGROUP', matchId: fs.matchId, seat: fs.seat, token: fs.token } : { type: 'REGROUP' });
    });
  }

  /**
   * Briefings this client opened with Regroup: the squad is expected to follow, so quick play's
   * "alone for 45 s, deploy vs AI" countdown does not run there (playtest 3).
   */
  isSquadBriefing(matchId: string): boolean {
    return this.squadBriefings.has(matchId);
  }

  /** Who was asked to come along when this client opened the room with Regroup, and until when they can be expected. */
  squadAsked(matchId: string): { names: readonly string[]; untilMs: number } | null {
    return this.squadBriefings.get(matchId) ?? null;
  }

  /**
   * Leave the current room. The server sends nothing back to the leaver, so the local
   * lobby snapshot is cleared here.
   */
  /** The player was told that the game server did not answer. If it seats him after all, somebody would wait there for nobody. */
  giveUpJoin() {
    this.gaveUpJoin = true;
  }

  leaveRoom() {
    this.send({ type: 'LEAVE_ROOM' });
    clearLastRoom();
    this.update({ lobby: null, chat: [], pings: [] });
  }

  /** Chat on a channel (M2.8): 'all' (default), 'nation', or `{to: countryId}` (a direct message). */
  sendChat(text: string, channel?: ChatChannel) {
    const t = text.trim();
    if (!t) return;
    this.chatRoom();
    this.chatSentAt.push(Date.now());
    this.send(channel === undefined ? { type: 'CHAT', text: t } : { type: 'CHAT', text: t, channel });
  }

  /** A ready phrase (src/shared/talk.ts); it counts as a chat line. */
  sendQuick(quick: QuickId, channel?: ChatChannel) {
    this.chatRoom();
    this.chatSentAt.push(Date.now());
    this.send({ type: 'CHAT', text: '', quick, ...(channel === undefined ? {} : { channel }) });
  }

  /**
   * How many more chat lines the relay should accept right now (its per-connection limit, mirrored
   * with a jitter margin). Callers that can keep a draft (the match chat input) check this first.
   */
  chatRoom(at = Date.now()): number {
    const times = this.chatSentAt;
    while (times.length > 0 && at - times[0] >= CHAT_WINDOW_MS + CHAT_JITTER_MS) times.shift();
    return Math.max(0, CHAT_MAX_PER_WINDOW - times.length);
  }

  /** In game: a render-only map ping at tile (x, y) (M2.8); default channel 'nation'. */
  sendMapPing(x: number, y: number, channel?: ChatChannel, mark?: MapMark) {
    this.send({ type: 'MAP_PING', x: Math.round(x), y: Math.round(y), ...(channel === undefined ? {} : { channel }), ...(mark === undefined ? {} : { mark }) });
  }

  private startPing(ws: WebSocket) {
    this.stopPing();
    const ping = () => {
      // In a match or a lobby, silence past deadLinkMs with 3 PINGs unanswered is a dead link (the
      // relay PONGs every PING): resume (match) or report 'closed' (lobby: its auto-rejoin takes
      // over) now instead of waiting for a late onclose while the relay already dropped the seat.
      // Polish loop 56: also while a reload restore or a lobby relink waits for its answer (neither a
      // match nor a lobby is set yet), else a half-open socket hung on 'Restoring' for good.
      const live = this.snapshot.match || this.snapshot.lobby || this.snapshot.restoring || this.rejoinPending || this.lobbyRejoinPending;
      if (this.ws === ws && live && this.pingsUnanswered >= 3 && performance.now() - this.lastInboundAt > this.deadLinkMs) {
        this.dropDeadSocket(ws);
        return;
      }
      if (this.ws === ws && ws.readyState === WebSocket.OPEN) this.pingsUnanswered++;
      const replaying = this.replayThroughTick >= 0 && this.replayedTick >= 0 && this.replayedTick < this.replayThroughTick;
      this.send({ type: 'PING', clientTime: performance.now(), rttMs: this.snapshot.pingMs ?? undefined, ...(replaying ? { replayedTick: this.replayedTick } : {}) });
    };
    ping();
    this.pingTimer = setInterval(ping, this.pingIntervalMs);
  }

  /** A relay timestamp in this browser's clock (minus the measured offset; never in the future). */
  private localTimeOf(serverTime: number): number {
    const local = Date.now();
    return this.clockOffsetMs === null || !Number.isFinite(serverTime) ? local : Math.min(local, serverTime - this.clockOffsetMs);
  }

  private stopPing() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
  }

  /**
   * Leave a running match (the socket stays open). The server marks the player as
   * disconnected and stops waiting on their submissions; locally the match, lobby and
   * buffered ticks are cleared so the lobby does not offer "Return to battle".
   */
  leaveMatch() {
    const resuming = this.resumeLeft > 0 || this.resumeTimer !== null;
    if (resuming && this.resumeMode === 'rejoin') {
      // The relay still holds the seat (and the room waits on it). A LEAVE_ROOM now would be dropped or
      // reach a roomless connection, so finish the REJOIN and leave from REJOINED (the relay then
      // frees the seat at once instead of after the grace).
      this.leaveAfterRejoin = true;
    } else {
      this.send({ type: 'LEAVE_ROOM' });
    }
    clearRejoin(); // a deliberate leave: a later reload must not reclaim the seat
    const leftMatchId = this.snapshot.match?.matchId ?? this.resumeSeat?.matchId ?? this.snapshot.restoring ?? this.snapshot.leftMatchId;
    this.resetReplay();
    this.pendingReports = [];
    this.tickBuffer = [];
    this.update({ lobby: null, match: null, waiting: null, desyncTick: null, chat: [], pings: [], restoring: null, leftMatchId, ...this.adoptFreshId() });
  }

  clearError() {
    this.update({ lastError: null });
  }

  // --- lockstep helpers ---

  /** Remove and return all buffered TICK messages in arrival (== tick) order. */
  drainTicks(): TickMsg[] {
    const out = this.tickBuffer;
    this.tickBuffer = [];
    return out;
  }

  // --- internals ---

  private handle(msg: ServerMessage) {
    switch (msg.type) {
      case 'WELCOME':
        if (this.resumeLeft > 0 && this.resumeMode === 'rejoin' && this.resumeSeat && this.reconnectToken) {
          // A fresh connection after a mid-match drop (or a page reload): reclaim the seat instead of
          // taking the new id.
          this.rejoinWelcome = { id: msg.playerId, token: msg.reconnectToken ?? null };
          this.sendRejoin();
          return;
        }
        if (this.resumeLeft > 0 && this.resumeMode === 'plain') {
          // Reconnected after the match finished: the results stay on screen (snapshot.match and the
          // seat id are kept); the new id is adopted once the client moves on (adoptFreshId).
          this.stopResume();
          this.pendingReports = []; // the new connection holds no seat in the match
          this.reconnectToken = msg.reconnectToken ?? null;
          if (this.snapshot.match) {
            this.freshPlayerId = msg.playerId;
            this.update({ status: 'open' });
            // Prove the finished seat so a squadmate's regroup still reaches this roomless connection
            // (the relay answers only with REGROUP_OFFER, now or when someone regroups; polish loop 26).
            const fs = this.finishedSeat;
            if (fs && !fs.ended && fs.matchId === this.snapshot.match.matchId) {
              this.send({ type: 'REGROUP', matchId: fs.matchId, seat: fs.seat, token: fs.token, watch: true });
            }
          } else {
            this.update({ status: 'open', playerId: msg.playerId });
          }
          for (const w of this.openWaiters.splice(0)) w();
          break;
        }
        this.lobbyRejoinPending = false;
        this.lobbyJoinFallback = null;
        this.lobbyRejoin = null;
        this.stopLobbyRejoinRetry();
        this.reconnectToken = msg.reconnectToken ?? null;
        // 'open' here too: onopen skips it while resuming, and a leaveMatch() before WELCOME ends the resume.
        this.update({ status: 'open', playerId: msg.playerId });
        for (const w of this.openWaiters.splice(0)) w();
        break;
      case 'REJOINED': {
        // A join that led into a running crisis: a new seat whose whole match is replayed, like after a reload.
        const unwanted = this.leaveAfterRejoin || this.gaveUpJoin;
        const joined = msg.joined === true && !unwanted;
        const restoring = joined || (!unwanted && !this.snapshot.match && this.snapshot.restoring === msg.config.matchId);
        const leaving = unwanted || (!this.snapshot.match && !restoring);
        this.stopResume();
        this.rejoinWelcome = null; // the seat is back: no stale connection identity to adopt later
        this.reconnectToken = msg.reconnectToken;
        if (leaving) {
          // The player left (leaveMatch) while the REJOIN was in flight: give the seat up again and
          // do not show the running match's lobby.
          clearRejoin();
          this.pendingReports = [];
          this.send({ type: 'LEAVE_ROOM' });
          this.tickBuffer = [];
          this.update({ status: 'open', playerId: msg.playerId, waiting: null, restoring: null });
          for (const w of this.openWaiters.splice(0)) w();
          break;
        }
        mutesInRoom(msg.lobby.matchId, msg.lobby.players);
        this.again = this.crisisReturn(msg.config, msg.lobby, msg.playerId);
        this.refusedRejoin = null;
        this.rememberSeat(msg.config.matchId, msg.playerId, msg.reconnectToken);
        if (joined) {
          clearLastRoom();
          this.pendingReports = [];
          this.freshPlayerId = null;
          this.finishedSeat = null;
          this.resetReplay();
          this.update({ chat: [], lastError: null, endedAway: null, endedSeen: false, regroupWaiting: null });
        }
        // Ticks below nextTick are broadcast already and the relay holds this seat's submissions
        // through heldThrough: the replayed past is not submitted or acked again (polish loop 30: a
        // parked seat's resume re-submitted every replayed tick, hundreds of 'already broadcast'
        // errors, and opened ack entries that never complete). A reload resets these below.
        this.skipSubmitThrough = Math.max(this.skipSubmitThrough, msg.heldThrough ?? msg.nextTick - 1);
        this.skipAckBefore = Math.max(this.skipAckBefore, msg.nextTick);
        if (restoring) {
          // Page reload: the relay resends every tick from 0 (lastTick -1). The play page rebuilds the
          // sim from this config and replays them; the past's submissions and acks are not resent.
          const held = msg.heldThrough ?? msg.nextTick - 1;
          this.tickBuffer = [];
          this.lastTickSeen = -1;
          this.lastSubmitTick = held;
          this.skipSubmitThrough = held;
          this.skipAckBefore = msg.nextTick;
          this.replayThroughTick = msg.nextTick - 1;
          this.replayedTick = -1;
          this.matchFinished = false;
          this.update({ match: msg.config, desyncTick: null, pings: [], restoring: null });
          saveMatchSession({ matchId: msg.config.matchId, playerId: msg.playerId, matchSeed: msg.config.matchSeed, config: msg.config });
        }
        this.update({ status: 'open', playerId: msg.playerId, lobby: msg.lobby, waiting: null });
        // The seat is back: resend the moments reported while the link was down.
        for (const report of this.pendingReports.splice(0)) this.send(report);
        for (const w of this.openWaiters.splice(0)) w();
        break;
      }
      case 'LOBBY_STATE':
        if (this.gaveUpJoin && msg.lobby.matchId !== this.snapshot.lobby?.matchId) {
          this.leaveRoom();
          return;
        }
        if (msg.lobby.phase === 'waiting') saveLastRoom(msg.lobby.matchId);
        mutesInRoom(msg.lobby.matchId, msg.lobby.players);
        // Moved on from a finished match (Regroup / Play again / a regroup offer): the relay already
        // took this socket out of the old room, so the play page must not LEAVE_ROOM the new one.
        if (msg.lobby.phase === 'waiting' && this.snapshot.match && this.snapshot.match.matchId !== msg.lobby.matchId) {
          this.stopResume();
          this.tickBuffer = [];
          this.update({ match: null, waiting: null, desyncTick: null, regroupWaiting: null, ...this.adoptFreshId() });
        }
        // A different room: its chat starts fresh (the server replays recent history after this).
        {
          const at = Date.now();
          const parked = (msg.parked ?? []).map((x) => ({ id: x.id, untilMs: at + x.rejoinMsLeft }));
          const heldUp = (msg.heldUp ?? []).map((x) => ({ id: x.id, untilMs: at + x.msLeft }));
          this.update(
            this.snapshot.lobby?.matchId === msg.lobby.matchId ? { lobby: msg.lobby, parked, heldUp } : { lobby: msg.lobby, parked, heldUp, chat: [], pings: [] },
          );
        }
        break;
      case 'CHAT_MESSAGE': {
        if (this.silenced(msg.fromId, msg.name, msg.person)) break;
        // A system line about this seat ('X reconnected', 'X is back and catching up'): the player has
        // its own banners for that (playtest 10: it read its own events in the third person).
        // A line with words of its own for this seat is shown.
        const me = this.snapshot.playerId;
        if (msg.fromId === null && msg.aboutId !== undefined && msg.aboutId === me && !(me !== null && msg.youIds?.includes(me))) break;
        // A line naming this seat reads in the second person here (playtest 12: 'X chose to continue without <me>').
        const line = msg.fromId === null && typeof msg.youText === 'string' && me !== null && msg.youIds?.includes(me) ? { ...msg, text: msg.youText } : msg;
        if (this.snapshot.lobby?.matchId) {
          const receivedAt = this.localTimeOf(msg.serverTime);
          // An alliance line goes out once per ally channel, so the sender's own seats get a copy per
          // ally: keep the first.
          if (
            this.snapshot.match &&
            typeof msg.channel === 'object' &&
            msg.fromId !== null &&
            this.snapshot.chat.some(
              (l) => typeof l.channel === 'object' && l.fromId === msg.fromId && l.text === msg.text && Math.abs(receivedAt - l.receivedAt) < PING_DEDUPE_MS,
            )
          )
            break;
          this.update({ chat: [...this.snapshot.chat, { ...line, receivedAt }].slice(-MAX_CHAT_LINES) });
        }
        break;
      }
      case 'MAP_PING': {
        // Render-only (M2.8): a marker for a few seconds, plus a system line in the chat.
        if (!this.snapshot.match || this.silenced(msg.fromId, msg.name, msg.person)) break;
        const at = performance.now();
        // An allied ping arrives once per ally channel: keep the first copy only.
        if (this.snapshot.pings.some((p) => p.name === msg.name && p.x === msg.x && p.y === msg.y && at - p.receivedAt < PING_DEDUPE_MS)) break;
        const live = this.snapshot.pings.filter((p) => at - p.receivedAt < PING_TTL_MS);
        const his = live.filter((p) => p.fromId === msg.fromId).slice(1 - PINGS_A_PERSON);
        const pings = [...live.filter((p) => p.fromId !== msg.fromId || his.includes(p)), { ...msg, receivedAt: at }].slice(-MAX_PINGS);
        const receivedAt = this.localTimeOf(msg.serverTime);
        const says = msg.mark && msg.mark !== 'look' ? `${msg.name}: ${MARK_TEXT[msg.mark].toLowerCase()}` : `${msg.name} marked the map${typeof msg.channel === 'object' ? ' for the alliance' : ''}`;
        const same = this.snapshot.chat.findLast((l) => l.pingBy === msg.fromId && l.pingSays === says && receivedAt - (l.pingLast ?? l.receivedAt) < PING_LINE_MS);
        if (same) {
          const times = (same.pingTimes ?? 1) + 1;
          const again: ChatLine = { ...same, text: `${says} (${times} times)`, pingTimes: times, pingLast: receivedAt, pingAt: { x: msg.x, y: msg.y } };
          this.update({ pings, chat: this.snapshot.chat.map((l) => (l === same ? again : l)) });
          break;
        }
        const line: ChatLine = {
          receivedAt,
          type: 'CHAT_MESSAGE',
          id: -++this.localLineId,
          fromId: null,
          name: msg.name,
          text: says,
          pingBy: msg.fromId,
          person: msg.person,
          pingSays: says,
          serverTime: msg.serverTime,
          channel: msg.channel,
          pingAt: { x: msg.x, y: msg.y },
        };
        this.update({ pings, chat: [...this.snapshot.chat, line].slice(-MAX_CHAT_LINES) });
        break;
      }
      case 'START_MATCH': {
        // Refuse a match simulated with different rules/data (it would desync): leave the room so
        // the others are not kept waiting on this client, and surface the reason.
        if (!matchesContentHash(msg.config.contentHash)) {
          this.send({ type: 'LEAVE_ROOM' });
          this.tickBuffer = [];
          this.update({
            lobby: null,
            match: null,
            chat: [],
            lastError: {
              type: 'ERROR',
              code: 'VERSION_MISMATCH',
              message: 'This battle uses different game data than your client; reload to update',
            },
          });
          return;
        }
        clearLastRoom();
        this.tickBuffer = [];
        this.pendingReports = [];
        this.matchFinished = false;
        this.freshPlayerId = null;
        this.finishedSeat = null;
        this.lastTickSeen = -1;
        this.lastSubmitTick = -1;
        this.resetReplay();
        if (msg.reconnectToken) this.reconnectToken = msg.reconnectToken;
        this.update({ match: msg.config, waiting: null, desyncTick: null, pings: [], restoring: null, endedAway: null, endedSeen: false, regroupWaiting: null });
        if (this.reconnectToken && this.snapshot.playerId) {
          this.again = this.crisisReturn(msg.config, this.snapshot.lobby, this.snapshot.playerId);
          this.rememberSeat(msg.config.matchId, this.snapshot.playerId, this.reconnectToken);
        }
        saveMatchSession({
          matchId: msg.config.matchId,
          playerId: this.snapshot.playerId!,
          matchSeed: msg.config.matchSeed,
          config: msg.config,
        });
        break;
      }
      case 'TICK':
        if (!this.snapshot.match) break; // not in a match (left, or refused it): nothing to step
        if (msg.tick <= this.lastTickSeen) break; // never twice (a REJOIN resends from lastTickSeen + 1)
        this.lastTickSeen = msg.tick;
        this.tickBuffer.push(msg);
        if (this.snapshot.waiting) this.update({ waiting: null });
        break;
      case 'WAITING':
        this.update({ waiting: msg });
        break;
      case 'DESYNC':
        // Keep the first divergence: later ones are consequences of it.
        if (this.snapshot.desyncTick === null) this.update({ desyncTick: msg.tick });
        break;
      case 'ERROR':
        // A refused room move (e.g. REGROUP before the result is confirmed) leaves the socket in the match:
        // the lockstep traffic held meanwhile goes out now, or the relay would wait on it for good.
        // Only the move's own refusal (tagged `re`, protocol 30): an unrelated error (a chat RATE_LIMITED,
        // a dropped-command notice) is no answer to it, and releasing then sent the old match's traffic
        // into the new briefing (polish loops 46, 49).
        if (msg.re !== undefined && ROOM_MOVES.has(msg.re)) this.releaseHeldLockstep();
        if (this.refusedRejoin && msg.re === 'JOIN_ROOM') {
          this.loseMatch(this.refusedRejoin);
          break;
        }
        // A refused briefing REJOIN: this connection stays up and the lobby relink joins as a new seat.
        if (this.lobbyRejoinPending) {
          this.lobbyRejoinPending = false;
          // The seat's old socket still counts as alive on the relay (a phone switching networks), or
          // the relay asks to slow down: not a lost seat. Re-send on this socket until the relay's
          // heartbeat drops the old one; only REJOIN_FAILED (or the retries running out) joins as new.
          const ws = this.ws;
          if ((msg.code === 'SEAT_IN_USE' || msg.code === 'RATE_LIMITED') && this.lobbyRejoin && ws && this.lobbyRejoinLeft-- > 0) {
            this.stopLobbyRejoinRetry();
            this.lobbyRejoinTimer = setTimeout(() => {
              this.lobbyRejoinTimer = null;
              if (this.ws === ws && ws.readyState === WebSocket.OPEN && !this.snapshot.lobby) this.sendLobbyRejoin();
            }, this.resumeDelayMs);
            return;
          }
          this.lobbyRejoin = null;
          const fallback = this.lobbyJoinFallback;
          this.lobbyJoinFallback = null;
          if (fallback && msg.code !== 'PROTOCOL_MISMATCH' && msg.code !== 'VERSION_MISMATCH') {
            // The held seat is gone (grace over): join as a new seat; the refusal is not news.
            this.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, ...fallback });
            return;
          }
          this.update({ lastError: msg });
          break;
        }
        // The seat's old connection still answers the relay (a duplicated tab, or a half-open socket
        // the relay has not caught yet): not fatal. Retry on this socket; a real half-open one fails
        // the relay's heartbeat within seconds.
        if (msg.code === 'SEAT_IN_USE' && this.rejoinPending) {
          this.rejoinPending = false;
          const ws = this.ws;
          if (ws && --this.resumeLeft > 0) {
            if (this.resumeTimer) clearTimeout(this.resumeTimer);
            this.resumeTimer = setTimeout(() => {
              this.resumeTimer = null;
              if (this.ws === ws && this.resumeLeft > 0) this.sendRejoin();
            }, this.resumeDelayMs);
            // A duplicated tab: ask this browser's other tabs once. If one is playing the seat right
            // now, stop retrying at once instead of after every attempt (playtest 3).
            const seat = this.resumeSeat;
            if (seat && !this.askedOtherTabs) {
              this.askedOtherTabs = true;
              void askSeatLiveElsewhere(seat.matchId).then((elsewhere) => {
                if (elsewhere && this.resumeSeat === seat && this.resumeLeft > 0) this.giveUpSeatInUse(msg);
              });
            }
            break;
          }
          this.giveUpSeatInUse(msg);
          break;
        }
        // The relay spaces full-history replays (a reload REJOINed moments ago): not fatal, retry on
        // this socket a little later; the grace expiring answers REJOIN_FAILED, which ends it.
        if (msg.code === 'RATE_LIMITED' && this.rejoinPending) {
          this.rejoinPending = false;
          const ws = this.ws;
          if (ws) {
            if (this.resumeTimer) clearTimeout(this.resumeTimer);
            this.resumeTimer = setTimeout(() => {
              this.resumeTimer = null;
              if (this.ws === ws && this.resumeLeft > 0) this.sendRejoin();
            }, this.resumeDelayMs * 2);
          }
          break;
        }
        // The seat is no longer held (grace over), or the REJOIN was refused for another reason
        // (e.g. the relay was redeployed with a new protocol): the match is lost for this client. Other
        // errors during a resume (e.g. NOT_IN_ROOM for a stray message) are ordinary errors.
        if (msg.code === 'REJOIN_FAILED' || (this.rejoinPending && REJOIN_FATAL.has(msg.code))) {
          // Released while away and the battle has since ended: keep the seat's proof, so Regroup on the
          // connection-lost card can still bring this player back to the squad (playtest 5).
          if (msg.code === 'REJOIN_FAILED' && msg.matchEnded && this.resumeSeat && this.reconnectToken && this.ws) {
            // This connection stays up (roomless, like a post-finish plain reconnect): the relay sends it
            // a squadmate's REGROUP_OFFER, and Regroup proves the seat from it.
            const matchId = this.resumeSeat.matchId;
            this.finishedSeat = { ...this.resumeSeat, token: this.reconnectToken, ended: true };
            const endedSeen = this.restoringFinished;
            // Kept as finished: another reload asks again and shows the same result (not 'Could not reconnect').
            saveRejoin({ matchId, seat: this.resumeSeat.seat, token: this.reconnectToken, savedAt: Date.now(), finished: true });
            this.stopResume();
            this.pendingReports = [];
            this.matchFinished = true;
            this.freshPlayerId = this.rejoinWelcome?.id ?? null;
            this.reconnectToken = this.rejoinWelcome?.token ?? null;
            this.rejoinWelcome = null;
            this.update({ status: 'open', lastError: msg, restoring: null, endedAway: matchId, endedSeen, ...(this.snapshot.match ? {} : { playerId: this.freshPlayerId }) });
            if (!this.snapshot.match) this.freshPlayerId = null;
            break;
          }
          const again = msg.code === 'REJOIN_FAILED' && !msg.gone && !this.leaveAfterRejoin ? this.again : null;
          const matchId = this.resumeSeat?.matchId;
          if (again && matchId) {
            // The bots have his chairs by now, but a crisis takes people in while it runs.
            this.stopResume();
            this.again = null;
            this.refusedRejoin = msg;
            this.pendingReports = [];
            this.reconnectToken = this.rejoinWelcome?.token ?? null;
            this.rejoinWelcome = null;
            this.send({ type: 'JOIN_ROOM', protocolVersion: PROTOCOL_VERSION, contentHash: SIM_CONTENT_HASH, matchId, ...again });
            break;
          }
          this.loseMatch(msg);
          break;
        }
        // Kicked by the host (M2.6): the relay already removed this seat from the room.
        if (msg.code === 'KICKED') clearLastRoom();
        // Voted out of a running World Crisis: the seat is gone, and nothing said to the relay later may hide why.
        if (msg.code === 'KICKED' && this.snapshot.match && !this.matchFinished) {
          this.loseMatch(msg);
          break;
        }
        if (msg.code === 'KICKED' && this.snapshot.lobby?.phase === 'waiting') {
          this.update({ lobby: null, chat: [], pings: [], lastError: msg });
        } else if (this.snapshot.match && !this.matchFinished && !MATCH_STICKY_ERRORS.has(msg.code)) {
          // Polish loop 38: a refused chat line or ping mid-match (RATE_LIMITED, 'Diplomacy is off', a
          // role refusal) is one-shot news for the play page (it listens via onMessage). Kept as lastError
          // it was never shown, and a later dropped link read it as fatal: no Reconnect, wrong copy.
          break;
        } else {
          this.update({ lastError: msg });
        }
        break;
      case 'MATCH_LIST':
        this.update({ matchList: msg.matches, matchListAt: Date.now() });
        break;
      case 'REGROUP_OFFER':
        // The answer to this client's own REGROUP is handled by regroup()'s caller.
        if (!this.regroupPending)
          this.update({
            regroupWaiting: { code: msg.code, name: msg.name, matchId: this.snapshot.match?.matchId ?? this.snapshot.endedAway },
          });
        // A seat released while away keeps its squad's offer: the finished room may be gone (the last
        // squadmate moved on) by the time the player presses Regroup.
        if (this.finishedSeat?.ended) this.finishedSeat.offer = { code: msg.code, name: msg.name };
        break;
      case 'PONG': {
        const rtt = performance.now() - Number(msg.clientTime);
        if (Number.isFinite(rtt) && rtt >= 0 && Number.isFinite(msg.serverTime)) {
          // The relay stamped serverTime about half a round trip ago.
          const offset = msg.serverTime - (Date.now() - rtt / 2);
          this.clockOffsetMs = this.clockOffsetMs === null ? offset : this.clockOffsetMs * 0.8 + offset * 0.2;
        }
        if (Number.isFinite(rtt) && rtt >= 0) {
          const prev = this.snapshot.pingMs;
          // Light smoothing so the indicator does not flicker; a line getting worse shows sooner, for the relay plans by it.
          const weight = prev !== null && rtt > prev ? 0.7 : 0.4;
          this.update({ pingMs: Math.round(prev === null ? rtt : prev + (rtt - prev) * weight) });
        }
        break;
      }
    }
    for (const h of this.messageHandlers) h(msg);
  }
}

export function saveMatchSession(s: StoredMatchSession) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

/** Remember the lobby's room code for this tab (auto-rejoin after the link drops). */
export function saveLastRoom(code: string) {
  try {
    sessionStorage.setItem(LAST_ROOM_KEY, code);
  } catch {
    /* storage unavailable */
  }
}

export function loadLastRoom(): string | null {
  try {
    return sessionStorage.getItem(LAST_ROOM_KEY);
  } catch {
    return null;
  }
}

/** The briefing seat kept at pagehide if it is still fresh (removed either way: it is offered once). */
export function takeLobbySeat(): StoredRejoin | null {
  try {
    const raw = sessionStorage.getItem(LOBBY_SEAT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(LOBBY_SEAT_KEY);
    const s = JSON.parse(raw) as StoredRejoin;
    if (!s || typeof s.matchId !== 'string' || typeof s.seat !== 'string' || typeof s.token !== 'string') return null;
    const age = Date.now() - (typeof s.savedAt === 'number' ? s.savedAt : 0);
    return age >= 0 && age < REJOIN_OFFER_MS ? s : null;
  } catch {
    return null;
  }
}

/** Is a fresh briefing seat waiting to be taken back (without consuming it)? */
export function peekLobbySeat(): StoredRejoin | null {
  try {
    const raw = sessionStorage.getItem(LOBBY_SEAT_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredRejoin;
    const age = Date.now() - (typeof s?.savedAt === 'number' ? s.savedAt : 0);
    return s && typeof s.matchId === 'string' && age >= 0 && age < REJOIN_OFFER_MS ? s : null;
  } catch {
    return null;
  }
}

export function clearLastRoom() {
  try {
    sessionStorage.removeItem(LAST_ROOM_KEY);
    sessionStorage.removeItem(LOBBY_SEAT_KEY);
  } catch {
    /* storage unavailable */
  }
}

function saveRejoin(s: StoredRejoin) {
  try {
    sessionStorage.setItem(REJOIN_KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

export function clearRejoin() {
  try {
    sessionStorage.removeItem(REJOIN_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** The seat this tab may reclaim after a reload (for `matchId`, or any match when omitted). */
export function loadRejoin(matchId?: string): StoredRejoin | null {
  try {
    const raw = sessionStorage.getItem(REJOIN_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredRejoin;
    if (!s || typeof s.matchId !== 'string' || typeof s.seat !== 'string' || typeof s.token !== 'string') return null;
    return matchId === undefined || s.matchId === matchId ? s : null;
  } catch {
    return null;
  }
}

export function loadMatchSession(matchId: string): StoredMatchSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as StoredMatchSession;
    return s.matchId === matchId ? s : null;
  } catch {
    return null;
  }
}

let instance: RelayClient | null = null;

/** Browser-only singleton. */
export function getRelay(): RelayClient {
  if (typeof window === 'undefined') throw new Error('getRelay() is browser-only');
  if (!instance) {
    instance = new RelayClient();
    answerSeatQueries(instance);
    // A reload or full navigation away from a waiting briefing: keep the seat's secret for this tab so
    // the next page can take the seat back within the relay's grace (playtest 6).
    const client = instance;
    if (typeof window.addEventListener === 'function') window.addEventListener('pagehide', () => client.persistLobbySeat());
  }
  return instance;
}

/**
 * Duplicated tabs (playtest 3): a copied tab carries this tab's sessionStorage, seat secret included.
 * Tabs of this browser ask each other on a BroadcastChannel whether one of them is playing a match,
 * so the copy can say "playing in another tab" at once instead of "connection lost" or retrying.
 */
const SEAT_CHANNEL = 'rts.liveSeat';
/** This page load's id: a tab never answers its own question. */
const TAB_ID = `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;

function openSeatChannel(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(SEAT_CHANNEL);
  } catch {
    return null;
  }
}

function answerSeatQueries(client: RelayClient) {
  const ch = openSeatChannel();
  if (!ch) return;
  ch.onmessage = (e: MessageEvent) => {
    const d = e.data as { type?: unknown; matchId?: unknown; tab?: unknown } | null;
    if (d?.tab === TAB_ID) return;
    if (d?.type === 'who-any') {
      const live = client.liveMatchId();
      if (live) ch.postMessage({ type: 'here', matchId: live, to: d.tab });
      return;
    }
    if (d?.type !== 'who' || typeof d.matchId !== 'string') return;
    if (client.holdsLiveSeat(d.matchId)) ch.postMessage({ type: 'here', matchId: d.matchId, to: d.tab });
  };
}

/** Whether another tab of this browser is playing `matchId` right now (answers within timeoutMs). */
export function askSeatLiveElsewhere(matchId: string, timeoutMs = 400): Promise<boolean> {
  const ch = openSeatChannel();
  if (!ch) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (v: boolean) => {
      clearTimeout(timer);
      ch.close();
      resolve(v);
    };
    const timer = setTimeout(() => done(false), timeoutMs);
    ch.onmessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; matchId?: unknown; to?: unknown } | null;
      if (d?.type === 'here' && d.matchId === matchId && d.to === TAB_ID) done(true);
    };
    ch.postMessage({ type: 'who', matchId, tab: TAB_ID });
  });
}

/**
 * The match another tab of this browser is playing right now, or null (answers within timeoutMs).
 * Playtest 7: a duplicated match tab started a public quick match as the commander who was mid-battle.
 */
export function askLiveMatchElsewhere(timeoutMs = 250): Promise<string | null> {
  const ch = openSeatChannel();
  if (!ch) return Promise.resolve(null);
  return new Promise((resolve) => {
    const done = (v: string | null) => {
      clearTimeout(timer);
      ch.close();
      resolve(v);
    };
    const timer = setTimeout(() => done(null), timeoutMs);
    ch.onmessage = (e: MessageEvent) => {
      const d = e.data as { type?: unknown; matchId?: unknown; to?: unknown } | null;
      if (d?.type === 'here' && typeof d.matchId === 'string' && d.to === TAB_ID) done(d.matchId);
    };
    ch.postMessage({ type: 'who-any', tab: TAB_ID });
  });
}

/** SSR-safe store bindings: useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot). */
export const relayStore = {
  subscribe: (listener: () => void): (() => void) =>
    typeof window === 'undefined' ? () => {} : getRelay().subscribe(listener),
  getSnapshot: (): RelaySnapshot => (typeof window === 'undefined' ? EMPTY : getRelay().getSnapshot()),
  getServerSnapshot: (): RelaySnapshot => EMPTY,
};
