/**
 * Lobby view model (docs/lobby-redesign.md section 3). Pure and deterministic: no React, no DOM, no
 * Date, no randomness. Reads the server's LobbyState plus static data from src/config and src/shared.
 */
import {
  DOMESTIC_PARTNER,
  type AIDifficultyId,
  type AINationSetting,
  type ChatChannel,
  type ChatMessage,
  type CountryId,
  type LobbyPlayer,
  type LobbyState,
  type PartnerId,
  type PlayerId,
  type RoomDiplomacy,
  type RoomSettings,
} from '@/shared/types';
import { getTheatre } from '@/config/theatre';
import { CHAIR_TITLES } from '@/config/theatre/chairs';
import { ROLE_MINING, ROLE_ORDER, ROLE_PRESIDENT, ROLE_TITLES, maxClaimable } from '@/shared/roles';
import {
  BLOCS,
  DOMESTIC_GRANT,
  NONALIGNED_PARTNERS,
  NONALIGNED_RATIONALE,
  blocOf,
  eligiblePartners,
} from '@/config/blocs';
import { PLAYABLE_COUNTRY_IDS, getCountry, getPartnerGrant, isCountryId, isPlayableCountryId, type PartnerGrant } from '@/config/countries';
import { getCountryFacts } from '@/config/countryFacts';
import { battlefieldAt } from '@/config/maps/battlefields';
import { WORLD_MAP_ID, getMapCatalogEntry } from '@/config/maps/catalog';
import { fnv1a32 } from '@/shared/contentHash';
import { aiDifficultyLabel } from '@/config/aiLabels';

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type SeatState = 'filled' | 'open' | 'ai' | 'closed';
export type SeatStatus = 'ready' | 'standby' | 'offline';

export interface SeatRoleVM {
  bit: number;
  title: string;
  claimed: boolean;
}

export interface SeatVM {
  kind: SeatState;
  player?: LobbyPlayer;
  isMe: boolean;
  /** The nation's slot (-1 for an unjoined nation; AI nations take their projected slot at start). */
  slot: number;
  roles: SeatRoleVM[];
  status: SeatStatus;
  pingMs: number | null;
}

export type BlockReason =
  | 'MINE'
  | 'READY'
  | 'FULL'
  | 'LOCKED'
  | 'AI_CONTROLLED'
  | 'NO_SPAWN'
  | 'NOT_PLAYABLE'
  | 'ROOM_STARTING';
export type Availability = { ok: true } | { ok: false; reason: BlockReason };

export interface NationVM {
  countryId: CountryId;
  name: string;
  tagline: string;
  color: string;
  iso3: string | null;
  blocId: string | null;
  blocName: string | null;
  /** null = no human joined it. */
  slot: number | null;
  seats: SeatVM[];
  /** Human seats taken. */
  seatCount: number;
  seatCap: number;
  locked: boolean;
  ai: { difficulty: AIDifficultyId; projectedSlot: number | null } | null;
  /** The nation's partner pick (null = default / none). */
  partner: PartnerId | null;
  /** Roles held by nobody (only unjoined nations: all four). */
  openRoles: number;
  join: Availability;
  isMine: boolean;
  startsSolo: boolean;
  /** Seat that may close the nation (order 0), if any. */
  firstSeatName: string | null;
}

export type GroupId = string;
export interface BlocGroupVM {
  id: GroupId | 'nonaligned' | 'unaffiliated';
  name: string;
  rationale: string | null;
  nations: NationVM[];
}

/** 'deploy-ai': host action "Add AI opponent and deploy" (docs/player-flows.md D7). */
export type FocusTarget = 'board' | 'ready' | 'host-ai' | 'host-map' | 'deploy-ai' | `nation:${string}`;
export interface Blocker {
  id: string;
  text: string;
  /**
   * The same reason worded to follow "All ready, but …" (lower-case start, names keep their case);
   * absent = `text` reads correctly there as is.
   */
  clause?: string;
  /** True when this blocker is already resolved (kept in the checklist as a ✓ line). */
  done?: boolean;
  /**
   * label: the full wording (checklist, aria-label); short: what the one-line command bar shows beside
   * the summary (polish loop 53: it read 'Fix' and the deploy-ai fix launched the match unannounced).
   */
  fix?: { label: string; short: string; target: FocusTarget };
}

export const DEFAULT_MIN_NATIONS = 2;
const ROLE_COUNT = ROLE_ORDER.length;

// ---------------------------------------------------------------------------------------------
// Basics
// ---------------------------------------------------------------------------------------------

export function popcount(m: number): number {
  let n = 0;
  for (const bit of ROLE_ORDER) if ((m & bit) !== 0) n++;
  return n;
}

export function me(lobby: LobbyState | null, playerId: PlayerId | null): LobbyPlayer | null {
  if (!lobby || !playerId) return null;
  return lobby.players.find((p) => p.id === playerId) ?? null;
}

export function countryName(id: CountryId): string {
  return isCountryId(id) ? getCountry(id).name : id;
}

/**
 * Least nations (human + AI) the relay starts a match with: lobby.minNations (protocol 24). The default is
 * only a fallback for an older relay during a rolling deploy (docs/player-flows.md D15).
 */
export function minNations(lobby: LobbyState): number {
  const v: unknown = lobby.minNations;
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : DEFAULT_MIN_NATIONS;
}

/** Seats of a nation in join order. */
export function nationSeats(lobby: LobbyState, countryId: CountryId): LobbyPlayer[] {
  return lobby.players.filter((p) => p.countryId === countryId).sort((a, b) => a.order - b.order);
}

/** Joined human nations: countryId -> slot. */
export function joinedNations(lobby: LobbyState, exceptPlayer?: PlayerId): Map<CountryId, number> {
  const out = new Map<CountryId, number>();
  for (const p of lobby.players) {
    if (p.id === exceptPlayer || p.countryId === null) continue;
    if (!out.has(p.countryId)) out.set(p.countryId, p.slot);
  }
  return out;
}

