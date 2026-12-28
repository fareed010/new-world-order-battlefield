/**
 * The one Earth of the menus. It belongs to the page, not to a screen: the main menu, the custom battle and the online briefing borrow it,
 * and when a battle starts it leaves the page, fills the window and falls to the battlefield, until the battle's own
 * globe stands in the same place and takes over. A battle started from the ground climbs away from it instead (climbInto). Framework-free.
 */
import type { PlayableCountryId } from '@/config/countries';
import { battlefieldAt, ownerOf } from '@/config/maps/battlefields';
import { WORLD_MAP_ID, isEarthMapId } from '@/config/maps/catalog';
import { briefOf } from '@/lib/battleBrief';
import { loadSkirmish } from '@/lib/skirmish';
import { hasWebGL2 } from '@/app/play/[matchId]/game3d/webgl';
import { reducedMotionNow } from '@/app/shell/motion';
import { BRIEF_LINES, DEPLOYING_TO, longestWord } from '@/app/menu/Deploying';
import { graphics, graphicsQuality } from '@/app/play/[matchId]/game/graphics';
import { tellArrivals } from '@/app/play/[matchId]/loading/arrivals';
import { loadingShare } from '@/app/play/[matchId]/loading/share';
import type { EarthSeat } from '@/app/play/[matchId]/game3d/contract';
import type { EarthView, Frame } from '@/app/play/[matchId]/game3d/globe/EarthView';

/** Where a screen shows the Earth, and what it wants to hear. */
export interface EarthPlace {
  host: HTMLElement;
  /** The part of the host the globe fills. */
  box: HTMLElement;
  look: readonly [number, number];
  onReady(view: EarthView): void;
  onFail(): void;
  onFrame(view: EarthView): void;
  onPick(id: PlayableCountryId | null, x: number, y: number): void;
  onHover(id: PlayableCountryId | null): void;
}


/** How far off the menus see the Earth, in radii: all of it, with a little air. */
export const EARTH_DISTANCE = 3.55;
/** An Earth nobody shows is kept this long, for the next screen to pick up. */
const KEEP_MS = 4000;
const FALL_S = 2.4;
/** From above the middle of the battlefield to where the battle's camera really is. */
const SETTLE_S = 0.45;
const FADE_MS = 500;
/** What a battle's own camera waits for, all but the last of the fade. */
export const HANDOVER_MS = SETTLE_S * 1000 + FADE_MS * 0.7;
/** A battle that has not appeared by then is not going to. */
const LOST_MS = 25_000;

let view: EarthView | null = null;
let building: Promise<void> | null = null;
let ready = false;
/** EarthView's openingHeight, once its code is here. */
let heightOf: typeof import('@/app/play/[matchId]/game3d/globe/EarthView').openingHeight = () => 2;
let place: EarthPlace | null = null;
let keep: ReturnType<typeof setTimeout> | undefined;

interface Fall {
  readonly matchId: string;
  readonly layer: HTMLElement;
  readonly caption: HTMLElement;
  /** The line that says what is happening. */
  readonly now: HTMLElement;
  /** Ends what keeps that line true while the battle loads. */
  quiet?: () => void;
  lost: ReturnType<typeof setTimeout>;
  landing: boolean;
}
let fall: Fall | null = null;

/** Whatever else is drawn in 3D behind the menus leaves the graphics card here, before an Earth is built. */
let makeRoom: () => Promise<void> = () => Promise.resolve();
export const clearsForEarth = (way: () => Promise<void>): void => void (makeRoom = way);

/** The other way round: an Earth nobody shows any more goes at once. */
export function freeEarth(): void {
  if (view && !place && !fall) drop();
}

const D = Math.PI / 180;

function frameIn(p: EarthPlace): Frame {
  const [h, b] = [p.host.getBoundingClientRect(), p.box.getBoundingClientRect()];
  return { x: b.left - h.left, y: b.top - h.top, width: b.width, height: b.height };
}

/** The Earth's 3D quality, or null where the drawn globe has to do: the player's choice of 2D, or a connection that asks for little. */
export function earthQuality(): ReturnType<typeof graphicsQuality> {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (connection?.saveData) return null;
  return graphicsQuality(graphics.get(), window.matchMedia('(pointer: coarse)').matches);
}

