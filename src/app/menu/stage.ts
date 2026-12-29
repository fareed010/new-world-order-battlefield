/**
 * The one scene behind the menus. A page's Backdrop lends it a place; what stands in front of it says how much of it is
 * wanted. It and the Earth (earth/stage.ts) never stand on the graphics card together. Framework-free.
 */
import { clearsForEarth, climbInto, fallInto, freeEarth, isFallingInto } from '@/app/earth/stage';
import { strugglesInBattle, type GraphicsChoice } from '@/app/play/[matchId]/game/graphics';
import { reducedMotionNow } from '@/app/shell/motion';
import { localStore } from '@/lib/localStore';
import { sceneForm, type Machine, type SceneUse } from './form';
import { createMenuScene, type MenuNation, type MenuScene } from './scene';

/** When this machine could not keep the live scene moving (ms since 1970, 0 = never): Auto keeps to the still for a week. */
const tooSlow = localStore<number>('rts.menu.slow', () => 0, (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : null));
const REMEMBER_MS = 7 * 24 * 3600 * 1000;

function thisMachine(): Machine {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean; effectiveType?: string } };
  const touch = window.matchMedia('(pointer: coarse)').matches;
  return {
    touch,
    cores: nav.hardwareConcurrency,
    memoryGb: nav.deviceMemory,
    saveData: nav.connection?.saveData,
    network: nav.connection?.effectiveType,
    slow: Date.now() - tooSlow.get() < REMEMBER_MS || strugglesInBattle(),
  };
}

let scene: MenuScene | null = null;
let use: SceneUse = 'live';
let waiting = false;
let nation: MenuNation = 'usa';

clearsForEarth(async () => scene?.setView('globe'));

function follow(): void {
  if (!scene) return;
  scene.setNation(nation);
  if (use === 'covered' || (waiting && scene.picture === 'still')) scene.pause();
  else scene.resume();
  scene.aside(use === 'beside');
  void scene.setView(use === 'earth' ? 'globe' : 'base');
}

/**
 * How much of the scene is wanted, and whose it is. Holds for the scene there is and for the next one. `answerDue`: a press waits
 * for the game server, so a scene that is not up yet leaves the line to the answer.
 */
export function directScene(of: MenuNation, wanted: SceneUse, answerDue: boolean): void {
  nation = of;
  use = wanted;
  waiting = answerDue;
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
      form: sceneForm(choice, thisMachine()),
      reducedMotion: reducedMotionNow(),
      paused: waiting || use === 'covered' || use === 'earth',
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
