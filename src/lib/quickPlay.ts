/**
 * Quick play and "join and take a seat" flows (docs/player-flows.md 7.1, D6, D9, D13). Framework-free:
 * the PlayButton, Matches cards and the invite landing call these and read the state store.
 *
 *   quickPlay():  ensureConnected(4 s) -> QUICK_PLAY (atomic on the relay) -> LOBBY_STATE -> seat (D6)
 *                 -> SET_READY (prefs.autoReadyQuickPlay) -> navigate('/lobby').
 *                 Relay known down -> Play vs AI (D9), except from Home's Quick match (onlineOnly);
 *                 relay not answering -> a toast that offers the skirmish (never a silent switch).
 *   joinAndSeat({listingId} | {code}): the same seat logic, without auto-ready (custom rooms).
 */
import { getCountry, isPlayableCountryId } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { isAIDifficultyId, type CountryId, type ErrorCode, type LobbyState, type RoomSettings, type SeatWish, type ServerMessage, type TheatreId } from '@/shared/types';
import { showToast } from '@/app/toasts/toastStore';
import { askLiveMatchElsewhere, getRelay } from './relayClient';
import { loadProfile, saveProfile, type Profile } from './profile';
import { finishedCount, loadHistory, type HistoryEntry } from './history';
import { createSkirmish, type SkirmishSetup } from './skirmish';
import { QUICK_BATTLE } from '@/config/playNames';
import { battlefieldChoice, battlefieldFor, levelChoice, levelFor, rivalsFor } from './battlefieldChoice';
import { selectedNation, type NationChoiceProfile } from './nationChoice';
import { requestInviteSheet } from './invite';

export type QuickPlayState = 'idle' | 'connecting' | 'searching' | 'joined' | 'offline' | 'error';

export interface QuickPlaySnapshot {
  state: QuickPlayState;
  /** Disabled until (Date.now) after RATE_LIMITED. */
  coolUntil: number;
}

let snap: QuickPlaySnapshot = { state: 'idle', coolUntil: 0 };
const listeners = new Set<() => void>();
let run = 0;

function set(patch: Partial<QuickPlaySnapshot>) {
  snap = { ...snap, ...patch };
  for (const l of listeners) l();
}

export const quickPlayStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  getSnapshot: () => snap,
  getServerSnapshot: (): QuickPlaySnapshot => IDLE,
};
const IDLE: QuickPlaySnapshot = { state: 'idle', coolUntil: 0 };

export const isBusy = (s: QuickPlayState) => s === 'connecting' || s === 'searching';

/**
 * D6: nations to try, in order: the selected nation (nationChoice: what Home names on the button), else the
 * last played, else the first free playable nation in display order. "Free" = no seat and no AI nation holds it.
 */
export function nationCandidates(lobby: LobbyState, meId: string | null, profile: NationChoiceProfile, history: readonly HistoryEntry[]): CountryId[] {
  const taken = new Set<string>([
    ...lobby.players.filter((p) => p.id !== meId && p.countryId).map((p) => p.countryId as string),
    ...lobby.settings.aiNations.map((n) => n.countryId),
  ]);
  const order = [selectedNation(profile, history), history[0]?.countryId ?? null, ...PLAYABLE_NATION_ORDER];
  const out: CountryId[] = [];
  for (const c of order) if (c && isPlayableCountryId(c) && !taken.has(c) && !out.includes(c)) out.push(c);
  return out;
}

/** Wait for the first message matching `pick` (returns its value), or null after `ms`. */
function waitFor<T>(pick: (m: ServerMessage) => T | undefined, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const off = getRelay().onMessage((m) => {
      const v = pick(m);
      if (v === undefined) return;
      clearTimeout(timer);
      off();
      resolve(v);
    });
    const timer = setTimeout(() => {
      off();
      resolve(null);
    }, ms);
  });
}

/** `running`: the join led into a crisis that runs already (REJOINED); the value is the match's address. */
type JoinOutcome = { lobby: LobbyState } | { running: string } | { error: ErrorCode | 'TIMEOUT' };

const JOIN_ERRORS: ReadonlySet<ErrorCode> = new Set([
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'WRONG_PHASE',
  'KICKED',
  'LISTING_GONE',
  'RATE_LIMITED',
  'PROTOCOL_MISMATCH',
  'VERSION_MISMATCH',
  'BAD_MESSAGE',
]);

