'use client';

import { useEffect, useRef } from 'react';
import type { GameController } from '../game/controller';
import { HudButton, HudLabel, PANEL, POPOVER } from './ui';

const REDRAW_MS = 250;

/** Where the notices of an upright phone stand while the map is open: below it (its top, its header, half its width, its frame). */
export const BELOW_MAP = 'top-[calc(124px+min(560px,100vw-16px)/2)] portrait:top-[calc(164px+min(560px,100vw-16px)/2)]';

/** The whole map over a ridden unit's view. On a touch screen a tap on it sends the unit there. */
export default function RideMap({ ctrl, touch, go }: { ctrl: GameController; touch: boolean; /** How the unit gets there: "sail". */ go: string }) {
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
    // As large as it can be beside the crosshair.
    return (
      <div className={`${PANEL} pointer-events-none w-[calc(min(46vw,88vh)/var(--zoom,1))] p-[3px]`}>
        <canvas ref={map} aria-label="Map" className="block w-full bg-[var(--bg)]" style={{ aspectRatio: '2 / 1' }} />
      </div>
    );
  return (
    <section aria-label="Whole map" className={`${POPOVER} absolute inset-x-2 top-[66px] portrait:top-[106px] z-30 mx-auto max-w-[560px] short:left-[208px] short:mx-0 short:max-w-[min(440px,52vw,calc(200vh-410px))]`}>
      <header className="flex h-[50px] items-center pl-4 pr-1">
        <HudLabel className="min-w-0 flex-1 truncate">Tap a place to {go} there</HudLabel>
        <HudButton label="Close" onClick={() => ctrl.views.toggleMap()} />
      </header>
      <canvas
        ref={map}
        aria-label={`Map: tap a place to ${go} there`}
        className="block w-full touch-none bg-[var(--bg)]"
        style={{ aspectRatio: '2 / 1' }}
        onPointerUp={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          ctrl.driveToMapPoint(e.clientX - r.left, e.clientY - r.top, r.width);
        }}
      />
    </section>
  );
}
