/**
 * What a World Crisis room does differently from any other (docs/theatre-design.md, section 4), as far as it needs no
 * connection. server/relay.ts keeps the rooms and calls these.
 */
import { ALL_CHAIRS, CHAIR_ORDER, PEOPLE_PER_SIDE, cabinetRoles, firstOffered } from '../src/config/theatre/chairs';
import { CRISIS_MAX_PLAYERS, THEATRES, isTheatreId, type TheatreDefinition } from '../src/config/theatre';
import { countRoles } from '../src/shared/roles';
import { TICK_RATE_HZ, type CountryId, type LobbyPlayer, type RoomSettings } from '../src/shared/types';

/** A dropped person's chairs go to the bots after this long: fifteen others wait meanwhile. */
export const CRISIS_GRACE_MS = 3_000;
/** How long a seat that has played may stay silent; one that still loads gets the ordinary time. */
export const CRISIS_STALL_MS = 5_000;
/** The same for a line that has broken twice, and for a page that has frozen before. */
const SHAKY_STALL_MS = 2_000;
const FROZEN_STALL_MS = 1_000;
/** From this break on a seat gets no grace, and its person plays again only after a while that trebles each time. */
const PROBATION_FROM_BREAK = 3;
const PROBATION_MS = 30_000;

/** A seat may keep the others waiting this long within the window; then the bots take its chairs. */
const PACE_WINDOW_MS = 20_000;
const MOST_HELD_MS = 4_000;
/** The same while its page still warms up, and for a line that has been too slow before. */
const WARM_UP_MS = 30_000;
const MOST_HELD_WARMING_MS = 8_000;
const MOST_HELD_AGAIN_MS = 2_000;
/** A line that was too slow must answer in time for this long before the match counts on it again. */
const TRIAL_MS = 10_000;
/** Of the answers in a trial: how many must come, and how many may be late. */
const TRIAL_ANSWERS = (TRIAL_MS / 1000) * TICK_RATE_HZ * 0.75;
const TRIAL_LATE = (TRIAL_MS / 1000) * TICK_RATE_HZ * 0.1;
/** An answer is late this many ticks behind the match, or this many behind the quickest one. */
export const TRIAL_BEHIND = 10;
const TRIAL_SPREAD = 2;

/** How one person's connection has held in a match. */
export interface Line {
  /** Times it was lost, frozen pages included. */
  breaks: number;
  /** The page once stood still with its connection open. */
  stalled: boolean;
  /** The page once answered so slowly that the match went on without it. */
  slow: boolean;
  /** Until then the bots keep his chairs and nobody waits for him. */
  freeAt: number;
  /** Of `breaks`: those of somebody else at his address. They cost him time, but nobody removes him for them. */
  inherited: number;
  /** What is left of the patience of the others, shared by everybody at one address. */
  credit: Credit;
}

/**
 * How long one address may still keep the others waiting in this match, whatever way it finds to do so: a silent page, a lost
 * socket, a reconnect that never catches up, leaving and joining again. It comes back slowly.
 */
export interface Credit {
  ms: number;
  at: number;
  /** Times it was used up. */
  spent: number;
}
const CREDIT_MS = 5_000;
const CREDIT_REFILL = 1 / 120;
/** An ordinary page stands still for a moment now and then: so much of each wait is free, until the line was too slow once. */
const FREE_HOLD_MS = 1_000;
/** What a line that was too slow has when the match counts on it again. */
const CREDIT_AGAIN_MS = 2_000;
export const newCredit = (at: number): Credit => ({ ms: CREDIT_MS, at, spent: 0 });
export const newLine = (credit: Credit): Line => ({ breaks: 0, stalled: false, slow: false, freeAt: 0, inherited: 0, credit });

