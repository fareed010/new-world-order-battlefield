import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { reducedMotionNow } from '@/app/shell/motion';
import { showToast } from '@/app/toasts/toastStore';
import type { GameController } from './game/controller';
import { graphics, graphicsQuality, rememberEffort, type GraphicsChoice } from './game/graphics';
import type { Whereabouts } from './game/viewControl';
import type { BattleView } from './game3d/BattleView';
import { whileArriving } from './loading/arrivals';
import { loadingShare } from './loading/share';

/** A graphics card lost twice within this time is left alone until the player asks for it. */
const STEADY_MS = 60_000;
/** How often the loading bar looks at what is there. */
const FILL_MS = 100;

/**
 * Builds the 3D battlefield in `host` and hands it to the controller, which draws it. Without WebGL2,
 * when it cannot be built, or when the player chose 2D, the controller draws the 2D battlefield.
 * When the browser takes the graphics card away, the battlefield is built once more, with the player where they were.
 */
export function useBattleWorld(ctrl: GameController, host: RefObject<HTMLDivElement | null>): { choice: GraphicsChoice; restoring: boolean } {
  const choice = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);
  const [restoring, setRestoring] = useState(false);
  useEffect(() => {
    const container = host.current;
    if (!container || ctrl.isDisposed) return;
    // For scripted play-throughs and the console, as /dev3d has window.__world.
    if (process.env.NODE_ENV !== 'production') (window as { __game?: GameController }).__game = ctrl;
    const quality = graphicsQuality(choice, window.matchMedia('(pointer: coarse)').matches);
    if (!quality) return;
    let live = true;
    let battle: BattleView | null = null;
    let lostAt = -Infinity;
    let filling: ReturnType<typeof setInterval> | undefined;
    const drop = () => {
      clearInterval(filling);
      const gone = battle;
      battle = null;
      ctrl.dropWorld();
      if (gone) rememberEffort(choice, gone.struggled);
      gone?.dispose();
    };
    const fail = () => {
      if (!live) return;
      drop();
      setRestoring(false);
    };
    const lost = () => {
      if (!live) return;
      const before = ctrl.views.whereabouts();
      const again = performance.now() - lostAt < STEADY_MS;
      lostAt = performance.now();
      drop();
      setRestoring(!again);
      loadingShare.again();
      if (!again) return build(before);
      const retry = () => {
        if (!live || battle) return;
        setRestoring(true);
        build({ ...ctrl.views.whereabouts(), zoom: before.zoom });
      };
      showToast({ key: 'graphics-lost', title: 'The 3D view stopped again', body: 'The battle goes on in 2D.', tone: 'warning', durationMs: 0, actions: [{ label: 'Try 3D again', onClick: retry }] });
    };
    const build = (before: Whereabouts | null) => {
      ctrl.awaitWorld();
      whileArriving(import('./game3d/BattleView'))
        .then((m) => {
          if (!live) return;
          if (!m.hasWebGL2()) return fail();
          const made = new m.BattleView({ container, mapId: ctrl.config.mapId, seed: ctrl.config.matchSeed, state: ctrl.sim.state, quality, reducedMotion: reducedMotionNow(), onFailed: fail, onContextLost: lost });
          battle = made;
          ctrl.mountWorld(made);
          filling = setInterval(() => loadingShare.parts(ctrl.config.matchId, made.world.loaded), FILL_MS);
          void made.ready.then(() => battle === made && clearInterval(filling));
          if (!before) return;
          return made.ready.then(() => {
            if (battle !== made) return;
            ctrl.views.resume(before);
            setRestoring(false);
          });
        })
        .catch((err: unknown) => {
          console.error('3D battlefield unavailable, drawing in 2D', err);
          fail();
        });
    };
    build(null);
    return () => {
      live = false;
      drop();
    };
  }, [ctrl, host, choice]);
  return { choice, restoring };
}
