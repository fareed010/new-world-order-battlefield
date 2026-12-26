/** Whose ground every tile of a theatre is. Carries tile data: only the engine and the match page import it. */
import type { TheatreId } from '@/shared/types';
import { RANDOM_MAP_ID, getMapDefinition } from '../maps';
import { PROVING_ZONES, getTheatre } from './index';

/** Characters in the rows of zones: sea, a border or nobody's ground; else 'u' / 'r' (home of side 0 / 1) or StateSpec.mapChar. */
export const ZONE_NONE = '.';
export const ZONE_HOME: readonly [string, string] = ['u', 'r'];

function provingZones(rows: readonly string[]): string[] {
  const dry = (c: string) => c !== 'W';
  const over = [...PROVING_ZONES].reverse();
  return rows.map((row, y) =>
    [...row].map((tile, x) => (dry(tile) ? (over.find((z) => x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h)?.char ?? ZONE_NONE) : ZONE_NONE)).join(''),
  );
}

const drawn = new Map<TheatreId, readonly string[]>();

/** Rows like the map's. */
export function zonesOf(theatreId: TheatreId): readonly string[] {
  const known = drawn.get(theatreId);
  if (known) return known;
  const rows = draw(theatreId);
  drawn.set(theatreId, rows);
  return rows;
}

function draw(theatreId: TheatreId): readonly string[] {
  const { mapId } = getTheatre(theatreId);
  if (mapId === RANDOM_MAP_ID) throw new Error(`${theatreId}: a theatre needs fixed ground`);
  const map = getMapDefinition(mapId);
  if (theatreId === 'proving') return provingZones(map.rows);
  const zones = 'zones' in map && Array.isArray(map.zones) ? (map.zones as string[]) : [];
  if (zones.length !== map.height || zones.some((r) => r.length !== map.width)) throw new Error(`${theatreId}: map ${mapId} has no zones of its own size`);
  return zones;
}
