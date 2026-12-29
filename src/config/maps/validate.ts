import { MAP_TILE_CHARS, PASSABLE_MAP_TILES, type MapDefinition } from './types';

const VALID = new Set<string>(Object.values(MAP_TILE_CHARS));

/** Ground reachability (4-connected over passable tiles) from one tile. */
export function reachableFrom(map: MapDefinition, x: number, y: number): Uint8Array {
  const { width: W, height: H } = map;
  const seen = new Uint8Array(W * H);
  if (!PASSABLE_MAP_TILES.has(map.rows[y]?.[x] ?? '')) return seen;
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  queue[tail++] = y * W + x;
  seen[y * W + x] = 1;
  while (head < tail) {
    const i = queue[head++];
    const cx = i % W;
    const cy = (i - cx) / W;
    const next = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (const [nx, ny] of next) {
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (seen[j] || !PASSABLE_MAP_TILES.has(map.rows[ny][nx])) continue;
      seen[j] = 1;
      queue[tail++] = j;
    }
  }
  return seen;
}

/** Returns a list of problems; empty list means the map is usable. */
export function validateMapDefinition(map: MapDefinition): string[] {
  const errors: string[] = [];
  if (map.formatVersion !== 2) errors.push(`unsupported formatVersion ${String(map.formatVersion)}`);
  if (!Number.isInteger(map.width) || !Number.isInteger(map.height) || map.width <= 0 || map.height <= 0)
    errors.push('width/height must be positive integers');
  if (map.rows.length !== map.height) errors.push(`expected ${map.height} rows, got ${map.rows.length}`);
  map.rows.forEach((row, y) => {
    if (row.length !== map.width) errors.push(`row ${y} has length ${row.length}, expected ${map.width}`);
    for (const ch of row)
      if (!VALID.has(ch)) {
        errors.push(`row ${y} contains invalid tile '${ch}'`);
        break;
      }
  });
  if (errors.length) return errors;

  const tileAt = (x: number, y: number) => map.rows[y]?.[x];
  const slots = new Set<number>();
  for (const s of map.spawns) {
    if (!Number.isInteger(s.x) || !Number.isInteger(s.y)) errors.push(`spawn ${s.slot} has non-integer coords`);
    if (tileAt(s.x, s.y) !== MAP_TILE_CHARS.LAND) errors.push(`spawn ${s.slot} at ${s.x},${s.y} is not on LAND`);
    if (slots.has(s.slot)) errors.push(`duplicate spawn slot ${s.slot}`);
    slots.add(s.slot);
  }
  if (map.spawns.length < 2) errors.push('map needs at least 2 spawns');
  for (const o of map.oreFields) {
    if (tileAt(o.x, o.y) !== MAP_TILE_CHARS.ORE) errors.push(`ore field center ${o.x},${o.y} is not ORE`);
    if (!Number.isInteger(o.amountPerTile) || o.amountPerTile <= 0) errors.push(`ore field ${o.x},${o.y} has bad amountPerTile`);
    if (o.manyAmountPerTile !== undefined && (!Number.isInteger(o.manyAmountPerTile) || o.manyAmountPerTile <= 0)) errors.push(`ore field ${o.x},${o.y} has bad manyAmountPerTile`);
  }

  // Playability: every base reaches every other base and every ore field by ground.
  if (map.spawns.length && errors.length === 0) {
    const s0 = map.spawns[0];
    const reach = reachableFrom(map, s0.x, s0.y);
    for (const s of map.spawns) {
      if (!reach[s.y * map.width + s.x]) errors.push(`spawn ${s.slot} is not reachable by ground from spawn ${s0.slot}`);
    }
    for (const o of map.oreFields) {
      if (!reach[o.y * map.width + o.x]) errors.push(`ore field ${o.x},${o.y} is not reachable by ground`);
    }
  }
  return errors;
}

/** Ground walking distance (4-connected, in tiles) from one tile to every tile; -1 = unreachable. */
export function groundDistances(map: MapDefinition, x: number, y: number): Int32Array {
  const { width: W, height: H } = map;
  const dist = new Int32Array(W * H).fill(-1);
  if (!PASSABLE_MAP_TILES.has(map.rows[y]?.[x] ?? '')) return dist;
  const queue = new Int32Array(W * H);
  let head = 0;
  let tail = 0;
  queue[tail++] = y * W + x;
  dist[y * W + x] = 0;
  while (head < tail) {
    const i = queue[head++];
    const cx = i % W;
    const cy = (i - cx) / W;
    for (let k = 0; k < 4; k++) {
      const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
      const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (dist[j] !== -1 || !PASSABLE_MAP_TILES.has(map.rows[ny][nx])) continue;
      dist[j] = dist[i] + 1;
      queue[tail++] = j;
    }
  }
  return dist;
}

/** Per-spawn fairness figures (all in tiles). */
export interface SpawnFairness {
  slot: number;
  /** Ground distance to the closest ore field assigned to this spawn (-1 = none reachable). */
  ownOreDistance: number;
  /** Total ore (tiles x amount) in the fields assigned to this spawn. */
  ownOreAmount: number;
  /** Ground distance to the closest other spawn. */
  nearestRivalDistance: number;
  /** Buildable LAND tiles within BASE_AREA_RADIUS (room for a base). */
  baseLand: number;
  /** Straight-line distance to the closest WATER tile in the largest sea (naval access); -1 = no sea. */
  coastDistance: number;
}

