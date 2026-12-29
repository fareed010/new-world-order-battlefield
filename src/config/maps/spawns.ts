/** Which spawn each nation of a match starts at. Used by the simulation and by every map preview, so they agree. */

import type { MapDefinition, MapOreField, MapSpawn } from './types';

/** From this many nations on a match is a war of many (MapDefinition.manyStarts). */
export const MANY_NATIONS = 3;

/** The starting places of a match between so many nations: every new match has MatchConfig.finalRules. */
export function startsOf(def: Pick<MapDefinition, 'spawns' | 'starts' | 'manyStarts'>, finalRules: boolean, nations: number): MapSpawn[] {
  if (!finalRules) return def.spawns;
  return (nations >= MANY_NATIONS && def.manyStarts) || def.starts || def.spawns;
}

/** The ore fields of a match between so many nations, chosen as startsOf chooses the starts. */
export function fieldsOf(def: Pick<MapDefinition, 'oreFields'>, finalRules: boolean, nations: number): readonly MapOreField[] {
  if (!finalRules || nations < MANY_NATIONS) return def.oreFields;
  return def.oreFields.map((f) => (f.manyAmountPerTile === undefined ? f : { ...f, amountPerTile: f.manyAmountPerTile }));
}

export interface SpawnSeeker {
  slot: number;
  countryId: string | null;
}

/**
 * Index into `spawns` for each nation, in the order given (ascending slot). A nation whose homeland is on
 * the map starts there; of two with the same homeland, the first. Everyone else takes the spawn of their
 * slot, or the next free one. With more nations than spawns, spawns are shared.
 */
export function assignSpawns(spawns: readonly { readonly home?: string }[], nations: readonly SpawnSeeker[]): number[] {
  const used = new Set<number>();
  const at = nations.map(({ countryId }) => {
    const i = countryId === null ? -1 : spawns.findIndex((s) => s.home === countryId);
    if (i === -1 || used.has(i)) return -1;
    used.add(i);
    return i;
  });
  nations.forEach(({ slot }, n) => {
    if (at[n] !== -1) return;
    let i = Number.isInteger(slot) && slot >= 0 ? slot % spawns.length : 0;
    for (let k = 0; k < spawns.length && used.has(i); k++) i = (i + 1) % spawns.length;
    used.add(i);
    at[n] = i;
  });
  return at;
}
