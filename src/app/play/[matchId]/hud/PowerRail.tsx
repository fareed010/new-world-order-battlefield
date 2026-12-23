'use client';

import Glyph from '@/app/components/icons/Glyph';
import type { HudPower } from '../game/controller';
import { requiresTileLabel, withArticle } from '../game/hudText';
import { DECK_W } from './hudLayout';
import { KeyCap, PANEL, clock } from './ui';

/** A nation's own two powers, the superweapon, and the Airlift every nation has. */
const powerKey = (p: Pick<HudPower, 'kind' | 'superweapon'>, i: number): string => (p.superweapon ? 'L' : p.kind === 'airlift' ? 'Y' : 'JK'[i]);

/** A support power's short name; a superweapon's first word. */
const POWER_SHORT: Readonly<Record<string, string>> = {
  airstrike: 'Airstrike',
  recon_drone: 'Recon',
  paratrooper_drop: 'Paradrop',
  emergency_repair: 'Repair',
};
export function powerShortName(p: Pick<HudPower, 'id' | 'name'>): string {
  return POWER_SHORT[p.id] ?? p.name.split(' ')[0];
}

/** Support powers, then the superweapon: always on screen with their own keys, because their timers matter all match. */
export default function PowerRail({
  powers: all,
  targeting,
  onSelect,
  onExplain,
  compact = false,
}: {
  powers: HudPower[];
  targeting: string | null;
  onSelect: (id: string) => void;
  onExplain: (text: string) => void;
  /** Phones: tiles share the row's width, and only the power being aimed stays, so the map is clear to aim in. */
  compact?: boolean;
}) {
  const powers = compact && targeting ? all.filter((p) => p.id === targeting) : all;
  if (!powers.length) return null;
  // Four tiles share the build cards' width, and leave the commands beside them free.
  const tight = compact || powers.length > 3;
  return (
    <div role="group" aria-label="Support powers" className="flex justify-end gap-1.5" style={compact ? undefined : { width: DECK_W }}>
      {powers.map((p, i) => {
        const keyCap = powerKey(p, i);
        const aiming = targeting === p.id;
        const ready = p.ready && p.permitted;
        const status = aiming ? (compact ? 'Pick a target' : 'Click a target') : !p.permitted ? (p.heldBy ?? 'President only') : p.ready ? 'Ready' : !p.online ? `Needs ${!tight ? p.requires : p.superweapon ? 'its site' : requiresTileLabel(p.requires)}` : clock(p.secondsLeft);
        const why = !p.permitted
          ? (p.heldBy ?? 'Only your President fires powers')
          : !p.online && !p.ready
            ? `${p.name}: build ${withArticle(p.requires)} first`
            : `${p.name} is ready in ${clock(p.secondsLeft)}${p.slowed ? ' (low power: charging at half speed)' : ''}`;
        const usable = ready || aiming;
        // Only what can be used now is spelled out; a power on its way is its picture, key and clock.
        const folded = !compact && !usable;
        const waits = folded && !(p.permitted && p.online);
        return (
          <button
            key={p.id}
            type="button"
            data-sfx="none"
            onClick={() => (usable ? onSelect(p.id) : onExplain(why))}
            aria-disabled={!usable || undefined}
            aria-pressed={aiming}
            aria-keyshortcuts={keyCap}
            aria-label={`${p.name}: ${status}`}
            title={`${p.name}${p.superweapon ? ' (superweapon)' : ''}\n${p.description}\n${usable ? `Press ${keyCap} or click, then click a target. Right-click or Esc cancels.` : why}`}
            className={`${PANEL} relative flex h-11 ${folded ? 'w-auto' : tight ? 'min-w-0 max-w-[182px] flex-1' : 'w-[182px]'} items-center gap-1.5 overflow-hidden px-1.5 text-left transition-colors duration-150 ${
              aiming
                ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,var(--panel-solid))]'
                : ready
                  ? 'border-[var(--ok)] hover:bg-[var(--panel-raised)]'
                  : 'cursor-not-allowed'
            }`}
          >
            <Glyph id={p.superweapon ? 'superweapon' : p.id} className={`h-5 w-5 ${usable ? 'text-[var(--text-strong)]' : 'text-[var(--text-dim)]'}`} />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1">
                <span className={`${folded ? 'sr-only' : ''} min-w-0 flex-1 truncate text-[13px] font-medium leading-[16px] ${usable ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`}>{p.superweapon && !tight ? p.name : powerShortName(p)}</span>
                <KeyCap k={keyCap} className={usable ? 'text-[var(--text)]' : 'text-[var(--text-dim)]'} />
              </span>
              <span className={`${waits ? 'sr-only' : 'block'} truncate text-[12px] leading-[14px] tabular-nums ${aiming ? 'text-[var(--accent)]' : ready ? 'text-[var(--ok)]' : p.slowed ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}>{status}</span>
            </span>
            {p.online && !p.ready && <span aria-hidden className="absolute bottom-0 left-0 h-0.5 bg-[var(--info)]" style={{ width: `${Math.round(p.progress * 100)}%` }} />}
          </button>
        );
      })}
    </div>
  );
}
