'use client';

import { useRef, type PointerEvent, type RefObject } from 'react';
import type { HudSnapshot } from '../game/controller';
import { MINIMAP_W } from './hudLayout';
import { HudFact, HudLabel, PANEL } from './ui';

/** The minimap. Without radar it folds to a line, just as wide, that says what switches it on: the row beside it never moves. */
export default function MinimapPanel({
  hud,
  canvasRef,
  onPoint,
  onCommand,
  onPing,
}: {
  hud: HudSnapshot;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  /** Left-click or drag; true when the click gave an armed order (no drag then). */
  onPoint: (x: number, y: number, width: number, shift: boolean) => boolean;
  onCommand: (x: number, y: number, width: number, shift: boolean) => void;
  /** Alt+click (online). */
  onPing?: (x: number, y: number, width: number) => void;
}) {
  const dragging = useRef(false);
  const at = (ev: PointerEvent<HTMLCanvasElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return [ev.clientX - r.left, ev.clientY - r.top, r.width] as const;
  };
  return (
    <div data-keep className={`${PANEL} relative shrink-0 p-[3px]`} style={{ width: MINIMAP_W }}>
      <canvas
        ref={canvasRef}
        aria-label="Minimap"
        className={`block w-full touch-none bg-[var(--bg)] ${hud.minimapOpen ? 'cursor-pointer' : 'hidden'}`}
        style={{ aspectRatio: '2 / 1' }}
        onContextMenu={(ev) => ev.preventDefault()}
        onPointerDown={(ev) => {
          if (ev.button === 2) {
            ev.preventDefault();
            onCommand(...at(ev), ev.shiftKey);
            return;
          }
          if (ev.button !== 0) return;
          if (ev.altKey && onPing) return onPing(...at(ev));
          if (onPoint(...at(ev), ev.shiftKey)) return;
          dragging.current = true;
          ev.currentTarget.setPointerCapture(ev.pointerId);
        }}
        onPointerMove={(ev) => {
          if (dragging.current) onPoint(...at(ev), ev.shiftKey);
        }}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      />
      {!hud.minimapOpen && (
        <button type="button" onClick={() => onPoint(0, 0, 1, false)} className="flex h-[42px] w-full flex-col items-center justify-center gap-1 text-center">
          <HudLabel tone={hud.radar === 'low_power' ? 'err' : undefined}>Minimap offline</HudLabel>
          <HudFact>{hud.radar === 'low_power' ? 'Low power: build a Power Plant' : 'Build a Radar Dome to switch it on'}</HudFact>
        </button>
      )}
    </div>
  );
}
