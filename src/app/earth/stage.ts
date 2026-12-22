/**
 * The one Earth of the menus. It belongs to the page, not to a screen: Home, the skirmish setup and the online briefing borrow it, and
 * when a battle starts it leaves the page, fills the window and falls to the battlefield, until the battle's own
 * globe stands in the same place and takes over. Framework-free.
 */
import type { PlayableCountryId } from '@/config/countries';
import { battlefieldAt, ownerOf } from '@/config/maps/battlefields';
import { COUNTRY_MAP_IDS, WORLD_MAP_ID, getMapCatalogEntry } from '@/config/maps/catalog';
import { loadSkirmish } from '@/lib/skirmish';
import { hasWebGL2 } from '@/app/play/[matchId]/game3d/webgl';
import { reducedMotionNow } from '@/app/shell/motion';
import { graphics, graphicsQuality } from '@/app/play/[matchId]/game/graphics';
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
  lost: ReturnType<typeof setTimeout>;
  landing: boolean;
}
let fall: Fall | null = null;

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
  const { EarthView, openingHeight } = await import('@/app/play/[matchId]/game3d/globe/EarthView');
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
  const away = heightOf(COUNTRY_MAP_IDS.find((id) => id === mapId) ?? null, window.innerWidth / Math.max(1, window.innerHeight));
  return (out) => {
    out.lon = lon * D;
    out.lat = lat * D;
    out.at.set(0, 1 + away, 0);
    out.turn.set(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
    out.fov = 45;
    out.sun.set(-0.5, 0.75, 0.42).normalize();
  };
}

/** The match at `url` starts: let the Earth fall to its battlefield while the page changes. A skirmish's own map is known here. Returns `url`. */
export function fallInto(url: string, onlineMap?: string): string {
  const matchId = decodeURIComponent(/^\/play\/([^/?]+)/.exec(url)?.[1] ?? '');
  const mapId = onlineMap ?? loadSkirmish(matchId)?.config.mapId;
  if (!mapId || !view || !ready || !place || fall || reducedMotionNow()) return url;
  const layer = document.createElement('div');
  layer.className = 'fixed inset-0 z-[70] overflow-hidden bg-[#020409]';
  layer.dataset.earthFall = mapId;
  const caption = document.createElement('p');
  caption.setAttribute('role', 'status');
  caption.className = 'pointer-events-none absolute inset-x-0 bottom-[9vh] text-center text-[15px] font-semibold text-slate-200 [text-shadow:0_1px_6px_#000]';
  caption.textContent = mapId === WORLD_MAP_ID ? 'The whole Earth at war' : `Descending to ${getMapCatalogEntry(mapId).name}`;
  const from = place.box.getBoundingClientRect();
  document.body.appendChild(layer);
  const seat = overBattlefield(mapId);
  view.moveTo(layer, () => ({ x: from.left, y: from.top, width: from.width, height: from.height }));
  view.setChosen(ownerOf(mapId));
  view.followSeat(seat, FALL_S);
  layer.appendChild(caption);
  fall = { matchId, layer, landing: false, lost: setTimeout(endFall, LOST_MS) };
  return url;
}

/** The Earth is on its way to this battle. */
export const isFalling = (matchId: string): boolean => fall?.matchId === matchId;

/** The battle's page is there: wait for it as long as it takes to load. */
export function awaitLanding(matchId: string): void {
  if (fall?.matchId === matchId) clearTimeout(fall.lost);
}

/** The battle's picture is up. `seat`: where its camera is, now and in the frames to come; none = the 2D battlefield. */
export function land(matchId: string, seat: ((out: EarthSeat) => void) | null): void {
  const f = fall;
  if (!f || f.matchId !== matchId || f.landing) return;
  f.landing = true;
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
}

function endFall(): void {
  const f = fall;
  if (!f) return;
  fall = null;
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