export interface MapFairness {
  spawns: SpawnFairness[];
  /** Tiles of the largest 4-connected WATER body. */
  largestSea: number;
  problems: string[];
}

/** Fairness thresholds for theatre maps (checked by test:determinism for every map that opts in). */
export const MAP_FAIRNESS_RULES = Object.freeze({
  /** Radius (tiles) of the square checked for base room. */
  baseAreaRadius: 6,
  /** Minimum buildable LAND tiles in that square (a yard, power, refinery and barracks fit). */
  minBaseLand: 70,
  /** Own ore must start within this ground distance of the base. */
  maxOwnOreDistance: 16,
  /** Bases must be at least this far apart by ground (no rush-in-one-step starts). */
  minRivalDistance: 24,
  /** Largest minus smallest per-spawn own ore amount, as a percentage of the largest. */
  maxOreSpreadPct: 25,
  /** Sea tiles needed before the map counts as having naval play. */
  navalSeaTiles: 400,
});

/**
 * Fairness report for a static map: every spawn gets nearby own ore of a similar size, room for a
 * base and a minimum distance to the nearest rival. Returns problems as text (empty = fair).
 */
export function analyzeMapFairness(map: MapDefinition, rules = MAP_FAIRNESS_RULES): MapFairness {
  const { width: W, height: H } = map;
  const problems: string[] = [];
  // Largest sea body (4-connected WATER).
  const seaComp = new Int32Array(W * H).fill(-1);
  const seaSizes: number[] = [];
  const queue = new Int32Array(W * H);
  for (let start = 0; start < W * H; start++) {
    const sx = start % W;
    const sy = (start - sx) / W;
    if (seaComp[start] !== -1 || map.rows[sy][sx] !== MAP_TILE_CHARS.WATER) continue;
    const id = seaSizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seaComp[start] = id;
    while (head < tail) {
      const i = queue[head++];
      const cx = i % W;
      const cy = (i - cx) / W;
      for (let k = 0; k < 4; k++) {
        const nx = cx + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = cy + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (seaComp[j] !== -1 || map.rows[ny][nx] !== MAP_TILE_CHARS.WATER) continue;
        seaComp[j] = id;
        queue[tail++] = j;
      }
    }
    seaSizes.push(tail);
  }
  let seaId = -1;
  for (let i = 0; i < seaSizes.length; i++) if (seaId === -1 || seaSizes[i] > seaSizes[seaId]) seaId = i;
  const largestSea = seaId === -1 ? 0 : seaSizes[seaId];

  const r = rules.baseAreaRadius;
  const spawns: SpawnFairness[] = [];
  const sorted = [...map.spawns].sort((a, b) => a.slot - b.slot);
  for (const s of sorted) {
    const dist = groundDistances(map, s.x, s.y);
    let ownOreDistance = -1;
    let ownOreAmount = 0;
    for (const o of map.oreFields) {
      if (o.nearSlot !== s.slot) continue;
      ownOreAmount += o.tiles * o.amountPerTile;
      const d = dist[o.y * W + o.x];
      if (d >= 0 && (ownOreDistance === -1 || d < ownOreDistance)) ownOreDistance = d;
    }
    let nearestRivalDistance = -1;
    for (const t of sorted) {
      if (t.slot === s.slot) continue;
      const d = dist[t.y * W + t.x];
      if (d >= 0 && (nearestRivalDistance === -1 || d < nearestRivalDistance)) nearestRivalDistance = d;
    }
    let baseLand = 0;
    for (let y = s.y - r; y <= s.y + r; y++)
      for (let x = s.x - r; x <= s.x + r; x++) if (map.rows[y]?.[x] === MAP_TILE_CHARS.LAND) baseLand++;
    let coastDistance = -1;
    if (seaId !== -1) {
      let best = Infinity;
      for (let i = 0; i < W * H; i++) {
        if (seaComp[i] !== seaId) continue;
        const x = i % W;
        const y = (i - x) / W;
        const d = Math.max(Math.abs(x - s.x), Math.abs(y - s.y));
        if (d < best) best = d;
      }
      coastDistance = best;
    }
    spawns.push({ slot: s.slot, ownOreDistance, ownOreAmount, nearestRivalDistance, baseLand, coastDistance });
  }

  for (const f of spawns) {
    if (f.ownOreDistance === -1) problems.push(`spawn ${f.slot} has no reachable own ore field`);
    else if (f.ownOreDistance > rules.maxOwnOreDistance)
      problems.push(`spawn ${f.slot} own ore is ${f.ownOreDistance} tiles away (max ${rules.maxOwnOreDistance})`);
    if (f.nearestRivalDistance !== -1 && f.nearestRivalDistance < rules.minRivalDistance)
      problems.push(`spawn ${f.slot} is ${f.nearestRivalDistance} tiles from a rival (min ${rules.minRivalDistance})`);
    if (f.baseLand < rules.minBaseLand) problems.push(`spawn ${f.slot} has ${f.baseLand} buildable tiles nearby (min ${rules.minBaseLand})`);
  }
  if (spawns.length) {
    const amounts = spawns.map((f) => f.ownOreAmount);
    const hi = Math.max(...amounts);
    const lo = Math.min(...amounts);
    if (hi > 0 && (hi - lo) * 100 > hi * rules.maxOreSpreadPct)
      problems.push(`own ore differs too much between spawns (${lo}..${hi}, max spread ${rules.maxOreSpreadPct}%)`);
  }
  return { spawns, largestSea, problems };
}
