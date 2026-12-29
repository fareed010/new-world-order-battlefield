'use client';

import Glyph from '@/app/components/icons/Glyph';
import type { HudPower } from '../game/controller';
import { requiresTileLabel, withArticle } from '../game/hudText';
import { DECK_W } from './hudLayout';
import { Figure, HudFact, HudLabel, KeyCap, clock } from './ui';

/** A nation's own two powers, the superweapon, and the Airlift every nation has. */
const powerKey = (p: Pick<HudPower, 'kind' | 'superweapon'>, i: number): string => (p.superweapon ? 'L' : p.kind === 'airlift' ? 'Y' : 'JK'[i]);

/** A support power's short name, by id; a superweapon's first word says enough, but for this one. */
const POWER_SHORT: Readonly<Record<string, string>> = {
  airstrike: 'Airstrike',
  recon_drone: 'Recon',
  paratrooper_drop: 'Paradrop',
  emergency_repair: 'Repair',
  tempest_salvo: 'Storm Shadow',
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
  /** Phones: tiles share the row's width, the longer name taking more of it, and only the power being aimed stays, so the map is clear to aim in. */
  compact?: boolean;
}) {
  const powers = compact && targeting ? all.filter((p) => p.id === targeting) : all;
  if (!powers.length) return null;
  // Four tiles share the build cards' width, and leave the commands beside them free.
  const tight = compact || powers.length > 3;
  return (
    <div role="group" aria-label="Support powers" data-keep className="flex justify-end gap-0.5" style={compact ? undefined : { width: DECK_W }}>
      {powers.map((p) => {
        const keyCap = powerKey(p, all.indexOf(p));
        const aiming = targeting === p.id;
        const ready = p.ready && p.permitted;
        const status = aiming ? (compact ? 'Pick a target' : 'Click a target') : !p.permitted ? (p.heldBy ?? 'President only') : p.ready ? 'Ready' : !p.online ? `${compact ? 'No' : 'Needs'} ${!tight ? p.requires : p.superweapon ? 'site' : requiresTileLabel(p.requires)}` : clock(p.secondsLeft);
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
            data-on={aiming || undefined}
            data-tone={ready && !aiming ? 'ready' : undefined}
            className={`hud-btn h-11 ${folded ? 'w-auto px-3' : `${compact ? 'min-w-0 max-w-[182px] flex-auto' : tight ? 'min-w-0 max-w-[182px] flex-1' : p.superweapon ? 'w-auto min-w-[182px] shrink-0' : 'w-[182px] min-w-0'} px-3 max-[480px]:gap-0.5 max-[480px]:px-1.5 short:gap-1 short:px-1.5 short:max-[760px]:pl-2.5`} justify-start text-left`}
          >
            <Glyph id={p.superweapon ? 'superweapon' : p.id} className="h-[22px] w-[22px] max-[480px]:h-[18px] max-[480px]:w-[18px] short:h-[18px] short:w-[18px] short:max-[760px]:hidden" />
            <span className="min-w-0 flex-1">
              <HudLabel className={`${folded ? 'sr-only' : 'block truncate'} text-inherit max-[480px]:text-[15px] max-[480px]:tracking-normal short:text-[15px]`}>{p.superweapon && !tight ? p.name : powerShortName(p)}</HudLabel>
              {folded && !waits ? (
                <Figure size="s" className="text-inherit">
                  {status}
                </Figure>
              ) : (
                <HudFact tone={aiming ? undefined : ready ? 'ok' : p.slowed ? 'warn' : undefined} className={`${waits ? 'sr-only' : 'block truncate'} normal-case max-[480px]:tracking-normal short:tracking-normal ${aiming ? 'text-inherit' : ''}`}>
                  {status}
                </HudFact>
              )}
            </span>
            <KeyCap k={keyCap} className={`${usable ? '' : 'text-[var(--text-dim)]'} max-[480px]:hidden ${compact ? 'short:hidden' : ''}`} />
            {p.online && !p.ready && <span aria-hidden className="absolute bottom-0 left-0 h-[3px] bg-[var(--info)]" style={{ width: `${Math.round(p.progress * 100)}%` }} />}
          </button>
        );
      })}
    </div>
  );
}
