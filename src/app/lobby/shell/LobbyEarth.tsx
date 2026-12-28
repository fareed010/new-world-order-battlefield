'use client';

import { useMemo, useRef } from 'react';
import WarEarth from '@/app/earth/WarEarth';
import type { MapId } from '@/config/maps/catalog';
import type { CountryId, LobbyState, PlayerId } from '@/shared/types';
import { JOIN_REASON_COPY, countryName, earthSides, joinAvailability, leavesSomething, me } from '../model';
import { lobbyActions, showToast } from '../useLobbyActions';

/** The room's three columns on a wide screen: my nation, the Earth, everyone else. */
export const ROOM_COLUMNS = 'lg:grid-cols-[340px_minmax(0,1fr)_300px] xl:grid-cols-[400px_minmax(0,1fr)_340px]';

/**
 * The Earth behind the briefing: every nation taken lights up in the colour of its side, and the battlefield is
 * marked. It stays while the match deploys, so that it can fall there. A pointer shortcut to the nation list.
 */
export default function LobbyEarth({ lobby, playerId, frozen }: { lobby: LobbyState; playerId: PlayerId | null; frozen: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const sides = useMemo(() => earthSides(lobby, playerId), [lobby, playerId]);
  const join = (id: CountryId) => {
    const self = me(lobby, playerId);
    if (frozen || !self) return;
    const can = joinAvailability(lobby, self, id);
    if (!can.ok) {
      if (can.reason !== 'MINE') showToast({ title: `${countryName(id)}: ${JOIN_REASON_COPY[can.reason](lobby.settings.maxSeatsPerNation)}`, tone: 'info' });
    } else if (leavesSomething(lobby, self)) {
      showToast({ title: `Switch to ${countryName(id)} from the list`, body: `You would leave ${countryName(self.countryId!)} and your roles there.`, tone: 'info' });
    } else lobbyActions.selectCountry(id);
  };
  return (
    <div className="absolute inset-x-0 top-[52px] h-[210px] overflow-hidden lg:inset-y-0 lg:h-auto max-lg:short:hidden">
      <WarEarth
        className="absolute inset-0"
        box={box}
        mode="nation"
        nation={sides.mine}
        battlefield={lobby.settings.mapId as MapId}
        rivals={sides.rivals}
        allies={sides.allies}
        leaders={sides.leaders}
        facing={sides.facing}
        closed={sides.closed}
        onNation={join}
        onBattlefield={() => undefined}
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-b from-transparent to-[var(--bg)] to-75% lg:hidden" />
      <div className={`pointer-events-none absolute inset-0 mx-auto grid w-full max-w-[1360px] gap-4 px-3 sm:px-6 lg:pb-[76px] lg:pt-[60px] ${ROOM_COLUMNS}`}>
        {/* On a phone the globe ends where the room's title begins (LobbyShell), so that no name on it lies over that. */}
        <div ref={box} className="h-[164px] min-w-0 lg:col-start-2 lg:h-auto lg:my-auto lg:aspect-square lg:max-h-full" />
      </div>
    </div>
  );
}
