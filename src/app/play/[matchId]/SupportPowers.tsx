'use client';

import type { HudPower } from './game/controller';
import { useSpriteUrl } from './game/useSpriteUrl';
import { requiresTileLabel, withArticle } from './game/hudText';

const KIND_GLYPH: Record<string, string> = {
  strike: '✸',
  damage_over_time: '☄',
  spawn: '⇊',
  reveal: '◉',
  repair: '✚',
};

/** Support power id -> icons/<name>.svg (every country superweapon shares icons/superweapon). */
const POWER_ICON: Record<string, string> = {
  airstrike: 'airstrike',
  recon_drone: 'recon_drone',
  paratrooper_drop: 'paratrooper',
  emergency_repair: 'emergency_repair',
};

/** Tile caption on touch (no hover there): a support power's short name, a superweapon's first word. */
const POWER_SHORT: Record<string, string> = {
  airstrike: 'Airstrike',
  recon_drone: 'Recon',
  paratrooper_drop: 'Paradrop',
  emergency_repair: 'Repair',
};
export function powerShortName(p: Pick<HudPower, 'id' | 'name'>): string {
  return POWER_SHORT[p.id] ?? p.name.split(' ')[0];
}

function PowerIcon({ power, active, small = false }: { power: HudPower; active: boolean; small?: boolean }) {
  const name = power.superweapon ? 'superweapon' : POWER_ICON[power.id];
  const url = useSpriteUrl(name ? `icons/${name}` : []);
  if (!url) {
    return (
      <span className={`relative text-lg leading-none ${active ? 'text-white' : 'text-slate-400'}`}>
        {KIND_GLYPH[power.kind] ?? '★'}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- static SVG sprite as a recoloured blob URL; next/image cannot optimise it
    <img
      src={url}
      alt=""
      aria-hidden
      draggable={false}
      className={`relative ${small ? 'h-5 w-7' : 'h-7 w-9'} object-contain ${active ? '' : 'opacity-60 grayscale'}`}
    />
  );
}

interface SupportPowersProps {
  powers: HudPower[];
  targeting: string | null;
  onSelect: (powerId: string) => void;
  /** A power whose building is missing was pressed: say which building it needs (touch has no hover). */
  onExplain?: (text: string) => void;
  /** Touch: a row of 48 px buttons instead of a column of 56 px ones, so less of the battlefield is covered. */
  compact?: boolean;
  /** Phone aiming a power: show only this one (its Aim tile and cancel) so the map stays visible. */
  only?: string | null;
}

/**
 * Left-edge HUD column (bottom slot, laid out by GameCanvas): country support powers plus the superweapon, each with a cooldown ring.
 * Purely presentational; data comes from the throttled HudSnapshot. Only the President fires powers
 * (role gating): for other seats every button stays visible, dimmed and locked, with "Held by ...".
 */
export default function SupportPowers({ powers: all, targeting, onSelect, onExplain, compact = false, only = null }: SupportPowersProps) {
  const powers = only ? all.filter((p) => p.id === only) : all;
  if (powers.length === 0) return null;
  return (
    <div className={`pointer-events-auto flex gap-2 ${compact ? 'flex-row flex-wrap' : 'flex-col'}`}>
      {powers.map((p) => {
        const pct = Math.max(0, Math.min(100, Math.round(p.progress * 100)));
        const aiming = targeting === p.id;
        const held = !p.permitted;
        const accent = p.superweapon ? '#f43f5e' : '#2dd4bf';
        const status = held
          ? 'Locked'
          : aiming
          ? 'Aim'
          : p.ready
            ? 'Ready'
            : !p.online
              ? // Tiles are narrow: a short name for the building ("Radar", "SW") stays readable (the
                // full name is in the tooltip and the aria-label; polish loop 27 desktop read "AIRFI…",
                // playtest 6 phone "SUPERWEA…").
                requiresTileLabel(p.requires)
              : p.secondsLeft >= 60
                ? `${Math.floor(p.secondsLeft / 60)}:${String(p.secondsLeft % 60).padStart(2, '0')}`
                : `${p.secondsLeft}s`;
        const heldText = p.heldBy ?? 'Only your President can fire support powers';
        return (
          <button
            key={p.id}
            type="button"
            aria-label={`${p.name}: ${held ? (p.heldBy ?? 'Locked') : !p.online ? `needs ${p.requires}` : status}${!held && p.slowed ? ' (low power: charging at half speed)' : ''}`}
            // Polish loop 26: a held (role-locked) tile is not natively disabled, like the sidebar's locked
            // tiles: a tap on touch (no hover) answers with the reason instead of doing nothing.
            aria-disabled={held || undefined}
            disabled={!held && !p.ready && !aiming && (p.online || !onExplain)}
            data-sfx="none"
            onClick={() =>
              held
                ? onExplain?.(`${p.name}: ${heldText}`)
                : !p.online && !p.ready
                  ? onExplain?.(`${p.name}: build ${withArticle(p.requires)} first`)
                  : onSelect(p.id)
            }
            className={`group relative flex ${compact ? 'h-14 w-16 bg-slate-950/70' : 'h-14 w-16 bg-slate-950/85'} flex-col items-center justify-center rounded-lg border font-mono shadow-lg transition ${
              held
                ? 'border-slate-800 opacity-50 grayscale'
                : aiming
                ? 'border-pink-400 ring-2 ring-pink-400/60'
                : p.ready
                  ? // A static highlight; the pulse runs three times when the power becomes ready (not for minutes), and never with reduced motion.
                    'border-teal-300 ring-1 ring-teal-300/50 shadow-[0_0_8px_rgba(45,212,191,0.4)] motion-safe:animate-[pulse_1s_ease-in-out_3] hover:bg-slate-800'
                  : 'border-slate-700 opacity-80'
            } disabled:cursor-not-allowed aria-disabled:cursor-not-allowed`}
          >
            <span
              aria-hidden
              className="absolute inset-0 rounded-lg"
              style={{
                background: `conic-gradient(${accent}55 ${pct}%, transparent ${pct}%)`,
                opacity: p.online ? 1 : 0.25,
              }}
            />
            {/* The small icon on desktop too: the 64 px tile also holds the name and the status line
                (polish loop 64: 56 px cut 'Airstrike' and 'Airfield'). */}
            <PowerIcon power={p} active={!held && (p.ready || aiming)} small />
            {/* Name the power on the tile (playtest 5 touch; polish loop 27 desktop too). */}
            <span className={`relative max-w-full truncate px-0.5 text-[10px] font-semibold uppercase leading-tight ${p.superweapon ? 'text-rose-200' : 'text-slate-100'}`}>
              {powerShortName(p)}
            </span>
            {held && (
              <svg viewBox="0 0 16 16" className="absolute right-1 top-1 h-3 w-3 text-amber-300" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                <rect x="3" y="7" width="10" height="7" rx="1" fill="currentColor" fillOpacity="0.25" />
                <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" strokeLinecap="round" />
              </svg>
            )}
            <span
              className={`relative ${compact ? 'mt-0.5 text-[10px] tracking-tighter' : 'mt-0.5 text-[10px] leading-tight'} flex max-w-full items-center gap-0.5 px-0.5 uppercase ${
                held ? 'text-slate-400' : aiming ? 'text-pink-300' : p.ready ? 'text-teal-200' : p.slowed ? 'text-amber-300' : p.online ? 'text-slate-300' : 'text-slate-400'
              }`}
            >
              {/* Offline: the building it needs (e.g. "Airfield"), behind a small lock. */}
              {!held && !p.online && !p.ready && !aiming && (
                <svg viewBox="0 0 16 16" className="h-2 w-2 shrink-0 text-amber-300/80" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <rect x="3" y="7" width="10" height="7" rx="1" fill="currentColor" fillOpacity="0.25" />
                  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" strokeLinecap="round" />
                </svg>
              )}
              <span className="truncate">{status}</span>
            </span>
            {/* The one hover tooltip (no native title on top of it): name, status, then the description. */}
            <span className="pointer-events-none absolute left-full top-1/2 ml-2 hidden w-56 -translate-y-1/2 rounded border border-slate-700 bg-slate-950/95 px-2 py-1 text-left text-[10px] normal-case text-slate-300 group-hover:block group-focus-visible:block">
              <span className={p.superweapon ? 'text-rose-300' : 'text-teal-300'}>
                {p.name}
                {p.superweapon ? ' (superweapon)' : ''}
              </span>
              {held ? ` · ${heldText}` : p.online ? '' : ` · needs ${p.requires}`}
              {!held && p.slowed && <span className="mt-0.5 block text-amber-300">LOW POWER: charging at half speed. Build Power Plants.</span>}
              <span className="mt-0.5 block text-slate-400">{p.description}</span>
              {!held && p.ready && <span className="mt-0.5 block text-slate-400">Click (or T), then left-click a target. Right-click / Esc cancels.</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
