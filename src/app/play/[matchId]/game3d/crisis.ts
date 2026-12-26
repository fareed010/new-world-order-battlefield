/**
 * World Crisis as the render modules see it: what the local side may know of the air, the sea lanes and the neighbours,
 * read from `sim.theatreView` and from nothing else (docs/theatre-design.md, section 15). Null in any other match.
 */

import type { FlightKind, GrantLevel, TheatreDefinition } from '@/config/theatre';
import type { Simulation } from '@/engine';
import type { TheatreNews } from '@/engine/theatre/news';
import type { EntityId, PlayerId, TilePos } from '@/shared/types';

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
  readonly lanes: readonly { readonly id: string; readonly name: string; readonly closed: readonly [boolean, boolean] }[];
  readonly flights: readonly CrisisFlight[];
  readonly contacts: readonly Contact[];
  readonly crews: readonly Crew[];
  readonly minefields: readonly Minefield[];
  /** Of the last INTERCEPT_TICKS, against flights the side knows. */
  readonly intercepts: readonly Intercept[];
  /** What the side has been told lately. */
  readonly news: readonly TheatreNews[];
}

export const INTERCEPT_TICKS = 40;
const NONE: readonly never[] = [];

export class CrisisLists {
  /** The tick at which each flight was last known to the local side. */
  private readonly known = new Map<number, number>();

  read(sim: Simulation, nationId: PlayerId): CrisisFrame | null {
    const view: (NonNullable<ReturnType<Simulation['theatreView']>> & Partial<LaterView>) | null = sim.theatreView(nationId);
    if (!view) return null;
    const queries: Simulation & Partial<LaterQueries> = sim;
    const flights = view.flights ?? NONE;
    for (const f of flights) this.known.set(f.id, view.tick);
    for (const [id, tick] of this.known) if (view.tick - tick > INTERCEPT_TICKS) this.known.delete(id);
    return {
      def: view.def,
      side: view.side,
      states: view.states,
      lanes: view.lanes,
      flights,
      contacts: view.contacts ?? NONE,
      crews: view.crews ?? NONE,
      news: view.news,
      minefields: view.minefields ?? NONE,
      intercepts: queries.getIntercepts?.(view.tick - INTERCEPT_TICKS).filter((i) => this.known.has(i.flightId)) ?? NONE,
    };
  }
}
