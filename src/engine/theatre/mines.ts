/** Minefields (docs/theatre-design.md, section 12): laid by missile boats, dangerous to enemy ships, swept by destroyers. */
import { CHAIR_NAVY, MINES, chairIndex } from '@/config/theatre';
import type { LayMinesCommand, TilePos } from '@/shared/types';
import { NEUTRAL_OWNER_ID } from '../constants';
import { SUBTILES_PER_TILE as S, isTerrainNavigable, type Entity } from '../types';
import { distSqTo, tileCentre, within, type Field } from './field';
import { otherSide, type SideIndex } from './state';

/** A boat this near the place lays its field. */
const THERE_TILES = 1;

/** Why no field can be laid there, or null. */
export function minesRefusal(field: Field, side: SideIndex, cmd: Pick<LayMinesCommand, 'unitIds' | 'target'>): string | null {
  const { s, host } = field;
  const { width, height, tiles, entities } = host.state;
  const { x, y } = (cmd.target ?? {}) as Partial<TilePos>;
  if (!Number.isInteger(x) || !Number.isInteger(y) || x! < 0 || y! < 0 || x! >= width || y! >= height) return 'Off the map';
  if (!isTerrainNavigable(tiles[y! * width + x!])) return 'Mines lie in the sea';
  const at = tileCentre({ x: x!, y: y! });
  if (entities.some((e) => e.kind === 'structure' && e.ownerId === NEUTRAL_OWNER_ID && within(distSqTo(e, at.x, at.y), MINES.clearTiles))) return "Too near a neutral state's base";
  if (s.minefields.filter((m) => m.side === side).length + s.mineOrders.filter((o) => o.side === side).length >= MINES.maxFields) return `At most ${MINES.maxFields} fields`;
  if (!layerOf(field, side, cmd.unitIds, at)) return 'No missile boat to lay them';
  return s.sides[side].purses[chairIndex(CHAIR_NAVY)] < MINES.cost ? 'Not enough in the Navy purse' : null;
}

function layerOf(field: Field, side: SideIndex, ids: unknown, at: { x: number; y: number }): Entity | null {
  let best: Entity | null = null;
  for (const id of Array.isArray(ids) ? [...new Set(ids as number[])].sort((a, b) => a - b).slice(0, 48) : []) {
    const e = field.host.entity(id);
    if (!e || e.hp <= 0 || e.typeId !== MINES.layer || field.sideOf(e) !== side || e.drive) continue;
    if (!best || distSqTo(e, at.x, at.y) < distSqTo(best, at.x, at.y)) best = e;
  }
  return best;
}

export function layMines(field: Field, side: SideIndex, cmd: LayMinesCommand): void {
  if (minesRefusal(field, side, cmd) !== null) return;
  const target = { x: cmd.target.x, y: cmd.target.y };
  const boat = layerOf(field, side, cmd.unitIds, tileCentre(target))!;
  field.s.mineOrders = [...field.s.mineOrders.filter((o) => o.unitId !== boat.id), { unitId: boat.id, side, ...target }];
  field.host.sail(boat, target);
}

export function updateMines(field: Field): void {
  const { s, host, tick } = field;
  if (s.mineOrders.length) {
    s.mineOrders = s.mineOrders.filter((o) => {
      const boat = host.entity(o.unitId);
      // Another order for the boat ends this one.
      if (!boat || boat.hp <= 0 || field.sideOf(boat) !== o.side) return false;
      const at = tileCentre(o);
      if (!within(distSqTo(boat, at.x, at.y), THERE_TILES)) return boat.order === 'move' && boat.moveTarget?.x === o.x && boat.moveTarget.y === o.y;
      const { purses } = s.sides[o.side];
      if (purses[chairIndex(CHAIR_NAVY)] < MINES.cost) return false;
      purses[chairIndex(CHAIR_NAVY)] -= MINES.cost;
      s.minefields.push({ id: s.nextId++, side: o.side, x: o.x, y: o.y, left: MINES.perField });
      field.tell(o.side, CHAIR_NAVY, 'mines_laid', { x: o.x, y: o.y });
      return false;
    });
  }
  if (!s.minefields.length || tick % MINES.everyTicks !== 0) return;
  for (const m of s.minefields) {
    const enemy = otherSide(m.side);
    const at = tileCentre(m);
    for (const e of host.state.entities) {
      if (m.left === 0) break;
      if (!e.naval || e.hp <= 0 || e.transportId !== null || field.sideOf(e) !== enemy) continue;
      const d = distSqTo(e, at.x, at.y);
      const moving = e.x !== e.prevX || e.y !== e.prevY;
      if (moving && within(d, MINES.radiusTiles) && s.prng.nextInt(100) < MINES.chancePct) {
        m.left--;
        host.strike(e, MINES.damage, m.side);
        field.tell(enemy, CHAIR_NAVY, 'mine_hit', { x: Math.floor(e.x / S), y: Math.floor(e.y / S), id: e.typeId });
      } else if (!moving && e.typeId === 'destroyer' && within(d, MINES.sweepTiles) && tick % MINES.sweepTicks === 0) m.left--;
    }
  }
  if (s.minefields.some((m) => m.left <= 0)) s.minefields = s.minefields.filter((m) => m.left > 0);
}
