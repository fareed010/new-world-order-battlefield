'use client';

import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { alignment, blocBalance, mapMarkers, type Blocker, type FocusTarget } from '../model';
import Panel from '../ui/Panel';
import Stencil from '../ui/Stencil';
import MapTable from './MapTable';
import RoomOrders from './RoomOrders';
import AlignmentPanel from './AlignmentPanel';
import StartChecklist from './StartChecklist';

/** Map table, room orders, starting alignment and the start checklist. */
export default function BriefingPanel({
  lobby,
  self,
  isHost,
  blockers,
  onEditOrders,
  onFix,
}: {
  lobby: LobbyState;
  self: LobbyPlayer | null;
  isHost: boolean;
  blockers: Blocker[];
  onEditOrders: () => void;
  onFix: (t: FocusTarget) => void;
}) {
  const host = lobby.players.find((p) => p.id === lobby.hostId);
  return (
    <Panel title="Battle plan" titleId="briefing-title" className="gap-5">
      <RoomOrders settings={lobby.settings} isHost={isHost} hostName={host?.name ?? 'host'} onEdit={onEditOrders} />
      <MapTable mapId={lobby.settings.mapId} markers={mapMarkers(lobby)} />
      <AlignmentPanel preview={alignment(lobby)} diplomacy={lobby.settings.diplomacy} balance={blocBalance(lobby)} isHost={isHost} />
      <div className="flex flex-col gap-2">
        <Stencil as="h3">Before the start</Stencil>
        {self && <StartChecklist blockers={blockers} onFix={onFix} />}
      </div>
    </Panel>
  );
}
