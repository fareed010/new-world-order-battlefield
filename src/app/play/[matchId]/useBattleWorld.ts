import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { reducedMotionNow } from '@/app/shell/motion';
import type { GameController } from './game/controller';
import { graphics, graphicsQuality, rememberEffort, type GraphicsChoice } from './game/graphics';
import type { BattleView } from './game3d/BattleView';

/**
 * Builds the 3D battlefield in `host` and hands it to the controller, which draws it. Without WebGL2,
 * when it cannot be built, or when the player chose 2D, the controller draws the 2D battlefield.
 */
export function useBattleWorld(ctrl: GameController, host: RefObject<HTMLDivElement | null>): GraphicsChoice {
  const choice = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  useEffect(() => {
    const container = host.current;
    if (!container || ctrl.isDisposed) return;
    // For scripted play-throughs and the console, as /dev3d has window.__world.
    if (process.env.NODE_ENV !== 'production') (window as { __game?: GameController }).__game = ctrl;
    const quality = graphicsQuality(choice, window.matchMedia('(pointer: coarse)').matches);
    if (!quality) return;
    let live = true;
    let battle: BattleView | null = null;
    const drop = () => {
      if (!live) return;
      live = false;
      ctrl.dropWorld();
      if (battle) rememberEffort(choice, battle.effortStep);
      battle?.dispose();
    };
    ctrl.awaitWorld();
    import('./game3d/BattleView')
      .then((m) => {
        if (!live) return;
        if (!m.hasWebGL2()) return drop();
        battle = new m.BattleView({ container, mapId: ctrl.config.mapId, seed: ctrl.config.matchSeed, state: ctrl.sim.state, quality, reducedMotion: reducedMotionNow(), onFailed: drop });
        ctrl.mountWorld(battle);
      })
      .catch((err: unknown) => {
        console.error('3D battlefield unavailable, drawing in 2D', err);
        drop();
      });
    return drop;
  }, [ctrl, host, choice]);
  return choice;
}
