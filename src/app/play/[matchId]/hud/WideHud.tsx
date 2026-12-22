'use client';

import { useEffect, type PointerEvent, type ReactNode, type RefObject } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { breakNotices, type PendingOffer } from '../game/diplomacy';
import HudErrorBoundary from '../HudErrorBoundary';
import { useMedia } from '../useMedia';
import AlertSlot from './AlertSlot';
import BuildDeck from './BuildDeck';
import CommandBar from './CommandBar';
import MinimapPanel from './MinimapPanel';
import OfferPins from './OfferPins';
import PlayersDrawer, { type AllianceActions } from './PlayersDrawer';
import PowerRail from './PowerRail';
import ResourceBar from './ResourceBar';
import TopActions from './TopActions';
import { DECK_FOLD_QUERY, DECK_W, HUD_GAP, MINIMAP_W, STACK_QUERY } from './hudLayout';

/**
 * The match HUD on wide windows, over a battlefield that fills the screen: funds and power top left,
 * alerts top centre, players and menu top right, minimap and commands bottom left, powers and build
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
  prompted,
  onPointerUp,
}: {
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
  /** The offer to drive a unit holds the top centre: alerts stand under it. */
  prompted: boolean;
  onPointerUp: (e: PointerEvent) => void;
}) {
  const fold = useMedia(DECK_FOLD_QUERY);
  const stacked = useMedia(STACK_QUERY);
  useEffect(() => {
    ctrl.setDeckAutoFold(fold);
  }, [ctrl, fold]);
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
    <div data-hud="wide" className={`pointer-events-none absolute inset-0 z-[5] ${lost ? 'opacity-40 grayscale' : inert ? 'opacity-40' : ''}`} inert={inert || lost} onPointerUp={onPointerUp}>
      <div className="absolute left-3 top-3">
        <HudErrorBoundary>
          <ResourceBar hud={hud} nationId={nationId} matchLabel={matchLabel} />
        </HudErrorBoundary>
      </div>
      {commanding && (
        // Centred, or beside the open Players drawer where the window is too narrow for both.
        <div className={`absolute ${prompted ? 'top-[136px]' : 'top-[72px]'} flex w-[min(420px,34vw)] justify-center ${stacked && playersOpen ? 'right-[376px]' : 'left-1/2 -translate-x-1/2'}`}>
          <HudErrorBoundary>
            <AlertSlot alerts={hud.alerts} breaks={breakNotices(hud.diplomacy?.leave.leavingInS ?? null, hud.players)} spaceId={spaceAlertId} onGo={(id) => ctrl.jumpToAlert(id)} />
          </HudErrorBoundary>
        </div>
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
      {playersOpen && (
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
        <HudErrorBoundary>{minimap}</HudErrorBoundary>
        <div style={{ width: `min(480px, calc(100vw - ${2 * HUD_GAP + 8 + DECK_W + (stacked ? 0 : MINIMAP_W + 8)}px))` }}>
          <HudErrorBoundary>
            <CommandBar
              hud={hud}
              orders={commanding ? orders : null}
              actions={{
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
      {commanding && (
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
