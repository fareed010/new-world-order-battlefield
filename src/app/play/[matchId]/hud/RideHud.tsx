'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { MISSION_SECONDS, missionText } from '../game/hudText';
import AlertSlot from './AlertSlot';
import { PANEL, clock } from './ui';

const CHIP = 'flex min-h-7 items-center gap-2 border bg-black/70 px-2.5 text-[12px] font-medium leading-tight';
const REDRAW_MS = 250;

/**
 * What still reaches the player on a unit and over the globe, where the command HUD is folded away: attacks and
 * other alerts, an enemy superweapon's countdown, low power, the objective at the start, and the minimap once
 * there is radar.
 */
export default function RideHud({ hud, ctrl, riding, narrow, touch, onPointerUp }: { hud: HudSnapshot; ctrl: GameController; riding: boolean; narrow: boolean; touch: boolean; onPointerUp: (e: PointerEvent) => void }) {
  const map = useRef<HTMLCanvasElement>(null);
  const mapShown = riding && hud.minimapOpen && !narrow;
  useEffect(() => {
    if (!mapShown) return;
    const draw = () => {
      if (map.current) ctrl.drawMinimap(map.current);
    };
    draw();
    const id = setInterval(draw, REDRAW_MS);
    return () => clearInterval(id);
  }, [ctrl, mapShown]);
  const attack = hud.alerts.find((a) => a.placed && a.tone !== 'info');
  return (
    <>
      <div
        data-hud="ride"
        className={`pointer-events-none absolute z-[6] flex flex-col items-center gap-1 ${narrow ? 'left-2 top-[72px] w-[min(300px,calc(100%-9rem))] items-start' : `left-1/2 w-[min(420px,40vw)] -translate-x-1/2 ${riding ? 'top-[76px]' : 'top-[68px]'}`}`}
        onPointerUp={onPointerUp}
      >
        <AlertSlot alerts={hud.alerts.slice(0, narrow ? 1 : 2)} breaks={[]} onGo={(id) => ctrl.jumpToAlert(id)} compact={narrow} goKey={riding && !touch ? 'G' : undefined} goId={attack?.id} />
        {hud.enemySuperweapons.map((w) => (
          <span key={w.key} role="status" className={`${CHIP} border-[var(--err)] text-[var(--text-strong)]`}>
            Enemy {w.name}
            <span className="font-mono tabular-nums text-[var(--err)]">{w.ready ? 'READY' : clock(w.secondsLeft)}</span>
          </span>
        ))}
        {hud.lowPower && <span className={`${CHIP} border-[var(--warn)] text-[var(--warn)]`}>Low power: build a Power Plant</span>}
        {riding && hud.elapsedSeconds < MISSION_SECONDS * 3 && hud.alerts.length === 0 && !hud.roleHint && <span className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>{missionText(hud.enemyDirection, hud.enemyDirections)}</span>}
        {narrow && hud.roleHint && (
          <span role="status" className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>
            {hud.roleHint}
          </span>
        )}
      </div>
      {mapShown && (
        <div className={`${PANEL} pointer-events-none absolute bottom-4 left-4 z-[6] w-[200px] p-1 opacity-90`}>
          <canvas ref={map} aria-label="Minimap" className="block w-full bg-black" style={{ aspectRatio: '2 / 1' }} />
        </div>
      )}
    </>
  );
}