/** The others have now waited `total` ms for one tick of this line, of which `before` are already counted. True: their patience is used up. */
export function chargeCredit(line: Line, at: number, total: number, before: number): boolean {
  const { credit } = line;
  const free = line.slow ? 0 : FREE_HOLD_MS;
  const ms = Math.max(0, total - free) - Math.max(0, before - free);
  credit.ms = Math.min(CREDIT_MS, credit.ms + Math.max(0, at - credit.at) * CREDIT_REFILL);
  credit.at = at;
  if (ms <= 0) return false;
  credit.ms = Math.max(0, credit.ms - ms);
  if (credit.ms === 0) spendCredit(line);
  return credit.ms === 0;
}
/** Nobody waits any longer for this line. */
export function spendCredit(line: Line): void {
  line.credit.ms = 0;
  line.credit.spent++;
  line.slow = true;
}
/** It plays again after it was put aside. */
export const renewCredit = (line: Line): void => {
  if (line.credit.ms === 0) line.credit.ms = CREDIT_AGAIN_MS;
};
/** The line of somebody new from an address where the patience of the others was used up before: he starts where that left off. */
export function inheritLine(credit: Credit, at: number): Line {
  const line = newLine(credit);
  line.breaks = line.inherited = credit.spent;
  line.slow = line.stalled = credit.spent > 0;
  line.freeAt = at + probationMs(line);
  return line;
}
/** He joins again: leaving is no way around the time he must wait after a line that failed. */
export function rejoinLine(line: Line, at: number): void {
  line.breaks = Math.max(line.breaks, line.credit.spent);
  line.freeAt = Math.max(line.freeAt, at + probationMs(line));
}
/** He himself held the match up again and again. */
export const failedOften = (line: Line | undefined): boolean => line !== undefined && line.breaks - line.inherited >= PROBATION_FROM_BREAK;

/** Somebody in a room, whatever seat and connection he has: what he did stays with him when he leaves and comes back. */
export interface Person {
  /** Public: how the other clients know him (LobbyPlayer.person). */
  readonly tag: string;
  readonly line: Line;
  /** When he wrote, marked the map, and came or went. */
  readonly chat: number[];
  readonly marks: number[];
  readonly moves: number[];
  /** What he may still add to the tick log. */
  readonly orders: OrderBudget;
}

/** What a person may add to the history of a crisis, which whoever joins or reloads must replay: a burst, and so much a second. */
export interface OrderBudget {
  bytes: number;
  at: number;
}
const ORDER_BURST_BYTES = 128 * 1024;
const ORDER_BYTES_PER_S = 4 * 1024;
export const newOrderBudget = (at: number): OrderBudget => ({ bytes: ORDER_BURST_BYTES, at });
export function takeOrderBytes(b: OrderBudget, at: number, bytes: number): boolean {
  b.bytes = Math.min(ORDER_BURST_BYTES, b.bytes + (Math.max(0, at - b.at) * ORDER_BYTES_PER_S) / 1000);
  b.at = at;
  if (bytes > b.bytes) return false;
  b.bytes -= bytes;
  return true;
}

/** How long the others wait for a lost connection. */
export const crisisGrace = (line: Line | undefined, usualMs: number): number => (line && (line.stalled || line.slow || line.breaks >= PROBATION_FROM_BREAK) ? 0 : usualMs);
/** How long the others wait for a silent page. */
export const crisisPatience = (line: Line | undefined, usualMs: number): number =>
  Math.min(usualMs, line?.stalled ? FROZEN_STALL_MS : line?.slow || (line?.breaks ?? 0) >= PROBATION_FROM_BREAK - 1 ? SHAKY_STALL_MS : usualMs);
/** How long somebody who comes back must stay before the match counts on him again. */
export const probationMs = (line: Line | undefined): number => (!line || line.breaks < PROBATION_FROM_BREAK ? 0 : PROBATION_MS * 3 ** Math.min(6, line.breaks - PROBATION_FROM_BREAK));

/** How well one seat keeps up while the match counts on it. */
export interface Pace {
  /** When it began to play. */
  since: number;
  /** How long the others waited for it: when, and for how many ms. */
  held: { at: number; ms: number }[];
}
/** The others have waited `ms` for this seat. True: too long, the match goes on without it. */
export function heldTooLong(pace: Pace, line: Line | undefined, at: number, ms: number): boolean {
  pace.held.push({ at, ms });
  while (pace.held[0].at <= at - PACE_WINDOW_MS) pace.held.shift();
  const most = line?.slow ? MOST_HELD_AGAIN_MS : at - pace.since < WARM_UP_MS ? MOST_HELD_WARMING_MS : MOST_HELD_MS;
  return pace.held.reduce((sum, h) => sum + h.ms, 0) > most;
}

