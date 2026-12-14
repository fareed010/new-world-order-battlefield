'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { getAudio } from './engine';
import { BUS_IDS, resetAudioSettings, updateBus, type BusId } from './settings';
import { useAudioSettings } from './useAudioSettings';

const LABELS: Record<BusId, { name: string; hint: string }> = {
  master: { name: 'Master', hint: 'Everything' },
  music: { name: 'Music', hint: 'Menu and battle tracks' },
  sfx: { name: 'Effects', hint: 'Weapons, explosions, base' },
  voice: { name: 'Voice', hint: 'Command AI announcements' },
  ui: { name: 'Interface', hint: 'Clicks and notifications' },
};

function SpeakerIcon({ muted, className }: { muted: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" fill="currentColor" fillOpacity="0.25" />
      {muted ? (
        <>
          <path d="m16 9 5 6" />
          <path d="m21 9-5 6" />
        </>
      ) : (
        <>
          <path d="M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M18.5 5.5a9 9 0 0 1 0 13" />
        </>
      )}
    </svg>
  );
}

/**
 * Compact audio settings: a speaker button that opens a popover with a slider and mute toggle per
 * bus (master, music, effects, voice, interface). Settings persist in localStorage.
 *
 * `placement` picks where the popover opens relative to the button; `variant` matches the host chrome.
 */
export default function AudioSettingsButton({
  placement = 'below-end',
  variant = 'default',
  className = '',
}: {
  placement?: 'below-end' | 'above-start' | 'above-end';
  variant?: 'default' | 'hud';
  className?: string;
}) {
  const s = useAudioSettings();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const allMuted = s.master.muted || s.master.volume === 0;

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
    if (refocus) triggerRef.current?.focus();
  };

  const pos =
    placement === 'below-end'
      ? 'right-0 top-full mt-2'
      : placement === 'above-start'
        ? 'left-0 bottom-full mb-2'
        : 'right-0 bottom-full mb-2';

  const trigger =
    variant === 'hud'
      ? 'h-7 gap-1 rounded-md border border-slate-600 px-2 font-mono text-[10px] uppercase text-slate-300 hover:bg-slate-800'
      : 'h-10 gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 text-sm text-slate-200 hover:bg-white/10';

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
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={`Audio settings${allMuted ? ' (muted)' : ''}`}
        title="Audio settings (M mutes in a match)"
        onClick={() => {
          getAudio().unlock();
          setOpen((o) => !o);
        }}
        className={`inline-flex items-center justify-center transition-colors ${trigger}`}
      >
        <SpeakerIcon muted={allMuted} className={variant === 'hud' ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
        <span>{variant === 'hud' ? (allMuted ? 'Sound off' : 'Sound') : 'Audio'}</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-label="Audio settings"
          className={`absolute z-50 w-72 rounded-2xl border border-white/10 bg-[#121821]/95 p-3 text-left font-sans normal-case tracking-normal text-slate-200 shadow-2xl shadow-black/60 backdrop-blur ${pos}`}
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-sm font-bold text-white">Audio</span>
            <button
              type="button"
              onClick={resetAudioSettings}
              className="rounded-full px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
            >
              Reset
            </button>
          </div>
          <ul className="flex flex-col gap-1.5">
            {BUS_IDS.map((id) => {
              const b = s[id];
              const pct = Math.round(b.volume * 100);
              const off = b.muted || b.volume === 0;
              return (
                <li key={id} className={`rounded-xl px-2.5 py-2 ${id === 'master' ? 'bg-white/[0.07]' : 'bg-white/[0.03]'}`}>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={b.muted}
                      aria-label={`Mute ${LABELS[id].name}`}
                      title={b.muted ? `Unmute ${LABELS[id].name}` : `Mute ${LABELS[id].name}`}
                      onClick={() => updateBus(id, { muted: !b.muted })}
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                        off ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30' : 'bg-sky-500/20 text-sky-200 hover:bg-sky-500/30'
                      }`}
                    >
                      <SpeakerIcon muted={off} className="h-4 w-4" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between">
                        <label htmlFor={`${panelId}-${id}`} className="text-[13px] font-semibold text-white">
                          {LABELS[id].name}
                        </label>
                        <span className="font-mono text-[11px] tabular-nums text-slate-400">{b.muted ? 'Muted' : `${pct}%`}</span>
                      </div>
                      <span id={`${panelId}-${id}-hint`} className="sr-only">
                        {LABELS[id].hint}
                      </span>
                      <input
                        id={`${panelId}-${id}`}
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={pct}
                        aria-valuetext={b.muted ? 'Muted' : `${pct}%`}
                        aria-describedby={`${panelId}-${id}-hint`}
                        title={LABELS[id].hint}
                        onChange={(e) => updateBus(id, { volume: Number(e.target.value) / 100, muted: false })}
                        className={`mt-1 h-2 w-full cursor-pointer accent-sky-400 ${b.muted ? 'opacity-40' : ''}`}
                      />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 px-1 text-[11px] leading-snug text-slate-500">Music starts after your first click. Saved on this device.</p>
        </div>
      )}
    </div>
  );
}
