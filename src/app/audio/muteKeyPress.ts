import { getProfileSnapshot } from '@/lib/profile';
import { toggleMasterMute } from './settings';
import { isTextEntry } from './textEntry';
import { letterKey, muteKeyClaimed } from './muteKey';

/**
 * The app-wide M shortcut (sound starts muted; M toggles it on every screen): flips the master mute
 * and returns the new muted state, or null when this key press is not the shortcut (another key, a
 * modifier, a repeat, a mounted match that takes M itself, single-key shortcuts switched off in
 * Settings, or typing in a field). Shared by AudioBinder (root layout) and global-error, which
 * replaces the root layout and so loses AudioBinder (playtest 8).
 */
export function handleMuteKey(e: KeyboardEvent): boolean | null {
  if (letterKey(e) !== 'm') return null;
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return null;
  // Only while a match controller is mounted (it has its own M); a /play page without one
  // (Not your battle, Skirmish ended) still toggles here.
  if (muteKeyClaimed()) return null;
  // WCAG 2.1.4: single-key shortcuts can be switched off in Settings (polish loop 34).
  if (!getProfileSnapshot().prefs.letterShortcuts) return null;
  const t = e.target as HTMLElement | null;
  if (t && typeof t.tagName === 'string' && isTextEntry(t)) return null;
  return toggleMasterMute();
}
