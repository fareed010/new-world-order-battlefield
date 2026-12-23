'use client';

import type { PointerEvent } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { MISSION_SECONDS, missionText } from '../game/hudText';
import { PAD } from '../game/gamepad';
import AlertSlot from './AlertSlot';
import RideBuild, { OrderLine, RideQueue, type RideOrder } from './RideBuild';
import { AfterLoss, AirliftCall, SquadOrders, TroubleCall } from './RideOrders';
import RideMap from './RideMap';
import { KeyCap, clock } from './ui';

const CHIP = 'flex min-h-7 items-center gap-2 border bg-black/70 px-2.5 text-[12px] font-medium leading-tight';

/**
 * What still reaches the player on a unit and over the globe, where the command HUD is folded away: attacks and
 * other alerts, a unit in trouble, an enemy superweapon's countdown, low power, the objective at the start; and on a
 * unit the squad's orders, the build queue and cards, the whole map (Tab, with radar) and the choice after a loss.
 */
export default function RideHud({ ownGoal, hud, ctrl, riding, narrow, touch, order, onPointerUp, onDone }: { /** An operation shows its own goal. */ ownGoal: boolean; hud: HudSnapshot; ctrl: GameController; riding: boolean; narrow: boolean; touch: boolean; /** What Field orders ask for now. */ order: RideOrder | null; onPointerUp: (e: PointerEvent) => void; onDone: () => void }) {
  const view = riding ? hud.view : null;
  const fallen = view?.fallen ?? null;
  const mapShown = !!view?.wholeMap && hud.minimapOpen && !fallen;
  const building = !!view && !fallen && hud.deck.armed;
  const alerts = fallen ? [] : hud.alerts.filter((a) => a.id !== view?.ownAlert);
  const attack = alerts.find((a) => a.placed && a.tone !== 'info');
  return (
    <>
      <div
        data-hud="ride"
        className={`pointer-events-none absolute z-[6] flex flex-col items-center gap-1 ${narrow ? 'left-2 top-[72px] w-[min(300px,calc(100%-12.25rem))] items-start' : `left-1/2 w-[min(420px,40vw)] -translate-x-1/2 ${riding ? 'top-[90px]' : 'top-[68px]'}`}`}
        onPointerUp={onPointerUp}
      >
        <AlertSlot alerts={alerts.slice(0, narrow && view?.trouble ? 0 : riding ? 1 : 2)} breaks={[]} onGo={(id) => ctrl.jumpToAlert(id)} compact={narrow} goKey={riding && !touch && !view?.trouble ? (view?.pad ? PAD.alert.name : 'G') : undefined} goId={riding && view?.trouble ? undefined : attack?.id} />
        {narrow && view?.trouble && !fallen && <TroubleCall trouble={view.trouble} pad={view.pad} views={ctrl.views} touch={touch} onDone={onDone} />}
        {hud.enemySuperweapons.map((w) => (
          <span key={w.key} role="status" className={`${CHIP} border-[var(--err)] text-[var(--text-strong)]`}>
            Enemy {w.name}
            <span className="font-mono tabular-nums text-[var(--err)]">{w.ready ? 'READY' : clock(w.secondsLeft)}</span>
          </span>
        ))}
        {(narrow || !riding) && !fallen && <OrderLine hud={hud} order={order} pad={!!view?.pad} riding={riding} />}
        {riding && !ownGoal && hud.elapsedSeconds < MISSION_SECONDS * 3 && hud.alerts.length === 0 && !hud.roleHint && <span className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>{missionText(hud.enemyDirection, hud.enemyDirections)}</span>}
        {narrow && hud.roleHint && !fallen && (
          <span role="status" className={`${CHIP} border-[var(--line)] text-[var(--text)]`}>
            {hud.roleHint}
          </span>
        )}
      </div>
      {view && !fallen && !narrow && <RideQueue hud={hud} order={order} pad={view.pad} />}
      {/* One thing to do at a time, by the unit's own panel. */}
      {!narrow && view?.trouble && !fallen && !building && (
        <div className="absolute bottom-[142px] right-5 z-[6]">
          <TroubleCall trouble={view.trouble} pad={view.pad} views={ctrl.views} touch={touch} onDone={onDone} />
        </div>
      )}
      {view && !fallen && !touch && (
        <div className={`pointer-events-none absolute z-[6] flex flex-col items-start gap-2 ${narrow ? 'bottom-3 left-3' : 'bottom-4 left-4'}`}>
          {view.airlift && <AirliftCall airlift={view.airlift} pad={view.pad} views={ctrl.views} onDone={onDone} />}
          <SquadOrders view={view} />
          {hud.minimapOpen && (
            <span className="whitespace-nowrap bg-black/60 px-2 text-[12px] leading-6 text-[var(--text-muted)]">
              <KeyCap k={view.pad ? PAD.map.name : 'Tab'} /> {mapShown ? 'close up' : 'whole map'}
            </span>
          )}
          {mapShown ? (
            <RideMap ctrl={ctrl} touch={false} narrow={narrow} />
          ) : (
            // The round map of the surroundings is drawn on the battlefield's canvas (game/tacMap.ts).
            <div aria-hidden className={narrow ? 'h-[126px]' : 'h-[188px]'} />
          )}
        </div>
      )}
      {touch && mapShown && !building && <RideMap ctrl={ctrl} touch narrow={narrow} />}
      {building && <RideBuild hud={hud} ctrl={ctrl} narrow={narrow} pad={view.pad} />}
      {fallen && <AfterLoss fallen={fallen} pad={!!view?.pad} views={ctrl.views} onDone={onDone} />}
    </>
  );
}
