'use client';

import { useId } from 'react';
import { BUS_IDS, DEFAULT_SETTINGS, resetAudioSettings, setPlayInBackground, updateBus, type BusId } from './settings';
import { useAudioSettings, usePlayInBackground } from './useAudioSettings';

export const BUS_LABELS: Record<BusId, { name: string; hint: string }> = {
  master: { name: 'Master', hint: 'Everything' },
  music: { name: 'Music', hint: 'Menu and battle tracks' },
  sfx: { name: 'Effects', hint: 'Weapons, explosions, base' },
  voice: { name: 'Voice', hint: 'Command AI announcements' },
  ui: { name: 'Interface', hint: 'Clicks and notifications' },
};

/** Speaker glyph: square caps and joins, 1.5 px strokes, no fills (docs/player-flows.md 9.3). */
export function SpeakerIcon({ muted, className }: { muted: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true">
      <path d="M11 5 6 9H3v6h3l5 4V5z" />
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
 * The comms mix: one hairline-separated row per bus (mute toggle, mono label, readout, slider).
 * For the audio popover (/settings has rows of its own). Colours are the tokens of globals.css (the popover also opens over the
 * in-game HUD).
 */
export default function AudioMixer({ idPrefix, header = true, label = 'Volume' }: { idPrefix?: string; header?: boolean; label?: string }) {
  const s = useAudioSettings();
  const background = usePlayInBackground();
  const autoId = useId();
  const pid = idPrefix ?? autoId;
  // Playtest 8: with Master muted the other buses looked live and turning them up gave silence with no
  // hint. Their mute buttons and sliders dim (the labels keep full contrast, playtest 9), the readouts
  // say so, and the Master row says why and offers to turn sound on.
  const masterOff = s.master.muted || s.master.volume === 0;
  return (
    <div className="text-left font-sans normal-case tracking-normal text-[var(--text)]">
      {header && (
        <div className="flex items-center justify-between border-b border-[var(--line)] px-3 py-2">
          <span className="text-[13px] font-semibold text-[var(--text-muted)]">{label}</span>
          <button
            type="button"
            onClick={resetAudioSettings}
            className="min-h-9 px-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 text-[14px] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
          >
            Reset
          </button>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-[var(--line)]">
        {BUS_IDS.map((id) => {
          const b = s[id];
          const pct = Math.round(b.volume * 100);
          const off = b.muted || b.volume === 0;
          const inputId = `${pid}-${id}`;
          const silenced = id !== 'master' && masterOff;
          return (
            <li
              key={id}
              data-silenced={silenced ? 'true' : undefined}
              className={`flex flex-wrap items-center gap-x-2.5 py-2 pr-3 transition-opacity duration-150 ${id === 'master' ? 'border-l-2 border-l-[var(--accent)] pl-2.5' : 'pl-3'}`}
            >
              <button
                type="button"
                aria-pressed={b.muted}
                aria-label={`Mute ${BUS_LABELS[id].name}`}
                title={b.muted ? `Unmute ${BUS_LABELS[id].name}` : `Mute ${BUS_LABELS[id].name}`}
                onClick={() => updateBus(id, { muted: !b.muted })}
                className={`flex h-9 w-9 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center border transition-colors duration-150 ${silenced ? 'opacity-50' : ''} ${
                  off ? 'border-[var(--cta)] text-[var(--cta)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text-strong)]'
                }`}
              >
                <SpeakerIcon muted={off} className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={inputId} className="text-[13px] font-semibold text-[var(--text-strong)]">
                    {BUS_LABELS[id].name}
                  </label>
                  <span className="text-[13px] tabular-nums text-[var(--text-muted)]" aria-hidden>
                    {b.muted ? 'Muted' : silenced ? `${pct}%, silent` : `${pct}%`}
                  </span>
                </div>
                <span id={`${inputId}-hint`} className="block truncate text-[12px] text-[var(--text-muted)]">
                  {BUS_LABELS[id].hint}
                </span>
                <input
                  id={inputId}
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={pct}
                  aria-valuetext={b.muted ? 'Muted' : `${pct}%`}
                  aria-describedby={silenced ? `${inputId}-hint ${pid}-master-off` : `${inputId}-hint`}
                  data-muted={b.muted ? 'true' : undefined}
                  style={{ ['--fill' as string]: `${b.muted ? 0 : pct}%` }}
                  onChange={(e) => updateBus(id, { volume: Number(e.target.value) / 100, muted: false })}
                  className={`fc-range mt-1 transition-opacity duration-150 ${silenced ? 'opacity-50' : ''}`}
                />
              </div>
              {id === 'master' && masterOff && (
                <div className="mt-1.5 flex w-full items-center justify-between gap-2 border border-[color-mix(in_srgb,var(--cta)_40%,transparent)] bg-[color-mix(in_srgb,var(--cta)_10%,transparent)] px-2 py-1">
                  <span id={`${pid}-master-off`} className="text-[12px] leading-snug text-[var(--cta)]">
                    Master is {b.muted ? 'muted' : 'at 0'}: the channels below are silent.
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBus('master', b.volume === 0 ? { muted: false, volume: DEFAULT_SETTINGS.master.volume } : { muted: false })}
                    className="min-h-9 shrink-0 border border-[var(--cta)] px-2 pointer-coarse:min-h-10 text-[13px] font-semibold text-[var(--cta)] hover:bg-[color-mix(in_srgb,var(--cta)_15%,transparent)]"
                  >
                    Turn sound on
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {/* A styled switch like every other toggle on /settings (playtest 3: this was a plain native checkbox). */}
      <button
        type="button"
        role="switch"
        aria-checked={background}
        aria-labelledby={`${pid}-bg-label`}
        aria-describedby={`${pid}-bg-hint`}
        onClick={() => setPlayInBackground(!background)}
        className="flex w-full cursor-pointer items-start gap-2.5 border-t border-[var(--line)] px-3 py-2.5 text-left"
      >
        <span
          aria-hidden
          className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center border transition-colors ${
            background ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--line-strong)] bg-[var(--panel-solid)]'
          }`}
        >
          <span
            className={`absolute h-3 w-3 transition-transform duration-[120ms] ${
              background ? 'translate-x-[1.125rem] bg-[var(--on-accent)]' : 'translate-x-1 bg-[var(--text-muted)]'
            }`}
          />
        </span>
        <span className="min-w-0">
          <span id={`${pid}-bg-label`} className="block text-[13px] font-semibold text-[var(--text-strong)]">
            Play in background
            <span className="ml-2 font-normal text-[var(--text-muted)]" aria-hidden>
              {background ? 'On' : 'Off'}
            </span>
          </span>
          <span id={`${pid}-bg-hint`} className="block text-[12px] leading-snug text-[var(--text-muted)]">
            Keep sound on while you use another window. Off: the game goes quiet until you return.
          </span>
        </span>
      </button>
    </div>
  );
}
