import { useEffect, useRef, useState } from 'react';
import { HANDOVER_MS, awaitLanding, isFalling, land, leaveBattle } from '@/app/earth/stage';
import type { GameController } from './game/controller';

/** Takes over from the Earth that fell out of the menu: it fades once this battle's globe stands in its place. True: that Earth is the loading screen. */
export function useEarthLanding(ctrl: GameController, loading: boolean): boolean {
  const { matchId } = ctrl.config;
  const [falling] = useState(() => isFalling(matchId));
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    awaitLanding(matchId);
    if (falling) ctrl.holdOpening(HANDOVER_MS);
    // Later, because development mounts twice.
    return () => void (leaving.current = setTimeout(() => leaveBattle(matchId)));
  }, [ctrl, matchId, falling]);
  useEffect(() => {
    if (loading) return;
    const { battle } = ctrl.views;
    land(matchId, battle && ((out) => battle.earthSeat(out)));
  }, [ctrl, matchId, loading]);
  return falling;
}