async function build(p: EarthPlace): Promise<void> {
  const quality = earthQuality();
  if (!quality || !hasWebGL2()) return place?.onFail();
  const [{ EarthView, openingHeight }] = await Promise.all([import('@/app/play/[matchId]/game3d/globe/EarthView'), makeRoom()]);
  heightOf = openingHeight;
  const first = place ?? p;
  if (!first.host.isConnected) return;
  const v = new EarthView({
    container: first.host,
    frame: () => frameIn(place ?? first),
    quality,
    reducedMotion: reducedMotionNow(),
    look: first.look,
    distance: EARTH_DISTANCE,
    spin: 0,
    scrolls: true,
    onPick: (id, _at, x, y) => place?.onPick(id, x, y),
    onHover: (id) => place?.onHover(id),
    onFrame: () => !fall && place?.onFrame(v),
  });
  view = v;
  await v.ready;
  if (view !== v) return;
  ready = true;
  place?.onReady(v);
}

function drop(): void {
  clearTimeout(keep);
  view?.dispose();
  view = null;
  ready = false;
}

/** Show the Earth here. Returns the way to give it back. */
export function showEarth(p: EarthPlace): () => void {
  place = p;
  clearTimeout(keep);
  // Back on a page while the last battle was still opening: that fall is over.
  if (fall) endFall();
  if (view) {
    view.moveTo(p.host, () => frameIn(p));
    if (ready) p.onReady(view);
  } else
    building ??= build(p)
      .catch((e: unknown) => {
        console.warn('The 3D globe is unavailable; drawing the flat one', e);
        drop();
        place?.onFail();
      })
      .finally(() => (building = null));
  return () => {
    if (place !== p) return;
    place = null;
    if (!fall) keep = setTimeout(drop, KEEP_MS);
  };
}

/** Until the battle says where its camera is: over the middle of the battlefield, as high as its opening starts. */
function overBattlefield(mapId: string): (out: EarthSeat) => void {
  // The world map turns the player's side of the Earth to the camera.
  const [lon, lat] = mapId === WORLD_MAP_ID && place ? place.look : battlefieldAt(mapId);
  const away = heightOf(isEarthMapId(mapId) ? mapId : null, window.innerWidth / Math.max(1, window.innerHeight));
  return (out) => {
    out.lon = lon * D;
    out.lat = lat * D;
    out.at.set(0, 1 + away, 0);
    out.turn.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    out.fov = 45;
    out.sun.set(-0.5, 0.75, 0.42).normalize();
  };
}

const matchIn = (url: string) => decodeURIComponent(/^\/play\/([^/?]+)/.exec(url)?.[1] ?? '');

/** The layer over every page in which the menus' picture goes on while the page changes. */
function openLayer(url: string): { layer: HTMLElement; caption: HTMLElement } {
  const layer = document.createElement('div');
  layer.className = 'fixed inset-0 z-[70] overflow-hidden';
  const matchId = matchIn(url);
  const brief = briefOf(matchId);
  loadingShare.reach(matchId, 'pressed');
  // As menu/Deploying.tsx has it.
  const caption = document.createElement('div');
  caption.setAttribute('role', 'status');
  caption.className = 'deploying';
  for (const line of ['now', ...BRIEF_LINES] as const) {
    const words = line === 'now' ? (brief ? DEPLOYING_TO : 'Deploying') : (brief?.[line] ?? '');
    const p = caption.appendChild(document.createElement('p'));
    p.className = `deploying-${line}`;
    p.textContent = words;
    if (line === 'to') p.style.setProperty('--letters', `${longestWord(words)}`);
  }
  const bar = caption.appendChild(document.createElement('div'));
  bar.className = 'deploying-bar';
  bar.ariaHidden = 'true';
  const done = bar.appendChild(document.createElement('i'));
  done.dataset.share = '';
  const fill = () => {
    done.style.width = `${loadingShare.get() * 100}%`;
    // The layer is on the page from the first time on; once it is gone nobody looks any more.
    if (!layer.isConnected) off();
  };
  const off = loadingShare.subscribe(fill);
  document.body.appendChild(layer);
  fill();
  return { layer, caption };
}