/** So long a join may take before the player is told that nobody answers. */
export const JOIN_ANSWER_MS = 8000;

function awaitJoin(): Promise<JoinOutcome> {
  return waitFor<JoinOutcome>((m) => {
    if (m.type === 'LOBBY_STATE' && m.lobby.phase === 'waiting') return { lobby: m.lobby };
    if (m.type === 'REJOINED' && m.joined) return { running: `/play/${encodeURIComponent(m.config.matchId)}?player=${encodeURIComponent(m.playerId)}&seed=${m.config.matchSeed}` };
    if (m.type === 'ERROR' && JOIN_ERRORS.has(m.code)) return { error: m.code };
    return undefined;
  }, JOIN_ANSWER_MS).then((v) => {
    if (!v) getRelay().giveUpJoin();
    return v ?? { error: 'TIMEOUT' };
  });
}

/**
 * The nation a "Same team" invite seats the guest in: the one named in the link while a commander still
 * leads it, else the host's (the inviter may have changed nation after sending it).
 */
export function teamNation(lobby: LobbyState, meId: string | null, team: CountryId | null): CountryId | null {
  if (!team) return null;
  const led = (id: CountryId | null | undefined): id is CountryId => !!id && lobby.players.some((p) => p.id !== meId && p.countryId === id);
  if (led(team)) return team;
  const host = lobby.players.find((p) => p.id === lobby.hostId)?.countryId;
  return led(host) ? host : null;
}

/** D6: take the first candidate nation that the relay accepts (max 3 tries); optionally ready up. */
async function seat(lobby: LobbyState, autoReady: boolean, team: CountryId | null = null): Promise<boolean> {
  const relay = getRelay();
  const me = relay.getSnapshot().playerId;
  if (lobby.players.find((p) => p.id === me)?.countryId) return true;
  const candidates = [...(team ? [team] : []), ...nationCandidates(lobby, me, loadProfile(), loadHistory()).slice(0, 3)];
  for (const c of candidates) {
    const result = waitFor<boolean>((m) => {
      if (m.type === 'LOBBY_STATE') return m.lobby.players.find((p) => p.id === me)?.countryId === c ? true : undefined;
      if (m.type === 'ERROR') return false;
      return undefined;
    }, 3000);
    relay.send({ type: 'SELECT_COUNTRY', countryId: c });
    if (await result) {
      if (autoReady) relay.send({ type: 'SET_READY', ready: true });
      return true;
    }
    // A refused pick is handled here (try the next one), not shown as a lobby error.
    if (relay.getSnapshot().lastError) relay.clearError();
  }
  return false;
}

/**
 * Join-by-code refusals that are about the code itself: the form shows these inline under the code box
 * (playtest 3: a toast said "No briefing with that code" while the hint still said "Ready: Join briefing").
 * Anything else (rate limit, update, timeout) stays a toast.
 */
export function joinCodeErrorCopy(code: ErrorCode | 'TIMEOUT' | 'OFFLINE', roomCode: string): string | null {
  if (code === 'ROOM_NOT_FOUND') return `No room with code ${roomCode}. Check the code: the room may also have closed.`;
  if (code === 'ROOM_FULL' || code === 'LISTING_GONE') return `Room ${roomCode} is full or just closed.`;
  if (code === 'WRONG_PHASE') return `Room ${roomCode} already deployed: its battle has started.`;
  if (code === 'KICKED') return `The host removed you from room ${roomCode}. You cannot rejoin it.`;
  return null;
}

