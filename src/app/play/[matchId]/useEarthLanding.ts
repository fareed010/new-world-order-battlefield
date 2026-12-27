import { useEffect, useRef, useState } from 'react';
import { HANDOVER_MS, awaitLanding, isFalling, land, leaveBattle } from '@/app/earth/stage';
import type { GameController } from './game/controller';

/** The first tick of the war is so long over at most when the Earth has faded. */
const FALL_AFTER_START_MS = 1_250;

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
  // A war that runs already is not hidden for longer than a moment, and whoever presses anything wants to see it now.
  useEffect(() => {
    if (!falling || !loading) return;
    const until = { ms: Infinity };
    const show = () => ctrl.sim.tick > 0 && land(matchId, null);
    const timer = setInterval(() => {
      if (until.ms === Infinity && ctrl.sim.tick > 0) until.ms = performance.now() + FALL_AFTER_START_MS;
      if (performance.now() >= until.ms) show();
    }, 100);
    window.addEventListener('keydown', show, true);
    window.addEventListener('pointerdown', show, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', show, true);
      window.removeEventListener('pointerdown', show, true);
    };
  }, [ctrl, matchId, falling, loading]);
  useEffect(() => {
    if (loading) return;
    const { battle } = ctrl.views;
    land(matchId, battle && ((out) => battle.earthSeat(out)));
  }, [ctrl, matchId, loading]);
  return falling;
}
