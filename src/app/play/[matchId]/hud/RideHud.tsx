'use client';

import type { CSSProperties, PointerEvent } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { MISSION_SECONDS, missionShortText, missionText, spaceAlertTarget } from '../game/hudText';
import { PAD } from '../game/gamepad';
import { oneNotice, tacMapPlace } from '../game/tacMap';
import CrisisRide from './crisis/CrisisRide';
import ChairDeck from './crisis/ChairDeck';
import NoticeSlot from './NoticeSlot';
import RideBuild, { OrderLine, RideQueue, RideSuperweapons, type RideOrder } from './RideBuild';
import { AfterLoss, AirliftCall, SquadOrders } from './RideOrders';
import RideMap, { BELOW_MAP } from './RideMap';
import { HudFact, KeyCap } from './ui';

/**
 * What still reaches the player on a unit and over the globe, where the command HUD is folded away: one notice at
 * a time (NoticeSlot), an enemy superweapon's countdown and what the base needs, each in its own place; and on a unit
 * the squad's orders, the build queue and cards, the whole map (Tab, with radar) and the choice after a loss.
 */
export default function RideHud({ scale, ownGoal, hud, ctrl, riding, narrow, touch, order, onPointerUp, onDone }: { /** HUD_SCALE for this window. */ scale: number; /** An operation shows its own goal. */ ownGoal: boolean; hud: HudSnapshot; ctrl: GameController; riding: boolean; narrow: boolean; touch: boolean; /** What Field orders ask for now. */ order: RideOrder | null; onPointerUp: (e: PointerEvent) => void; onDone: () => void }) {
  const view = riding ? hud.view : null;
  const fallen = view?.fallen ?? null;
  const mapShown = !!view?.wholeMap && hud.minimapOpen && !fallen;
  const building = !!view && !fallen && hud.deck.armed;
  const { crisis } = hud;
  // The goal can wait; an enemy high in front of the player cannot.
  const lesson = riding && !crisis && (narrow || !view?.foeHigh) && hud.elapsedSeconds < MISSION_SECONDS * 3 ? (narrow ? missionShortText : missionText)(ownGoal, hud.enemyDirection, hud.enemyDirections) : null;
  // A warning comes before the order, unless the order answers it.
  const oneOf = touch && riding && oneNotice(window.innerWidth, window.innerHeight);
  const answers = oneOf && (order?.defend ?? 0) > 0;
  const onDo = touch && riding ? () => ctrl.buildNext() : undefined;
  const round = 2 * tacMapPlace(window.innerWidth / scale, window.innerHeight / scale, false).r + 4;
  // Under the funds in the corner; without those, over the notices.
  const cornered = !!view && !fallen && !narrow && !crisis;
  const war = crisis && view && !fallen ? <CrisisRide crisis={crisis} touch={touch} onNext={() => ctrl.stepRide()} /> : null;
  // An upright window has the compass between the view buttons and these (compassRow in game/compassNames.ts).
  // On a phone held sideways the notices end where the compass and the danger warning may begin (NOTICES_END in game/compassNames.ts, NOTICES_W in game/gunHud.ts).
  return (
    <div className="pointer-events-none absolute inset-0" style={{ zoom: scale, '--zoom': scale } as CSSProperties}>
      <div
        data-hud="ride"
        data-keep
        className={`pointer-events-none absolute z-[6] flex flex-col gap-1 ${narrow ? `left-2 ${touch && mapShown && !building ? BELOW_MAP : war ? 'top-[136px] portrait:top-[176px]' : `top-[72px] ${riding ? 'portrait:top-[112px]' : ''}`} short:top-2 ${war ? 'w-[min(256px,calc(100%-1rem))] items-start short:w-[270px]' : 'w-[min(300px,calc(100%-12.25rem))] items-start short:w-[196px]'}` : `left-1/2 w-[min(420px,40vw)] -translate-x-1/2 items-center ${riding ? 'top-[90px]' : 'top-[68px]'}`}`}
        onPointerUp={onPointerUp}
      >
        {narrow && war}
        {!crisis && !cornered && hud.enemySuperweapons.length > 0 && (
          <div className={`flex w-full flex-col gap-1 ${narrow ? 'items-start' : 'items-center'} ${oneOf ? 'portrait:[&:has(~[data-hud=notice]>*)]:hidden' : ''}`}>
            <RideSuperweapons hud={hud} most={oneOf ? 1 : undefined} />
          </div>
        )}
        {!fallen && !answers && <NoticeSlot hud={hud} ctrl={ctrl} touch={touch} spaceId={spaceAlertTarget(hud.alerts)?.id} aimWarning={null} lesson={oneOf && order ? null : lesson} offer={null} place="w-full" compact={narrow} onDone={onDone} />}
        {/* A phone has room above its buttons for two lines: the countdown comes before the order. */}
        {!crisis && !cornered && !fallen && !(narrow && hud.enemySuperweapons.length > 0) && (
          <div className={`flex w-full flex-col gap-1 ${narrow ? 'items-start' : 'items-center'} ${oneOf ? '[[data-hud=notice]:has(>*)~&]:hidden' : ''}`}>
            <OrderLine hud={hud} order={order} pad={!!view?.pad} riding={riding} onDo={onDo} brief={narrow} />
          </div>
        )}
      </div>
      {!narrow && war && <div className="pointer-events-none absolute left-3 top-3 z-[6] w-[min(360px,28vw)]">{war}</div>}
      {/* Whoever looks on from a unit of another chair keeps the cards of his own, on the number keys, over the name and strength of the unit (driveHud.ts). */}
      {!narrow && !touch && view?.looksOn && crisis && ctrl.crisis && !fallen && (
        <div className="absolute bottom-[90px] right-4 z-[6] w-[360px]">
          <ChairDeck crisis={{ ...crisis, next: null, job: null }} desk={ctrl.crisis} touch={touch} narrow onChange={ctrl.refreshHud} />
        </div>
      )}
      {cornered && <RideQueue hud={hud} order={order} pad={view.pad} onDo={onDo} />}
      {view && !fallen && !touch && (
        <div data-keep className={`pointer-events-none absolute z-[6] flex flex-col items-start gap-2 short:flex-row-reverse short:items-end ${narrow ? 'bottom-3 left-3' : 'bottom-4 left-4'}`}>
          {/* A low window has room for them beside the map, not over it. */}
          <div className="contents short:flex short:flex-col short:items-start short:gap-1">
          {view.airlift && <AirliftCall airlift={view.airlift} pad={view.pad} views={ctrl.views} onDone={onDone} />}
          {/* With the build cards open the number keys are theirs. */}
          {!view.looksOn && <SquadOrders view={view} waits={building} />}
          {hud.minimapOpen && (mapShown || view.mapHint) && (
            <span className="hud-fade -mb-1 flex h-7 items-center gap-1.5 whitespace-nowrap pl-2 pr-8">
              <KeyCap k={view.pad ? PAD.map.name : 'Tab'} />
              <HudFact className="text-[17px] text-[var(--text)]">{mapShown ? 'Close up' : 'Whole map'}</HudFact>
            </span>
          )}
          </div>
          {mapShown ? (
            <RideMap ctrl={ctrl} touch={false} go={view?.go ?? 'drive'} />
          ) : (
            // The round map of the surroundings is drawn on the battlefield's canvas (game/tacMap.ts).
            <div aria-hidden style={{ width: round, height: round }} />
          )}
        </div>
      )}
      {touch && mapShown && !building && <RideMap ctrl={ctrl} touch go={view?.go ?? 'drive'} />}
      {building && <RideBuild hud={hud} ctrl={ctrl} narrow={narrow} touch={touch} pad={view.pad} />}
      {fallen && <AfterLoss fallen={fallen} pad={!!view?.pad} views={ctrl.views} onDone={onDone} />}
    </div>
  );
}