export function joinErrorToast(code: ErrorCode | 'TIMEOUT') {
  const relay = getRelay();
  if (code === 'RATE_LIMITED') {
    set({ coolUntil: Date.now() + 2000 });
    showToast({ title: 'Hold on a second', tone: 'warning', key: 'rate' });
  } else if (code === 'PROTOCOL_MISMATCH' || code === 'VERSION_MISMATCH') {
    showToast({ title: 'Update available', body: 'Reload to get the latest version.', tone: 'warning', actions: [{ label: 'Reload', onClick: () => location.reload() }] });
  } else if (code === 'LISTING_GONE' || code === 'ROOM_FULL') {
    showToast({ title: 'That room just filled or closed', tone: 'info', key: 'gone' });
  } else if (code === 'ROOM_NOT_FOUND') {
    showToast({ title: 'No room with that code', body: 'Check the 5-character code. The room may also have closed.', tone: 'info', key: 'gone' });
  } else if (code === 'WRONG_PHASE') {
    showToast({ title: 'That room already deployed', body: 'Its battle has started. Play finds another one.', tone: 'info', key: 'gone' });
  } else if (code === 'KICKED') {
    showToast({ title: 'Removed from that room', body: 'The host removed you. You cannot rejoin it.', tone: 'warning' });
  } else if (code === 'TIMEOUT') {
    showToast({ title: 'The game server did not answer', body: 'Try again in a moment.', tone: 'warning' });
  }
  if (relay.getSnapshot().lastError) relay.clearError();
}

/**
 * Play vs AI: always the selected nation against the AI at the level chosen (else the one the service record suits), on the
 * battlefield and against the rivals Home shows (battlefieldChoice). The button can therefore say exactly
 * what it starts. A one-off: a custom setup saved from the skirmish screen stays the player's own (rematchUrl).
 */
export function playVsAiSetup(profile: Profile, history: readonly HistoryEntry[], choice = battlefieldChoice.initial, level = levelChoice.initial): SkirmishSetup {
  const countryId = selectedNation(profile, history);
  const mapId = battlefieldFor(countryId, choice);
  const difficulty = levelFor(level, history);
  return {
    playerName: profile.callSign,
    countryId,
    mapId,
    opponents: rivalsFor(countryId, mapId, history.length).map((id) => ({ countryId: id, difficulty })),
    mode: 'ffa',
    oneOff: true,
  };
}

/** Starts Play vs AI (D9: also what PLAY does while the relay is down). Returns the play URL. */
export function playVsAiUrl(): string {
  return startSkirmish(playVsAiSetup(loadProfile(), loadHistory(), battlefieldChoice.get(), levelChoice.get()));
}

/** Starts the last custom skirmish again, exactly as it was set up (Play vs AI without one). */
export function rematchUrl(): string {
  const { lastSkirmish: last, callSign } = loadProfile();
  if (!last) return playVsAiUrl();
  return startSkirmish({ playerName: callSign, countryId: last.countryId, mapId: last.mapId, opponents: last.ai, mode: last.mode ?? 'ffa', partners: last.partners ?? [], mapEvents: last.mapEvents, drones: last.drones, weather: last.weather, time: last.time });
}

/**
 * Store the setup as lastSkirmish and build the session; returns /play/<id>. Leaves a waiting online
 * briefing first (polish loop 27): the seat (often readied by quick play) stayed listed, and when the
 * room started the online match stalled on this tab while it ran the skirmish.
 */
export function startSkirmish(setup: SkirmishSetup): string {
  if (isBusy(snap.state)) cancelQuickPlay();
  const relay = getRelay();
  const lobby = relay.getSnapshot().lobby;
  if (lobby?.phase === 'waiting') {
    relay.leaveRoom();
    showToast({ title: `Left room ${lobby.matchId} to start a battle`, tone: 'info' });
  }
  if (!setup.oneOff) saveSetup(setup);
  // Every new skirmish starts at 1x (playtest 8: a rematch at 2x; playtest 10: a fresh skirmish from the
  // setup screen too, with only a small '2X' on the timer). A reload of the same match keeps its speed.
  saveProfile({ prefs: { skirmishSpeedPct: 100 } });
  const s = createSkirmish(setup, finishedCount(loadHistory()) === 0);
  return `/play/${encodeURIComponent(s.config.matchId)}`;
}

function saveSetup(setup: SkirmishSetup): void {
  saveProfile({
    lastSkirmish: {
      countryId: setup.countryId,
      mapId: setup.mapId,
      ai: setup.opponents.map((o) => ({ countryId: o.countryId, difficulty: isAIDifficultyId(o.difficulty) ? o.difficulty : 'normal' })),
      ...(setup.mode && setup.mode !== 'ffa' ? { mode: setup.mode } : {}),
      ...(setup.partners?.length
        ? { partners: setup.partners.map((o) => ({ countryId: o.countryId, difficulty: isAIDifficultyId(o.difficulty) ? o.difficulty : 'normal' })) }
        : {}),
      ...(setup.mapEvents === false ? { mapEvents: false } : {}),
      ...(setup.drones === false ? { drones: false } : {}),
      ...(setup.weather ? { weather: setup.weather } : {}),
      ...(setup.time ? { time: setup.time } : {}),
    },
  });
}

