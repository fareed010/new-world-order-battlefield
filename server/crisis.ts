/**
 * What a World Crisis room does differently from any other (docs/theatre-design.md, section 4), as far as it needs no
 * connection. server/relay.ts keeps the rooms and calls these.
 */
import { ALL_CHAIRS, CHAIR_ORDER, PEOPLE_PER_SIDE, cabinetRoles, firstOffered } from '../src/config/theatre/chairs';
import { CRISIS_MAX_PLAYERS, THEATRES, isTheatreId, type TheatreDefinition } from '../src/config/theatre';
import { countRoles } from '../src/shared/roles';
import type { CountryId, LobbyPlayer, RoomSettings } from '../src/shared/types';

/** A dropped person's chairs go to the bots after this long: fifteen others wait meanwhile. */
export const CRISIS_GRACE_MS = 3_000;
/** From this drop on a seat gets no grace at all, so that one bad line cannot keep stopping the match. */
export const CRISIS_LAST_GRACE_DROP = 3;
/** How long a seat that has played may stay silent; one that still loads gets the ordinary time. */
export const CRISIS_STALL_MS = 6_000;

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
