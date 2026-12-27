'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { leftHanded } from '@/lib/leftHanded';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import { SKIRMISH_SPEEDS_PCT } from '@/engine/LockstepLoop';
import type { HudSnapshot } from '../game/controller';
import { GRAPHICS_CHOICES, GRAPHICS_LABEL, damageNumbers, graphics } from '../game/graphics';
import { Figure, HudButton, HudFact, HudTab, KeyCap, POPOVER } from './ui';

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
  /** Without it the button is left out. */
  onPlayers?: () => void;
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
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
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
      root.current?.querySelector('button')?.focus();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [menu]);
  const crisis = hud.crisis !== null;
  const incoming = hud.diplomacy?.incoming ?? 0;
  const pick = (run: () => void) => () => {
    setMenu(false);
    run();
  };
  const alive = hud.players.filter((p) => !p.defeated).length;
  return (
    <div data-keep className="pointer-events-auto flex shrink-0 gap-0.5">
      {onPlayers && (
        <HudButton icon="players" iconOnly className="h-11" label={crisis ? 'Cabinet' : incoming ? `Players: ${incoming} offer${incoming === 1 ? '' : 's'}` : `Players ${alive}`} title={compact ? undefined : crisis ? 'Cabinet: who sits in which chair (B)' : 'Players and alliances (B)'} on={playersOpen} tone={incoming ? 'main' : 'plain'} aria-expanded={playersOpen} aria-keyshortcuts="B" onClick={onPlayers}>
          <Figure size="s" aria-hidden className="text-inherit">
            {crisis ? hud.crisis!.seals.filter((s) => !s.bot).length : incoming ? `+${incoming}` : alive}
          </Figure>
          {!compact && <KeyCap k="B" />}
        </HudButton>
      )}
      {onPause && hud.canPause && <HudButton icon={hud.paused ? 'play' : 'pause'} iconOnly className="h-11 w-[68px]" label={hud.paused ? 'Resume' : 'Pause'} title={hud.paused ? 'Resume (P)' : 'Pause (P)'} k="P" on={hud.paused} onClick={onPause} />}
      {onChat && <HudButton icon="chat" iconOnly className="h-11" label="Chat" k="Enter" onClick={onChat} title="Chat (Enter)" />}
      {!compact && <AudioSettingsButton variant="hud-icon" placement="below-end" />}
      <div ref={root} className="relative">
        <HudButton icon="menu" iconOnly={compact} className="h-11" label="Menu" on={menu} aria-expanded={menu} onClick={() => setMenu(!menu)} />
        {menu && (
          <div className={`${POPOVER} absolute right-0 top-full z-30 mt-1.5 flex w-[300px] flex-col gap-1 p-2.5 short:max-h-[calc(100dvh-66px)] short:overflow-y-auto short:overscroll-contain short:[&>*]:shrink-0 [&>button]:h-10 [&>button]:justify-start pointer-coarse:[&>button]:h-11`}>
            {compact && <AudioSettingsButton variant="hud" placement="below-end" className="w-full" />}
            <HudButton icon="help" label="All controls" k="?" onClick={pick(onControls)} />
            {onSpeed && hud.canPause && (
              <div role="group" aria-labelledby="speed-label" className="mt-1.5 flex flex-col gap-1">
                <HudFact id="speed-label">Game speed</HudFact>
                <div className="flex gap-0.5">
                  {SKIRMISH_SPEEDS_PCT.map((pct) => (
                    <HudTab key={pct} label={`${pct / 100}x`} chosen={hud.speedPct === pct} title={`Game speed ${pct}% ([ and ])`} onClick={() => onSpeed(pct)} className="flex-1 px-0" />
                  ))}
                </div>
              </div>
            )}
            <div role="group" aria-labelledby="graphics-label" className="mt-1.5 flex flex-col gap-1">
              <HudFact id="graphics-label">Graphics</HudFact>
              <div className="flex gap-0.5">
                {GRAPHICS_CHOICES.map((c) => (
                  <HudTab key={c} label={GRAPHICS_LABEL[c]} chosen={picture === c} onClick={() => graphics.set(c)} className="flex-1 px-0" />
                ))}
              </div>
            </div>
            <div role="group" aria-labelledby="numbers-label" className="mt-1.5 flex items-center gap-0.5" title="Numbers over what you hit while riding a unit">
              <HudFact id="numbers-label" className="flex-1">
                Damage numbers
              </HudFact>
              <HudTab label="Off" chosen={!numbers} onClick={() => damageNumbers.set(false)} />
              <HudTab label="On" chosen={numbers} onClick={() => damageNumbers.set(true)} />
            </div>
            <div role="group" aria-labelledby="hand-label" className="hidden items-center gap-0.5 pointer-coarse:flex">
              <HudFact id="hand-label" className="flex-1">
                Fire with the
              </HudFact>
              <HudTab label="Left" chosen={left} aria-label="Fire with the left thumb" onClick={() => leftHanded.set(true)} />
              <HudTab label="Right" chosen={!left} aria-label="Fire with the right thumb" onClick={() => leftHanded.set(false)} />
            </div>
            <HudButton label={leaveLabel} tone="danger" className="mt-1.5" onClick={pick(onLeave)} />
            <p className="mt-1.5 text-[12px] leading-snug text-[var(--text-dim)]">
              Imagery: NASA Blue Marble and Black Marble; Sentinel-2 cloudless,{' '}
              <a href="https://s2maps.eu" target="_blank" rel="noreferrer" className="underline">
                s2maps.eu
              </a>{' '}
              by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 and 2017), CC BY 4.0. Made with Natural Earth.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
