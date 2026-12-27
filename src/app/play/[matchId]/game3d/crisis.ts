/**
 * World Crisis as the render modules see it: what the local side may know of the air, the sea lanes and the neighbours,
 * read from `sim.theatreView` and from nothing else (docs/theatre-design.md, section 15). Null in any other match.
 */

import type { FlightKind, GrantLevel, TheatreDefinition } from '@/config/theatre';
import { THEATRE_UNITS } from '@/config/theatre/forces';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { Entity, Simulation } from '@/engine';
import type { TheatreNews } from '@/engine/theatre/news';
import type { EntityId, PlayerId, TilePos } from '@/shared/types';
import { lastLeg, strikes } from './flightPath';

/** A group in the air. Its place is worked out from the leg it flies (flightPath.ts). */
export interface CrisisFlight {
  readonly id: number;
  readonly kind: FlightKind;
  readonly side: number;
  readonly count: number;
  readonly phase: 'ready' | 'out' | 'loiter' | 'back';
  /** This leg in subtiles, and its ticks. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly legStart: number;
  readonly legEnd: number;
  readonly target: TilePos;
}
/** One round of air defence against a flight, at the place of the flight. */
export interface Intercept {
  readonly tick: number;
  readonly batteryId: EntityId;
  readonly flightId: number;
  readonly x: number;
  readonly y: number;
  readonly hit: boolean;
}
export interface Minefield {
  readonly id: number;
  readonly side: number;
  readonly x: number;
  readonly y: number;
  readonly left: number;
}
export interface Contact {
  readonly id: EntityId;
  readonly x: number;
  readonly y: number;
  readonly tick: number;
  readonly typeId: string;
  readonly hpPct: number;
  /** A base that has stood since the start: everybody knows where. */
  readonly site: boolean;
}
export interface Crew {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly untilTick: number;
}

/** A place an own strike comes down on: for some seconds before and after, the picture of it is taken by what looks after the strike. */
export interface StruckPlace {
  /** Its middle, in tiles. */
  readonly x: number;
  readonly z: number;
  readonly fromTick: number;
  untilTick: number;
  /** The blow itself, as far as it has fallen; -1 before it. */
  blowTick: number;
  /** The launcher last seen there; null for any other target. */
  launcher: EntityId | null;
  /** The blow fell and that launcher was not there any more. */
  missed: boolean;
}

/** What the rules of flights and operations add to the view. A match whose rules have none of it draws none. */
interface LaterView {
  readonly flights: readonly CrisisFlight[];
  readonly contacts: readonly Contact[];
  readonly crews: readonly Crew[];
  readonly minefields: readonly Minefield[];
}
interface LaterQueries {
  getIntercepts(sinceTick: number): readonly Intercept[];
}

export interface CrisisFrame {
  readonly def: TheatreDefinition;
  readonly side: 0 | 1;
  readonly states: readonly { readonly id: string; readonly name: string; readonly standing: readonly [number, number]; readonly grant: readonly [GrantLevel, GrantLevel] }[];
  readonly lanes: readonly { readonly id: string; readonly name: string; readonly closed: readonly [boolean, boolean]; /** The warships known to be in it, by side. */ readonly forces?: readonly [{ readonly ships: number }, { readonly ships: number }] }[];
  readonly flights: readonly CrisisFlight[];
  /** What was last known of the enemy where nothing of his is in sight now (liveContacts). */
  readonly contacts: readonly Contact[];
  readonly crews: readonly Crew[];
  readonly minefields: readonly Minefield[];
  /** Of the last INTERCEPT_TICKS, against flights the side knows. */
  readonly intercepts: readonly Intercept[];
  /** Where own strikes come down now: the ground is shown in full light there, with nothing on it that the side does not know of. */
  readonly struck: readonly StruckPlace[];
  /** What the side has been told lately. */
  readonly news: readonly TheatreNews[];
}

export const INTERCEPT_TICKS = 40;
/** Ticks before and after an own blow for which its place is in the light. */
const STRUCK = { before: 110, after: 260 } as const;
const LAUNCHERS: ReadonlySet<string> = new Set(['ballistic_launcher', 'cruise_launcher', 'drone_launcher']);
/** Tiles between the place of a strike and what stood there. */
const STOOD = 2;
const stoodAt = (c: Contact, x: number, y: number): boolean => Math.hypot(c.x - x, c.y - y) < STOOD;
const NONE: readonly never[] = [];

/** So near to a ship in sight a ship last seen there is taken for the same one, in tiles: about the length of a large one. */
const SAME_SHIP = 4;
const isShip = (typeId: string): boolean => (THEATRE_UNITS as Readonly<Record<string, { category: string } | undefined>>)[typeId]?.category === 'naval';

/** Contacts still to be drawn beside what is in sight: not the units that are seen themselves, and no ship where a live one of theirs lies. */
export function liveContacts(contacts: readonly Contact[], units: readonly Pick<Entity, 'id' | 'ownerId' | 'naval' | 'x' | 'y'>[], foe: PlayerId): readonly Contact[] {
  const seen = units.filter((e) => e.ownerId === foe);
  if (!seen.length) return contacts;
  return contacts.filter((c) => c.site || !seen.some((e) => e.id === c.id || (e.naval && isShip(c.typeId) && Math.hypot(e.x / SUBTILES_PER_TILE - c.x - 0.5, e.y / SUBTILES_PER_TILE - c.y - 0.5) < SAME_SHIP)));
}

export class CrisisLists {
  /** Launchers a blow did not find where they were last seen, and its tick. */
  private readonly gone = new Map<EntityId, number>();
  /** The tick at which each flight was last known to the local side. */
  private readonly known = new Map<number, number>();
  private readonly places = new Map<string, StruckPlace>();
  private newsTick = -1;