/** The match at `url` starts: let the Earth fall to its battlefield while the page changes. A skirmish's own map is known here. Returns `url`. */
export function fallInto(url: string, onlineMap?: string): string {
  const matchId = matchIn(url);
  loadingShare.reach(matchId, 'pressed');
  const mapId = onlineMap ?? loadSkirmish(matchId)?.config.mapId;
  if (!mapId || !view || !ready || !place || fall || reducedMotionNow()) return url;
  const from = place.box.getBoundingClientRect();
  const { layer, caption } = openLayer(url);
  layer.style.background = '#020409';
  layer.dataset.earthFall = mapId;
  const seat = overBattlefield(mapId);
  view.moveTo(layer, () => ({ x: from.left, y: from.top, width: from.width, height: from.height }));
  view.setChosen(ownerOf(mapId));
  view.followSeat(seat, FALL_S);
  layer.appendChild(caption);
  fall = { matchId, layer, caption, now: caption.querySelector<HTMLElement>('.deploying-now')!, landing: false, lost: setTimeout(endFall, LOST_MS) };
  return url;
}

interface Ascent {
  readonly matchId: string;
  /** The battle's own Earth is on the screen, under the layer. */
  arrived(): void;
  end(): void;
}
let ascent: Ascent | null = null;

/**
 * The match at `url` starts from the ground: `climb` lifts the menu's scene away inside the layer it is given and ends once
 * nothing of it is left. Under it comes the battle's loading screen, which is the Earth seen from space. `onLost`: no battle came.
 */
export function climbInto(url: string, climb: (layer: HTMLElement) => Promise<void>, onLost: () => void): void {
  const matchId = matchIn(url);
  const { layer, caption } = openLayer(url);
  layer.dataset.climb = matchId;
  const dark = document.createElement('div');
  dark.className = 'absolute inset-0 bg-[#05080c]';
  layer.appendChild(dark);
  let [away, there] = [false, false];
  const over = () => {
    if (!away || !there) return;
    a.end();
  };
  const lost = setTimeout(() => {
    a.end();
    onLost();
  }, LOST_MS);
  const a: Ascent = {
    matchId,
    arrived() {
      if (there) return;
      there = true;
      clearTimeout(lost);
      layer.style.pointerEvents = 'none';
      for (const el of [dark, caption]) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'forwards' }).onfinish = () => el.remove();
      if (away) setTimeout(over, FADE_MS);
    },
    end() {
      clearTimeout(lost);
      layer.remove();
      if (ascent === a) ascent = null;
    },
  };
  ascent?.end();
  ascent = a;
  void climb(layer).then(() => {
    away = true;
    over();
  });
  layer.appendChild(caption);
}

/** The Earth is on its way to this battle. */
export const isFalling = (matchId: string): boolean => fall?.matchId === matchId;
export const isFallingInto = (url: string): boolean => isFalling(matchIn(url));

/** The battle's page is there: wait for it as long as it takes to load. */
export function awaitLanding(matchId: string): void {
  if (fall?.matchId === matchId) {
    const { lost, now, quiet } = fall;
    clearTimeout(lost);
    quiet?.();
    fall.quiet = tellArrivals((words) => (now.textContent = words));
  }
  if (ascent?.matchId === matchId) ascent.arrived();
}

/** The war does not wait for its picture: the Earth hangs in `host`, behind the battle's buttons, until land(). Those buttons say the rest. */
export function hangBehind(matchId: string, host: HTMLElement): void {
  const f = fall;
  if (!f || f.matchId !== matchId || f.landing || f.layer.parentElement === host) return;
  f.quiet?.();
  f.caption.remove();
  host.appendChild(f.layer);
}

/** The battle's picture is up. `seat`: where its camera is, now and in the frames to come; none = the 2D battlefield. */
export function land(matchId: string, seat: ((out: EarthSeat) => void) | null): void {
  const f = fall;
  if (!f || f.matchId !== matchId || f.landing) return;
  f.landing = true;
  f.quiet?.();
  f.layer.style.pointerEvents = 'none';
  const fade = () => {
    f.layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: 'ease-in-out', fill: 'forwards' }).onfinish = () => fall === f && endFall();
  };
  if (seat && view) view.followSeat(seat, SETTLE_S, fade);
  else fade();
}

/** The battle's page is gone before it opened. */
export function leaveBattle(matchId: string): void {
  if (fall?.matchId === matchId) endFall();
  if (ascent?.matchId === matchId) ascent.end();
}

function endFall(): void {
  const f = fall;
  if (!f) return;
  fall = null;
  f.quiet?.();
  clearTimeout(f.lost);
  // The page never changed: the Earth goes back to where it was.
  if (place && view && place.host.isConnected) {
    const p = place;
    view.unfollow();
    view.moveTo(p.host, () => frameIn(p));
    p.onReady(view);
  } else drop();
  f.layer.remove();
}
