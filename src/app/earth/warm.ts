/**
 * Fetches a battle before it is asked for: while Home is being read, the battle's code and the land it will
 * be fought on come in, so that Play vs AI falls straight to the ground. A phone gets the code alone, and the
 * rest once a battle's item or panel is touched: many only look, and pay for what comes. Framework-free.
 */
import type { MapId } from '@/config/maps/catalog';
import type { Quality } from '@/app/play/[matchId]/game3d/contract';
import { earthQuality } from './stage';

/** Home's own Earth and pictures come first. */
const SETTLED_MS = 1500;
/** A touch that opens another battle's panel has changed the land by then. */
const TOUCH_MS = 300;
/** What a player touches who is about to fight on the land that is known here. Quick battle starts at once and fetches for itself. */
const BATTLE = '[data-item="crisis"], [data-item="nation"], [data-panel="crisis"], [data-panel="nation"], [data-panel="battlefield"]';
const LAND = ['height.png', 'albedo.webp', 'around.png', 'around.webp'];

/** Into the browser's cache, behind whatever the page itself wants. */
const fetchAhead = (urls: readonly string[], signal?: AbortSignal) => Promise.all(urls.map((url) => fetch(url, { priority: 'low', signal }).then((r) => r.blob())));

let code: Promise<unknown> | null = null;
let pictures: Promise<unknown> | null = null;
/** On a phone: a battle has been touched. */
let wanted = false;
const lands = new Set<MapId>();
/** The one land on its way. Another one asked for takes its place on the line. */
let coming: { mapId: MapId; stop: AbortController } | null = null;

const battleModules = () => import('@/app/play/[matchId]/game3d/World3D').then((m) => Promise.all(Object.values(m.ALL_MODULES).map((load) => load())));

const fetchCode = () => Promise.all([import('@/app/play/[matchId]/GameCanvas'), import('@/app/play/[matchId]/game3d/BattleView'), battleModules()]);

const fetchPictures = (quality: Quality) =>
  Promise.all([
    battleModules().then((parts) => fetchAhead(parts.flatMap((part) => part.pictures ?? []))),
    import('@/app/play/[matchId]/game3d/terrain/shading').then((m) => fetchAhead(m.landPictures(m.landSize(quality)))),
  ]);

async function warm(mapId: MapId, quality: Quality): Promise<void> {
  code ??= fetchCode();
  pictures ??= fetchPictures(quality);
  if (!lands.has(mapId)) {
    lands.add(mapId);
    const mine = (coming = { mapId, stop: new AbortController() });
    await fetchAhead(LAND.map((file) => `/geo/maps/${mapId}/${file}`), mine.stop.signal);
    if (coming === mine) coming = null;
  }
  await Promise.all([code, pictures]);
}

/** Call when it is known which land is likely next. Returns the way to call it off. Nothing on a connection that asks for little, or for a 2D battle. */
export function warmBattle(mapId: MapId): () => void {
  const quality = earthQuality();
  if (!quality) return () => {};
  if (coming && coming.mapId !== mapId) {
    coming.stop.abort();
    lands.delete(coming.mapId);
    coming = null;
  }
  const all = () => {
    warm(mapId, quality).catch((e: unknown) => {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // The battle loads what is missing, and says so when it cannot.
      code = pictures = null;
      lands.delete(mapId);
    });
  };
  if (wanted || !window.matchMedia('(pointer: coarse)').matches) {
    const timer = setTimeout(all, SETTLED_MS);
    return () => clearTimeout(timer);
  }
  let timer = setTimeout(() => {
    code ??= fetchCode();
    code.catch(() => (code = null));
  }, SETTLED_MS);
  const touched = (e: PointerEvent) => {
    if (!(e.target instanceof Element) || !e.target.closest(BATTLE)) return;
    wanted = true;
    clearTimeout(timer);
    timer = setTimeout(all, TOUCH_MS);
  };
  document.addEventListener('pointerdown', touched, { capture: true, passive: true });
  return () => {
    clearTimeout(timer);
    document.removeEventListener('pointerdown', touched, true);
  };
}
