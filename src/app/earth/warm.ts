/**
 * Fetches a battle before it is asked for: while Home is being read, the battle's code and the land it will
 * be fought on come in and are surveyed, so that Play vs AI falls straight to the ground. A phone gets the code alone, and the
 * rest once a battle's item or panel is touched: many only look, and pay for what comes. Framework-free.
 */
import { THEATRE_MAP_IDS, isEarthMapId, type MapId } from '@/config/maps/catalog';
import type { Quality } from '@/app/play/[matchId]/game3d/contract';
import { smallPictures } from '@/app/play/[matchId]/game3d/line';
import { earthQuality } from './stage';

/** Home's own Earth and pictures come first. */
const SETTLED_MS = 1500;
/** A touch that opens another battle's panel has changed the land by then, and a pointer on its way past has gone on. */
const TOUCH_MS = 300;
/** A survey of the land stays this long after the menu that asked for it: a battle takes it within seconds. */
const KEEP_MS = 60_000;
/** Below this much memory (GB, where the browser says) the land is surveyed when the battle asks for it. */
const LEAST_GB = 4;
/** And from this much on there is room for the surveys of two lands, or for one beside a battle that is over but still stands. */
const ROOMY_GB = 8;
/** What a player touches who is about to fight on the land that is known here. Quick battle starts at once and fetches for itself. */
const BATTLE = '[data-item="crisis"], [data-item="nation"], [data-panel="crisis"], [data-panel="nation"], [data-panel="battlefield"], [data-screen="earth"] .menu-panel';
const LAND = ['height.png', 'albedo.webp', 'around.png', 'around.webp'];

/** Into the browser's cache, behind whatever the page itself wants. */
const fetchAhead = (urls: readonly string[], signal?: AbortSignal) => Promise.all(urls.map((url) => fetch(url, { priority: 'low', signal }).then((r) => r.blob())));

let code: Promise<unknown> | null = null;
let pictures: Promise<unknown> | null = null;
/** The sharp Earth, for a World Crisis: its battle opens without it, so it comes when all else is here. */
let earth: Promise<unknown> | null = null;
/** On a phone: a battle has been touched. */
let wanted = false;
/** Their files, on the way or in the browser's cache. */
const lands = new Map<MapId, Promise<unknown>>();
/** The one land on its way. Another one asked for takes its place on the line. */
let coming: Coming | null = null;
interface Coming {
  readonly mapId: MapId;
  readonly stop: AbortController;
}
function stopComing({ mapId, stop }: Coming): void {
  stop.abort();
  lands.delete(mapId);
  coming = null;
}

const battleModules = () => import('@/app/play/[matchId]/game3d/World3D').then((m) => Promise.all(Object.values(m.ALL_MODULES).map((load) => load())));

const fetchCode = () => Promise.all([import('@/app/play/[matchId]/GameCanvas'), import('@/app/play/[matchId]/game3d/BattleView'), battleModules()]);

const fetchPictures = (quality: Quality) =>
  Promise.all([
    battleModules().then((parts) => fetchAhead(parts.flatMap((part) => part.pictures ?? []))),
    import('@/app/play/[matchId]/game3d/terrain/shading').then((m) => fetchAhead(m.landPictures(m.landSize(quality)))),
  ]);

const onPhone = () => window.matchMedia('(pointer: coarse)').matches;
const terrain = () => import('@/app/play/[matchId]/game3d/terrain');
/** Safari and Firefox keep the memory to themselves; there the processor's cores stand for it. */
const memoryGb = () => (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? (navigator.hardwareConcurrency >= 8 ? ROOMY_GB : LEAST_GB);
const roomy = () => !onPhone() && memoryGb() >= ROOMY_GB;
/** The lands to survey, the likelier one first; none when nobody is about to fight. */
let likely: readonly MapId[] = [];
let leaving: ReturnType<typeof setTimeout> | undefined;

function forget(): void {
  likely = [];
  if (code) void terrain().then((m) => likely.length === 0 && m.forgetSurveys(), () => {});
}

/** A phone that is put away wants its memory back. */
const away = () => {
  if (document.hidden) forget();
};

/** `begun`: the battles there had been when its files were asked for. One more, and that battle surveys for itself. */
async function surveyLand(mapId: MapId, begun: number): Promise<void> {
  if (memoryGb() < LEAST_GB) return;
  if (onPhone()) document.addEventListener('visibilitychange', away);
  const m = await terrain();
  if (likely.includes(mapId) && m.battlesBegun() === begun) m.surveyAhead(mapId, likely.find((other) => other !== mapId));
}

async function warm(mapId: MapId, quality: Quality): Promise<void> {
  code ??= fetchCode();
  pictures ??= fetchPictures(quality);
  if (!lands.has(mapId)) {
    const mine = (coming = { mapId, stop: new AbortController() });
    const files = fetchAhead(isEarthMapId(mapId) ? LAND.map((file) => `/geo/maps/${mapId}/${file}`) : [], mine.stop.signal).then(() => {
      if (coming === mine) coming = null;
    });
    lands.set(mapId, files);
  }
  const [begun] = await Promise.all([terrain().then((m) => m.battlesBegun()), lands.get(mapId)]);
  await surveyLand(mapId, begun);
  await Promise.all([code, pictures]);
  if ((THEATRE_MAP_IDS as readonly MapId[]).includes(mapId)) await (earth ??= import('@/app/play/[matchId]/game3d/globe/assets').then((m) => fetchAhead(m.sharpPictures(quality))));
}

interface Prospect {
  /** The player has said Ready, so everything comes at once, on a phone too. */
  certain?: boolean;
  /** Nearly as likely: it comes after the first, where there is room and the line is quick. */
  next?: MapId;
  /** The last battle still stands behind its report. */
  afterBattle?: boolean;
}

/**
 * Call when it is known which land is likely next. Returns the way to call it off. Nothing on a connection that asks for
 * little, or for a 2D battle.
 */
export function warmBattle(mapId: MapId, { certain = false, next, afterBattle = false }: Prospect = {}): () => void {
  const quality = earthQuality();
  if (!quality || (afterBattle && !roomy())) return () => {};
  if (coming && coming.mapId !== mapId) stopComing(coming);
  clearTimeout(leaving);
  let second: MapId | null = null;
  let left = false;
  const leave = () => {
    left = true;
    // A battle that begins needs the line for itself.
    if (coming && coming.mapId === second) stopComing(coming);
    leaving = setTimeout(forget, KEEP_MS);
  };
  const all = () => {
    second = next !== undefined && next !== mapId && roomy() && !smallPictures() ? next : null;
    likely = second ? [mapId, second] : [mapId];
    const bring = (land: MapId) =>
      warm(land, quality).catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return;
        // The battle loads what is missing, and says so when it cannot.
        code = pictures = earth = null;
        lands.delete(land);
      });
    void bring(mapId).then(() => {
      if (second && !left) void bring(second);
    });
  };
  if (certain || wanted || !onPhone()) {
    // Once the page has settled, another land lit or chosen is asked for as soon as the player stays on it.
    const timer = setTimeout(all, certain ? 0 : code && !onPhone() ? TOUCH_MS : SETTLED_MS);
    return () => {
      clearTimeout(timer);
      leave();
    };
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
    leave();
    document.removeEventListener('pointerdown', touched, true);
  };
}
