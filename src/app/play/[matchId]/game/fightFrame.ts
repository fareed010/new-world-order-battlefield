/** Where the command view has to stand, and how near, so that a whole fight is in the picture. */

import { reachTo } from '@/config/reach';
import { SUBTILES_PER_TILE, type Entity, type Simulation } from '@/engine';
import { TICK_RATE_HZ, type EntityId, type PlayerId } from '@/shared/types';
import { PX_PER_TILE, clearRect, commandPitch, type Camera, type Point } from './iso';
import { relationOf } from './relations';
import { isEntityVisibleTo } from './renderer';

/** Free tiles round the outermost units, and share of the clear view a fight may fill. */
const MARGIN = 1.2;
const FILL = 0.94;
/** Units this far (tiles) from the call for help belong to the same fight, and to one another. */
const REACH = 9;
const NEXT = 5.5;

/** A unit in or near a fight. */
export interface Fighter extends Point {
  /** Whom it shoots at: two lines that fire at each other are one fight, however far apart they stand. */
  foe?: Fighter;
  /** It fired a moment ago. */
  firing?: boolean;
  /** One of the player's own. */
  mine?: boolean;
}

/** A unit is in a fight for so long after it fired or was hit. */
const FIGHTING_TICKS = TICK_RATE_HZ * 6;

/** Every unit in sight that takes part in a fight: it fired or was hit a moment ago, is shot at, or is an armed enemy with such a one in reach. */
export function fightersOf(sim: Simulation, vis: Uint8Array, nationId: PlayerId): (Fighter & { id: EntityId })[] {
  const lately = (tick: number) => tick >= 0 && sim.tick - tick < FIGHTING_TICKS;
  const seen = sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && e.transportId === null && isEntityVisibleTo(sim, vis, nationId, e));
  const shotAt = new Set(seen.flatMap((e) => (lately(e.lastFireTick) && e.lastFireTargetId !== null ? [e.lastFireTargetId] : [])));
  const all = new Map<EntityId, Fighter & { id: EntityId }>();
  const add = (e: Entity) => all.set(e.id, { id: e.id, x: e.x / SUBTILES_PER_TILE, y: e.y / SUBTILES_PER_TILE, firing: lately(e.lastFireTick), mine: e.ownerId === nationId });
  for (const e of seen) if (lately(e.lastFireTick) || lately(e.lastHitTick) || shotAt.has(e.id)) add(e);
  const mine = seen.filter((e) => all.get(e.id)?.mine);
  for (const e of seen) {
    const weapon = all.has(e.id) || relationOf(sim, nationId, e.ownerId) !== 'enemy' ? undefined : sim.getUnitDef(e)?.weapon;
    if (weapon && mine.some((f) => Math.hypot(f.x - e.x, f.y - e.y) / SUBTILES_PER_TILE <= reachTo(weapon, f) + 1)) add(e);
  }
  for (const e of seen) {
    const f = all.get(e.id);
    if (f?.firing && e.lastFireTargetId !== null) f.foe = all.get(e.lastFireTargetId);
  }
  return [...all.values()];
}

/** Those of `units` that belong to the fight at `at`: near it, near another who does, or in a duel with one. */
export function fightAt<T extends Fighter>(units: readonly T[], at: Point): T[] {
  const rest = new Set(units);
  const fight: T[] = [];
  const near = (p: Point, room: number) => {
    for (const u of rest) {
      if (Math.hypot(u.x - p.x, u.y - p.y) > room) continue;
      rest.delete(u);
      fight.push(u);
    }
  };
  const join = (u: T | undefined) => {
    if (u && rest.delete(u)) fight.push(u);
  };
  near(at, REACH);
  for (let i = 0; i < fight.length; i++) {
    const one = fight[i];
    near(one, NEXT);
    for (const u of [...rest]) if (u === one.foe || u.foe === one) join(u);
  }
  return fight;
}

/** The largest fight that goes on, the player's own before those of others. Empty = nobody shoots. */
export function largestFight<T extends Fighter>(units: readonly T[]): T[] {
  let best: T[] = [];
  let most = 0;
  const seen = new Set<T>();
  for (const u of units) {
    if (!u.firing || seen.has(u)) continue;
    const fight = fightAt(units, u);
    for (const f of fight) seen.add(f);
    const worth = fight.length + (fight.some((f) => f.mine) ? units.length : 0);
    if (worth > most) [best, most] = [fight, worth];
  }
  return best;
}

