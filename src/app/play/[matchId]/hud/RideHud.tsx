'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { MISSION_SECONDS, missionText } from '../game/hudText';
import AlertSlot from './AlertSlot';
import RideBuild, { RideQueue } from './RideBuild';
import { AfterLoss, SquadOrders, TroubleCall } from './RideOrders';
import { KeyCap, PANEL, clock } from './ui';

const CHIP = 'flex min-h-7 items-center gap-2 border bg-black/70 px-2.5 text-[12px] font-medium leading-tight';
const REDRAW_MS = 250;

/**
 * What still reaches the player on a unit and over the globe, where the command HUD is folded away: attacks and
 * other alerts, a unit in trouble, an enemy superweapon's countdown, low power, the objective at the start; and on a
 * unit the squad's orders, the build queue and cards, the whole map (Tab, with radar) and the choice after a loss.
 */
export default function RideHud({ hud, ctrl, riding, narrow, touch, nextId, onPointerUp, onDone }: { hud: HudSnapshot; ctrl: GameController; riding: boolean; narrow: boolean; touch: boolean; /** The building Field orders ask for next. */ nextId: string | null; onPointerUp: (e: PointerEvent) => void; onDone: () => void }) {
  const map = useRef<HTMLCanvasElement>(null);
  const view = riding ? hud.view : null;
  const fallen = view?.fallen ?? null;
  const mapShown = !!view?.wholeMap && hud.minimapOpen && !fallen;
  const building = !!view && !fallen && hud.deck.armed;
  useEffect(() => {
    if (!mapShown) return;
    const draw = () => {
      if (map.current) ctrl.drawMinimap(map.current);
    };
    draw();
    const id = setInterval(draw, REDRAW_MS);
    return () => clearInterval(id);
  }, [ctrl, mapShown]);
  const alerts = fallen ? [] : hud.alerts.filter((a) => a.id !== view?.ownAlert);
  const attack = alerts.find((a) => a.placed && a.tone !== 'info');
  return (
    <>
      <div
        data-hud="ride"
        className={`pointer-events-none absolute z-[6] flex flex-col items-center gap-1 ${narrow ? 'left-2 top-[72px] w-[min(300px,calc(100%-12.25rem))] items-start' : `left-1/2 w-[min(420px,40vw)] -translate-x-1/2 ${riding ? 'top-[90px]' : 'top-[68px]'}`}`}
        onPointerUp={onPointerUp}
      >
        <AlertSlot alerts={alerts.slice(0, narrow && view?.trouble ? 0 : riding ? 1 : 2)} breaks={[]} onGo={(id) => ctrl.jumpToAlert(id)} compact={narrow} goKey={riding && !touch && !view?.trouble ? 'G' : undefined} goId={riding && view?.trouble ? undefined : attack?.id} />
        {narrow && view?.trouble && !fallen && <TroubleCall trouble={view.trouble} views={ctrl.views} touch={touch} onDone={onDone} />}
        {hud.enemySuperweapons.map((w) => (
          <span key={w.key} role="status" className={`${CHIP} border-[var(--err)] text-[var(--text-strong)]`}>
            Enemy {w.name}
            <span className="font-mono tabular-nums text-[var(--err)]">{w.ready ? 'READY' : clock(w.secondsLeft)}</span>
          </span>
        ))}
        {hud.lowPower && (narrow || !riding) && <span className={`${CHIP} border-[var(--warn)] text-[var(--warn)]`}>Low power: build a Power Plant</span>}
        {riding && hud.elapsedSeconds < MISSION_SECONDS * 3 && hud.alerts.length === 0 && !hud.roleHint && <span className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>{missionText(hud.enemyDirection, hud.enemyDirections)}</span>}
        {narrow && hud.roleHint && !fallen && (
          <span role="status" className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>
            {hud.roleHint}
          </span>
        )}
      </div>
      {view && !fallen && !narrow && <RideQueue hud={hud} nextId={nextId} />}
      {/* One thing to do at a time, by the unit's own panel. */}
      {!narrow && view?.trouble && !fallen && !building && (
        <div className="absolute bottom-[142px] right-5 z-[6]">
          <TroubleCall trouble={view.trouble} views={ctrl.views} touch={touch} onDone={onDone} />
        </div>
      )}
      {view && !fallen && !touch && (
        <div className={`pointer-events-none absolute z-[6] flex flex-col items-start gap-2 ${narrow ? 'bottom-3 left-3' : 'bottom-4 left-4'}`}>
          <SquadOrders view={view} />
          {hud.minimapOpen && (
            <span className="whitespace-nowrap bg-black/60 px-2 text-[12px] leading-6 text-[var(--text-muted)]">
              <KeyCap k="Tab" /> {mapShown ? 'close up' : 'whole map'}
            </span>
          )}
          {mapShown ? (
            <div className={`${PANEL} pointer-events-none p-1 ${narrow ? 'w-[220px]' : 'w-[280px]'}`}>
              <canvas ref={map} aria-label="Map" className="block w-full bg-black" style={{ aspectRatio: '2 / 1' }} />
            </div>
          ) : (
            // The round map of the surroundings is drawn on the battlefield's canvas (game/tacMap.ts).
            <div aria-hidden className={narrow ? 'h-[126px]' : 'h-[188px]'} />
          )}
        </div>
      )}
      {building && <RideBuild hud={hud} ctrl={ctrl} narrow={narrow} />}
      {fallen && <AfterLoss fallen={fallen} views={ctrl.views} onDone={onDone} />}
    </>
  );
}
