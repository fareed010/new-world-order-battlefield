/** What a battle has to bring over the line, and how much of it is here. The weights are taken from the files themselves when the game is built (next.config.ts). */
import { isEarthMapId } from '@/config/maps/catalog';
import { graphics, graphicsQuality } from '../game/graphics';
import { smallPictures } from '../game3d/line';

type Sizes = Readonly<Record<'full' | 'half', number>>;
export interface Weights {
  readonly land: Sizes;
  readonly walls: Sizes;
  readonly maps: Readonly<Record<string, number>>;
}
const WEIGHTS = process.env.NEXT_PUBLIC_WEIGHTS ? (JSON.parse(process.env.NEXT_PUBLIC_WEIGHTS) as Weights) : null;
/** The script of the menu and of a battle together. Nothing says beforehand which parts of it a page needs. */
const CODE_BYTES = 1_450_000;

/** One kind of file: which ones they are, and what they weigh together. */
interface Load {
  readonly files: RegExp;
  readonly bytes: number;
  /** What has come unseen is counted under this name once the ground stands: a worker's files are not told to the page. */
  readonly unseen?: string;
}

export function loadsOf(mapId: string, sizes: { land: 'full' | 'half'; walls: 'full' | 'half' }, weights: Weights): Load[] {
  const tail = (size: 'full' | 'half') => (size === 'half' ? '-half' : '(?<!-half)');
  return [
    { files: /^\/_next\/static\/chunks\/.*\.js$/, bytes: CODE_BYTES, unseen: '/_next/static/chunks/.js' },
    { files: new RegExp(`^/terrain/[^/]*${tail(sizes.land)}\\.webp$`), bytes: weights.land[sizes.land] },
    { files: new RegExp(`/media/(color|surface)${tail(sizes.walls)}\\.[^/]+$`), bytes: weights.walls[sizes.walls] },
    { files: new RegExp(`^/geo/maps/${mapId}/`), bytes: isEarthMapId(mapId) ? (weights.maps[mapId] ?? 0) : 0, unseen: `/geo/maps/${mapId}/` },
  ];
}

const cameOf = ({ files }: Load, here: ReadonlyMap<string, number>) => [...here].reduce((sum, [path, size]) => (files.test(path) ? sum + size : sum), 0);

/** Bytes that are here and bytes still missing. */
export function weigh(loads: readonly Load[], here: ReadonlyMap<string, number>): { here: number; left: number } {
  const sum = { here: 0, left: 0 };
  for (const load of loads) {
    const { bytes } = load;
    const got = cameOf(load, here);
    sum.here += got;
    sum.left += Math.max(0, bytes - got);
  }
  return sum;
}

/** Every file this page has, by its path, whether it came over the line or out of the browser's store. */
export const filesHere = new Map<string, number>();

/** The ground of the battle stands: its files and the battle's script have come, seen or not. */
export function groundStands(loads: readonly Load[]): void {
  for (const load of loads) {
    const missing = load.bytes - cameOf(load, filesHere);
    if (load.unseen && missing > 0) filesHere.set(load.unseen, missing);
  }
}

/** Calls `landed` whenever files have come. */
export function watchFiles(landed: () => void): void {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') return;
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as PerformanceResourceTiming[]) if (e.name.startsWith(location.origin)) filesHere.set(new URL(e.name).pathname, e.encodedBodySize);
    landed();
  }).observe({ type: 'resource', buffered: true });
}

/** What the 3D battle on this map needs here; null for the flat one, which needs little. */
export function battleLoads(mapId: string): Load[] | null {
  const quality = graphicsQuality(graphics.get(), window.matchMedia('(pointer: coarse)').matches);
  if (!quality || !WEIGHTS) return null;
  const small = smallPictures();
  return loadsOf(mapId, { land: small || quality === 'low' ? 'half' : 'full', walls: small ? 'half' : 'full' }, WEIGHTS);
}
