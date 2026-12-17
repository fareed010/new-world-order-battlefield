'use client';

import { useId } from 'react';
import { BUS_IDS, DEFAULT_SETTINGS, resetAudioSettings, setPlayInBackground, updateBus, type BusId } from './settings';
import { useAudioSettings, usePlayInBackground } from './useAudioSettings';

const LABELS: Record<BusId, { name: string; hint: string }> = {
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
 * Shared by the audio popover and /settings. Colours are literal (the popover also opens over the
 * in-game HUD, outside the .briefing token scope); they match the briefing tokens.
 */
export default function AudioMixer({ idPrefix, header = true, label = 'Audio · Comms mix' }: { idPrefix?: string; header?: boolean; label?: string }) {
  const s = useAudioSettings();
  const background = usePlayInBackground();
  const autoId = useId();
  const pid = idPrefix ?? autoId;
  // Playtest 8: with Master muted the other buses looked live and turning them up gave silence with no
  // hint. Their mute buttons and sliders dim (the labels keep full contrast, playtest 9), the readouts
  // say SILENT, and the Master row says why and offers to turn sound on.
  const masterOff = s.master.muted || s.master.volume === 0;
  return (
    <div className="text-left font-sans normal-case tracking-normal text-[#e2e8f0]">
      {header && (
        <div className="flex items-center justify-between border-b border-[#1f2a36] px-3 py-2">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#94a3b8]">{label}</span>
          <button
            type="button"
            onClick={resetAudioSettings}
            className="min-h-[28px] px-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 font-mono text-[11px] uppercase tracking-[0.14em] text-[#94a3b8] hover:text-[#f8fafc]"
          >
            Reset
          </button>
        </div>
      )}
      <ul className="flex flex-col divide-y divide-[#1f2a36]">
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
              className={`flex flex-wrap items-center gap-x-2.5 py-2 pr-3 transition-opacity duration-150 ${id === 'master' ? 'border-l-2 border-l-[#2dd4bf] pl-2.5' : 'pl-3'}`}
            >
              <button
                type="button"
                aria-pressed={b.muted}
                aria-label={`Mute ${LABELS[id].name}`}
                title={b.muted ? `Unmute ${LABELS[id].name}` : `Mute ${LABELS[id].name}`}
                onClick={() => updateBus(id, { muted: !b.muted })}
                className={`flex h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 items-center justify-center rounded-sm border transition-colors duration-150 ${silenced ? 'opacity-50' : ''} ${
                  off ? 'border-[#f2b544] text-[#f2b544]' : 'border-[#2a3846] text-[#94a3b8] hover:border-[#2dd4bf] hover:text-[#f8fafc]'
                }`}
              >
                <SpeakerIcon muted={off} className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <label htmlFor={inputId} className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f8fafc]">
                    {LABELS[id].name}
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-[#94a3b8]" aria-hidden>
                    {b.muted ? 'MUTE' : silenced ? `${String(pct).padStart(3, '0')} · SILENT` : String(pct).padStart(3, '0')}
                  </span>
                </div>
                <span id={`${inputId}-hint`} className="block truncate text-[11px] text-[#94a3b8]">
                  {LABELS[id].hint}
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
                <div className="mt-1.5 flex w-full items-center justify-between gap-2 border border-[#f2b544]/40 bg-[#f2b544]/10 px-2 py-1">
                  <span id={`${pid}-master-off`} className="text-[11px] leading-snug text-[#f2b544]">
                    Master is {b.muted ? 'muted' : 'at 0'}: the channels below are silent.
                  </span>
                  <button
                    type="button"
                    onClick={() => updateBus('master', b.volume === 0 ? { muted: false, volume: DEFAULT_SETTINGS.master.volume } : { muted: false })}
                    className="min-h-[28px] shrink-0 rounded-sm border border-[#f2b544] px-2 pointer-coarse:min-h-10 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#f2b544] hover:bg-[#f2b544]/15"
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
        className="flex w-full cursor-pointer items-start gap-2.5 border-t border-[#1f2a36] px-3 py-2.5 text-left"
      >
        <span
          aria-hidden
          className={`relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-sm border transition-colors ${
            background ? 'border-[#2dd4bf] bg-[#2dd4bf]' : 'border-[#2a3846] bg-[#0d131a]'
          }`}
        >
          <span
            className={`absolute h-3 w-3 rounded-[1px] transition-transform duration-[120ms] ${
              background ? 'translate-x-[1.125rem] bg-[#04131a]' : 'translate-x-1 bg-[#94a3b8]'
            }`}
          />
        </span>
        <span className="min-w-0">
          <span id={`${pid}-bg-label`} className="block font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f8fafc]">
            Play in background
            <span className="ml-2 font-normal text-[#94a3b8]" aria-hidden>
              {background ? 'On' : 'Off'}
            </span>
          </span>
          <span id={`${pid}-bg-hint`} className="block text-[11px] leading-snug text-[#94a3b8]">
            Keep sound on while you use another window. Off: the game goes quiet until you return.
          </span>
        </span>
      </button>
    </div>
  );
}
