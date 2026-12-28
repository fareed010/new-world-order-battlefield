'use client';

import type { PointerEvent, ReactNode, RefObject } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import type { PendingOffer } from '../game/diplomacy';
import HudErrorBoundary from '../HudErrorBoundary';
import { useMedia } from '../useMedia';
import BuildDeck from './BuildDeck';
import ChairDeck from './crisis/ChairDeck';
import CrisisTop, { Asked, Incoming } from './crisis/CrisisTop';
import CommandBar from './CommandBar';
import MinimapPanel from './MinimapPanel';
import NoticeSlot from './NoticeSlot';
import OfferPins from './OfferPins';
import PlayersDrawer, { type AllianceActions } from './PlayersDrawer';
import DroneButton from './DroneButton';
import PowerRail from './PowerRail';
import ResourceBar from './ResourceBar';
import TopActions from './TopActions';
import { DECK_W, HUD_GAP, MINIMAP_W, STACK_QUERY } from './hudLayout';

/**
 * The match HUD on wide windows, over a battlefield that fills the screen: funds and power top left,
 * one notice at a time top centre, players and menu top right, minimap and commands bottom left, powers and build
 * cards bottom right. Each region has its own error boundary, so one that fails leaves the rest.
 */
export default function WideHud({
  hud,
  ctrl,
  nationId,
  matchLabel,
  minimapRef,
  orders,
  nextId,
  spaceAlertId,
  playersOpen,
  onPlayers,
  offers,
  allianceActions,
  online,
  diplomacyLabel,
  onChat,
  inert,
  lost,
  touch,
  aimWarning,
  lesson,
  offer,
  onNoticeDone,
  onPointerUp,
  onDeckTall,
  scale,
}: {
  /** HUD_SCALE for this window. */
  scale: number;
  hud: HudSnapshot;
  ctrl: GameController;
  nationId: string;
  matchLabel: string;
  minimapRef: RefObject<HTMLCanvasElement | null>;
  /** The Field orders line, docked above the commands. */
  orders: ReactNode;
  nextId: string | null;
  spaceAlertId?: number;
  playersOpen: boolean;
  onPlayers: (open: boolean) => void;
  /** Offers to pin under the Players button (none while the drawer shows them). */
  offers: PendingOffer[];
  allianceActions: AllianceActions;
  online: boolean;
  diplomacyLabel?: string;
  onChat?: () => void;
  /** Behind a dialog that owns the keyboard. */
  inert: boolean;
  /** Seat lost: the battle goes on without this player. */
  lost: boolean;
  touch: boolean;
  /** For the notice slot: see NoticeSlot. */
  aimWarning: string | null;
  lesson: string | null;
  offer: string | null;
  onNoticeDone: () => void;
  onPointerUp: (e: PointerEvent) => void;
  /** World Crisis: how tall the cards of the chair are. */
  onDeckTall: (px: number, chairs: number) => void;
}) {
  const stacked = useMedia(STACK_QUERY);
  const over = hud.phase === 'finished';
  const commanding = !over && !hud.localDefeated;
  const notice = (place: string) => (
    <HudErrorBoundary>
      <NoticeSlot hud={hud} ctrl={ctrl} touch={touch} spaceId={spaceAlertId} aimWarning={aimWarning} lesson={lesson} offer={offer} place={place} onDone={onNoticeDone} />
    </HudErrorBoundary>
  );
  const minimap = (
    <MinimapPanel
      hud={hud}
      canvasRef={minimapRef}
      onPoint={(x, y, w, shift) => ctrl.minimapJump(x, y, w, shift)}
      onCommand={(x, y, w, shift) => ctrl.minimapCommand(x, y, w, shift)}
      onPing={online ? (x, y, w) => ctrl.minimapPing(x, y, w) : undefined}
    />
  );
  return (
    <div data-hud="wide" className={`pointer-events-none absolute inset-0 z-[5] ${lost ? 'opacity-40 grayscale' : inert ? 'opacity-40' : ''}`} style={{ zoom: scale }} inert={inert || lost} onPointerUp={onPointerUp}>
      <div data-keep className="absolute left-3 top-3">
        <HudErrorBoundary>
          {hud.crisis ? <CrisisTop
              crisis={hud.crisis}
              onWill={() => {
                ctrl.crisis?.setPanel('will');
                ctrl.refreshHud();
              }}
            /> : <ResourceBar hud={hud} nationId={nationId} matchLabel={matchLabel} />}
        </HudErrorBoundary>
      </div>
      {commanding && hud.crisis && (
        // What is on its way comes first and the notice stands under it, however many lines there are. On the map of the theatre they keep to the side, in a narrow window under the buttons of the views.
        <div data-keep className={`absolute top-[72px] flex w-[min(420px,34vw)] flex-col gap-1.5 ${hud.view?.kind === 'globe' ? 'right-3 max-[1159px]:top-[118px]' : 'left-1/2 -translate-x-1/2'}`}>
          <HudErrorBoundary>
            <Incoming crisis={hud.crisis} watching={hud.watching} onGo={(at) => ctrl.lookAt(at)} onAim={(id) => ctrl.crisis?.aimReport(id)} />
            <Asked crisis={hud.crisis} onGo={(at) => ctrl.lookAt(at)} onChair={(chair) => ctrl.crisis?.setChair(chair)} />
          </HudErrorBoundary>
          {notice('w-full')}
        </div>
      )}
      {/* Centred, or beside the open Players drawer where the window is too narrow for both. */}
      {commanding && !hud.crisis && notice(`absolute top-[72px] w-[min(420px,34vw)] ${stacked && playersOpen ? 'right-[376px]' : 'left-1/2 -translate-x-1/2'}`)}
      <div className="absolute right-3 top-3 z-30">
        <HudErrorBoundary>
          <TopActions
            hud={hud}
            playersOpen={playersOpen}
            onPlayers={() => onPlayers(!playersOpen)}
            onPause={online ? undefined : () => ctrl.togglePause()}
            onChat={onChat}
            onMenu={() => ctrl.toggleMenu()}
          />
        </HudErrorBoundary>
      </div>
      {offers.length > 0 && hud.diplomacy && (
        <div data-keep className="absolute right-3 top-[72px] z-20 w-[320px]">
          <HudErrorBoundary>
            <OfferPins offers={offers} diplomacy={hud.diplomacy} onRespond={allianceActions.onRespond} onVeto={allianceActions.onVeto} onSuggest={allianceActions.onSuggest} />
          </HudErrorBoundary>
        </div>
      )}
      {playersOpen && !hud.crisis && (
        <div data-keep className="absolute right-3 top-[72px] z-20 flex max-h-[max(260px,calc(100%-400px))]">
          <HudErrorBoundary>
            <PlayersDrawer
              hud={hud}
              actions={allianceActions}
              modeLabel={diplomacyLabel}
              onRelationColors={() => ctrl.toggleRelationColors()}
              onAssignRole={(id, role) => ctrl.assignRole(id, role)}
              onClaimRole={(role) => ctrl.claimVacantRole(role)}
              onCancelQueueItem={(id, index, unitTypeId) => ctrl.cancelQueueItem(id, index, unitTypeId)}
              onClose={() => onPlayers(false)}
            />
          </HudErrorBoundary>
        </div>
      )}
      <div className={`absolute bottom-3 left-3 flex gap-2 ${stacked ? 'flex-col-reverse' : 'items-end'}`}>
        {!(hud.crisis && hud.view?.kind === 'globe') && <HudErrorBoundary>{minimap}</HudErrorBoundary>}
        <div data-keep style={{ width: `min(480px, calc(100vw - ${2 * HUD_GAP + 8 + DECK_W + (stacked ? 0 : MINIMAP_W + 8)}px))` }}>
          <HudErrorBoundary>
            <CommandBar
              hud={hud}
              orders={commanding ? orders : null}
              actions={{
                onKeep: (typeId) => ctrl.keepType(typeId),
                onGroup: (n) => ctrl.recallGroup(n),
                onArmy: () => ctrl.selectArmy(true),
                onBase: () => ctrl.showBase(),
                onMove: () => ctrl.armPlainMove(),
                onAttackMove: () => ctrl.armAttackMove(),
                onStop: () => ctrl.stopSelected(),
                onDeploy: () => ctrl.deploySelected(),
                onUnload: () => ctrl.unloadSelected(),
                onRepair: () => ctrl.toolOnSelected('repair'),
                onSell: () => ctrl.toolOnSelected('sell'),
                onTool: (m) => ctrl.toggleCursorMode(m),
                onExplain: (text) => ctrl.explainUnavailable(text),
                onWatchFront: () => ctrl.watchFront(),
              }}
            />
          </HudErrorBoundary>
        </div>
      </div>
      {commanding && hud.crisis && ctrl.crisis && (
        <div data-keep className="absolute bottom-3 right-3" style={{ width: DECK_W }}>
          <HudErrorBoundary>
            <ChairDeck crisis={hud.crisis} desk={ctrl.crisis} touch={touch} onTall={onDeckTall} onChange={ctrl.refreshHud} />
          </HudErrorBoundary>
        </div>
      )}
      {commanding && !hud.crisis && (
        <div className="absolute bottom-3 right-3 flex flex-col items-end gap-2">
          {hud.drones && <DroneButton drones={hud.drones} onAim={() => ctrl.aimDrones()} onAgain={() => ctrl.sendDronesAgain()} />}
          <HudErrorBoundary>
            <PowerRail powers={hud.powers} targeting={hud.powerTargeting} onSelect={(id) => ctrl.togglePowerTargeting(id)} onExplain={(text) => ctrl.explainUnavailable(text)} />
          </HudErrorBoundary>
          <HudErrorBoundary>
            <BuildDeck
              hud={hud}
              nextId={nextId}
              onOpen={(open) => ctrl.setDeckOpen(open)}
              onTab={(tab) => ctrl.setDeckTab(tab)}
              onPick={(id, five) => ctrl.pickDeckCard(id, five)}
              onCancel={(id) => {
                const u = hud.unitGroups.flatMap((g) => g.units).find((x) => x.id === id);
                if (u) ctrl.cancelUnit(id, u.producerId);
              }}
              onRepeat={(id) => ctrl.toggleRepeat(id)}
            />
          </HudErrorBoundary>
        </div>
      )}
    </div>
  );
}
