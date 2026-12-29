/** Units and buildings gathered into the few marks an orbiting general can read. Pure data: no drawing here. */

import { SUBTILES_PER_TILE, Visibility, type Entity } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';

/** Territory code of ground never seen; 0 is nobody's, and players follow in order. */
export const UNKNOWN_CODE = 15;

/** Whose ground each tile is, as far as the local nation has explored; true when that changed. */
export function chartClaims(owners: Uint8Array, vis: Uint8Array, codes: Uint8Array): boolean {
  let changed = false;
  for (let i = 0; i < codes.length; i++) {
    const code = vis[i] === Visibility.Unexplored ? UNKNOWN_CODE : (owners[i] ?? 0);
    if (codes[i] === code) continue;
    codes[i] = code;
    changed = true;
  }
  return changed;
}

export type Arm = 'foot' | 'armour' | 'air' | 'fleet';
const ARMS: readonly Arm[] = ['armour', 'foot', 'air', 'fleet'];

/** What a unit is worth to its army; null for harvesters, builders and whatever else does not fight. */
export interface Muster {
  arm: Arm;
  strength: number;
}

export interface Army {
  readonly ownerId: PlayerId;
  /** Mean place of its units, and where the mark is drawn, tiles. */
  x: number;
  y: number;
  atX: number;
  atY: number;
  units: number;
  /** Who they are. */
  ids: EntityId[];
  strength: number;
  arm: Arm;
  /** 0..1: how far it has faded in. */
  shown: number;
}

export interface Base {
  readonly ownerId: PlayerId;
  readonly x: number;
  readonly y: number;
  readonly buildings: number;
  /** Known only from an earlier look. */
  readonly remembered: boolean;
}

interface Tally {
  army: Army;
  sumX: number;
  sumY: number;
  byArm: Record<Arm, number>;
}

/**
 * Groups units of one nation that stand within `reach` tiles of each other. Armies carried over from last time
 * keep their units, so marks do not jump about as units come and go.
 */
export function muster(units: readonly Entity[], reach: number, worth: (e: Entity) => Muster | null, before: readonly Army[]): Army[] {
  const tallies: Tally[] = [];
  const open = (army: Army): Tally => {
    const t: Tally = { army, sumX: 0, sumY: 0, byArm: { foot: 0, armour: 0, air: 0, fleet: 0 } };
    army.units = army.strength = 0;
    army.ids = [];
    tallies.push(t);
    return t;
  };
  for (const a of before) if (!tallies.some((t) => t.army.ownerId === a.ownerId && Math.hypot(t.army.x - a.x, t.army.y - a.y) < reach * 0.8)) open(a);
  for (const e of units) {
    if (e.transportId !== null) continue;
    const w = worth(e);
    if (!w) continue;
    const x = e.x / SUBTILES_PER_TILE;
    const y = e.y / SUBTILES_PER_TILE;
    let to: Tally | null = null;
    let near = reach;
    for (const t of tallies) {
      if (t.army.ownerId !== e.ownerId) continue;
      const d = Math.hypot(t.army.x - x, t.army.y - y);
      if (d <= near) [to, near] = [t, d];
    }
    to ??= open({ ownerId: e.ownerId, x, y, atX: x, atY: y, units: 0, ids: [], strength: 0, arm: w.arm, shown: 0 });
    to.sumX += x;
    to.sumY += y;
    to.army.units++;
    to.army.ids.push(e.id);
    to.army.strength += w.strength;
    to.byArm[w.arm] += w.strength;
  }
  const out: Army[] = [];
  for (const { army, sumX, sumY, byArm } of tallies) {
    if (army.units === 0) continue;
    army.x = sumX / army.units;
    army.y = sumY / army.units;
    army.arm = ARMS.reduce((a, b) => (byArm[b] > byArm[a] ? b : a));
    out.push(army);
  }
  return out;
}

/** 1 to 5, each step about twice the last. */
export function rankOf(strength: number): number {
  return Math.min(5, Math.max(1, 1 + Math.floor(Math.log2(Math.max(1, strength / 1500)) + 1e-9)));
}

/** Clusters of three buildings or more, and every construction yard. */
export function basesOf(live: readonly Entity[], remembered: readonly Readonly<Entity>[], reach: number, isYard: (e: Readonly<Entity>) => boolean): Base[] {
  const found: { ownerId: PlayerId; x: number; y: number; sumX: number; sumY: number; n: number; seen: number; yard: boolean }[] = [];
  const add = (e: Readonly<Entity>, seen: number): void => {
    if (!e.ownerId) return;
    const x = e.x / SUBTILES_PER_TILE + e.tileW / 2;
    const y = e.y / SUBTILES_PER_TILE + e.tileH / 2;
    let b = found.find((f) => f.ownerId === e.ownerId && Math.hypot(f.x - x, f.y - y) < reach);
    if (!b) found.push((b = { ownerId: e.ownerId, x, y, sumX: 0, sumY: 0, n: 0, seen: 0, yard: false }));
    b.sumX += x;
    b.sumY += y;
    b.n++;
    b.seen += seen;
    if (isYard(e) && !b.yard) Object.assign(b, { x, y, yard: true });
  };
  for (const e of live) if (isYard(e)) add(e, 1);
  for (const e of live) if (!isYard(e)) add(e, 1);
  for (const e of remembered) add(e, 0);
  // The one with the yard, then the largest, comes first and carries the nation's name.
  found.sort((a, b) => Number(b.yard) - Number(a.yard) || b.n - a.n);
  return found.filter((b) => b.yard || b.n >= 3).map((b) => ({ ownerId: b.ownerId, x: b.yard ? b.x : b.sumX / b.n, y: b.yard ? b.y : b.sumY / b.n, buildings: b.n, remembered: b.seen === 0 }));
}
