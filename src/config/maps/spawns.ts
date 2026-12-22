/** Which spawn each nation of a match starts at. Used by the simulation and by every map preview, so they agree. */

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