/** The waiting briefing this tab holds a seat in, if any. */
export function waitingBriefing(): LobbyState | null {
  const lobby = getRelay().getSnapshot().lobby;
  return lobby?.phase === 'waiting' ? lobby : null;
}

/**
 * Polish loop 62: QUICK_PLAY and CREATE_ROOM make the relay leave the current room, so a host waiting
 * for a friend lost the briefing (and the invite went dead) without a word. Ask first instead.
 */
function confirmLeaveBriefing(lobby: LobbyState, navigate: (url: string) => void, leaveLabel: string, onLeave: () => void): void {
  const n = lobby.players.length;
  showToast({
    key: 'leave-briefing',
    title: `You are in room ${lobby.matchId} (${n} ${n === 1 ? 'commander' : 'commanders'})`,
    tone: 'info',
    actions: [
      { label: 'Back to room', onClick: () => navigate('/lobby') },
      {
        label: leaveLabel,
        onClick: () => {
          if (getRelay().getSnapshot().lobby?.matchId === lobby.matchId) getRelay().leaveRoom();
          onLeave();
        },
      },
    ],
  });
}

/**
 * Polish loop 69: JOIN_LISTED and JOIN_ROOM also make the relay leave the current room, so the Join
 * buttons (a MatchCard, Join with code) ask first like PLAY and Create briefing. True when a waiting
 * briefing is held and the toast took over (the caller stops; `onLeave` runs on 'Leave and join').
 * Joining the held briefing itself never asks. Kept out of joinAndSeat: the regroup and invite paths
 * call it on purpose.
 */
export function askBeforeJoinLeaves(
  target: { listingId: string } | { code: string },
  navigate: (url: string) => void,
  onLeave: () => void,
): boolean {
  const held = waitingBriefing();
  if (!held) return false;
  if ('code' in target ? held.matchId === target.code.trim().toUpperCase() : held.listingId === target.listingId) return false;
  confirmLeaveBriefing(held, navigate, 'Leave and join', onLeave);
  return true;
}

/** World Crisis with people: which theatre, for whom and in which chair. */
export type CrisisWish = { theatre: TheatreId } & SeatWish;

/**
 * 7.1: the PLAY action. `navigate` is the router push. `onlineOnly` (Home's Quick match, with Play vs AI
 * beside it): a known-down relay is dialled again and never swapped for a skirmish.
 */
