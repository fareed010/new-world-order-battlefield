/**
 * Field orders' Oil Derrick row (polish loop 68): every nation starts with an Engineer and every spawn
 * has a neutral Oil Derrick nearby, yet nothing on screen said so. Pure helpers (no React, no sim
 * mutation) so a check can drive them. Tech-site positions are fixed by the map and the sites start
 * neutral, so pointing at one leaks nothing the fog hides.
 * Polish loop 69: only the derrick nearest the local spawn counts, judged by the owner the player last
 * saw (`seenOwner`). Any neutral derrick on the map, read live, sent the Engineer into another base
 * once an opponent took the home one, and the row came and went with captures under fog.
 */
import { BASE_STRUCTURES, MAP_TECH_BUILDINGS, type StructureDefinition } from '@/config/structures';
import { NEUTRAL_OWNER_ID } from '@/engine/constants';
import { SUBTILES_PER_TILE, isTerrainPassable, type Entity } from '@/engine/types';
import { TICK_RATE_HZ, type TilePos } from '@/shared/types';

const DERRICK_DEF = (BASE_STRUCTURES as Record<string, StructureDefinition>)[MAP_TECH_BUILDINGS.derrickId];

/** A captured derrick's income in credits per minute, from its config ($15 every 2 s = $450). */
export function derrickIncomePerMin(): number {
  const t = DERRICK_DEF?.tech;
  return t?.kind === 'income' && t.intervalTicks > 0 ? Math.round((t.credits * TICK_RATE_HZ * 60) / t.intervalTicks) : 0;
}

export const DERRICK_ORDER_TEXT = `Capture the Oil Derrick with your Engineer (+$${derrickIncomePerMin()}/min)`;
export const DERRICK_ORDER_WHY = 'A neutral Oil Derrick stands near your base. Your Engineer walks in and takes it over: steady cash that outlasts your ore field.';
export const DERRICK_ENROUTE_TEXT = 'Engineer on its way to the Oil Derrick';

/** 'open': an own Engineer and a neutral derrick exist; 'enroute': an Engineer is sent; 'captured'; or null. */
export type DerrickOrder = 'open' | 'enroute' | 'captured' | null;

export function isDerrick(e: Readonly<Entity>): boolean {
  return e.kind === 'structure' && e.typeId === MAP_TECH_BUILDINGS.derrickId && e.hp > 0;
}

/**
 * The home derrick: the one whose footprint centre is nearest the spawn tile (squared distance, ties to
 * the lower id). Positions are fixed by the map, so this reads nothing the fog hides.
 */
export function homeDerrick(entities: readonly Readonly<Entity>[], spawn: TilePos): Readonly<Entity> | null {
  let best: Readonly<Entity> | null = null;
  let bestD = Infinity;
  for (const e of entities) {
    if (!isDerrick(e)) continue;
    // Doubled coordinates keep the footprint centre an integer.
    const dx = (2 * e.x) / SUBTILES_PER_TILE + e.tileW - (2 * spawn.x + 1);
    const dy = (2 * e.y) / SUBTILES_PER_TILE + e.tileH - (2 * spawn.y + 1);
    const d = dx * dx + dy * dy;
    if (d < bestD || (d === bestD && best !== null && e.id < best.id)) [best, bestD] = [e, d];
  }
  return best;
}

/**
 * The row's state: captured once the nation holds a derrick; open while the home derrick (nearest the
 * spawn) last looked neutral and an Engineer is left; null otherwise (someone else holds it, or no
 * Engineer). `seenOwner` is the owner the player last saw (live when in view or own / allied; the fog
 * memory otherwise; never seen = the starting neutral).
 */
export function derrickOrder(
  entities: readonly Readonly<Entity>[],
  nationId: string,
  isEngineer: (e: Readonly<Entity>) => boolean,
  spawn: TilePos,
  seenOwner: (e: Readonly<Entity>) => string,
): DerrickOrder {
  const derricks = new Set<number>();
  for (const e of entities) {
    if (!isDerrick(e)) continue;
    // Own derricks are always in view: no leak.
    if (e.ownerId === nationId) return 'captured';
    derricks.add(e.id);
  }
  const home = homeDerrick(entities, spawn);
  if (!home || seenOwner(home) !== NEUTRAL_OWNER_ID) return null;
  let engineer = false;
  for (const e of entities) {
    if (e.kind !== 'unit' || e.ownerId !== nationId || e.hp <= 0 || !isEngineer(e)) continue;
    engineer = true;
    if (e.order === 'capture' && e.targetId !== null && derricks.has(e.targetId)) return 'enroute';
  }
  return engineer ? 'open' : null;
}

/**
 * The (engineer, neutral derrick) pair with the shortest walk: a BFS over passable terrain from each
 * engineer's tile to the ring of tiles around a derrick's footprint. Structures are ignored (the sim's
 * own pathing walks around them); a derrick across water no engineer can reach is never picked.
 */
export function nearestDerrickByWalk(
  tiles: Uint8Array,
  width: number,
  height: number,
  engineers: readonly Readonly<Entity>[],
  derricks: readonly Readonly<Entity>[],
): { engineer: Readonly<Entity>; derrick: Readonly<Entity>; steps: number } | null {
  const goal = new Map<number, Readonly<Entity>>();
  for (const d of derricks) {
    const x0 = Math.floor(d.x / SUBTILES_PER_TILE);
    const y0 = Math.floor(d.y / SUBTILES_PER_TILE);
    for (let y = y0 - 1; y <= y0 + d.tileH; y++)
      for (let x = x0 - 1; x <= x0 + d.tileW; x++) if (x >= 0 && y >= 0 && x < width && y < height && !goal.has(y * width + x)) goal.set(y * width + x, d);
  }
  if (!goal.size) return null;
  let best: { engineer: Readonly<Entity>; derrick: Readonly<Entity>; steps: number } | null = null;
  const dist = new Int32Array(width * height);
  const queue = new Int32Array(width * height);
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  for (const eng of engineers) {
    const sx = Math.floor(eng.x / SUBTILES_PER_TILE);
    const sy = Math.floor(eng.y / SUBTILES_PER_TILE);
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
    dist.fill(-1);
    let head = 0;
    let tail = 0;
    const start = sy * width + sx;
    dist[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const i = queue[head++];
      if (best && dist[i] >= best.steps) break;
      const hit = goal.get(i);
      if (hit) {
        best = { engineer: eng, derrick: hit, steps: dist[i] };
        break;
      }
      const x = i % width;
      const y = (i - x) / width;
      for (const [dx, dy] of dirs) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        if (dist[j] !== -1 || !isTerrainPassable(tiles[j])) continue;
        dist[j] = dist[i] + 1;
        queue[tail++] = j;
      }
    }
  }
  return best;
}