export function spawnsOf(settings: RoomSettings): number {
  return getMapCatalogEntry(settings.mapId).maxPlayers;
}

/** Nations in the match: joined human nations plus AI nations. */
export function nationCount(lobby: LobbyState): number {
  return joinedNations(lobby).size + lobby.settings.aiNations.length;
}

function aiOf(lobby: LobbyState, countryId: CountryId) {
  return lobby.settings.aiNations.find((a) => a.countryId === countryId) ?? null;
}

/** Where AI nations will start: the lowest spawn slots the human nations leave free, in aiNations order. */
export function projectedAiSlots(lobby: LobbyState): Map<CountryId, number | null> {
  const used = new Set(joinedNations(lobby).values());
  const spawns = spawnsOf(lobby.settings);
  const out = new Map<CountryId, number | null>();
  let s = 0;
  for (const ai of lobby.settings.aiNations) {
    while (used.has(s)) s++;
    out.set(ai.countryId, s < spawns ? s : null);
    used.add(s);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Joining
// ---------------------------------------------------------------------------------------------

export function joinAvailability(lobby: LobbyState, self: LobbyPlayer | null, countryId: CountryId): Availability {
  const no = (reason: BlockReason): Availability => ({ ok: false, reason });
  if (self && self.countryId === countryId) return no('MINE');
  if (lobby.phase !== 'waiting') return no('ROOM_STARTING');
  if (self?.ready) return no('READY');
  if (aiOf(lobby, countryId)) return no('AI_CONTROLLED');
  if (!isPlayableCountryId(countryId)) return no('NOT_PLAYABLE');
  const others = joinedNations(lobby, self?.id);
  if (others.has(countryId)) {
    if (lobby.nationLocked[countryId]) return no('LOCKED');
    const seats = lobby.players.filter((p) => p.id !== self?.id && p.countryId === countryId).length;
    if (seats >= lobby.settings.maxSeatsPerNation) return no('FULL');
    return { ok: true };
  }
  if (others.size + 1 + lobby.settings.aiNations.length > spawnsOf(lobby.settings)) return no('NO_SPAWN');
  return { ok: true };
}

export const JOIN_REASON_COPY: Record<Exclude<BlockReason, 'MINE'>, (cap: number) => string> = {
  READY: () => 'Stand down to switch nation',
  FULL: (cap) => `All ${cap} seats taken`,
  LOCKED: () => 'Closed by its first seat',
  AI_CONTROLLED: () => 'Controlled by AI',
  NO_SPAWN: () => 'Map has no spawn left',
  NOT_PLAYABLE: () => 'Not available yet',
  ROOM_STARTING: () => 'The battle is starting',
};

// ---------------------------------------------------------------------------------------------
// Nation board
// ---------------------------------------------------------------------------------------------

function seatRoles(p: LobbyPlayer): SeatRoleVM[] {
  return ROLE_ORDER.filter((bit) => (p.roles & bit) !== 0).map((bit) => ({
    bit,
    title: ROLE_TITLES[bit],
    claimed: (p.claimedRoles & bit) !== 0,
  }));
}

export function seatStatus(p: LobbyPlayer): SeatStatus {
  if (!p.connected) return 'offline';
  return p.ready ? 'ready' : 'standby';
}

export function nationVM(lobby: LobbyState, self: LobbyPlayer | null, countryId: CountryId): NationVM {
  const c = getCountry(countryId);
  const members = nationSeats(lobby, countryId);
  const cap = lobby.settings.maxSeatsPerNation;
  const ai = aiOf(lobby, countryId);
  const locked = !!lobby.nationLocked[countryId];
  const slot = members.length ? members[0].slot : null;
  const blocId = blocOf(countryId);
  const seats: SeatVM[] = [];
  if (ai) {
    const projected = projectedAiSlots(lobby).get(countryId) ?? null;
    seats.push({ kind: 'ai', isMe: false, slot: projected ?? -1, roles: [], status: 'ready', pingMs: null });
  } else {
    for (const p of members) {
      seats.push({
        kind: 'filled',
        player: p,
        isMe: p.id === self?.id,
        slot: p.slot,
        roles: seatRoles(p),
        status: seatStatus(p),
        pingMs: p.connected ? p.pingMs : null,
      });
    }
    for (let i = members.length; i < cap; i++) {
      seats.push({ kind: locked ? 'closed' : 'open', isMe: false, slot: slot ?? -1, roles: [], status: 'standby', pingMs: null });
    }
  }
  return {
    countryId,
    name: c.name,
    tagline: c.tagline,
    color: c.color,
    iso3: getCountryFacts(countryId)?.iso3 ?? null,
    blocId,
    blocName: blocId ? (BLOCS.find((b) => b.id === blocId)?.name ?? null) : null,
    slot,
    seats,
    seatCount: members.length,
    seatCap: cap,
    locked,
    ai: ai ? { difficulty: ai.difficulty, projectedSlot: projectedAiSlots(lobby).get(countryId) ?? null } : null,
    partner: lobby.partners[countryId] ?? null,
    openRoles: members.length || ai ? 0 : ROLE_COUNT,
    join: joinAvailability(lobby, self, countryId),
    isMine: !!self && self.countryId === countryId,
    startsSolo: !!lobby.blocPreview?.solo.includes(countryId),
    firstSeatName: members[0]?.name ?? null,
  };
}

/** Countries shown on the board: playable ones, plus any AI nation (an AI may be a non-playable country). */
function boardCountries(lobby: LobbyState | null): CountryId[] {
  const out: CountryId[] = [...PLAYABLE_COUNTRY_IDS];
  for (const ai of lobby?.settings.aiNations ?? []) if (isCountryId(ai.countryId) && !out.includes(ai.countryId)) out.push(ai.countryId);
  return out;
}

/**
 * Static grouping (no lobby needed): BLOCS in array order (superpowers then partners), then the
 * non-aligned partners, then every other country. Members missing from COUNTRIES are skipped.
 */
export function nationGroups(include: readonly CountryId[]): Array<{ id: string; name: string; rationale: string | null; ids: CountryId[] }> {
  const seen = new Set<CountryId>();
  const pick = (ids: readonly CountryId[]) => {
    const out: CountryId[] = [];
    for (const id of ids) {
      if (!include.includes(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(id);
    }
    return out;
  };
  const groups: Array<{ id: string; name: string; rationale: string | null; ids: CountryId[] }> = [];
  for (const b of BLOCS) groups.push({ id: b.id, name: b.name, rationale: b.rationale, ids: pick([...b.superpowers, ...b.partners]) });
  groups.push({ id: 'nonaligned', name: 'Non-aligned', rationale: NONALIGNED_RATIONALE, ids: pick(NONALIGNED_PARTNERS) });
  groups.push({ id: 'unaffiliated', name: 'Unaffiliated', rationale: null, ids: pick(include) });
  return groups.filter((g) => g.ids.length > 0);
}

export function nationBoard(lobby: LobbyState, playerId: PlayerId | null): BlocGroupVM[] {
  const self = me(lobby, playerId);
  return nationGroups(boardCountries(lobby)).map((g) => ({
    id: g.id,
    name: g.name,
    rationale: g.rationale,
    nations: g.ids.map((id) => nationVM(lobby, self, id)),
  }));
}

export function myNation(lobby: LobbyState, playerId: PlayerId | null): NationVM | null {
  const self = me(lobby, playerId);
  return self?.countryId ? nationVM(lobby, self, self.countryId) : null;
}

/** The board's playable countries, grouped, for the entry screen primer (no room needed). */
export function primerGroups() {
  return nationGroups(boardCountries(null));
}

// ---------------------------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------------------------

export type ClaimBlock = 'ROLE_TAKEN' | 'ROLE_LIMIT' | 'READY';
export interface ClaimOption {
  bit: number;
  title: string;
  /** Claimed by me. */
  mine: boolean;
  /** Effective holder at start (name), null when nobody. */
  holder: string | null;
  holderIsMe: boolean;
  /** Another seat's claim on this role. */
  takenBy: string | null;
  disabled: boolean;
  reason: ClaimBlock | null;
  /** ROLE_LIMIT because the role must stay free for a teammate who has chosen none, not because I hold too many. */
  reserved: boolean;
  /** Claim limit for ROLE_LIMIT copy. */
  max: number;
  seats: number;
}

export function claimOptions(lobby: LobbyState, self: LobbyPlayer): ClaimOption[] {
  if (!self.countryId) return [];
  const seats = nationSeats(lobby, self.countryId);
  const others = seats.filter((p) => p.id !== self.id);
  const othersClaimed = others.reduce((m, p) => m | p.claimedRoles, 0);
  const unclaimedOthers = others.filter((p) => p.claimedRoles === 0).length;
  const cap = maxClaimable(seats.length);
  return ROLE_ORDER.map((bit) => {
    const holderSeat = seats.find((p) => (p.roles & bit) !== 0) ?? null;
    const claimer = others.find((p) => (p.claimedRoles & bit) !== 0) ?? null;
    const next = self.claimedRoles ^ bit;
    let reason: ClaimBlock | null = null;
    if (self.ready) reason = 'READY';
    else if (claimer) reason = 'ROLE_TAKEN';
    else if (next !== 0 && (popcount(next) > cap || popcount(next | othersClaimed) + unclaimedOthers > ROLE_COUNT)) reason = 'ROLE_LIMIT';
    return {
      bit,
      title: ROLE_TITLES[bit],
      mine: (self.claimedRoles & bit) !== 0,
      holder: holderSeat?.name ?? null,
      holderIsMe: holderSeat?.id === self.id,
      takenBy: claimer?.name ?? null,
      disabled: reason !== null,
      reason,
      reserved: reason === 'ROLE_LIMIT' && popcount(next) <= cap,
      max: cap,
      seats: seats.length,
    };
  });
}

export function lightRoleWarning(lobby: LobbyState, self: LobbyPlayer): boolean {
  return !!self.countryId && self.roles === ROLE_MINING && nationSeats(lobby, self.countryId).length > 1;
}

export function canLock(self: LobbyPlayer): boolean {
  return self.countryId !== null && self.order === 0 && !self.ready;
}

export function isPresident(self: LobbyPlayer): boolean {
  return (self.roles & ROLE_PRESIDENT) !== 0;
}

export function canPickPartner(lobby: LobbyState, self: LobbyPlayer): boolean {
  return lobby.settings.partnerMode === 'bonus' && !!self.countryId && isPresident(self) && !self.ready;
}

export interface PartnerOption {
  id: PartnerId;
  name: string;
  grant: PartnerGrant;
}

export function partnerOptions(countryId: CountryId): PartnerOption[] {
  return eligiblePartners(countryId)
    .filter((p) => p === DOMESTIC_PARTNER || isCountryId(p))
    .map((p) => ({ id: p, name: p === DOMESTIC_PARTNER ? DOMESTIC_GRANT.name : getCountry(p).name, grant: getPartnerGrant(p) }));
}

export function partnerLabel(partner: PartnerId | null): string {
  if (partner === null || partner === DOMESTIC_PARTNER) return `${DOMESTIC_GRANT.name} (default)`;
  return `${getPartnerGrant(partner).name} (${countryName(partner)})`;
}

// ---------------------------------------------------------------------------------------------
// Readiness and start blockers
// ---------------------------------------------------------------------------------------------

export interface Readiness {
  ready: number;
  total: number;
  waitingOn: string[];
  nations: number;
  aiNations: number;
  allReady: boolean;
}

export function readiness(lobby: LobbyState): Readiness {
  const ready = lobby.players.filter((p) => p.ready && p.countryId !== null).length;
  return {
    ready,
    total: lobby.players.length,
    waitingOn: lobby.players.filter((p) => !(p.ready && p.countryId !== null)).map((p) => p.name),
    nations: nationCount(lobby),
    aiNations: lobby.settings.aiNations.length,
    allReady: lobby.players.length > 0 && ready === lobby.players.length,
  };
}

function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many;
}

/**
 * Why the relay cleared my Ready between two lobby states (it says nothing itself, so players sat waiting
 * for a match they believed they were ready for). null when it did not: a Ready kept, or another room.
 */
export function unreadyReason(prev: LobbyState | null, next: LobbyState | null, playerId: PlayerId | null): string | null {
  const before = me(prev, playerId);
  const after = me(next, playerId);
  if (!prev || !next || prev.matchId !== next.matchId || !before?.ready || !after || after.ready) return null;
  const a = prev.settings;
  const b = next.settings;
  const why: string[] = [];
  if (a.mapId !== b.mapId) why.push(`the map is now ${getMapCatalogEntry(b.mapId).name}`);
  if (a.diplomacy !== b.diplomacy) why.push(`alliances are now ${DIPLOMACY_LABELS[b.diplomacy]}`);
  if (a.partnerMode !== b.partnerMode) why.push(`partner grants are now ${b.partnerMode === 'bonus' ? 'on' : 'off'}`);
  if (a.mapEvents !== b.mapEvents) why.push(`map events are now ${b.mapEvents ? 'on' : 'off'}`);
  if (a.maxSeatsPerNation !== b.maxSeatsPerNation) why.push(`a nation now has ${b.maxSeatsPerNation} ${plural(b.maxSeatsPerNation, 'seat', 'seats')}`);
  const added = b.aiNations.filter((n) => !a.aiNations.some((o) => o.countryId === n.countryId)).map((n) => countryName(n.countryId));
  const gone = a.aiNations.filter((n) => !b.aiNations.some((o) => o.countryId === n.countryId)).map((n) => countryName(n.countryId));
  if (added.length) why.push(`${added.join(' and ')} joined as an AI opponent`);
  if (gone.length) why.push(`the AI nation ${gone.join(' and ')} was removed`);
  if (!added.length && !gone.length && JSON.stringify(a.aiNations) !== JSON.stringify(b.aiNations)) why.push('the AI level changed');
  if (after.countryId && before.roles !== after.roles) {
    const roles = ROLE_ORDER.filter((bit) => (after.roles & bit) !== 0).map((bit) => ROLE_TITLES[bit]);
    why.push(`your roles changed: you now hold ${roles.length > 1 ? `${roles.slice(0, -1).join(', ')} and ${roles.at(-1)}` : roles[0]}`);
  }
  if (after.countryId && (prev.partners[after.countryId] ?? null) !== (next.partners[after.countryId] ?? null) && a.partnerMode === b.partnerMode)
    why.push(`your partner is now ${partnerLabel(next.partners[after.countryId] ?? null)}`);
  if (before.slot !== after.slot) why.push('your start position moved');
  const text = why.length ? why.join('; ') : 'the room changed';
  return `${text[0].toUpperCase()}${text.slice(1)}.`;
}

export interface ReadyTrack {
  /** The seat this is about: a new seat (a rejoin that lost the old one) starts over. */
  playerId: PlayerId | null;
  /** The last state in which this seat was ready; null once a Stand down was answered. */
  ready: LobbyState | null;
  /** This tab asked to lose Ready (Stand down, or Add AI & deploy while ready). */
  expected: boolean;
  /** Why the relay took Ready away. `seq` rises once per loss (one cue each). */
  notice: { seq: number; reason: string } | null;
  seq: number;
}
export const READY_TRACK_INIT: ReadyTrack = { playerId: null, ready: null, expected: false, notice: null, seq: 0 };

/**
 * Follow my Ready across lobby states. A dropped link (no lobby) changes nothing, so a Ready lost while
 * away is still explained; while the notice shows, its reason follows the room.
 */
export function nextReadyTrack(t: ReadyTrack, lobby: LobbyState | null, playerId: PlayerId | null): ReadyTrack {
  const self = me(lobby, playerId);
  if (!lobby || !self) return t;
  const same = t.playerId === playerId && t.ready?.matchId === lobby.matchId;
  // A state sent before the relay handled my Stand down still shows me ready: `expected` waits for its answer.
  if (self.ready) return { ...t, playerId, ready: lobby, expected: same && t.expected, notice: null };
  if (!same || t.expected || me(t.ready, playerId)?.countryId !== self.countryId) return { ...t, playerId, ready: null, expected: false, notice: null };
  const reason = unreadyReason(t.ready, lobby, playerId);
  if (!reason || reason === t.notice?.reason) return t;
  const seq = t.notice ? t.seq : t.seq + 1;
  return { ...t, seq, notice: { seq, reason } };
}

/** Why friends cannot be invited into my own nation right now; null when they can. */
export function teamInviteBlock(lobby: LobbyState, self: LobbyPlayer | null): string | null {
  if (!self?.countryId) return 'Choose a nation first.';
  if (lobby.nationLocked[self.countryId]) return 'Your nation is closed to new seats.';
  const cap = lobby.settings.maxSeatsPerNation;
  if (nationSeats(lobby, self.countryId).length >= cap) return cap === 1 ? 'This room allows one commander per nation.' : `All ${cap} seats of your nation are taken.`;
  return null;
}

/** Why the match has not started yet, in the order a commander should fix them. Empty = starts when the last seat readies. */
export function startBlockers(lobby: LobbyState, self: LobbyPlayer | null): Blocker[] {
  const out: Blocker[] = [];
  const isHost = !!self && lobby.hostId === self.id;
  if (self && !self.countryId) out.push({ id: 'me-nation', text: 'You have not chosen a nation', clause: 'you have not chosen a nation', fix: { label: 'Choose one', short: 'Choose nation', target: 'board' } });
  if (self && self.countryId && !self.ready) out.push({ id: 'me-ready', text: 'You are not ready yet', clause: 'you are not ready yet', fix: { label: 'Go to Ready', short: 'Ready up', target: 'ready' } });
  const others = lobby.players.filter((p) => p.id !== self?.id);
  const noNation = others.filter((p) => p.countryId === null).length;
  if (noNation > 0)
    out.push({ id: 'others-nation', text: `${noNation} ${plural(noNation, 'commander has', 'commanders have')} not chosen a nation` });
  const waiting = others.filter((p) => p.countryId !== null && !p.ready).map((p) => p.name);
  if (waiting.length) out.push({ id: 'others-ready', text: `Waiting on ${waiting.join(', ')}`, clause: `still waiting on ${waiting.join(', ')}` });
  const min = minNations(lobby);
  const have = nationCount(lobby);
  if (have < min)
    out.push({
      id: 'nations',
      text: `Need at least ${min} nations (${have} now)`,
      clause: `the battle needs at least ${min} nations (${have} now)`,
      // With others in the room it cannot deploy at once: a new AI nation asks everyone to ready up again.
      fix: isHost
        ? lobby.players.length > 1
          ? { label: 'Add an AI opponent', short: 'Add AI opponent', target: 'deploy-ai' }
          : { label: 'Add AI opponent and deploy', short: 'Add AI & deploy', target: 'deploy-ai' }
         : { label: 'Join another nation', short: 'Join a nation', target: 'board' },
    });
  const spawns = spawnsOf(lobby.settings);
  if (have > spawns)
    out.push({
      id: 'spawns',
      text: `Map has ${spawns} spawns for ${have} nations`,
      clause: `the map has ${spawns} spawns for ${have} nations`,
      ...(isHost ? { fix: { label: 'Change map', short: 'Change map', target: 'host-map' as const } } : {}),
    });
  for (const p of lobby.players) if (!p.connected) out.push({ id: `offline-${p.id}`, text: `${p.name} is offline` });
  return out;
}

export type CommandSubState = 'no-nation' | 'not-ready' | 'standing-by' | 'blocked' | 'deploying' | 'reconnecting';

export function commandSubState(lobby: LobbyState, self: LobbyPlayer | null, blockers: Blocker[]): CommandSubState {
  if (lobby.phase !== 'waiting') return 'deploying';
  if (!self?.countryId) return 'no-nation';
  if (!self.ready) return 'not-ready';
  if (readiness(lobby).allReady && blockers.length > 0) return 'blocked';
  return 'standing-by';
}

// ---------------------------------------------------------------------------------------------
// Starting alignment
// ---------------------------------------------------------------------------------------------

export interface AlignmentGroup {
  id: string;
  name: string;
  nations: Array<{ countryId: CountryId; slot: number; seats: number; ai: boolean }>;
}
export interface AlignmentVM {
  cap: number;
  groups: AlignmentGroup[];
  solo: Array<{ countryId: CountryId; slot: number; seats: number; ai: boolean }>;
  unaligned: Array<{ countryId: CountryId; slot: number; seats: number; ai: boolean }>;
}

export function alignment(lobby: LobbyState): AlignmentVM | null {
  const p = lobby.blocPreview;
  if (!p) return null;
  const aiSlots = projectedAiSlots(lobby);
  const entry = (countryId: CountryId, slot: number) => ({
    countryId,
    slot,
    seats: lobby.players.filter((x) => x.countryId === countryId).length,
    ai: aiSlots.has(countryId),
  });
  const groups: AlignmentGroup[] = [];
  const solo = [];
  const unaligned = [];
  for (const n of [...p.nations].sort((a, b) => a.slot - b.slot)) {
    if (p.solo.includes(n.countryId)) solo.push(entry(n.countryId, n.slot));
    else if (n.blocId === null) unaligned.push(entry(n.countryId, n.slot));
    else {
      let g = groups.find((x) => x.id === n.blocId);
      if (!g) {
        g = { id: n.blocId, name: BLOCS.find((b) => b.id === n.blocId)?.name ?? n.blocId, nations: [] };
        groups.push(g);
      }
      g.nations.push(entry(n.countryId, n.slot));
    }
  }
  groups.sort((a, b) => BLOCS.findIndex((x) => x.id === a.id) - BLOCS.findIndex((x) => x.id === b.id));
  return { cap: p.cap, groups, solo, unaligned };
}

/**
 * Commanders per starting group (blocs, and every solo / unaligned nation alone); an AI nation counts
 * as one commander (it has no human seats but is a full side). warn: spread > 1.
 */
export function blocBalance(lobby: LobbyState): { warn: boolean; max: number; min: number } {
  const a = alignment(lobby);
  if (!a) return { warn: false, max: 0, min: 0 };
  const weight = (x: { seats: number; ai: boolean }) => (x.ai ? 1 : x.seats);
  const counts = [
    ...a.groups.map((g) => g.nations.reduce((n, x) => n + weight(x), 0)),
    ...a.solo.map(weight),
    ...a.unaligned.map(weight),
  ];
  if (counts.length < 2) return { warn: false, max: counts[0] ?? 0, min: counts[0] ?? 0 };
  const max = Math.max(...counts);
  const min = Math.min(...counts);
  return { warn: max - min > 1, max, min };
}

// ---------------------------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------------------------

export interface ChannelVM {
  key: string;
  channel: ChatChannel;
  label: string;
}

export function channelKey(c: ChatChannel | undefined): string {
  if (c === undefined || c === 'all') return 'all';
  if (c === 'nation' || c === 'presidents') return c;
  return 'chair' in c ? `chair:${c.chair}` : `to:${c.to}`;
}

export function chatChannels(lobby: LobbyState, self: LobbyPlayer | null): ChannelVM[] {
  const out: ChannelVM[] = [{ key: 'all', channel: 'all', label: 'All' }];
  if (!self?.countryId) return out;
  out.push({ key: 'nation', channel: 'nation', label: countryName(self.countryId) });
  if (lobby.settings.theatre) return out; // two sides: 'All' reaches the other one
  for (const id of joinedNations(lobby).keys()) {
    if (id === self.countryId) continue;
    out.push({ key: `to:${id}`, channel: { to: id }, label: `Direct: ${countryName(id)}` });
  }
  return out;
}

/** Everybody else in the room, whether he has spoken or not: each can be muted. */
export const mutable = (lobby: LobbyState, self: LobbyPlayer | null): string[] => [...new Set(lobby.players.filter((p) => p.id !== self?.id).map((p) => p.name))];

/** The nation a chat line was sent from (by its sender's seat), if known. */
export function senderNation(msg: ChatMessage, lobby: LobbyState): CountryId | null {
  return lobby.players.find((p) => p.id === msg.fromId)?.countryId ?? null;
}

/**
 * The channel key under which a line is filed for the reader: 'all', 'nation', or 'to:<other nation>'
 * (a direct line I sent to X, or one X's seats sent to my nation, both file under X).
 */
export function lineKey(msg: ChatMessage, lobby: LobbyState, self: LobbyPlayer | null): string {
  const c = msg.channel;
  if (c === undefined || c === 'all') return 'all';
  if (c === 'nation' || c === 'presidents' || 'chair' in c) return channelKey(c);
  const from = senderNation(msg, lobby);
  if (self?.countryId && from === self.countryId) return `to:${c.to}`;
  return from ? `to:${from}` : `to:${c.to}`;
}

export function lineChannelLabel(msg: ChatMessage, lobby: LobbyState, self: LobbyPlayer | null): { tag: string; tone: 'all' | 'nation' | 'dm' } {
  const c = msg.channel;
  if (c === undefined || c === 'all') return { tag: 'ALL', tone: 'all' };
  if (c === 'nation') return { tag: 'NATION', tone: 'nation' };
  if (c === 'presidents') return { tag: 'PRESIDENTS', tone: 'dm' };
  if ('chair' in c) return { tag: (CHAIR_TITLES[c.chair] ?? 'Chair').toUpperCase(), tone: 'dm' };
  const from = senderNation(msg, lobby);
  if (self?.countryId && from === self.countryId) return { tag: `DM → ${countryName(c.to)}`, tone: 'dm' };
  return { tag: `DM ← ${from ? countryName(from) : countryName(c.to)}`, tone: 'dm' };
}

// ---------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------

/** One vocabulary for alliance modes everywhere (Create briefing, room, Skirmish, Matches, in match). */
export const DIPLOMACY_LABELS: Record<RoomDiplomacy, string> = {
  off: 'Free-for-all',
  open: 'Open diplomacy',
  blocs: 'Starting blocs',
  locked: 'Locked blocs',
};

export function settingsSummary(settings: RoomSettings): string[] {
  return [
    getMapCatalogEntry(settings.mapId).name,
    `Alliances: ${DIPLOMACY_LABELS[settings.diplomacy]}`,
    `${settings.maxSeatsPerNation} ${plural(settings.maxSeatsPerNation, 'seat', 'seats')} / nation`,
    `${settings.maxPlayers} commanders max`,
    `Partners: ${settings.partnerMode === 'bonus' ? 'On' : 'Off'}`,
    `Map events: ${settings.mapEvents ? 'On' : 'Off'}`,
    `AI: ${settings.aiNations.length}`,
  ];
}

/**
 * The solo host's one-line room summary (polish loop 62): map, mode and the AI level. The room's AI
 * nations' levels when it has some, else the level 'Add AI & deploy' would pick (`deployDifficulty`).
 */
export function roomSummaryLine(settings: RoomSettings, deployDifficulty: string): string {
  // Playtest 13: with no AI nations 'AI: Regular' read as an AI already coming.
  const ai = settings.aiNations.length
    ? `AI: ${[...new Set(settings.aiNations.map((n) => aiDifficultyLabel(n.difficulty)))].join('/')}`
    : `${aiDifficultyLabel(deployDifficulty)} AI if alone`;
  return `${getMapCatalogEntry(settings.mapId).name} · ${DIPLOMACY_LABELS[settings.diplomacy]} · ${ai}`;
}

/** A quick-play room's line: no AI wording, since its panel offers Deploy vs AI now. */
export function roomRulesLine(settings: RoomSettings): string {
  return `${getMapCatalogEntry(settings.mapId).name} · ${DIPLOMACY_LABELS[settings.diplomacy]}`;
}

/** Countries the host may add as AI nations: playable, not joined by humans, not already AI. */
export function aiCandidates(lobby: LobbyState): CountryId[] {
  const joined = joinedNations(lobby);
  return PLAYABLE_COUNTRY_IDS.filter((id) => !joined.has(id) && !aiOf(lobby, id));
}

/**
 * D7 "Deploy vs AI": the room's AI line-up plus AI nations of `difficulty` (free playable countries,
 * never a joined one) until the room has minNations nations and the map's spawns allow. The country
 * order is rotated by a hash of the room code, so the opponent varies between rooms (not sim state:
 * the result is a room setting every client receives from the relay).
 */
export function aiToDeploy(lobby: LobbyState, difficulty: AIDifficultyId = 'normal'): AINationSetting[] {
  const out = [...lobby.settings.aiNations];
  const taken = new Set<string>([...lobby.players.map((p) => p.countryId).filter((c): c is CountryId => !!c), ...out.map((n) => n.countryId)]);
  const spawns = spawnsOf(lobby.settings);
  let have = nationCount(lobby);
  const start = parseInt(fnv1a32(lobby.matchId), 16) % PLAYABLE_COUNTRY_IDS.length;
  const order = [...PLAYABLE_COUNTRY_IDS.slice(start), ...PLAYABLE_COUNTRY_IDS.slice(0, start)];
  for (const id of order) {
    if (have >= Math.max(minNations(lobby), 2) || have >= spawns) break;
    if (taken.has(id)) continue;
    out.push({ countryId: id, difficulty });
    taken.add(id);
    have++;
  }
  return out;
}

/** The AI nation of the "Co-op vs AI" create preset: never the nation the host is about to lead. */
export function coopAiNation(hostNation: CountryId): CountryId | null {
  return PLAYABLE_COUNTRY_IDS.find((id) => id !== hostNation) ?? null;
}

/** Largest human seat count of any nation (the seats-per-nation floor). */
export function largestNation(lobby: LobbyState): { countryId: CountryId | null; seats: number } {
  let best: { countryId: CountryId | null; seats: number } = { countryId: null, seats: 0 };
  for (const id of joinedNations(lobby).keys()) {
    const n = lobby.players.filter((p) => p.countryId === id).length;
    if (n > best.seats) best = { countryId: id, seats: n };
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Map markers
// ---------------------------------------------------------------------------------------------

export interface MapMarker {
  slot: number;
  kind: 'human' | 'ai' | 'free';
  countryId: CountryId | null;
  label: string;
}

export function mapMarkers(lobby: LobbyState): MapMarker[] {
  const spawns = spawnsOf(lobby.settings);
  const out: MapMarker[] = [];
  const taken = new Set<number>();
  for (const [id, slot] of joinedNations(lobby)) {
    out.push({ slot, kind: 'human', countryId: id, label: countryName(id) });
    taken.add(slot);
  }
  for (const [id, slot] of projectedAiSlots(lobby)) {
    if (slot === null) continue;
    out.push({ slot, kind: 'ai', countryId: id, label: `${countryName(id)} (AI, projected)` });
    taken.add(slot);
  }
  for (let s = 0; s < spawns; s++) if (!taken.has(s)) out.push({ slot: s, kind: 'free', countryId: null, label: 'Free spawn' });
  return out.sort((a, b) => a.slot - b.slot);
}

/** Joined nations in slot order (the host's reorder list). */
export function slotOrder(lobby: LobbyState): Array<{ countryId: CountryId; slot: number; seats: number }> {
  return [...joinedNations(lobby)]
    .map(([countryId, slot]) => ({ countryId, slot, seats: lobby.players.filter((p) => p.countryId === countryId).length }))
    .sort((a, b) => a.slot - b.slot);
}

/**
 * How the local nation `mine` will see `countryId` when the match starts (playtest 13: DEPLOYING showed
 * slot colours while the match showed you and the enemy by relation). Allies are nations that start in the
 * same bloc group (blocPreview), as the sim allies them at tick 0; everyone else is an enemy.
 */
export function deployRelation(lobby: LobbyState, mine: CountryId | null, countryId: CountryId): 'self' | 'ally' | 'enemy' {
  if (mine !== null && countryId === mine) return 'self';
  const p = lobby.blocPreview;
  if (!p || mine === null || p.solo.includes(mine) || p.solo.includes(countryId)) return 'enemy';
  const blocOfNation = (id: CountryId) => p.nations.find((n) => n.countryId === id)?.blocId ?? null;
  const a = blocOfNation(mine);
  return a !== null && a === blocOfNation(countryId) ? 'ally' : 'enemy';
}

/** Changing nation costs this player something: a teammate left behind, or roles chosen. */
export function leavesSomething(lobby: LobbyState, self: LobbyPlayer | null): boolean {
  return !!self?.countryId && (self.claimedRoles !== 0 || nationSeats(lobby, self.countryId).length > 1);
}

/** The room on the Earth: whose land is lit in which colour, who leads it, and the side of the globe that shows most of it. */
export interface EarthSides {
  mine: CountryId | null;
  rivals: CountryId[];
  allies: CountryId[];
  leaders: Partial<Record<CountryId, string>>;
  /** Longitude and latitude. */
  facing: readonly [number, number];
  /** Nobody else can come: the other nations keep their names to themselves. */
  closed: boolean;
}

/** Degrees north or south the briefing's Earth looks from at most. */
const MOST_TILT = 45;
const tilted = (lat: number) => Math.max(-MOST_TILT, Math.min(MOST_TILT, lat));
/** Degrees the battlefield may lie off the middle of the globe: from about 73 on it is behind the rim, and near it hard to make out. */
const MOST_OFF_MIDDLE = 50;

const D = Math.PI / 180;
/** Degrees between two places. */
const apart = ([lon, lat]: readonly [number, number], [lon2, lat2]: readonly [number, number]) =>
  Math.acos(Math.min(1, Math.sin(lat * D) * Math.sin(lat2 * D) + Math.cos(lat * D) * Math.cos(lat2 * D) * Math.cos((lon - lon2) * D))) / D;

/** `from`, turned towards the battlefield until that is well in sight. */
function turnedTo(field: readonly [number, number], from: readonly [number, number]): readonly [number, number] {
  const east = ((field[0] - from[0] + 540) % 360) - 180;
  const north = tilted(field[1]) - from[1];
  let at = from;
  for (let part = 0.05; part <= 1 && apart(at, field) > MOST_OFF_MIDDLE; part += 0.05) at = [from[0] + east * part, from[1] + north * part];
  return at;
}

export function earthSides(lobby: LobbyState, playerId: PlayerId | null): EarthSides {
  const mine = me(lobby, playerId)?.countryId ?? null;
  const { theatre } = lobby.settings;
  if (theatre) {
    // Both sides are there from the start, with or without people.
    const both = getTheatre(theatre).sides.map((s) => s.countryId);
    const lead = (id: CountryId) => {
      const people = nationSeats(lobby, id);
      const first = id === mine ? 'You' : (people[0]?.name ?? 'Bots');
      return people.length > 1 ? `${first} +${people.length - 1}` : first;
    };
    return { mine, rivals: both.filter((id) => id !== mine), allies: [], leaders: Object.fromEntries(both.map((id) => [id, lead(id)])), facing: battlefieldAt(lobby.settings.mapId), closed: true };
  }
  const taken = [...slotOrder(lobby).map((n) => n.countryId), ...projectedAiSlots(lobby).keys()];
  const others = taken.filter((id) => id !== mine);
  const leaders: EarthSides['leaders'] = {};
  for (const id of taken) {
    const [first, ...rest] = nationSeats(lobby, id);
    if (id === mine) leaders[id] = rest.length ? `You +${rest.length}` : 'You';
    else leaders[id] = first ? `${first.name}${rest.length ? ` +${rest.length}` : ''}` : 'AI';
  }
  // The battlefield weighs as much as all nations together, and where both do not fit it wins.
  const { mapId } = lobby.settings;
  const places = taken.map((id) => getCountryFacts(id)?.capitalLonLat).filter((at) => at !== undefined);
  const field = mapId === WORLD_MAP_ID ? [] : Array<readonly [number, number]>(Math.max(1, places.length)).fill(battlefieldAt(mapId));
  const sum = [0, 0, 0];
  for (const [lon, lat] of [...field, ...places]) {
    sum[0] += Math.cos(lat * D) * Math.cos(lon * D);
    sum[1] += Math.cos(lat * D) * Math.sin(lon * D);
    sum[2] += Math.sin(lat * D);
  }
  const level = Math.hypot(sum[0], sum[1]);
  // From over a pole nobody knows the continents.
  const middle = level < 0.01 ? battlefieldAt(mapId) : ([Math.atan2(sum[1], sum[0]) / D, tilted(Math.atan2(sum[2], level) / D)] as const);
  const facing = mapId === WORLD_MAP_ID ? middle : turnedTo(battlefieldAt(mapId), middle);
  return { mine, rivals: others.filter((id) => deployRelation(lobby, mine, id) === 'enemy'), allies: others.filter((id) => deployRelation(lobby, mine, id) === 'ally'), leaders, facing, closed: false };
}

const BLOC_DISCLAIMER_BASE = 'Starting alignment loosely based on present-day agreements; not a judgement.';

/**
 * The bloc disclaimer for a room's diplomacy mode (polish loop 44: Locked blocs said "Presidents can
 * change alliances", and a free-for-all mentioned alliances at all). `null` = no mode known (the
 * nation primer): the generic "in a match" wording.
 */
export function blocDisclaimer(diplomacy: RoomDiplomacy | null): string {
  if (diplomacy === null) return `${BLOC_DISCLAIMER_BASE} Presidents can change alliances in a battle.`;
  if (diplomacy === 'locked') return `${BLOC_DISCLAIMER_BASE} Alliances are locked for this battle.`;
  if (diplomacy === 'blocs' || diplomacy === 'open') return `${BLOC_DISCLAIMER_BASE} Presidents can change alliances in the battle.`;
  return BLOC_DISCLAIMER_BASE;
}

/**
 * True once the server's settings carry every field of a sent UPDATE_SETTINGS patch (polish loop 59):
 * another player's LOBBY_STATE (a nation pick, a ready toggle) arriving first must not settle the host's
 * edit, or the picker jumped back to the old value under an 'Applied' flash.
 */
export function settingsApplied(server: RoomSettings, sent: Partial<RoomSettings>): boolean {
  return (Object.keys(sent) as (keyof RoomSettings)[]).every((k) => JSON.stringify(server[k]) === JSON.stringify(sent[k]));
}

/** A room that closed while the link was down (the relay restarted): what the Play page can offer back. */
export interface LostRoom {
  code: string;
  /** The room's settings when this tab hosted it ("Reopen with the same settings"); null for a guest. */
  settings: RoomSettings | null;
}

/** The lost-room offer for the room this tab held (playtest 12: the host had to redo every setting by hand). */
export function lostRoomOffer(held: LobbyState | null, heldPlayerId: string | null): LostRoom | null {
  if (!held) return null;
  return { code: held.matchId, settings: heldPlayerId !== null && held.hostId === heldPlayerId ? held.settings : null };
}

/** Whether a LOBBY_STATE answers the pending action: a sent settings patch waits until it is applied. */
export function lobbyStateSettles(pending: string | null, sentSettings: Partial<RoomSettings> | null, server: RoomSettings): boolean {
  return pending !== 'settings' || sentSettings === null || settingsApplied(server, sentSettings);
}

/** A leave's chosen destination, kept with the room it was chosen in (see leaveDestination). */
export interface LeaveChoice {
  to: '/' | '/play';
  matchId: string | null;
}

/**
 * Where the lobby goes once the room is gone (polish loop 67). 'Leave for HQ' applies only to the room
 * it was pressed in: the cached lobby route kept '/' for later room losses, which skipped the Play
 * page's lost-room notice and its rejoin of the host's reopened room. `lastRoom`: the room just gone.
 */
export function leaveDestination(choice: LeaveChoice | null, lastRoom: string | null): '/' | '/play' {
  return choice && choice.matchId === lastRoom ? choice.to : '/play';
}
