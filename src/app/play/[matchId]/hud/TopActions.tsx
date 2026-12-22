'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import { SKIRMISH_SPEEDS_PCT } from '@/engine/LockstepLoop';
import type { HudSnapshot } from '../game/controller';
import { GRAPHICS_CHOICES, GRAPHICS_LABEL, damageNumbers, graphics } from '../game/graphics';
import { HudButton, PANEL } from './ui';

/** Players, pause or chat, sound, and a menu for the rest. */
export default function TopActions({
  hud,
  playersOpen,
  onPlayers,
  onPause,
  onSpeed,
  onChat,
  onControls,
  onLeave,
  leaveLabel,
  onMenu,
  compact = false,
}: {
  hud: HudSnapshot;
  playersOpen: boolean;
  onPlayers: () => void;
  onPause?: () => void;
  onSpeed?: (pct: number) => void;
  onChat?: () => void;
  onControls: () => void;
  onLeave: () => void;
  leaveLabel: string;
  /** The menu opened or closed (what lies under it steps aside). */
  onMenu?: (open: boolean) => void;
  /** Phones: icons with a count; pause, chat and sound live elsewhere. */
  compact?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const picture = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  const numbers = useSyncExternalStore(damageNumbers.subscribe, damageNumbers.get, () => damageNumbers.initial);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onMenu?.(menu);
    return () => onMenu?.(false);
  }, [menu, onMenu]);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setMenu(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setMenu(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);
  const incoming = hud.diplomacy?.incoming ?? 0;
  const pick = (run: () => void) => () => {
    setMenu(false);
    run();
  };
  return (
    <div className={compact ? 'pointer-events-auto flex shrink-0 gap-1' : `${PANEL} flex h-11 items-center gap-1 p-1 pointer-coarse:h-[52px]`}>
      <HudButton icon="players" iconOnly={compact} className={compact ? `${PANEL} h-11 w-[52px]` : ''} label={incoming ? `Players: ${incoming} offer${incoming === 1 ? '' : 's'}` : `Players ${hud.players.filter((p) => !p.defeated).length}`} k="B" on={playersOpen} tone={incoming ? 'main' : 'plain'} aria-expanded={playersOpen} onClick={onPlayers}>
        {compact && (
          <span aria-hidden className="font-mono text-[14px] font-semibold tabular-nums">
            {incoming ? `+${incoming}` : hud.players.filter((p) => !p.defeated).length}
          </span>
        )}
      </HudButton>
      {onPause && hud.canPause && <HudButton label={hud.paused ? 'Resume' : 'Pause'} k="P" on={hud.paused} onClick={onPause} className="w-[88px]" />}
      {onChat && <HudButton icon="chat" label="Chat" onClick={onChat} title="Chat (Enter)" />}
      {!compact && <AudioSettingsButton variant="hud" placement="below-end" />}
      <div ref={root} className="relative">
        <HudButton icon="menu" iconOnly={compact} className={compact ? `${PANEL} h-11 w-11` : ''} label="Menu" on={menu} aria-expanded={menu} onClick={() => setMenu(!menu)} />
        {menu && (
          <div className={`${PANEL} absolute right-0 top-full z-30 mt-2 flex w-64 flex-col gap-1 bg-[var(--panel-solid)] p-2`}>
            {compact && <AudioSettingsButton variant="hud" placement="below-end" className="w-full" />}
            <HudButton icon="help" label="All controls" k="?" onClick={pick(onControls)} />
            {onSpeed && hud.canPause && (
              <div role="group" aria-label="Game speed" className="flex gap-1">
                {SKIRMISH_SPEEDS_PCT.map((pct) => (
                  <HudButton key={pct} label={`${pct / 100}x`} on={hud.speedPct === pct} aria-pressed={hud.speedPct === pct} title={`Game speed ${pct}% ([ and ])`} onClick={() => onSpeed(pct)} className="flex-1 px-0" />
                ))}
              </div>
            )}
            <div role="group" aria-labelledby="graphics-label" className="flex flex-col gap-1 border-t border-[var(--line)] pt-2">
              <span id="graphics-label" className="text-[12px] text-[var(--text-dim)]">
                Graphics
              </span>
              <div className="grid grid-cols-5 gap-1">
                {GRAPHICS_CHOICES.map((c) => (
                  <HudButton key={c} label={GRAPHICS_LABEL[c]} on={picture === c} aria-pressed={picture === c} onClick={() => graphics.set(c)} className="!px-0 text-[12px]" />
                ))}
              </div>
              <p className="text-[11px] leading-snug text-[var(--text-dim)]">
                Imagery: NASA Blue Marble and Black Marble; Sentinel-2 cloudless,{' '}
                <a href="https://s2maps.eu" target="_blank" rel="noreferrer" className="underline">
                  s2maps.eu
                </a>{' '}
                by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 and 2017), CC BY 4.0. Made with Natural Earth.
              </p>
            </div>
            <HudButton label={`Damage numbers: ${numbers ? 'on' : 'off'}`} on={numbers} aria-pressed={numbers} title="Numbers over what you hit while riding a unit" onClick={() => damageNumbers.set(!numbers)} />
            <HudButton label={leaveLabel} tone="danger" onClick={pick(onLeave)} />
          </div>
        )}
      </div>
    </div>
  );
}
