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
