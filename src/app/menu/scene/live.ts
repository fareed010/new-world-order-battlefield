/** The scene in 3D: one picture as a World3D of its own. Loaded only where it will be shown. */

import { Beat } from './beat';
import { CLIMB_S, cameraModule, type MenuCamera } from './camera';
import { Cast } from './cast';
import { ALL_MODULES, World3D } from '@/app/play/[matchId]/game3d/World3D';
import { EFFORTS, Pacer, type Effort } from '@/app/play/[matchId]/game3d/pacing';
import { GradePass } from './grade';
import { composed, shapeFor } from './poster';
import { POSTERS, type MenuNation } from './posters';

export { CLIMB_S };
/** Frames drawn before anybody sees one: first shadows, last textures. */
const SETTLE_FRAMES = 4;
/** With every saving made and still under so many frames a second for so long, the still is the better picture. */
const HOPELESS = { fps: 24, seconds: 5 } as const;

const STALL_MS = 250;

/** Why a scene that was up is over. */
export type Lost = 'graphics' | 'slow';
/** Pixels World3D draws a CSS pixel at 'high', at most. */
const WORLD_DENSITY = 1.5;

/** `light` is for phones: less in the picture, fewer pixels and half the frames, for the graphics memory and the battery. */
export type SceneForm = 'full' | 'light';

const FORMS: Record<
  SceneForm,
  {
    /** What modules leave out from the start. The quality itself is one for both: at another the woods grow in other places, and a tree stood before the lens. */
    lighten: Effort['lighten'];
    /** Most pixels drawn, whatever the screen: a wide Retina window would take more graphics memory than the front page may use. */
    pixels: number;
    /** The most a CSS pixel. */
    density: number;
    /** The fewest: grass, wires and rifles fall apart into stairs on a screen with one, so there a larger picture is drawn smaller. */
    least: number;
    /** Below this the picture gives way: the menu over it has to answer at once. */
    slowFps: number;
    /** Most frames a second. */
    most: number;
  }
> = {
  full: { lighten: 0, pixels: 3_500_000, density: 1.5, least: 1.4, slowFps: 27, most: 60 },
  light: { lighten: 2, pixels: 600_000, density: 1.25, least: 1, slowFps: 27, most: 30 },
};
/** Without these there is no picture. */
const NEEDED = ['terrain', 'units', 'sky', 'camera'] as const;

export class Live {
  readonly world: World3D;
  /** Its first frames are drawn. Rejects when it cannot be shown. */
  readonly shown: Promise<void>;
  private readonly cast: Cast;
  private readonly pacer: Pacer;
  private readonly beat: Beat;
  /** What the world fills: on a large screen smaller than the container and stretched over it, on a coarse one larger and drawn together. */
  private readonly sheet = document.createElement('div');
  private readonly fitter = new ResizeObserver(() => this.fit());
  private camera: MenuCamera | null = null;
  private raf = 0;
  private settled = -1;
  private held = true;
  private resolve: () => void = () => {};
  /** Since every saving was made: when, and how many frames since. */
  private last: { since: number; at: number; frames: number } | null = null;

  constructor(
    readonly container: HTMLElement,
    nation: MenuNation,
    private readonly form: SceneForm,
    reducedMotion: boolean,
    private readonly lost: (why: Lost) => void,
  ) {
    this.pacer = new Pacer(FORMS[form].slowFps);
    this.beat = new Beat(FORMS[form].most);
    const poster = composed(POSTERS[nation], shapeFor(container.clientWidth / Math.max(1, container.clientHeight)));
    this.sheet.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;';
    container.append(this.sheet);
    this.fit();
    this.fitter.observe(container);
    this.cast = new Cast(nation, poster, reducedMotion);
    const world = new World3D({
      container: this.sheet,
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
      onContextLost: () => lost('graphics'),
    });
    this.world = world;
    // At eye level, with nobody to follow.
    world.view.mode = 'third';
    this.shown = new Promise((resolve, reject) => {
      this.resolve = resolve;
      void world.ready.then(() => {
        const missing = NEEDED.find((n) => !world.modules[n]);
        if (missing) reject(new Error(`the menu scene has no ${missing}`));
        else {
          world.setEffort(this.effort);
          this.settled = 0;
        }
      });
    });
    this.resume();
  }

  private fit(): void {
    const { clientWidth, clientHeight } = this.container;
    const form = FORMS[this.form];
    const device = window.devicePixelRatio || 1;
    const drawn = Math.max(Math.min(device, form.density), form.least);
    const stretch = (Math.min(device, WORLD_DENSITY) / drawn) * Math.max(1, Math.sqrt((clientWidth * clientHeight * drawn ** 2) / form.pixels));
    const { style } = this.sheet;
    style.width = style.height = `${100 / stretch}%`;
    style.transform = stretch !== 1 ? `scale(${stretch})` : '';
  }

  private readonly draw = (now: number): void => {
    this.raf = requestAnimationFrame(this.draw);
    if (!this.beat.due(now)) return;
    this.world.render(this.cast.frame(now, !this.held ? 'live' : this.settled >= 0 && this.settled < SETTLE_FRAMES ? 'rehearsing' : 'still'));
    if (this.settled >= 0 && this.settled < SETTLE_FRAMES && ++this.settled === SETTLE_FRAMES) this.resolve();
    const settled = this.settled === SETTLE_FRAMES;
    this.beat.drawn(now, settled);
    // First fewer pictures, then a lesser one.
    if (this.pacer.frame(now, settled && !this.beat.whole, this.beat.fps)) this.world.setEffort(this.effort);
    this.judge(now);
  };

  private get effort(): Effort {
    const { effort } = this.pacer;
    return effort.lighten < FORMS[this.form].lighten ? { ...effort, lighten: FORMS[this.form].lighten } : effort;
  }

  private judge(now: number): void {
    if (this.pacer.step < EFFORTS.length - 1) return void (this.last = null);
    // A hidden tab or a stall says nothing about the machine.
    if (!this.last || now - this.last.at > STALL_MS) this.last = { since: now, at: now, frames: 0 };
    this.last.frames++;
    this.last.at = now;
    const seconds = (now - this.last.since) / 1000;
    if (seconds < HOPELESS.seconds) return;
    const slow = this.last.frames / seconds < Math.min(HOPELESS.fps, this.beat.fps * 0.8);
    this.last = null;
    if (slow) this.lost('slow');
  }

  /** `still`: the picture stays the one of the still, to the frame. */
  hold(still: boolean): void {
    this.held = still;
    if (this.camera) this.camera.still = still;
  }

  /** A page stands before it. */
  aside(on: boolean): void {
    this.beat.aside = on;
  }

  climb(up: boolean): void {
    this.camera?.climb(up);
  }

  pause(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = null;
  }

  resume(): void {
    this.raf ||= requestAnimationFrame(this.draw);
  }

  dispose(): void {
    this.pause();
    this.fitter.disconnect();
    this.world.dispose();
    this.sheet.remove();
  }
}
