'use client';

import { useEffect, useRef } from 'react';
import type { GameController } from '../game/controller';
import { PANEL } from './ui';

const REDRAW_MS = 250;

/** The whole map over a ridden unit's view. On a touch screen a tap on it sends the unit there. */
export default function RideMap({ ctrl, touch, narrow }: { ctrl: GameController; touch: boolean; narrow: boolean }) {
  const map = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      if (map.current) ctrl.drawMinimap(map.current);
    };
    draw();
    const id = setInterval(draw, REDRAW_MS);
    return () => clearInterval(id);
  }, [ctrl]);
  if (!touch)
    return (
      <div className={`${PANEL} pointer-events-none p-1 ${narrow ? 'w-[220px]' : 'w-[280px]'}`}>
        <canvas ref={map} aria-label="Map" className="block w-full bg-black" style={{ aspectRatio: '2 / 1' }} />
      </div>
    );
  return (
    <section aria-label="Whole map" className={`${PANEL} absolute inset-x-2 top-[66px] z-30 mx-auto max-w-[560px] bg-[var(--panel-solid)] short:max-w-[min(440px,52vw)]`}>
      <header className="flex h-11 items-center border-b border-[var(--line)] pl-3 text-[13px] text-[var(--text)]">
        <span className="min-w-0 flex-1 truncate">Tap a place to drive there</span>
        <button type="button" onClick={() => ctrl.views.toggleMap()} className="h-11 px-4 text-[14px] text-[var(--text-strong)]">
          Close
        </button>
      </header>
      <canvas
        ref={map}
        aria-label="Map: tap a place to drive there"
        className="block w-full touch-none bg-black"
        style={{ aspectRatio: '2 / 1' }}
        onPointerUp={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          ctrl.driveToMapPoint(e.clientX - r.left, e.clientY - r.top, r.width);
        }}
      />
    </section>
  );
}
