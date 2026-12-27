/**
 * Fetches a battle before it is asked for: while Home is being read, the battle's code and the land it will
 * be fought on come in, so that Play vs AI falls straight to the ground. Framework-free.
 */
import type { MapId } from '@/config/maps/catalog';
import { earthQuality } from './stage';

/** Home's own Earth and pictures come first. */
const SETTLED_MS = 1500;
const LAND = ['height.png', 'albedo.webp', 'around.png', 'around.webp'];

/** Into the browser's cache, behind whatever the page itself wants. */
const fetchAhead = (urls: readonly string[], signal?: AbortSignal) => Promise.all(urls.map((url) => fetch(url, { priority: 'low', signal }).then((r) => r.blob())));

let code: Promise<unknown> | null = null;
const lands = new Set<MapId>();
/** The one land on its way. Another one asked for takes its place on the line. */
let coming: { mapId: MapId; stop: AbortController } | null = null;

const fetchCode = () =>
  Promise.all([
    import('@/app/play/[matchId]/GameCanvas'),
    import('@/app/play/[matchId]/game3d/BattleView'),
    import('@/app/play/[matchId]/game3d/World3D').then((m) => Promise.all(Object.values(m.ALL_MODULES).map((load) => load().then((part) => fetchAhead(part.pictures ?? []))))),
    import('@/app/play/[matchId]/game3d/terrain/shading').then((m) =>
      fetchAhead(['/terrain/foliage.webp', ...m.LAYERS.flatMap((l) => [`/terrain/${l.name}.webp`, `/terrain/${l.name}_nh.webp`])]),
    ),
  ]);

async function warm(mapId: MapId): Promise<void> {
  code ??= fetchCode();
  if (!lands.has(mapId)) {
    lands.add(mapId);
    const mine = (coming = { mapId, stop: new AbortController() });
    await fetchAhead(LAND.map((file) => `/geo/maps/${mapId}/${file}`), mine.stop.signal);
    if (coming === mine) coming = null;
  }
  await code;
}

/** Call when it is known which land is likely next. Returns the way to call it off. Nothing on a connection that asks for little, or for a 2D battle. */
export function warmBattle(mapId: MapId): () => void {
  if (!earthQuality()) return () => {};
  if (coming && coming.mapId !== mapId) {
    coming.stop.abort();
    lands.delete(coming.mapId);
    coming = null;
  }
  const timer = setTimeout(() => {
    warm(mapId).catch((e: unknown) => {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // The battle loads what is missing, and says so when it cannot.
      code = null;
      lands.delete(mapId);
    });
  }, SETTLED_MS);
  return () => clearTimeout(timer);
}
