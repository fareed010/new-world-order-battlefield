'use client';

import { useEffect } from 'react';
import { getAudio } from './engine';
import { toggleMasterMute } from './settings';
import { isTextEntry } from './textEntry';
import { letterKey, muteKeyClaimed } from './muteKey';
import { showToast } from '@/app/toasts/toastStore';
import { getProfileSnapshot } from '@/lib/profile';

/** Elements that make a UI sound when hovered / pressed. */
const INTERACTIVE =
  'button, a[href], [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"], summary, input[type="checkbox"], input[type="radio"]';

function isUnavailable(el: Element): boolean {
  return (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';
}

/** Nearest `data-sfx` override: 'none' | 'confirm' | 'error' | 'notify'. */
function sfxOverride(el: Element): string | null {
  return el.closest('[data-sfx]')?.getAttribute('data-sfx') ?? null;
}

/**
 * App-wide audio glue, mounted once in the root layout. Renders nothing.
 * - Unlocks the AudioContext on the first pointer / key gesture (browsers block audio before one).
 * - M toggles the master mute outside a match (sound starts muted).
 * - Delegated UI sounds: hover on enabled controls, click on press, error on unavailable controls.
 *   Elements opt out or change the sound with data-sfx="none|confirm|error|notify".
 */
export default function AudioBinder() {
  useEffect(() => {
    const audio = getAudio();
    let lastHover: Element | null = null;

    const unlock = () => audio.unlock();

    const onPointerDown = (e: PointerEvent) => {
      audio.unlock();
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE);
      // Native-disabled controls get no click event; give them their error blip here.
      if (el && (el as HTMLButtonElement).disabled === true && sfxOverride(el) !== 'none') audio.playUi('ui_error');
    };

    const onClick = (e: MouseEvent) => {
      audio.unlock();
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE);
      if (!el) return;
      const o = sfxOverride(el);
      if (o === 'none') return;
      if (o === 'error' || isUnavailable(el)) return audio.playUi('ui_error');
      if (o === 'confirm') return audio.playUi('ui_confirm');
      if (o === 'notify') return audio.playUi('ui_notify');
      audio.playUi('ui_click');
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.(INTERACTIVE) ?? null;
      if (el === lastHover) return;
      lastHover = el;
      if (!el || isUnavailable(el) || sfxOverride(el) === 'none') return;
      audio.playUi('ui_hover');
    };

    // M toggles sound on every screen. A mounted match handles its own M (with a HUD notice), and
    // typing in a field never toggles.
    const onKey = (e: KeyboardEvent) => {
      audio.unlock();
      if (letterKey(e) !== 'm') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented) return;
      // Only while a match controller is mounted (it has its own M); a /play page without one
      // (Not your battle, Skirmish ended) still toggles here.
      if (muteKeyClaimed()) return;
      // WCAG 2.1.4: single-key shortcuts can be switched off in Settings (polish loop 34).
      if (!getProfileSnapshot().prefs.letterShortcuts) return;
      const t = e.target as HTMLElement | null;
      if (t && isTextEntry(t)) return;
      const muted = toggleMasterMute();
      // Visible (and announced: the toast stack is a polite live region) like the match's HUD notice;
      // the header's speaker glyph alone was easy to miss (playtest 5). Unmuting also plays the notify cue.
      showToast({ title: muted ? 'Sound off (M)' : 'Sound on (M)', tone: 'info', key: 'sound-toggle', durationMs: 2000 });
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey, true);
    // iOS Safari only counts touchend / click as an audio-unlocking gesture.
    window.addEventListener('touchend', unlock, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('pointerover', onOver, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('touchend', unlock, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('pointerover', onOver, true);
    };
  }, []);
  return null;
}