  /** `units`: those in sight. */
  read(sim: Simulation, nationId: PlayerId, units: readonly Entity[]): CrisisFrame | null {
    const view: (NonNullable<ReturnType<Simulation['theatreView']>> & Partial<LaterView>) | null = sim.theatreView(nationId);
    if (!view) return null;
    const flights = view.flights ?? NONE;
    for (const f of flights) this.known.set(f.id, view.tick);
    for (const [id, tick] of this.known) if (view.tick - tick > INTERCEPT_TICKS) this.known.delete(id);
    const contacts = view.contacts ?? NONE;
    this.strikes(flights, view.news, view.side, view.tick, contacts);
    // Where a blow showed that nobody was there, the picture of him goes until he is seen again.
    const left = contacts.filter((c) => c.tick >= (this.gone.get(c.id) ?? -1));
    const queries: Simulation & Partial<LaterQueries> = sim;
    return {
      def: view.def,
      side: view.side,
      states: view.states,
      lanes: view.lanes,
      flights,
      contacts: liveContacts(left, units, sim.state.players[1 - view.side].id),
      crews: view.crews ?? NONE,
      struck: [...this.places.values()].filter((p) => p.fromTick <= view.tick),
      news: view.news,
      minefields: view.minefields ?? NONE,
      intercepts: queries.getIntercepts?.(view.tick - INTERCEPT_TICKS).filter((i) => this.known.has(i.flightId)) ?? NONE,
    };
  }

  private strikes(flights: readonly CrisisFlight[], news: readonly TheatreNews[], side: number, tick: number, contacts: readonly Contact[]): void {
    const { places } = this;
    for (const f of flights) {
      if (f.side !== side || f.phase !== 'out' || !strikes(f.kind) || !lastLeg(f)) continue;
      const key = `${f.target.x}/${f.target.y}`;
      const p = places.get(key);
      if (p) p.untilTick = Math.max(p.untilTick, f.legEnd + STRUCK.after);
      else places.set(key, { x: f.target.x + 0.5, z: f.target.y + 0.5, fromTick: f.legEnd - STRUCK.before, untilTick: f.legEnd + STRUCK.after, blowTick: -1, launcher: contacts.find((c) => LAUNCHERS.has(c.typeId) && stoodAt(c, f.target.x, f.target.y))?.id ?? null, missed: false });
    }
    for (const n of news) {
      if (n.kind !== 'impact' || n.side !== side || n.tick <= this.newsTick || n.x === undefined || n.y === undefined) continue;
      for (const p of places.values()) if (Math.hypot(p.x - n.x - 0.5, p.z - n.y - 0.5) < 2) p.blowTick = n.tick;
    }
    // What a strike hits is seen again in that tick; what it misses stays as it was last seen.
    for (const p of places.values()) {
      if (p.missed || p.launcher === null || p.blowTick < 0) continue;
      const c = contacts.find((o) => o.id === p.launcher && o.tick < p.blowTick);
      if (!c) continue;
      p.missed = true;
      // Seen somewhere else before the blow fell, it stays drawn there.
      if (stoodAt(c, p.x - 0.5, p.z - 0.5)) this.gone.set(c.id, p.blowTick);
    }
    this.newsTick = tick;
    for (const [key, p] of places) if (tick > p.untilTick) places.delete(key);
  }
}
