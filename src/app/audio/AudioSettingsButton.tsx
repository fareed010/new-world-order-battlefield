'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { getProfileSnapshot, getServerProfile, subscribeProfile } from '@/lib/profile';
import { dismissToastKey, showToast } from '@/app/toasts/toastStore';
import { getAudio } from './engine';
import AudioMixer, { SpeakerIcon } from './AudioMixer';
import { muteKeyClaimed } from './muteKey';
import { turnSoundOn, updateBus } from './settings';
import { useAudioSettings } from './useAudioSettings';

/**
 * Compact audio settings: a squared speaker button that opens the comms mix (AudioMixer: a slider and
 * mute toggle per bus) in a squared, hairline-framed panel (docs/player-flows.md 9.3). Settings
 * persist in localStorage. While sound is off (the default) one tap turns it on instead (playtest 7:
 * phone players had to open the mixer and find the small Master toggle); the next tap opens the mix,
 * whose first row turns sound off again in one tap (playtest 9).
 *
 * `placement` picks where the popover opens relative to the button; `variant` matches the host chrome.
 */
export default function AudioSettingsButton({
  placement = 'below-end',
  variant = 'default',
  className = '',
  labelClassName,
  mutedLabelClassName,
}: {
  placement?: 'below-end' | 'above-start' | 'above-end';
  /** `hud`: a button of the battle (hud/hud.css) with its words; `hud-icon`: the speaker alone. */
  variant?: 'default' | 'hud' | 'hud-icon';
  className?: string;
  /** Overrides when the default variant's text label shows (e.g. the crowded desktop nav). */
  labelClassName?: string;
  /** Overrides when "Sound off" shows while muted (e.g. always on the phone hub header). */
  mutedLabelClassName?: string;
}) {
  const s = useAudioSettings();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  /** Opened with a mouse / touch click (not Enter / Space on the focused button). */
  const byPointer = useRef(false);
  const allMuted = s.master.muted || s.master.volume === 0;
  // M works outside a match only with single-key shortcuts on (a mounted match always takes M).
  const letterShortcuts = useSyncExternalStore(subscribeProfile, () => getProfileSnapshot().prefs.letterShortcuts, () => getServerProfile().prefs.letterShortcuts);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    // Keyboard users land inside the panel (the master slider).
    panelRef.current?.querySelector<HTMLElement>('input[type="range"]')?.focus();
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (!refocus) return;
    // Keyboard users get the button back. After a pointer open, Escape drops focus instead
    // (playtest 5: focus left on the button made the match's Space "go to alert" reopen the panel).
    if (byPointer.current) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && root.current?.contains(active)) active.blur();
    } else triggerRef.current?.focus();
  };

  const pos =
    placement === 'below-end'
      ? 'right-0 top-full mt-2'
      : placement === 'above-start'
        ? 'left-0 bottom-full mb-2'
        : 'right-0 bottom-full mb-2';

  const inBattle = variant !== 'default';
  const trigger = inBattle
    ? `hud-btn ${variant === 'hud' ? 'w-full justify-start' : 'h-11'}`
    : `inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-colors pointer-coarse:min-h-10 pointer-coarse:min-w-10 h-9 min-w-9 gap-1.5 border border-[var(--line)] bg-[rgba(13,19,26,0.85)] px-2 text-[13px] hover:border-[var(--accent)] hover:text-[var(--text-strong)] ${allMuted ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'}`;

  return (
    <div
      ref={root}
      className={`relative ${className}`}
      onKeyDown={(e) => {
        // Handled here so the match's own Escape (clear selection) does not also fire.
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close(true);
        }
      }}
      onBlur={(e) => {
        // Tabbing out of the control closes the panel.
        if (open && e.relatedTarget instanceof Node && !root.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup={allMuted && !open ? undefined : 'dialog'}
        aria-expanded={allMuted && !open ? undefined : open}
        aria-controls={allMuted && !open ? undefined : panelId}
        aria-label={allMuted && !open ? 'Sound is off: turn sound on' : 'Audio settings'}
        title={allMuted && !open ? 'Sound is off: click to turn it on' : 'Audio settings'}
        onClick={(e) => {
          getAudio().unlock();
          byPointer.current = e.detail > 0;
          if (allMuted && !open) {
            turnSoundOn();
            // Playtest 11: mouse users were told to 'Tap'.
            const verb = window.matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
            showToast({ title: 'Sound on', body: `${verb} the speaker again for volume and mute.`, tone: 'info', key: 'sound-toggle', durationMs: 2500 });
            return;
          }
          // Opening the mix is what the 'Sound on' hint asked for: drop it (playtest 8: on phones it
          // covered the bottom of the panel).
          if (!open) dismissToastKey('sound-toggle');
          setOpen((o) => !o);
        }}
        className={trigger}
      >
        <SpeakerIcon muted={allMuted} className={inBattle ? 'h-[18px] w-[18px]' : 'h-4 w-4'} />
        {inBattle ? (
          <span className={variant === 'hud-icon' ? 'sr-only' : ''}>{allMuted ? 'Sound off' : 'Sound on'}</span>
        ) : (
          <span className={(allMuted ? mutedLabelClassName : undefined) ?? labelClassName ?? (allMuted ? 'hidden sm:inline' : 'hidden md:inline')}>{allMuted ? 'Sound off' : 'Sound on'}</span>
        )}
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Audio settings"
          className={`bf-ticks absolute z-50 w-72 border border-[var(--line)] bg-[var(--panel-solid)] shadow-md shadow-black/40 ${pos}`}
        >
          {/* Playtest 9: on a phone (no M key) the speaker turned sound on in one tap but the next tap
              opened this mix, so muting again meant finding the small Master toggle. One tap here. */}
          {!allMuted && (
            <button
              type="button"
              onClick={() => {
                updateBus('master', { muted: true });
                close(true);
              }}
              className="flex min-h-[40px] w-full items-center gap-2 border-b border-[var(--line)] px-3 text-[14px] font-semibold text-[var(--text-strong)] hover:bg-[var(--panel-raised)]"
            >
              <SpeakerIcon muted className="h-4 w-4" />
              Turn sound off
            </button>
          )}
          <AudioMixer idPrefix={panelId} />
          {/* Playtest 11: 'Sound starts off. Unmute Master' stayed while sound was on. */}
          <p className="border-t border-[var(--line)] px-3 py-2 text-[11px] leading-snug text-[var(--text-muted)]">
            {allMuted ? 'Sound is off. Unmute Master to hear it' : 'Sound is on. Mute Master to silence it'}
            {(letterShortcuts || muteKeyClaimed()) && <span className="pointer-coarse:hidden"> (or press M)</span>}. Saved on this device.
          </p>
        </div>
      )}
    </div>
  );
}
