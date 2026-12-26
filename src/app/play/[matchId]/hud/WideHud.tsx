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
import PowerRail from './PowerRail';
import ResourceBar from './ResourceBar';
import TopActions from './TopActions';
import { DECK_W, HUD_GAP, MINIMAP_W, STACK_QUERY } from './hudLayout';

/** Where the notices begin, by how many lines of World Crisis stand over them. */
const WARNED = ['top-[72px]', 'top-[115px]', 'top-[156px]', 'top-[197px]', 'top-[238px]', 'top-[279px]', 'top-[320px]', 'top-[361px]'];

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
  onLeave,
  leaveLabel,
  onMenu,
  inert,
  lost,
  touch,
  aimWarning,
  lesson,
  offer,
  onNoticeDone,
  onPointerUp,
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
  onLeave: () => void;
  leaveLabel: string;
  onMenu: (open: boolean) => void;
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
}) {
  const stacked = useMedia(STACK_QUERY);
  const lines = hud.crisis ? hud.crisis.incoming.length + hud.crisis.outgoing.length + Math.min(2, hud.crisis.asked.length) : 0;
  /** What is on its way comes first: the notices stand under it. */
  const warnings = WARNED[Math.min(lines, WARNED.length - 1)];
  const over = hud.phase === 'finished';
  const commanding = !over && !hud.localDefeated;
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
      <div className="absolute left-3 top-3">
        <HudErrorBoundary>
          {hud.crisis ? <CrisisTop crisis={hud.crisis} /> : <ResourceBar hud={hud} nationId={nationId} matchLabel={matchLabel} />}
        </HudErrorBoundary>
      </div>
      {commanding && hud.crisis && (hud.crisis.incoming.length > 0 || hud.crisis.outgoing.length > 0 || hud.crisis.asked.length > 0) && (
        <div className="absolute left-1/2 top-[72px] flex w-[min(420px,34vw)] -translate-x-1/2 flex-col gap-1.5">
          <HudErrorBoundary>
            <Incoming crisis={hud.crisis} onGo={(at) => ctrl.lookAt(at)} />
            <Asked crisis={hud.crisis} onGo={(at) => ctrl.lookAt(at)} onChair={(chair) => ctrl.crisis?.setChair(chair)} />
          </HudErrorBoundary>
        </div>
      )}
      {commanding && (
        <HudErrorBoundary>
          <NoticeSlot
            hud={hud}
            ctrl={ctrl}
            touch={touch}
            spaceId={spaceAlertId}
            aimWarning={aimWarning}
            lesson={lesson}
            offer={offer}
            // Centred, or beside the open Players drawer where the window is too narrow for both.
            place={`absolute ${warnings} w-[min(420px,34vw)] ${stacked && playersOpen ? 'right-[376px]' : 'left-1/2 -translate-x-1/2'}`}
            onDone={onNoticeDone}
          />
        </HudErrorBoundary>
      )}
      <div className="absolute right-3 top-3 z-30">
        <HudErrorBoundary>
          <TopActions
            hud={hud}
            playersOpen={playersOpen}
            onPlayers={() => onPlayers(!playersOpen)}
            onPause={online ? undefined : () => ctrl.togglePause()}
            onSpeed={online ? undefined : (pct) => ctrl.setSpeed(pct)}
            onChat={onChat}
            onControls={() => ctrl.toggleControls()}
            onLeave={onLeave}
            leaveLabel={leaveLabel}
            onMenu={onMenu}
          />
        </HudErrorBoundary>
      </div>
      {offers.length > 0 && hud.diplomacy && (
        <div className="absolute right-3 top-[72px] z-20 w-[320px]">
          <HudErrorBoundary>
            <OfferPins offers={offers} diplomacy={hud.diplomacy} onRespond={allianceActions.onRespond} onVeto={allianceActions.onVeto} onSuggest={allianceActions.onSuggest} />
          </HudErrorBoundary>
        </div>
      )}
      {playersOpen && !hud.crisis && (
        <div className="absolute right-3 top-[72px] z-20 flex max-h-[max(260px,calc(100%-400px))]">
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
        <div style={{ width: `min(480px, calc(100vw - ${2 * HUD_GAP + 8 + DECK_W + (stacked ? 0 : MINIMAP_W + 8)}px))` }}>
          <HudErrorBoundary>
            <CommandBar
              hud={hud}
              orders={commanding ? orders : null}
              actions={{
                onKeep: (typeId) => ctrl.keepType(typeId),
                onGroup: (n) => ctrl.recallGroup(n),
                onArmy: () => ctrl.selectArmy(true),
                onBase: () => ctrl.centerOnHome(),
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
        <div className="absolute bottom-3 right-3" style={{ width: DECK_W }}>
          <HudErrorBoundary>
            <ChairDeck crisis={hud.crisis} desk={ctrl.crisis} touch={touch} onChange={ctrl.refreshHud} />
          </HudErrorBoundary>
        </div>
      )}
      {commanding && !hud.crisis && (
        <div className="absolute bottom-3 right-3 flex flex-col items-end gap-2">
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