export async function quickPlay(navigate: (url: string) => void, opts: { force?: boolean; onlineOnly?: boolean; crisis?: CrisisWish } = {}): Promise<void> {
  if (isBusy(snap.state) || Date.now() < snap.coolUntil) return;
  if (!opts.force) {
    const lobby = waitingBriefing();
    if (lobby) return confirmLeaveBriefing(lobby, navigate, 'Leave and find players', () => void quickPlay(navigate, { ...opts, force: true }));
  }
  const my = ++run;
  // Playtest 7: a duplicated match tab hosted a public quick match as the commander who was mid-battle
  // in the original tab (a stranger would have joined a commander who is not there). Ask first.
  if (!opts.force) {
    set({ state: 'connecting' });
    const live = await askLiveMatchElsewhere();
    if (my !== run) return;
    if (live) {
      set({ state: 'idle' });
      showToast({
        title: 'You are in a battle in another tab',
        body: `Battle ${live} is still live in another tab or window. Finish or leave it there before starting a new one.`,
        tone: 'warning',
        key: 'quick-play-live-elsewhere',
        actions: [{ label: 'Play here anyway', onClick: () => void quickPlay(navigate, { ...opts, force: true }) }],
      });
      return;
    }
  }
  const relay = getRelay();
  const profile = loadProfile();
  const connected = relay.getSnapshot().status === 'open' && !!relay.getSnapshot().playerId;
  // The button already read "PLAY vs AI": the player chose the offline skirmish (D9).
  const knownOffline = relay.getSnapshot().status === 'closed';
  if (!connected) {
    set({ state: 'connecting' });
    const ok = await relay.ensureConnected(4000);
    if (my !== run) return;
    if (!ok) {
      if (knownOffline && !opts.onlineOnly) {
        set({ state: 'offline' });
        // No 'Playing offline' toast (playtest 11): the button already said so, and on a phone the toast
        // sat over Field Orders and the objective at match start.
        navigate(playVsAiUrl());
      } else {
        // The button promised a quick match: never swap it for a skirmish without asking.
        showToast({
          title: 'The game server did not answer',
          body: 'Online play is unreachable right now. Try again, or play a battle against the AI.',
          tone: 'warning',
          key: 'offline-play',
          actions: [{ label: QUICK_BATTLE, onClick: () => navigate(playVsAiUrl()) }],
        });
      }
      set({ state: 'idle' });
      return;
    }
  }
  set({ state: 'searching' });
  const outcome = awaitJoin();
  relay.quickPlay(profile.callSign, opts.crisis);
  const r = await outcome;
  // Cancelled while QUICK_PLAY was in flight: the relay still seated us, so leave that room.
  if (my !== run) {
    if ('lobby' in r) leaveStaleRoom(r.lobby.matchId);
    else if ('running' in r) relay.leaveMatch();
    return;
  }
  if ('error' in r) {
    joinErrorToast(r.error);
    set({ state: 'idle' });
    return;
  }
  if ('running' in r) {
    navigate(r.running);
    set({ state: 'idle' });
    return;
  }
  // Joining a commander who is already standing by: readying would launch the battle at once, so the
  // joiner first gets a short "Deploying…" beat to see the room and their nation (playtest 6: the second
  // player landed in a running battle at 0:02 without ever seeing the briefing). Alone: ready at once.
  const autoReady = profile.prefs.autoReadyQuickPlay;
  const me = relay.getSnapshot().playerId;
  const company = r.lobby.players.some((p) => p.id !== me);
  const swapped = await seatNoting(r.lobby, autoReady && !company);
  if (my !== run) return leaveStaleRoom(r.lobby.matchId);
  set({ state: 'joined' });
  navigate('/lobby');
  set({ state: 'idle' });
  if (autoReady && company) deployBeat(r.lobby.matchId, swapped && `${swapped.wanted} was taken`);
  else if (swapped) swapToast(swapped);
}

interface NationSwap {
  wanted: string;
  got: string;
  /** A team invite whose nation had no seat left. */
  team: boolean;
}

/** Seat the player (D6); the swap when someone else already held the nation they had selected. */
async function seatNoting(lobby: LobbyState, autoReady: boolean, team: CountryId | null = null): Promise<NationSwap | null> {
  const relay = getRelay();
  const mine = (l: LobbyState | null) => l?.players.find((p) => p.id === relay.getSnapshot().playerId)?.countryId ?? null;
  const held = mine(lobby);
  // Read here, not when the search began: the player may pick another nation while it runs.
  const shared = teamNation(lobby, relay.getSnapshot().playerId, team);
  const wanted = shared ?? selectedNation(loadProfile(), loadHistory());
  await seat(lobby, autoReady, shared);
  const got = mine(relay.getSnapshot().lobby);
  return held || !got || got === wanted ? null : { wanted: getCountry(wanted).name, got: getCountry(got).name, team: shared !== null };
}

function swapToast({ wanted, got, team }: NationSwap) {
  showToast({ key: 'qp-nation', title: team ? `No free seat in ${wanted}: you lead ${got}` : `${wanted} was taken: you lead ${got}`, tone: 'info' });
}

/** Seconds the quick-play joiner sees the briefing before auto-ready launches the battle. */
export const QUICK_PLAY_BEAT_MS = 3000;

