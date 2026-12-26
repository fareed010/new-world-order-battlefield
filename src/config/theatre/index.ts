/**
 * World Crisis: everything but tile data (docs/theatre-design.md). The lobby and the relay load this module, so zones, which come
 * from a map's file, are in ./zones.ts. All of it is part of SIM_CONTENT_HASH.
 */
import type { TheatreId } from '@/shared/types';
import { PROVING } from './proving';
import type { TheatreDefinition } from './types';

export * from './chairs';
export * from './forces';
export * from './match';
export * from './rules';
export * from './types';
export { PROVING_ZONES } from './proving';

/** The theatres that exist; the ids are THEATRE_IDS. */
export const THEATRES: Readonly<Partial<Record<TheatreId, TheatreDefinition>>> = { proving: PROVING };

export function isTheatreId(v: unknown): v is TheatreId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(THEATRES, v);
}

export function getTheatre(id: TheatreId): TheatreDefinition {
  const def = THEATRES[id];
  if (!def) throw new Error(`Unknown theatre: ${id}`);
  return def;
}