/** The answers of a line that was too slow, while nobody waits for it. */
export interface Trial {
  since: number;
  answers: number;
  late: number;
  /** The quickest answer, in ticks behind the match. */
  best: number;
}
export const newTrial = (at: number): Trial => ({ since: at, answers: 0, late: 0, best: Infinity });
/**
 * One more answer, so many ticks behind. True: it has kept pace long enough to play again. A steady distance is the length of the
 * line and costs nobody anything; a page that stops and runs answers now early, now late, and one that is too slow ever later.
 */
export function passesTrial(trial: Trial, at: number, behind: number): boolean {
  trial.answers++;
  trial.best = Math.min(trial.best, behind);
  if (behind > TRIAL_BEHIND || behind > trial.best + TRIAL_SPREAD) trial.late++;
  const over = at - trial.since >= TRIAL_MS;
  if (over && trial.answers >= TRIAL_ANSWERS && trial.late <= TRIAL_LATE) return true;
  if (over || trial.late > TRIAL_LATE) Object.assign(trial, newTrial(at));
  return false;
}

/** Of so many other people (one for each address: extra tabs are no extra voices), how many must ask before somebody is removed from a running crisis. `bad`: his line holds the match up. */
export const votesNeeded = (others: number, bad: boolean): number => (bad && others === 1 ? 1 : Math.max(2, Math.floor(others / 2) + 1));
/** From so many people on a side the host of a public room needs a second voice from it to remove one of them. */
export const CABINET_VOTE_FROM = 3;

/** The maps that belong to a theatre: no other room may choose them. The test field stands on an ordinary map. */
const THEATRE_MAPS: ReadonlySet<string> = new Set(Object.values(THEATRES).filter((d) => d.id !== 'proving').map((d) => d.mapId));
export const isTheatreMap = (mapId: string): boolean => THEATRE_MAPS.has(mapId);

/** The theatre a client asked for, or null when there is no such theatre for players. */
export function crisisTheatre(raw: unknown, testTheatres: boolean): TheatreDefinition | null {
  if (!isTheatreId(raw) || (raw === 'proving' && !testTheatres)) return null;
  return THEATRES[raw] ?? null;
}

/** The settings of a crisis room: the theatre decides everything but who may find it. */
export function crisisSettings(def: TheatreDefinition, from: Pick<RoomSettings, 'listed' | 'quickPlay'>): RoomSettings {
  return {
    maxPlayers: CRISIS_MAX_PLAYERS,
    mapId: def.mapId,
    diplomacy: 'off',
    aiNations: [],
    maxSeatsPerNation: PEOPLE_PER_SIDE,
    partnerMode: 'off',
    mapEvents: false,
    listed: from.listed,
    quickPlay: from.quickPlay,
    theatre: def.id,
  };
}

/** The side a person joins: the wished one if it has room, without a wish the one with fewer people (ties: the first). */
export function sideFor(def: TheatreDefinition, players: readonly LobbyPlayer[], wish: unknown, hasRoom: (countryId: CountryId) => boolean): CountryId | null {
  const sides = def.sides.map((s) => s.countryId);
  if (sides.includes(wish as CountryId)) return hasRoom(wish as CountryId) ? (wish as CountryId) : null;
  const people = (c: CountryId) => players.filter((p) => p.countryId === c).length;
  return sides.filter(hasRoom).sort((a, b) => people(a) - people(b))[0] ?? null;
}

/**
 * The chairs one side's people will start with, in join order. While somebody would be left without a chair, the person who
 * claimed most gives one up, the first of CHAIR_OFFER, as he would to somebody who joins the running match.
 */
export function settleChairs(people: readonly LobbyPlayer[]): number[] {
  const short = () => countRoles(people.reduce((m, p) => m | p.claimedRoles, 0)) + people.filter((p) => p.claimedRoles === 0).length > CHAIR_ORDER.length;
  for (const p of people) p.claimedRoles &= ALL_CHAIRS;
  while (short()) {
    const most = people.reduce((a, b) => (countRoles(b.claimedRoles) >= countRoles(a.claimedRoles) ? b : a));
    most.claimedRoles &= ~firstOffered(most.claimedRoles);
  }
  return cabinetRoles(people.map((p) => p.claimedRoles)).people;
}
