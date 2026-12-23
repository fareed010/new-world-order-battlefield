/** The scene in 3D: one picture as a World3D of its own. Loaded only where it will be shown. */

import { CLIMB_S, cameraModule, type MenuCamera } from './camera';
import { Cast } from './cast';
import { ALL_MODULES, World3D } from '@/app/play/[matchId]/game3d/World3D';
import { Pacer } from '@/app/play/[matchId]/game3d/pacing';
import { GradePass } from './grade';
import { POSTERS, type MenuNation } from './posters';

export { CLIMB_S };
/** Below this the picture gives way: the menu over it has to answer at once. */
const SLOW_FPS = 45;
/** Frames drawn before anybody sees one: first shadows, last textures. */
const SETTLE_FRAMES = 4;
/** Without these there is no picture. */
const NEEDED = ['terrain', 'units', 'sky', 'camera'] as const;

export class Live {
  readonly world: World3D;
  /** Its first frames are drawn. Rejects when it cannot be shown. */
  readonly shown: Promise<void>;
  private readonly cast: Cast;
  private readonly pacer = new Pacer(SLOW_FPS);
  private camera: MenuCamera | null = null;
  private raf = 0;
  private settled = -1;
  private held = true;
  private resolve: () => void = () => {};

  constructor(container: HTMLElement, nation: MenuNation, reducedMotion: boolean, lost: () => void) {
    const poster = POSTERS[nation];
    this.cast = new Cast(nation, poster, reducedMotion);
    const world = new World3D({
      container,
      mapId: poster.map,
      state: this.cast.sim.state,
      quality: 'high',
      reducedMotion,
      modules: {
        terrain: ALL_MODULES.terrain,
        structures: ALL_MODULES.structures,
        units: ALL_MODULES.units,
        fx: async () => {
          const fx = await ALL_MODULES.fx();
          return {
            create: async (ctx) => {
              const part = await fx.create(ctx);
              // Last of all, before tone mapping.
              return Object.defineProperty(part, 'passes', { value: [...(part.passes ?? []), new GradePass(poster.look)] });
            },
          };
        },
        sky: async () => ({ create: (await import('@/app/play/[matchId]/game3d/sky')).at(poster.hour, poster.weather, poster.snow) }),
        camera: async () =>
          cameraModule(nation, poster, (camera) => {
            this.camera = camera;
            camera.still = this.held;
          }),
      },
      onContextLost: lost,
    });
    this.world = world;
    // At eye level, with nobody to follow.
    world.view.mode = 'third';
    this.shown = new Promise((resolve, reject) => {
      this.resolve = resolve;
      void world.ready.then(() => {
        const missing = NEEDED.find((n) => !world.modules[n]);
        if (missing) reject(new Error(`the menu scene has no ${missing}`));
        else this.settled = 0;
      });
    });
    this.resume();
  }

  private readonly draw = (now: number): void => {
    this.raf = requestAnimationFrame(this.draw);
    this.world.render(this.cast.frame(now, this.held));
    if (this.settled >= 0 && this.settled < SETTLE_FRAMES && ++this.settled === SETTLE_FRAMES) this.resolve();
    if (this.pacer.frame(now, this.settled === SETTLE_FRAMES)) this.world.setEffort(this.pacer.effort);
  };

  /** `still`: the camera stays where the picture was taken from. */
  hold(still: boolean): void {
    this.held = still;
    if (this.camera) this.camera.still = still;
  }

  climb(up: boolean): void {
    this.camera?.climb(up);
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  resume(): void {
    this.raf ||= requestAnimationFrame(this.draw);
  }

  dispose(): void {
    this.pause();
    this.world.dispose();
  }
}
