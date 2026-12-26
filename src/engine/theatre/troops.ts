/** What ground troops do for the places they stand at (docs/theatre-design.md, section 12). */
import { RAID_GUARDS, TROOPS_MEND } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { Entity } from '../types';
import { distSqTo, tileAt, tileCentre, within, type Field } from './field';
import type { SideIndex } from './state';

export const isTroop = (e: Readonly<Entity>): boolean => e.kind === 'unit' && !e.naval && e.layer === 'ground' && e.hp > 0 && !e.load && e.transportId === null;

/** What the troops beside a place take off a raid's chance. */
export function guards(field: Field, side: SideIndex, at: TilePos): number {
  const c = tileCentre(at);
  const near = field.host.state.entities.filter((e) => isTroop(e) && field.sideOf(e) === side && within(distSqTo(e, c.x, c.y), RAID_GUARDS.withinTiles));
  return Math.min(RAID_GUARDS.mostPct, near.length * RAID_GUARDS.lessPct);
}

/** Troops of each side in each state. */
export function garrisons(field: Field): [number, number][] {
  const out = field.s.states.map((): [number, number] => [0, 0]);
  for (const e of field.host.state.entities) {
    if (!isTroop(e)) continue;
    const side = field.sideOf(e);
    const { x, y } = tileAt(e);
    const i = side === -1 ? -1 : field.stateAt(x, y);
    if (i >= 0) out[i][side as SideIndex]++;
  }
  return out;
}

/** Bases with troops beside them get back on their feet. */
export function mend(field: Field): void {
  if (field.tick % TROOPS_MEND.everyTicks !== 0) return;
  const troops = field.host.state.entities.filter(isTroop);
  for (const e of field.host.state.entities) {
    if (e.kind !== 'structure' || !e.complete || e.hp <= 0 || e.hp >= e.maxHp || field.sideOf(e) === -1) continue;
    if (troops.filter((t) => t.ownerId === e.ownerId && within(distSqTo(e, t.x, t.y), TROOPS_MEND.withinTiles)).length < TROOPS_MEND.units) continue;
    e.hp = Math.min(e.maxHp, e.hp + Math.max(1, Math.floor((e.maxHp * TROOPS_MEND.permille) / 1000)));
  }
}
