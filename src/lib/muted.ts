/**
 * Players this browser does not want to hear; nobody is told. In a room a person is known by the id of the seat, so another with the
 * same call sign is still heard; the name is kept on this device for later matches, where the ids are new.
 */
import { localStore } from './localStore';

const KEPT = 100;
export const mutedStore = localStore<readonly string[]>('rts:muted', () => [], (raw) => (Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string').slice(-KEPT) : null));

/** The choices made in the present room: by seat, and the names that were muted for a seat there. */
let room: string | null = null;
const seats = new Map<string, boolean>();
const names = new Set<string>();

/** Another room has other seats. */
export function mutesInRoom(code: string): void {
  if (code === room) return;
  room = code;
  seats.clear();
  names.clear();
}

export function isMuted(name: string, id: string | null = null): boolean {
  const chosen = id === null ? undefined : seats.get(id);
  return chosen ?? (mutedStore.get().includes(name) && (id === null || !names.has(name)));
}

export function toggleMuted(name: string, id: string | null = null): void {
  const on = !isMuted(name, id);
  const others = mutedStore.get().filter((n) => n !== name);
  if (id !== null) {
    if (on && others.length === mutedStore.get().length) names.add(name);
    seats.set(id, on);
  }
  if (!on) names.delete(name);
  mutedStore.set(on ? [...others, name].slice(-KEPT) : others);
}
