/**
 * The scene behind the main menu: a nation's forward base in the last sun, live from the battle's own render modules, over a still of
 * the same picture that is there at once. Framework-free, and small: the 3D code comes only where the live scene will be shown.
 *
 *   const scene = createMenuScene(host, { nation: 'usa', quality: 'high', reducedMotion: false });
 *   scene.setNation('iran');           // the camera swings over to the next base
 *   await scene.setView('globe');      // it climbs away; then nothing of the scene is left on the graphics card
 *   await scene.setView('base');
 *
 * `host` is a positioned element (it is filled). It is not a canvas: every nation is a world and a canvas of its own.
 */

import { hasWebGL2 } from '@/app/play/[matchId]/game3d/webgl';
import type { Live, SceneForm } from './live';
import { shapeFor } from './poster';
import { MENU_NATIONS, type MenuNation } from './posters';
import { stillUrl } from './stills';

export { MENU_NATIONS, isMenuNation, type MenuNation } from './posters';
export { TALL_MEDIA, emblemUrl, stillUrl } from './stills';

export type { SceneForm } from './live';

export type MenuView = 'base' | 'globe';
/** What is on the screen. */
export type MenuPicture = 'live' | 'still';

export interface MenuSceneOptions {
  nation: MenuNation;
  /** How the live scene is drawn; null = only its still. */
  form: SceneForm | null;
  reducedMotion: boolean;
  /** Something covers it from the start: the live scene waits for resume(). */
  paused?: boolean;
  /** The live scene never moves on from the picture of the still: for the script that takes the stills. */
  posed?: boolean;
  /** Called before the live scene is built: whatever else is on the graphics card has to go. */
  makeRoom?: () => void;
  /** This machine cannot keep the live scene moving; its still has taken over for good. */
  onTooSlow?: () => void;
}

export interface MenuScene {
  /** Resolves once, with the first nation's picture as good as it gets here. Never rejects. */
  readonly ready: Promise<MenuPicture>;
  readonly nation: MenuNation;
  readonly picture: MenuPicture;
  readonly view: MenuView;
  setNation(nation: MenuNation): void;
  /** Resolves when the way is free: 'globe' = the scene has gone and its graphics memory with it; 'base' = its picture is back. */
  setView(view: MenuView): Promise<void>;
  /** Off into battle: moves into `layer`, climbs away and is gone, disposed of, when this resolves. */
  leave(layer: HTMLElement): Promise<void>;
  /** Draw nothing until resume(): something covers the scene. A hidden tab needs no call. */
  pause(): void;
  resume(): void;
  /** A page stands before part of it: it moves on at a rate that costs little. */
  aside(on: boolean): void;
  dispose(): void;
}