/** The joiner's "Deploying in 3s" beat: then SET_READY, unless they left, readied or the room started. */
function deployBeat(matchId: string, note: string | null) {
  const relay = getRelay();
  const now = relay.getSnapshot();
  const meNow = now.lobby?.players.find((p) => p.id === now.playerId);
  const nation = meNow?.countryId ? getCountry(meNow.countryId).name : null;
  showToast({
    key: 'qp-deploy',
    title: `Deploying${nation ? ` as ${nation}` : ''}`,
    body: `${note ? `${note}. ` : ''}Room ${matchId} · auto-ready:`,
    tone: 'info',
    durationMs: QUICK_PLAY_BEAT_MS,
    endsAt: Date.now() + QUICK_PLAY_BEAT_MS,
  });
  setTimeout(() => {
    const s = relay.getSnapshot();
    const mine = s.lobby?.players.find((p) => p.id === s.playerId);
    if (s.lobby?.matchId !== matchId || s.lobby.phase !== 'waiting' || !mine?.countryId || mine.ready) return;
    relay.send({ type: 'SET_READY', ready: true });
  }, QUICK_PLAY_BEAT_MS);
}

/** A cancelled quick play's join landed after the cancel: leave that room if we are still in it. */
function leaveStaleRoom(matchId: string) {
  const lobby = getRelay().getSnapshot().lobby;
  if (lobby?.matchId === matchId && lobby.phase === 'waiting') getRelay().leaveRoom();
}

/** Esc / second click while busy: stop; leave a room the flow already joined. */
export function cancelQuickPlay() {
  if (!isBusy(snap.state)) return;
  run++;
  const relay = getRelay();
  if (relay.getSnapshot().lobby?.phase === 'waiting') relay.leaveRoom();
  set({ state: 'idle' });
}

/**
 * Join a listed room (Matches card) or a room code (invite link), seat per D6 without auto-ready,
 * then navigate to the lobby. Resolves the error code for the caller's own copy (e.g. the invite page).
 */
export async function joinAndSeat(
  target: { listingId: string } | { code: string },
  navigate: (url: string) => void,
  opts: {
    toastErrors?: boolean;
    /** From a "Same team" invite: the nation to share (teamNation). */
    team?: CountryId | null;
    /**
     * False once the caller gave up (the page was left mid-join, or Cancel): a join that still lands
     * is undone (LEAVE_ROOM) instead of seating the player and navigating them away from where they are.
     */
    stillWanted?: () => boolean;
  } = {},
): Promise<ErrorCode | 'TIMEOUT' | 'OFFLINE' | null> {
  const relay = getRelay();
  const wanted = opts.stillWanted ?? (() => true);
  const ok = await relay.ensureConnected(4000);
  if (!ok) return 'OFFLINE';
  if (!wanted()) return null;
  const name = loadProfile().callSign;
  const outcome = awaitJoin();
  if ('listingId' in target) relay.joinListed(target.listingId, name);
  else relay.joinRoom(target.code, name);
  const r = await outcome;
  if ('error' in r) {
    if (opts.toastErrors !== false) joinErrorToast(r.error);
    // The caller shows its own copy: do not leave the error for the lobby's generic alert as well.
    else if (relay.getSnapshot().lastError) relay.clearError();
    return r.error;
  }
  if ('running' in r) {
    if (wanted()) navigate(r.running);
    else relay.leaveMatch();
    return null;
  }
  const undo = () => {
    // Only the room this join entered (the player may have moved on to another one meanwhile).
    if (relay.getSnapshot().lobby?.matchId === r.lobby.matchId) relay.leaveRoom();
    return null;
  };
  if (!wanted()) return undo();
  const swapped = await seatNoting(r.lobby, false, opts.team);
  if (!wanted()) return undo();
  navigate('/lobby');
  if (swapped) swapToast(swapped);
  return null;
}

/**
 * Create a briefing (default: private, for Play with friends / Copy invite) and take a seat. Returns its
 * code, or null (a toast explains). When HQ is unreachable the toast offers Play vs AI right there
 * (`navigate` is the router push; without one it falls back to a page load).
 */
