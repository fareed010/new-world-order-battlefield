'use client';

import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import { useSteering } from '@/app/menu/useSteering';
import { SKIRMISH_SPEEDS_PCT } from '@/engine/LockstepLoop';
import { leftHanded } from '@/lib/leftHanded';
import { lookSpeed, lookSpeedBy } from '@/lib/lookSettings';
import { fullScreen } from '@/app/shell/fullScreen';
import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import { GRAPHICS_CHOICES, GRAPHICS_LABEL, damageNumbers, graphics } from '../game/graphics';
import { Figure, HudButton, HudFact, HudTab, POPOVER } from './ui';

/** What opens it: a press on one of these closes it by itself. */
export const MENU_BUTTON = 'data-menu-button';

/**
 * The menu of a running battle, from the Menu button, Esc or a gamepad's Start, over the battlefield as on a unit. Arrow
 * keys and the gamepad move through it. Whoever opens it closes it; the keys then go back to where they were.
 */
export default function BattleMenu({
  hud,
  compact,
  onSpeed,
  onControls,
  onLeave,
  leaveLabel,
  onClose,
}: {
  hud: HudSnapshot;
  /** Phones: the sound has no button of its own there. */
  compact: boolean;
  onSpeed?: (pct: number) => void;
  onControls: () => void;
  onLeave: () => void;
  leaveLabel: string;
  onClose: () => void;
}) {
  const picture = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  const numbers = useSyncExternalStore(damageNumbers.subscribe, damageNumbers.get, () => damageNumbers.initial);
  const look = useSyncExternalStore(lookSpeed.subscribe, lookSpeed.get, () => lookSpeed.initial);
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
  const whole = useSyncExternalStore(fullScreen.subscribe, fullScreen.get, fullScreen.initial);
  const root = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    const from = document.activeElement;
    root.current?.querySelector('button')?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element;
      if (!root.current?.contains(at) && !at.closest?.(`[${MENU_BUTTON}]`)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) close();
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey, true);
      const back = from instanceof HTMLElement && from.isConnected && from !== document.body ? from : document.querySelector<HTMLElement>('canvas[aria-label="Battlefield"]');
      // Not from a dialog the menu has just opened.
      requestAnimationFrame(() => {
        if (document.activeElement === document.body) back?.focus({ preventScroll: true });
      });
    };
  }, []);
  useSteering(root, { anyKey: null, back: onClose, start: false });
  const pick = (run: () => void) => () => {
    onClose();
    run();
  };
  return (
    <div ref={root} role="group" aria-label="Menu" className={`${POPOVER} hud-enter flex w-[300px] flex-col gap-1 p-2.5 max-h-[calc(100dvh-66px)] overflow-y-auto overscroll-contain [&>*]:shrink-0 [&>button]:h-10 [&>button]:justify-start pointer-coarse:[&>button]:h-11`}>
      <HudButton icon="play" label="Back to the battle" k={hud.view?.pad ? PAD.command.name : 'Esc'} onClick={onClose} />
      {compact && <AudioSettingsButton variant="hud" placement="below-end" className="w-full [&_[role=dialog]]:max-h-none [&_[role=dialog]]:w-full" />}
      <HudButton icon="help" label="All controls" k={hud.view?.pad ? undefined : '?'} onClick={pick(onControls)} />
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
      {whole !== null && (
        <div data-row role="group" aria-labelledby="whole-label" className="mt-1.5 flex items-center gap-0.5">
          <HudFact id="whole-label" className="flex-1">
            Full screen
          </HudFact>
          <HudTab label="Off" chosen={!whole} onClick={() => void fullScreen.set(false)} />
          <HudTab label="On" chosen={whole} onClick={() => void fullScreen.set(true)} />
        </div>
      )}
      {hud.view && (
        <div data-row role="group" aria-labelledby="look-label" className="mt-1.5 flex items-center gap-0.5" title="How fast the view turns on a unit: mouse, finger and gamepad">
          <HudFact id="look-label" className="flex-1">
            Look speed
          </HudFact>
          <HudButton label="−" aria-label="Look slower" off={lookSpeedBy(-1, look) === look} onClick={() => lookSpeed.set(lookSpeedBy(-1, look))} />
          <Figure size="s" role="status" className="w-14 text-center">
            {`${look}%`}
          </Figure>
          <HudButton label="+" aria-label="Look faster" off={lookSpeedBy(1, look) === look} onClick={() => lookSpeed.set(lookSpeedBy(1, look))} />
        </div>
      )}
      <div data-row role="group" aria-labelledby="numbers-label" className="mt-1.5 flex items-center gap-0.5" title="Numbers over what you hit while riding a unit">
        <HudFact id="numbers-label" className="flex-1">
          Damage numbers
        </HudFact>
        <HudTab label="Off" chosen={!numbers} onClick={() => damageNumbers.set(false)} />
        <HudTab label="On" chosen={numbers} onClick={() => damageNumbers.set(true)} />
      </div>
      <div data-row role="group" aria-labelledby="hand-label" className="hidden items-center gap-0.5 pointer-coarse:flex">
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
  );
}