/** The fight at `at`; where nobody shoots any more, the largest one. */
export function fightNear<T extends Fighter>(units: readonly T[], at: Point | null): T[] {
  const here = at ? fightAt(units, at) : [];
  return here.some((u) => u.firing) ? here : largestFight(units);
}

/** The fight at `at` when both sides are in the picture, else nothing. */
export function ownFight<T extends Fighter>(units: readonly T[], at: Point): T[] {
  const fight = fightAt(units, at);
  return fight.some((u) => u.mine) && fight.some((u) => !u.mine) ? fight : [];
}

/** Of a fight too large for the picture at least this share is shown, if it must be from beyond the usual limit: down to this zoom, where soldiers can still be told apart. */
const SHOWN = 0.7;
const FARTHEST = 0.58;
/** A fight that needs only a little more than the usual limit (share of it) is shown whole. */
const NEARLY = 0.85;

/** Where a window of this size (across and into the picture) has the most points in it, and of such places the one nearest to the middle of them all. */
function fullest(points: readonly (readonly [number, number])[], wide: number, deep: number): { a: number; b: number; held: number } {
  const mid = [0, 1].map((i) => points.reduce((n, p) => n + p[i], 0) / points.length);
  let best = { a: mid[0], b: mid[1], held: 0 };
  let away = Infinity;
  for (const [a0] of points)
    for (const [, b0] of points) {
      let [n, a1, b1] = [0, a0, b0];
      for (const [a, b] of points) {
        if (a < a0 || a > a0 + wide || b < b0 || b > b0 + deep) continue;
        n++;
        a1 = Math.max(a1, a);
        b1 = Math.max(b1, b);
      }
      const [a, b] = [(a0 + a1) / 2, (b0 + b1) / 2];
      const off = Math.hypot(a - mid[0], b - mid[1]);
      if (n < best.held || (n === best.held && off >= away)) continue;
      best = { a, b, held: n };
      away = off;
    }
  return best;
}

/** Where to look, and the zoom at which all of the points fit into the part of the view no panel covers; of a fight too large for that, its fullest part. */
export function frameOf(points: readonly Point[], cam: Camera, limits: { min: number; max: number }): { x: number; y: number; zoom: number } {
  // The view looks along the map's diagonal: across the picture is x - y, into it x + y.
  const turned = points.map((p) => [(p.x - p.y) * Math.SQRT1_2, (p.x + p.y) * Math.SQRT1_2] as const);
  const [as, bs] = [turned.map((p) => p[0]), turned.map((p) => p[1])];
  const [a0, a1, b0, b1] = [Math.min(...as), Math.max(...as), Math.min(...bs), Math.max(...bs)];
  const r = clearRect(cam);
  const [wide, deep] = [(r.x1 - r.x0) * FILL / PX_PER_TILE, (r.y1 - r.y0) * FILL / PX_PER_TILE];
  const least = Math.min(limits.min, FARTHEST);
  let zoom = limits.max;
  // The nearer, the flatter the view: the depth of the fight is measured at the zoom it asks for.
  for (let i = 0; i < 4; i++) zoom = Math.min(limits.max, Math.max(least, Math.min(wide / (a1 - a0 + 2 * MARGIN), deep / ((b1 - b0 + 2 * MARGIN) * Math.sin(commandPitch(zoom))))));
  let [a, b] = [(a0 + a1) / 2, (b0 + b1) / 2];
  if (zoom < limits.min * NEARLY) {
    // Nearer than all of it needs, as long as enough of it stays in the picture; no farther away when that shows no more.
    let shown = 0;
    for (let z = limits.min; ; z = Math.max(least, z * 0.94)) {
      const part = fullest(turned, wide / z - 2 * MARGIN, deep / (z * Math.sin(commandPitch(z))) - 2 * MARGIN);
      if (part.held > shown) [a, b, zoom, shown] = [part.a, part.b, z, part.held];
      if (shown >= SHOWN * points.length || z === least) break;
    }
  }
  return { x: (b + a) * Math.SQRT1_2, y: (b - a) * Math.SQRT1_2, zoom };
}