export async function createPrivateBriefing(
  settings: Partial<RoomSettings> = { listed: false },
  navigate?: (url: string) => void,
  opts: { force?: boolean; reopen?: string; invite?: boolean; wish?: SeatWish } = {},
): Promise<string | null> {
  const relay = getRelay();
  const held = opts.force ? null : waitingBriefing();
  if (held) {
    const go = navigate ?? ((url: string) => window.location.assign(url));
    confirmLeaveBriefing(held, go, 'Leave and create', () =>
      void createPrivateBriefing(settings, navigate, { ...opts, force: true }).then((code) => {
        if (!code) return;
        // invite: false = Create briefing (playtest 13: the sheet covered Ready up on a phone).
        if (opts.invite !== false) requestInviteSheet(code);
        go('/lobby');
      }),
    );
    return null;
  }
  if (!(await relay.ensureConnected(4000))) {
    const go = navigate ?? ((url: string) => window.location.assign(url));
    showToast({
      key: 'offline-play',
      title: 'Uplink offline',
      body: 'Could not reach the game server. Try again, or play vs AI.',
      tone: 'warning',
      actions: [{ label: QUICK_BATTLE, onClick: () => go(playVsAiUrl()) }],
    });
    return null;
  }
  const outcome = awaitJoin();
  relay.createRoom(loadProfile().callSign, settings, opts.reopen);
  const r = await outcome;
  if ('error' in r) {
    joinErrorToast(r.error);
    return null;
  }
  if ('running' in r) return null;
  await seat(r.lobby, false);
  const { countryId, chair } = opts.wish ?? {};
  if (countryId) relay.send({ type: 'SELECT_COUNTRY', countryId });
  if (chair) relay.send({ type: 'CLAIM_ROLES', roles: chair });
  return r.lobby.matchId;
}

/** A guest of a room lost to a relay restart polls its code this often, for this long (polish loop 62). */
export const REOPEN_POLL_MS = 5000;
export const REOPEN_WAIT_MS = 90_000;

/**
 * Wait for the host to reopen a lost room under its old code: CHECK_CODE every REOPEN_POLL_MS (inside
 * the relay's lookup-miss budget of a burst of 20, then one per 3 s) for up to REOPEN_WAIT_MS.
 * Resolves true once a join is worth a try (the code is OPEN), false when the wait ends or the caller gave up.
 */
export async function awaitReopen(
  code: string,
  opts: { stillWanted: () => boolean; intervalMs?: number; totalMs?: number; now?: () => number },
): Promise<boolean> {
  const now = opts.now ?? Date.now;
  const until = now() + (opts.totalMs ?? REOPEN_WAIT_MS);
  const interval = opts.intervalMs ?? REOPEN_POLL_MS;
  while (opts.stillWanted() && now() < until) {
    const r = await getRelay().checkCode(code);
    if (!opts.stillWanted()) return false;
    // A page older than the relay may not wait either: the join then says that a reload is needed.
    if (r?.status === 'OPEN' || r?.status === 'PROTOCOL_MISMATCH' || r?.status === 'VERSION_MISMATCH') return true;
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
  return false;
}

/**
 * A battle the relay lost to a restart (void, 'Battle called off'): who reopens its room. Every client
 * holds the same MatchConfig, so all of them pick the same seat: the first human seat. Null when no
 * other human was in it (nobody to regroup with). Playtest 13: two friends from a private room had
 * only PLAY AGAIN (a random quick match) and had to set up a new room by hand.
 */
export function voidRegroupLeader(seats: ReadonlyArray<{ id: string; kind: string }> | undefined, me: string): string | null {
  const humans = (seats ?? []).filter((s) => s.kind === 'human');
  if (!humans.some((s) => s.id === me) || humans.length < 2) return null;
  return humans[0].id;
}

/**
 * Regroup after a void battle: the leader reopens the room under the battle's code (the relay keeps no
 * trace of it after a restart, polish loop 62's CREATE_ROOM `reopen`), the others wait for that code to
 * open and join it. Resolves false when it did not happen (the toast or the caller says why).
 */
export async function regroupVoidBattle(
  code: string,
  leader: boolean,
  navigate: (url: string) => void,
  stillWanted: () => boolean = () => true,
): Promise<boolean> {
  if (leader) {
    const got = await createPrivateBriefing({ listed: false }, navigate, { force: true, reopen: code });
    if (!got) return false;
    if (got !== code)
      showToast({ key: 'reopen-new-code', title: `Room ${code} could not be reopened`, body: `Share the new invite for ${got}: your squad will not find the old code.`, tone: 'warning', durationMs: 10_000 });
    requestInviteSheet(got);
    navigate('/lobby');
    return true;
  }
  if (!(await awaitReopen(code, { stillWanted }))) return false;
  return (await joinAndSeat({ code }, navigate, { stillWanted })) === null;
}
