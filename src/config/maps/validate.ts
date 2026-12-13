import { MAP_TILE_CHARS, type MapDefinition } from './types';

const VALID = new Set<string>(Object.values(MAP_TILE_CHARS));

/** Returns a list of problems; empty list means the map is usable. */
export function validateMapDefinition(map: MapDefinition): string[] {
  const errors: string[] = [];
  if (map.formatVersion !== 1) errors.push(`unsupported formatVersion ${String(map.formatVersion)}`);
  if (!Number.isInteger(map.width) || !Number.isInteger(map.height) || map.width <= 0 || map.height <= 0)
    errors.push('width/height must be positive integers');
  if (map.rows.length !== map.height) errors.push(`expected ${map.height} rows, got ${map.rows.length}`);
  map.rows.forEach((row, y) => {
    if (row.length !== map.width) errors.push(`row ${y} has length ${row.length}, expected ${map.width}`);
    for (const ch of row) if (!VALID.has(ch)) {
      errors.push(`row ${y} contains invalid tile '${ch}'`);
      break;
    }
  });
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
  return errors;
}
