/**
 * The scene behind the main menu: a nation's forward base in the last sun, live from the battle's own render modules, over a still of
 * the same picture that is there at once. Framework-free, and small: the 3D code comes only where the live scene will be shown.
 *
 *   const scene = createMenuScene(host, { nation: 'usa', quality: 'high', reducedMotion: false });
 *   scene.setNation('iran');           // the camera swings over to the next base
 *   await scene.setView('globe');      // it climbs away; then nothing of the scene is left on the graphics card
 *   await scene.setView('base');
 *
 * `host` is a positioned element (it is filled, behind its other children). It is not a canvas: every nation is a world and a canvas of its own.
 */

import type { Quality } from '@/app/play/[matchId]/game3d/contract';
import { hasWebGL2 } from '@/app/play/[matchId]/game3d/webgl';
import type { Live } from './live';
import { shapeFor } from './poster';
import { MENU_NATIONS, type MenuNation } from './posters';
import { stillUrl } from './stills';

export { MENU_NATIONS, isMenuNation, type MenuNation } from './posters';
export { TALL_MEDIA, emblemUrl, stillUrl } from './stills';

export type MenuView = 'base' | 'globe';
/** What is on the screen. */
export type MenuPicture = 'live' | 'still';

export interface MenuSceneOptions {
  nation: MenuNation;
  /** As graphicsQuality() gives it; only 'high' is live. Null = the player chose 2D. */
  quality: Quality | null;
  reducedMotion: boolean;
}

export interface MenuScene {
  /** Resolves once, with the first nation's picture as good as it gets here. Never rejects. */
  readonly ready: Promise<MenuPicture>;
  readonly nation: MenuNation;
  readonly picture: MenuPicture;
  setNation(nation: MenuNation): void;
  /** Resolves when the way is free: 'globe' = the scene has gone and its graphics memory with it; 'base' = its picture is back. */
  setView(view: MenuView): Promise<void>;
  /** Draw nothing until resume(): something covers the scene. A hidden tab needs no call. */
  pause(): void;
  resume(): void;
  dispose(): void;
}

const SWING_MS = 780;
const FADE_IN_MS = 1100;
const CLEAR_MS = 700;
/** How far the picture slides while the camera swings, as a share of the screen. It is drawn that much larger, so no edge shows. */
const SLIDE = 7;
const EASE = 'cubic-bezier(.22,.8,.24,1)';
const FILL = 'position:absolute;inset:0;width:100%;height:100%;';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

class Scene implements MenuScene {
  readonly ready: Promise<MenuPicture>;
  nation: MenuNation;
  picture: MenuPicture = 'still';
  private readonly root = document.createElement('div');
  private readonly calm: boolean;
  private readonly capable: boolean;
  /** The picture in front: its still, with the live scene over it. */
  private layer: HTMLDivElement;
  /** Read by the workbench's scripts. */
  live: Live | null = null;
  private view: MenuView = 'base';
  private paused = false;
  private disposed = false;
  /** Every change of nation or view makes what was under way before it void. */
  private turn = 0;
  private settle: (p: MenuPicture) => void = () => {};

  constructor(host: HTMLElement, { nation, quality, reducedMotion }: MenuSceneOptions) {
    this.nation = nation;
    this.calm = reducedMotion;
    this.capable = quality === 'high' && !reducedMotion && hasWebGL2();
    this.root.setAttribute('aria-hidden', 'true');
    this.root.style.cssText = `${FILL}overflow:hidden;pointer-events:none;`;
    this.root.dataset.menuScene = nation;
    this.layer = this.still(nation);
    this.root.append(this.layer);
    host.prepend(this.root);
    this.ready = new Promise((resolve) => (this.settle = resolve));
    void this.bring(0);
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
    const over = () => turn !== this.turn || this.disposed;
    const drawn = (layer.firstElementChild as HTMLImageElement).decode().catch(() => undefined);
    await Promise.all([drawn, wait(after)]);
    if (over()) return;
    if (!this.capable) return this.settle('still');
    const box = document.createElement('div');
    box.style.cssText = `${FILL}opacity:0;`;
    try {
      const { Live } = await import('./live');
      if (over()) return;
      layer.append(box);
      const live = new Live(box, nation, this.calm, () => this.live === live && this.giveUp(new Error('the graphics context was lost')));
      this.live = live;
      if (this.paused) live.pause();
      await live.shown;
      if (over()) return;
      this.picture = 'live';
      await box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_IN_MS, easing: 'ease-in-out', fill: 'forwards' }).finished;
      if (over()) return;
      live.hold(false);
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
    const box = live.world.canvas.parentElement;
    live.dispose();
    box?.remove();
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

  async setView(view: MenuView): Promise<void> {
    if (view === this.view || this.disposed) return;
    this.view = view;
    const turn = ++this.turn;
    if (view === 'globe') {
      const { live } = this;
      if (live && this.picture === 'live') {
        live.hold(false);
        live.climb(true);
        this.resume();
        const { CLIMB_S } = await import('./live');
        await wait(CLIMB_S * 1000 - CLEAR_MS);
        if (turn !== this.turn) return;
      } else if (!this.calm) this.layer.animate([{ transform: 'none' }, { transform: 'translateY(9%) scale(1.22)' }], { duration: CLEAR_MS, easing: 'ease-in' });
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

  pause(): void {
    this.paused = true;
    this.live?.pause();
  }

  resume(): void {
    this.paused = false;
    this.live?.resume();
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
