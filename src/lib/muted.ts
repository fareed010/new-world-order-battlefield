/** Players this browser does not want to read: kept here only, by name; nobody is told. */
import { localStore } from './localStore';

const KEPT = 100;
export const mutedStore = localStore<readonly string[]>('rts:muted', () => [], (raw) => (Array.isArray(raw) ? raw.filter((n): n is string => typeof n === 'string').slice(-KEPT) : null));

export const isMuted = (name: string): boolean => mutedStore.get().includes(name);
export function toggleMuted(name: string): void {
  const now = mutedStore.get();
  mutedStore.set(now.includes(name) ? now.filter((n) => n !== name) : [...now, name].slice(-KEPT));
}
