/**
 * The one scene behind the menus. A page's Backdrop lends it a place; what stands in front of it says how much of it is
 * wanted. It and the Earth (earth/stage.ts) never stand on the graphics card together. Framework-free.
 */
import { clearsForEarth, climbInto, fallInto, freeEarth, isFallingInto } from '@/app/earth/stage';
import { graphicsQuality, type GraphicsChoice } from '@/app/play/[matchId]/game/graphics';
import type { Quality } from '@/app/play/[matchId]/game3d/contract';
import { reducedMotionNow } from '@/app/shell/motion';
import { localStore } from '@/lib/localStore';
import { createMenuScene, type MenuNation, type MenuScene } from './scene';

/** `live`: seen and moving. `covered`: something nearly hides it, so it holds still. `earth`: the Earth takes its place. */
export type SceneUse = 'live' | 'covered' | 'earth';

/** When this machine could not keep the live scene moving (ms since 1970, 0 = never): Auto keeps to the still for a week. */
const tooSlow = localStore<number>('rts.menu.slow', () => 0, (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : null));
const REMEMBER_MS = 7 * 24 * 3600 * 1000;

/**
 * What the scene is drawn at. Auto plays on Medium on a desktop, but the scene is one small picture and not a battle, so there
 * it is live; it makes savings by itself and hands over to its still where they are not enough.
 */
export function sceneQuality(choice: GraphicsChoice): Quality | null {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return null;
  const quality = graphicsQuality(choice, window.matchMedia('(pointer: coarse)').matches);
  return choice === 'auto' && quality === 'medium' && Date.now() - tooSlow.get() > REMEMBER_MS ? 'high' : quality;
}

let scene: MenuScene | null = null;
let use: SceneUse = 'live';
let nation: MenuNation = 'usa';

clearsForEarth(async () => scene?.setView('globe'));

function follow(): void {
  if (!scene) return;
  scene.setNation(nation);
  if (use === 'covered') scene.pause();
  else scene.resume();
  void scene.setView(use === 'earth' ? 'globe' : 'base');
}

/** How much of the scene is wanted, and whose it is. Holds for the scene there is and for the next one. */
export function directScene(of: MenuNation, wanted: SceneUse): void {
  nation = of;
  use = wanted;
  follow();
}

/** Show the scene in `host`. Returns the way to take it down. */
export function showScene(host: HTMLElement, choice: GraphicsChoice): () => void {
  let open = true;
  let mine: MenuScene;
  const build = () => {
    if (!open) return;
    mine = createMenuScene(host, {
      nation,
      quality: sceneQuality(choice),
      reducedMotion: reducedMotionNow(),
      paused: use !== 'live',
      makeRoom: freeEarth,
      onTooSlow: () => tooSlow.set(Date.now()),
    });
    scene = mine;
    rebuild = build;
    follow();
  };
  build();
  return () => {
    open = false;
    // On its way into a battle it takes itself down.
    if (scene !== mine) return;
    scene = null;
    mine.dispose();
  };
}
let rebuild = () => {};

/** The match at `url` starts from wherever the menus stand: the Earth falls to it, or the scene climbs away. Returns `url`. */
export function leaveFor(url: string): string {
  fallInto(url);
  const leaving = scene;
  if (isFallingInto(url) || !leaving || leaving.view !== 'base' || reducedMotionNow()) return url;
  scene = null;
  climbInto(url, (layer) => leaving.leave(layer), () => rebuild());
  return url;
}
