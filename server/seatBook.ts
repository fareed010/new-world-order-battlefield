/**
 * What a room remembers about its seats. In a running World Crisis a seat changes hands, and whatever stays behind meets the
 * newcomer: votes against the one before him, his slow line, his spent budget. So a fact is written down in one of two ways:
 *
 * - about whoever sits there: `book.map()` or `book.set()`, `book.maps()` for one a tick, `book.pairs()` for what they say about each other. All of them are emptied for the
 *   seat by `book.newPerson(seat)`, which is called when somebody else takes it. There is no list to add a new one to.
 * - about the seat itself, whoever sits there: `SeatMap`, `SeatSet`. This is the exception; say why where it is declared.
 *
 * What goes with a person to another seat (limits on talk, the state of his line) belongs in `Person` (crisis.ts).
 * ESLint refuses a plain `Map<PlayerId, …>` or `Set<PlayerId>` in `Room` (eslint.config.mjs).
 */
import type { PlayerId } from '../src/shared/types';

export type SeatMap<T> = Map<PlayerId, T>;
export type SeatSet = Set<PlayerId>;
/** Nations are named by ids of the same type as seats. */
export type NationSet = Set<PlayerId>;

/** Only a SeatBook makes these: a plain Map does not fit, as the book would not know of it. */
declare const KEPT: unique symbol;
export type PersonMap<T> = Map<PlayerId, T> & { readonly [KEPT]: true };
export type PersonSet = Set<PlayerId> & { readonly [KEPT]: true };
export type PersonMaps<K, T extends { delete(seat: PlayerId): boolean }> = Map<K, T> & { readonly [KEPT]: true };

export class SeatBook {
  private readonly forgets: ((seat: PlayerId) => void)[] = [];

  map<T>(): PersonMap<T> {
    const m = new Map<PlayerId, T>();
    this.forgets.push((seat) => m.delete(seat));
    return m as PersonMap<T>;
  }

  set(): PersonSet {
    const s = new Set<PlayerId>();
    this.forgets.push((seat) => s.delete(seat));
    return s as PersonSet;
  }

  /** One map or set of people for each key: a tick, or the seat a vote is about. */
  maps<K, T extends { delete(seat: PlayerId): boolean }>(): PersonMaps<K, T> {
    const all = new Map<K, T>();
    this.forgets.push((seat) => {
      for (const m of all.values()) m.delete(seat);
    });
    return all as PersonMaps<K, T>;
  }

  /** What people say about people: forgotten with either of the two. */
  pairs(): PersonMap<Set<PlayerId>> {
    const all = this.map<Set<PlayerId>>();
    this.forgets.push((seat) => {
      for (const s of all.values()) s.delete(seat);
    });
    return all;
  }

  /** Somebody else sits here now: nothing of the one before is left. */
  newPerson(seat: PlayerId): void {
    for (const forget of this.forgets) forget(seat);
  }
}
