/**
 * World Crisis: everything but tile data (docs/theatre-design.md). The lobby and the relay load this module, so zones, which come
 * from a map's file, are in ./zones.ts. All of it is part of SIM_CONTENT_HASH.
 */
import type { MatchConfig, TheatreId } from '@/shared/types';
import { GULF } from './gulf';
import { PROVING } from './proving';
import type { TheatreDefinition } from './types';

export * from './chairs';
export { THEATRE_DRONES } from './drones';
export * from './forces';
export * from './match';
export * from './ops';
export * from './rules';
export * from './states';
export * from './types';
export * from './weapons';
export { PROVING_ZONES } from './proving';

/** The theatres that exist; the ids are THEATRE_IDS. */
export const THEATRES: Readonly<Partial<Record<TheatreId, TheatreDefinition>>> = { gulf: GULF, proving: PROVING };

export function isTheatreId(v: unknown): v is TheatreId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(THEATRES, v);
}

export function getTheatre(id: TheatreId): TheatreDefinition {
  const def = THEATRES[id];
  if (!def) throw new Error(`Unknown theatre: ${id}`);
  return def;
}

/** The theatre of a match, checked against its map and its two sides; null for an ordinary battle. */
export function theatreFor(config: Pick<MatchConfig, 'theatre' | 'mapId' | 'players'>): TheatreDefinition | null {
  if (config.theatre === undefined) return null;
  const def = getTheatre(config.theatre);
  const slots = [...config.players].sort((a, b) => a.slot - b.slot);
  if (config.mapId !== def.mapId || slots.length !== 2 || def.sides.some((q, i) => q.countryId !== slots[i].countryId)) throw new Error(`${def.id}: not a match of this theatre`);
  return def;
}
