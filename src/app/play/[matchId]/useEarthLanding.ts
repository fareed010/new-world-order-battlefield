import { useEffect, useRef, useState, type RefObject } from 'react';
import { HANDOVER_MS, awaitLanding, hangBehind, isFalling, land, leaveBattle } from '@/app/earth/stage';
import type { GameController } from './game/controller';

/** A war with people waits for nobody: so long after its first tick the loading screen gives way to the buttons at most. */
const BUTTONS_AFTER_START_MS = 1_250;

export interface Landing {
  /** The Earth that fell out of the menu is the loading screen. */
  readonly fromEarth: boolean;
  /** The war goes on already: the loading picture hangs behind the buttons, which work. */
  readonly behind: boolean;
}

/**
 * Takes over from the Earth that fell out of the menu: it fades once this battle's globe stands in its place. `backdrop` is where the
 * Earth hangs when the war begins before that. `online`: other people are in this war, and it does not wait.
 */
export function useEarthLanding(ctrl: GameController, loading: boolean, online: boolean, backdrop: RefObject<HTMLElement | null>): Landing {
  const { matchId } = ctrl.config;
  const [fromEarth] = useState(() => isFalling(matchId));
  const [behind, setBehind] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    clearTimeout(leaving.current);
    awaitLanding(matchId);
    if (fromEarth) ctrl.holdOpening(HANDOVER_MS);
    // Later, because development mounts twice.
    return () => void (leaving.current = setTimeout(() => leaveBattle(matchId)));
  }, [ctrl, matchId, fromEarth]);
  // Whoever presses anything wants the buttons now.
  useEffect(() => {
    if (!online || !loading || behind) return;
    const until = { ms: Infinity };
    const show = () => {
      if (ctrl.sim.tick === 0) return;
      if (backdrop.current) hangBehind(matchId, backdrop.current);
      ctrl.startOnGround();
      setBehind(true);
    };
    const timer = setInterval(() => {
      if (until.ms === Infinity && ctrl.sim.tick > 0) until.ms = performance.now() + BUTTONS_AFTER_START_MS;
      if (performance.now() >= until.ms) show();
    }, 100);
    window.addEventListener('keydown', show, true);
    window.addEventListener('pointerdown', show, true);
    return () => {
      clearInterval(timer);
      window.removeEventListener('keydown', show, true);
      window.removeEventListener('pointerdown', show, true);
    };
  }, [ctrl, matchId, online, loading, behind, backdrop]);
  useEffect(() => {
    if (loading) return;
    const { battle, opening } = ctrl.views;
    // Without an opening the battle's camera is down on the ground already.
    land(matchId, battle && opening ? (out) => battle.earthSeat(out) : null);
  }, [ctrl, matchId, loading]);
  return { fromEarth, behind };
}
