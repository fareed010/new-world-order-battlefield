/**
 * Players this browser does not want to hear; nobody is told. In a room a person is known by LobbyPlayer.person, so another with the
 * same call sign, or on the same seat later, is still heard; the name is kept on this device for later matches, where the ids are new.
 */
import { localStore } from './localStore';

const KEPT = 100;
export const mutedStore = localStore<readonly string[]>('rts:muted', () => [], (raw) => (Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string').slice(-KEPT) : null));

/** The choices made in the present room: by person, and the names that were muted for a person there. */
let room: string | null = null;
const people = new Map<string, boolean>();
const names = new Set<string>();
/** Who sits on each seat now (LobbyPlayer.person): in a World Crisis a seat goes from one person to another. */
const seated = new Map<string, string>();
const personOf = (id: string): string => seated.get(id) ?? id;

/** Another room has other people. Call it with every roster, as people change seats. */
export function mutesInRoom(code: string, roster: readonly { id: string; person: string }[] = []): void {
  if (code !== room) {
    room = code;
    people.clear();
    names.clear();
    seated.clear();
  }
  for (const p of roster) seated.set(p.id, p.person);
}

/** `id`: a seat of the room, or the person himself (ChatMessage.person), who may have left it. */
export function isMuted(name: string, id: string | null = null): boolean {
  const chosen = id === null ? undefined : people.get(personOf(id));
  return chosen ?? (mutedStore.get().includes(name) && (id === null || !names.has(name)));
}

export function toggleMuted(name: string, id: string | null = null): void {
  const on = !isMuted(name, id);
  const others = mutedStore.get().filter((n) => n !== name);
  if (id !== null) {
    if (on && others.length === mutedStore.get().length) names.add(name);
    people.set(personOf(id), on);
  }
  if (!on) names.delete(name);
  mutedStore.set(on ? [...others, name].slice(-KEPT) : others);
}
