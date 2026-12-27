/**
 * Local contacts (docs/player-flows.md section 5, D10): recent squadmates and pinned call signs in
 * `rts.contacts.v1`. Names only: there are no accounts or presence. Never sent anywhere.
 */
import { isPlayableCountryId } from '@/config/countries';
import type { CountryId } from '@/shared/types';
import { sanitizeCallSign } from './callSign';
import { isObject, localStore, validTime } from './localStore';

export const CONTACTS_KEY = 'rts.contacts.v1';
export const RECENT_MAX = 30;
export const PINNED_MAX = 50;

export interface RecentContact {
  name: string;
  lastSeen: number;
  lastNation: CountryId | null;
}
export interface PinnedContact {
  name: string;
  pinnedAt: number;
  note?: string;
}
export interface Contacts {
  recent: RecentContact[];
  pinned: PinnedContact[];
}

const EMPTY: Contacts = { recent: [], pinned: [] };

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** One entry per name: lists key their rows by it. */
const onceNamed = (r: { name: string }, i: number, all: readonly { name: string }[]) => r.name !== '' && all.findIndex((x) => same(x.name, r.name)) === i;

function validate(raw: unknown): Contacts | null {
  if (!isObject(raw)) return null;
  const recent = (Array.isArray(raw.recent) ? raw.recent.slice(0, 500) : [])
    .filter(isObject)
    .map((r) => ({
      name: sanitizeCallSign(r.name),
      lastSeen: validTime(r.lastSeen),
      lastNation: typeof r.lastNation === 'string' && isPlayableCountryId(r.lastNation) ? r.lastNation : null,
    }))
    .filter(onceNamed)
    .slice(0, RECENT_MAX);
  const pinned = (Array.isArray(raw.pinned) ? raw.pinned.slice(0, 500) : [])
    .filter(isObject)
    .map((r) => ({
      name: sanitizeCallSign(r.name),
      pinnedAt: validTime(r.pinnedAt),
      ...(typeof r.note === 'string' ? { note: r.note.slice(0, 80) } : {}),
    }))
    .filter(onceNamed)
    .slice(0, PINNED_MAX);
  return { recent, pinned };
}

export const contactsStore = localStore<Contacts>(CONTACTS_KEY, () => ({ recent: [], pinned: [] }), validate);

export const loadContacts = (): Contacts => contactsStore.get();
export const subscribeContacts = contactsStore.subscribe;
export const getServerContacts = (): Contacts => EMPTY;
export const clearContacts = () => contactsStore.set({ recent: [], pinned: [] });

export function isPinned(name: string): boolean {
  return contactsStore.get().pinned.some((p) => same(p.name, name));
}

export function pin(name: string, note?: string) {
  const n = sanitizeCallSign(name);
  if (!n) return;
  contactsStore.update((c) =>
    c.pinned.some((p) => same(p.name, n))
      ? c
      : { ...c, pinned: [{ name: n, pinnedAt: Date.now(), ...(note ? { note } : {}) }, ...c.pinned].slice(0, PINNED_MAX) },
  );
}

export function unpin(name: string) {
  contactsStore.update((c) => ({ ...c, pinned: c.pinned.filter((p) => !same(p.name, name)) }));
}

/** What remove() took out, with each entry's list position, for restore() (an Undo). */
export interface RemovedContact {
  recent: { entry: RecentContact; index: number } | null;
  pinned: { entry: PinnedContact; index: number } | null;
}

/** Forget a name everywhere. Returns what was removed (null when the name was not listed). */
export function remove(name: string): RemovedContact | null {
  const c = contactsStore.get();
  const ri = c.recent.findIndex((r) => same(r.name, name));
  const pi = c.pinned.findIndex((p) => same(p.name, name));
  if (ri < 0 && pi < 0) return null;
  contactsStore.update((cur) => ({ recent: cur.recent.filter((r) => !same(r.name, name)), pinned: cur.pinned.filter((p) => !same(p.name, name)) }));
  return { recent: ri < 0 ? null : { entry: c.recent[ri], index: ri }, pinned: pi < 0 ? null : { entry: c.pinned[pi], index: pi } };
}

/** Undo a remove(): each entry goes back where it was, unless the name is listed there again by now. */
export function restore(removed: RemovedContact) {
  const insert = <T extends { name: string }>(list: T[], back: { entry: T; index: number } | null, max: number): T[] => {
    if (!back || list.some((x) => same(x.name, back.entry.name))) return list;
    const next = [...list];
    next.splice(Math.min(back.index, next.length), 0, back.entry);
    return next.slice(0, max);
  };
  contactsStore.update((c) => ({ recent: insert(c.recent, removed.recent, RECENT_MAX), pinned: insert(c.pinned, removed.pinned, PINNED_MAX) }));
}

/** Seen in a match (other humans only; the caller filters out the local player). */
export function touchRecent(people: ReadonlyArray<{ name: string; countryId: CountryId | null }>, at = Date.now()) {
  const fresh = people
    .map((p) => ({ name: sanitizeCallSign(p.name), lastSeen: at, lastNation: p.countryId && isPlayableCountryId(p.countryId) ? p.countryId : null }))
    // Two seats may share a call sign: keep one entry per name (lists key their rows by name).
    .filter((p, i, all) => p.name && all.findIndex((x) => same(x.name, p.name)) === i);
  if (!fresh.length) return;
  contactsStore.update((c) => ({
    ...c,
    recent: [...fresh, ...c.recent.filter((r) => !fresh.some((f) => same(f.name, r.name)))].slice(0, RECENT_MAX),
  }));
}