const SWING_MS = 780;
const FADE_IN_MS = 600;
const CLEAR_MS = 700;
/** How far the picture slides while the camera swings, as a share of the screen. It is drawn that much larger, so no edge shows. */
const SLIDE = 7;
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const FILL = 'position:absolute;inset:0;width:100%;height:100%;';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class Scene implements MenuScene {
  readonly ready: Promise<MenuPicture>;
  nation: MenuNation;
  private shown: MenuPicture = 'still';
  private readonly root = document.createElement('div');
  private readonly calm: boolean;
  private capable: boolean;
  /** The picture in front: its still, with the live scene over it. */
  private layer: HTMLDivElement;
  /** The live scene coming up over its still. */
  private dawning: Animation | null = null;
  /** Read by the workbench's scripts. */
  live: Live | null = null;
  view: MenuView = 'base';
  /** The way to `view`, for whoever asks for it again. */
  private moving: Promise<void> = Promise.resolve();
  private paused: boolean;
  private beside = false;
  /** The live scene is due, but something covers it. */
  private due = false;
  private disposed = false;
  /** Every change of nation or view makes what was under way before it void. */
  private turn = 0;
  private settle: (p: MenuPicture) => void = () => {};

  constructor(
    host: HTMLElement,
    private readonly options: MenuSceneOptions,
  ) {
    const { nation, form, reducedMotion } = options;
    this.nation = nation;
    this.paused = options.paused ?? false;
    this.calm = reducedMotion;
    this.capable = form !== null && !reducedMotion && hasWebGL2();
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.cssText = `${FILL}overflow:hidden;pointer-events:none;`;
    this.root.dataset.menuScene = nation;
    this.layer = this.still(nation);
    this.root.append(this.layer);
    host.append(this.root);
    this.ready = new Promise((resolve) => (this.settle = resolve));
    void this.bring(0);
  }

  get picture(): MenuPicture {
    return this.shown;
  }

  private set picture(p: MenuPicture) {
    this.shown = this.root.dataset.picture = p;
  }

  /** A layer with the nation's still in it. */
  private still(nation: MenuNation): HTMLDivElement {
    const layer = document.createElement('div');
    layer.style.cssText = FILL;
    const picture = new Image();
    picture.alt = '';
    picture.decoding = 'async';
    picture.fetchPriority = 'high';
    picture.style.cssText = `${FILL}object-fit:cover;`;
    picture.src = stillUrl(nation, shapeFor(window.innerWidth / Math.max(1, window.innerHeight)));
    layer.append(picture);
    return layer;
  }

  /** The live scene over the still in front, if this machine shows one, `after` so many milliseconds. */
  private async bring(after: number): Promise<void> {
    const { turn, layer, nation } = this;
    const { form } = this.options;
    const over = () => turn !== this.turn || this.disposed;
    const drawn = (layer.firstElementChild as HTMLImageElement).decode().catch(() => undefined);
    await Promise.all([drawn, wait(after)]);
    if (over()) return;
    if (!this.capable || !form) return this.settle('still');
    this.due = this.paused;
    if (this.due) return;
    const box = document.createElement('div');
    box.style.cssText = `${FILL}opacity:0;`;
    try {
      const { Live } = await import('./live');
      if (over()) return;
      this.options.makeRoom?.();
      layer.append(box);
      const live = new Live(box, nation, form, this.calm, (why) => {
        if (this.live !== live) return;
        this.giveUp(why);
        if (why !== 'slow') return;
        this.capable = false;
        this.options.onTooSlow?.();
      });
      this.live = live;
      live.aside(this.beside);
      if (this.paused) live.pause();
      await live.shown;
      if (over()) return;
      this.picture = 'live';
      this.dawning = box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_IN_MS, easing: 'ease-in-out', fill: 'forwards' });
      await this.dawning.finished;
      if (over()) return;
      live.hold(this.options.posed ?? false);
      this.settle('live');
    } catch (e) {
      if (!over()) this.giveUp(e);
    }
  }

  /** The still has to do. */
  private giveUp(why: unknown): void {
    console.warn('The live menu scene is unavailable; its still stays', why);
    this.drop();
    this.settle('still');
  }

  private drop(): void {
    const { live } = this;
    this.live = null;
    this.picture = 'still';
    if (!live) return;
    live.dispose();
    live.container.remove();
  }

  setNation(nation: MenuNation): void {
    if (nation === this.nation || this.disposed) return;
    const to = MENU_NATIONS.indexOf(nation) > MENU_NATIONS.indexOf(this.nation) ? 1 : -1;
    this.nation = nation;
    this.root.dataset.menuScene = nation;
    this.turn++;
    const { layer: old, live } = this;
    this.layer = this.still(nation);
    this.root.append(this.layer);
    if (this.view === 'globe') {
      this.drop();
      old.remove();
      return;
    }
    // The old world goes on being drawn while it slides out, and is gone before the next one is built.
    this.live = null;
    this.picture = 'still';
    const gone = () => {
      live?.dispose();
      old.remove();
    };
    const grown = `scale(${1 + (SLIDE * 2.4) / 100})`;
    const { calm } = this;
    const next = this.layer;
    next.style.opacity = '0';
    const start = () => {
      if (this.disposed) return;
      const timing = { duration: SWING_MS, easing: EASE, fill: 'both' } as const;
      next.animate(calm ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: `translateX(${SLIDE * to}%) ${grown}` }, { opacity: 1, offset: 0.45 }, { opacity: 1, transform: 'none' }], timing);
      if (!calm) old.animate([{ transform: 'none' }, { transform: `translateX(${-SLIDE * to}%) ${grown}` }], timing);
      setTimeout(gone, SWING_MS);
    };
    void (next.firstElementChild as HTMLImageElement).decode().then(start, start);
    void this.bring(SWING_MS + 120);
  }

  setView(view: MenuView): Promise<void> {
    if (view === this.view || this.disposed) return this.moving;
    this.view = view;
    return (this.moving = this.move(view));
  }

  private async move(view: MenuView): Promise<void> {
    const turn = ++this.turn;
    if (view === 'globe') {
      const { live } = this;
      if (live && this.picture === 'live') {
        // Whole at once: the still under it would stay behind as a ghost.
        this.dawning?.finish();
        live.hold(false);
        live.aside(false);
        live.climb(true);
        this.resume();
        const { CLIMB_S } = await import('./live');
        await wait(CLIMB_S * 1000 - CLEAR_MS);
        if (turn !== this.turn) return;
      } else {
        this.drop();
        if (!this.calm) this.layer.animate([{ transform: 'none' }, { transform: 'translateY(9%) scale(1.22)' }], { duration: CLEAR_MS, easing: 'ease-in' });
      }
      await this.root.animate([{ opacity: 1 }, { opacity: 0 }], { duration: this.calm ? 1 : CLEAR_MS, easing: 'ease-in', fill: 'forwards' }).finished;
      if (turn !== this.turn) return;
      this.root.style.visibility = 'hidden';
      this.drop();
      return;
    }
    // Back before it was gone, or from the Earth: down onto the picture.
    this.drop();
    this.root.style.visibility = '';
    for (const a of this.root.getAnimations()) a.cancel();
    await (this.layer.firstElementChild as HTMLImageElement).decode().catch(() => undefined);
    if (turn !== this.turn || this.disposed) return;
    void this.bring(SWING_MS + 120);
    if (!this.calm) this.layer.animate([{ transform: 'translateY(9%) scale(1.22)' }, { transform: 'none' }], { duration: SWING_MS, easing: EASE });
    await this.root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: this.calm ? 1 : SWING_MS * 0.6, easing: 'ease-out' }).finished;
  }

  async leave(layer: HTMLElement): Promise<void> {
    layer.append(this.root);
    await this.setView('globe');
    this.dispose();
  }

  pause(): void {
    this.paused = true;
    this.live?.pause();
  }

  resume(): void {
    this.paused = false;
    this.live?.resume();
    if (this.due && this.view === 'base') void this.bring(0);
  }

  aside(on: boolean): void {
    this.beside = on;
    this.live?.aside(on);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.turn++;
    this.drop();
    this.root.remove();
    this.settle('still');
  }
}

export const createMenuScene = (host: HTMLElement, options: MenuSceneOptions): MenuScene => new Scene(host, options);
