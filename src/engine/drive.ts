/**
 * Direct control of one unit (DRIVE / FIRE_AT, SIM_VERSION 77): the integer maths of a driven unit's
 * movement and of its aim line. Pure functions, shared by the simulation and by the client, which
 * predicts its own unit between ticks with `predictDrive`.
 *
 * Headings are 0..255, clockwise from east (y grows south): 64 = south, 128 = west, 192 = north.
 */

import type { EntityId, PlayerId } from '@/shared/types';
import { ABILITIES, HULL_RADIUS, arcs, drivenWeapon, type AbilityDefinition } from '@/config/driving';
import { BIG_FIGHTS } from '@/config/bigFights';
import { FINAL_RULES } from '@/config/finalRules';
import type { WeaponDefinition } from '@/config/units';
import { DRIVE_BODY_RADIUS } from './constants';
import { clampInt, isqrt } from './math';
import { SUBTILES_PER_TILE, Terrain, isTerrainNavigable, isTerrainPassable, hostileNations, type Entity, type SimState } from './types';

const S = SUBTILES_PER_TILE;

/** Fixed-point one of headingCos / headingSin. */
export const TRIG_ONE = 16384;
const TRIG_SHIFT = 14;
/** round(TRIG_ONE * sin(i * 90deg / 64)). Literal, because Math.sin may differ between browsers. */
const QUARTER_SINE: readonly number[] = [
  0, 402, 804, 1205, 1606, 2006, 2404, 2801, 3196, 3590, 3981, 4370, 4756,
  5139, 5520, 5897, 6270, 6639, 7005, 7366, 7723, 8076, 8423, 8765, 9102, 9434,
  9760, 10080, 10394, 10702, 11003, 11297, 11585, 11866, 12140, 12406, 12665, 12916, 13160,
  13395, 13623, 13842, 14053, 14256, 14449, 14635, 14811, 14978, 15137, 15286, 15426, 15557,
  15679, 15791, 15893, 15986, 16069, 16143, 16207, 16261, 16305, 16340, 16364, 16379, 16384,
];

export function headingSin(heading: number): number {
  const i = heading & 63;
  switch ((heading >> 6) & 3) {
    case 0:
      return QUARTER_SINE[i];
    case 1:
      return QUARTER_SINE[64 - i];
    case 2:
      return 0 - QUARTER_SINE[i];
    default:
      return 0 - QUARTER_SINE[64 - i];
  }
}

export function headingCos(heading: number): number {
  return headingSin(heading + 64);
}

/** The heading nearest to an integer direction (not 0, 0). */
export function headingOf(dx: number, dy: number): number {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  // Angle within the quadrant (0..64): the largest a whose direction is not past (ax, ay) ...
  let lo = 0;
  let hi = 64;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ay * headingCos(mid) >= ax * headingSin(mid)) lo = mid;
    else hi = mid - 1;
  }
  // ... or the next one when it is nearer (compare the two perpendicular distances).
  if (lo < 64 && ax * headingSin(lo + 1) - ay * headingCos(lo + 1) < ay * headingCos(lo) - ax * headingSin(lo)) lo++;
  if (dx >= 0) return (dy >= 0 ? lo : 256 - lo) & 255;
  return dy >= 0 ? 128 - lo : 128 + lo;
}

/** `from` turned towards `to` the shorter way round, by at most `most` steps. */
export function turnHeading(from: number, to: number, most: number): number {
  const off = ((to - from + 384) & 255) - 128;
  return (from + clampInt(off, -most, most)) & 255;
}

/** Entity.facing (0..7) of a heading. */
export function facingOfHeading(heading: number): number {
  return ((heading + 16) >> 5) & 7;
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

/** Where a driven unit is: feed a result back in to predict several ticks. */
export interface DrivePose {
  /** Centre in subtiles. */
  x: number;
  y: number;
  heading: number;
  /** Fraction of a subtile not yet moved per axis, 0..TRIG_ONE - 1 (so slow units keep a true course). */
  fracX: number;
  fracY: number;
}

/** What limits a unit's movement: aircraft fly over everything, ships need water, the rest needs land. */
export type DriveDomain = Pick<Entity, 'layer' | 'naval'>;
type Grid = Pick<SimState, 'width' | 'height' | 'tiles' | 'structureGrid'>;

/** slideAxis results (module scratch: read right after the call). */
let slid = 0;
let corner = 0;

/**
 * Moves `a` by `da` along one axis, with `b` the coordinate on the other one, until the body would
 * enter a blocked tile. `slid` = the new coordinate; `corner` = when only a wall's corner is in the way,
 * the signed distance along b that clears it (else 0). Tiles the body already overlaps on its side (a
 * building placed right next to it) do not count, so it can always slide along or back away.
 */
function slideAxis(open: (a: number, b: number) => boolean, a: number, b: number, da: number): void {
  slid = a + da;
  corner = 0;
  if (da === 0) return;
  const R = DRIVE_BODY_RADIUS;
  const ta = Math.floor(a / S);
  const tb = Math.floor(b / S);
  const lead = Math.floor((a + da + (da > 0 ? R : -R)) / S);
  if (lead === ta) return;
  if (open(lead, tb)) {
    const lo = Math.floor((b - R) / S);
    const hi = Math.floor((b + R) / S);
    if (lo !== tb && open(ta, lo) && !open(lead, lo)) corner = (lo + 1) * S - (b - R);
    else if (hi !== tb && open(ta, hi) && !open(lead, hi)) corner = hi * S - 1 - (b + R);
    else return;
  }
  slid = da > 0 ? Math.max(a, lead * S - R - 1) : Math.min(a, (lead + 1) * S + R);
}

/** A driver pressed against rock or a house is taken round it when its end is at most this many tiles to a side. */
const ROUND_TILES = 3;

/**
 * The signed distance along b to the middle of the nearest tile from which the way on along a is open again,
 * past a wall met head-on at tile `lead` (0 = none within ROUND_TILES). `lean` settles a tie.
 */
function wayRound(open: (a: number, b: number) => boolean, ta: number, lead: number, b: number, lean: number): number {
  const tb = Math.floor(b / S);
  let best = 0;
  for (const side of lean < 0 ? [-1, 1] : [1, -1]) {
    for (let k = 1; k <= ROUND_TILES && open(ta, tb + side * k); k++) {
      if (!open(lead, tb + side * k)) continue;
      const off = (tb + side * k) * S + (S >> 1) - b;
      if (best === 0 || Math.abs(off) < Math.abs(best)) best = off;
      break;
    }
  }
  return best;
}

/** One tick of a driven unit at `speed` subtiles per tick (reverse: half of it). Heading null keeps the pose's. */
export function stepDrive(grid: Grid, domain: DriveDomain, from: DrivePose, speed: number, heading: number | null, throttle: number): DrivePose {
  const h = heading ?? from.heading;
  if (throttle === 0) return { x: from.x, y: from.y, heading: h, fracX: 0, fracY: 0 };
  const v = throttle > 0 ? speed : -Math.max(1, speed >> 1);
  const mx = headingCos(h) * v + from.fracX;
  const my = headingSin(h) * v + from.fracY;
  // Never more than one tile boundary per tick, whatever the unit's speed.
  const most = S - DRIVE_BODY_RADIUS;
  const dx = clampInt(mx >> TRIG_SHIFT, -most, most);
  let dy = clampInt(my >> TRIG_SHIFT, -most, most);
  const pose: DrivePose = { x: from.x + dx, y: from.y + dy, heading: h, fracX: mx & (TRIG_ONE - 1), fracY: my & (TRIG_ONE - 1) };
  const { width: W, height: H } = grid;
  if (domain.layer === 'air') {
    pose.x = clampInt(pose.x, DRIVE_BODY_RADIUS, W * S - 1 - DRIVE_BODY_RADIUS);
    pose.y = clampInt(pose.y, DRIVE_BODY_RADIUS, H * S - 1 - DRIVE_BODY_RADIUS);
    return pose;
  }
  const terrainOk = domain.naval ? isTerrainNavigable : isTerrainPassable;
  const open = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && terrainOk(grid.tiles[y * W + x]) && grid.structureGrid[y * W + x] === 0;
  const openYX = (y: number, x: number) => open(x, y);
  // Heading almost straight past a wall and catching only its corner: ease round it.
  const ease = (need: number, main: number) => clampInt(need, -Math.max(1, Math.abs(main) >> 1), Math.max(1, Math.abs(main) >> 1));
  slideAxis(open, from.x, from.y, dx);
  pose.x = slid;
  if (corner !== 0 && 2 * Math.abs(dy) <= Math.abs(dx)) dy = ease(corner, dx);
  slideAxis(openYX, from.y, pose.x, dy);
  pose.y = slid;
  if (corner !== 0 && 2 * Math.abs(dx) <= Math.abs(dy)) {
    slideAxis(open, from.x, pose.y, ease(corner, dy));
    pose.x = slid;
  }
  // Head-on against rock or a house (SIM_VERSION 82): along it towards the nearer end.
  if (pose.x === from.x && pose.y === from.y) {
    const alongX = Math.abs(dx) >= Math.abs(dy);
    const main = alongX ? dx : dy;
    const [a, b] = alongX ? [from.x, from.y] : [from.y, from.x];
    const ta = Math.floor(a / S);
    const tb = Math.floor(b / S);
    const lead = ta + (main > 0 ? 1 : -1);
    const way = alongX ? open : openYX;
    if (main !== 0 && 2 * Math.abs(alongX ? dy : dx) <= Math.abs(main) && !way(lead, tb) && grid.structureGrid[alongX ? tb * W + lead : lead * W + tb] === 0) {
      const off = ease(wayRound(way, ta, lead, b, alongX ? dy : dx), main);
      if (alongX) {
        slideAxis(openYX, from.y, from.x, off);
        pose.y = slid;
      } else {
        slideAxis(open, from.x, from.y, off);
        pose.x = slid;
      }
    }
  }
  if (pose.x !== from.x + dx) pose.fracX = 0;
  if (pose.y !== from.y + dy) pose.fracY = 0;
  return pose;
}

// ---------------------------------------------------------------------------
// Other hulls
// ---------------------------------------------------------------------------

/** The middle of a hull in the way, and how near to it a centre may come. */
export interface Hull {
  x: number;
  y: number;
  gap: number;
}

/**
 * The hostile vehicles and ships `unit` cannot drive through, near enough to matter this tick. `midTick`:
 * asked during the unit's own turn; they count where they stood when the tick began, which is what a client
 * predicting that tick knew.
 */
export function hullsInWay(state: SimState, unit: Readonly<Entity>, from: Pick<DrivePose, 'x' | 'y'>, hostile: (owner: PlayerId) => boolean, midTick: boolean): Hull[] {
  const out: Hull[] = [];
  if (unit.layer === 'air' || !unit.category) return out;
  const own = Math.max(HULL_RADIUS[unit.category], DRIVE_BODY_RADIUS);
  for (const o of state.entities) {
    if (o === unit || o.kind !== 'unit' || o.hp <= 0 || o.transportId !== null || !o.category) continue;
    const r = HULL_RADIUS[o.category];
    if (r === 0) continue;
    // Units move in id order: those before this one have had their turn.
    const moved = midTick && o.id < unit.id;
    const x = moved ? o.prevX : o.x;
    const y = moved ? o.prevY : o.y;
    const gap = own + r;
    if (Math.abs(x - from.x) >= gap + S || Math.abs(y - from.y) >= gap + S || !hostile(o.ownerId)) continue;
    out.push({ x, y, gap });
  }
  return out;
}

const near = (h: Hull, p: Pick<DrivePose, 'x' | 'y'>) => (p.x - h.x) * (p.x - h.x) + (p.y - h.y) * (p.y - h.y);

/**
 * stepDrive's result kept out of these hulls: it slides round them. Where they already overlap (one drove
 * into the other on its own orders) it may only move apart.
 */
export function keepOff(grid: Grid, domain: DriveDomain, from: DrivePose, to: DrivePose, hulls: readonly Hull[]): DrivePose {
  let hit = false;
  let { x, y } = to;
  for (const h of hulls) {
    const least = Math.min(h.gap * h.gap, near(h, from));
    const d2 = near(h, { x, y });
    if (d2 >= least) continue;
    hit = true;
    const d = isqrt(d2);
    // Two subtiles more than needed, for what the divisions drop.
    const r = isqrt(least) + 2;
    if (d === 0) [x, y] = [from.x, from.y];
    else [x, y] = [h.x + Math.trunc(((x - h.x) * r) / d), h.y + Math.trunc(((y - h.y) * r) / d)];
  }
  if (!hit) return to;
  const { width: W, height: H } = grid;
  const terrainOk = domain.naval ? isTerrainNavigable : isTerrainPassable;
  const R = DRIVE_BODY_RADIUS;
  let fits = hulls.every((h) => near(h, { x, y }) >= Math.min(h.gap * h.gap, near(h, from)));
  for (const cx of [x - R, x + R]) {
    for (const cy of [y - R, y + R]) {
      const tx = Math.floor(cx / S);
      const ty = Math.floor(cy / S);
      fits &&= tx >= 0 && ty >= 0 && tx < W && ty < H && terrainOk(grid.tiles[ty * W + tx]) && grid.structureGrid[ty * W + tx] === 0;
    }
  }
  return fits ? { x, y, heading: to.heading, fracX: 0, fracY: 0 } : { x: from.x, y: from.y, heading: to.heading, fracX: 0, fracY: 0 };
}

// ---------------------------------------------------------------------------
// Line of fire
// ---------------------------------------------------------------------------

/** Where a straight shot ends early: just short of rock or of this structure. */
export interface Cover {
  x: number;
  y: number;
  /** The structure in the way, or 0 for rock. */
  structureId: EntityId;
}

/** How far (subtiles) before the wall a stopped shot is put, so that it bursts in front of it. */
const COVER_BACK = 6;

/**
 * The first rock or structure on the straight line from a to b (subtiles), or null. The tiles both ends lie on
 * do not count, nor does the structure `ignore` (the target, or the gun's own). A line through the exact corner
 * between tiles touches neither; so the answer is the same from both ends.
 */
export function coverBetween(grid: Grid, ax: number, ay: number, bx: number, by: number, ignore: EntityId = 0): Cover | null {
  const dx = bx - ax;
  const dy = by - ay;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  let tx = Math.floor(ax / S);
  let ty = Math.floor(ay / S);
  // Distance to the next tile edge on each axis; the edge is met at nx / adx (ny / ady) of the way.
  let nx = dx > 0 ? (tx + 1) * S - ax : ax - tx * S;
  let ny = dy > 0 ? (ty + 1) * S - ay : ay - ty * S;
  const endX = Math.floor(bx / S);
  const endY = Math.floor(by / S);
  for (;;) {
    const a = nx * ady;
    const b = ny * adx;
    const alongX = ady === 0 || (adx !== 0 && a <= b);
    const alongY = adx === 0 || (ady !== 0 && b <= a);
    const num = alongX ? nx : ny;
    const den = alongX ? adx : ady;
    if (num >= den) return null;
    if (alongX) {
      tx += dx > 0 ? 1 : -1;
      nx += S;
    }
    if (alongY) {
      ty += dy > 0 ? 1 : -1;
      ny += S;
    }
    if (tx < 0 || ty < 0 || tx >= grid.width || ty >= grid.height) return null;
    if (tx === endX && ty === endY) return null;
    const i = ty * grid.width + tx;
    const id = grid.structureGrid[i];
    if (id === 0 ? grid.tiles[i] !== Terrain.Rock : id === ignore) continue;
    const back = Math.max(adx, ady);
    const at = (from: number, d: number) => from + Math.trunc((d * num) / den) - Math.trunc((d * COVER_BACK) / back);
    return { x: at(ax, dx), y: at(ay, dy), structureId: id };
  }
}

/** Shots of this weapon between these two fly over whatever stands on the ground. */
export function fliesOver(w: Pick<WeaponDefinition, 'warhead'>, from: Pick<Entity, 'layer'>, to?: Pick<Entity, 'layer'>): boolean {
  return arcs(w) || from.layer === 'air' || to?.layer === 'air';
}

/** What stands between a driven unit and the point or hostile it aims at, or null when its shot gets there. */
export function coverOf(state: SimState, unit: Readonly<Entity>, w: Pick<WeaponDefinition, 'warhead'>, aim: { readonly x: number; readonly y: number } | Readonly<Entity>): Cover | null {
  const t = 'kind' in aim ? aim : undefined;
  if (fliesOver(w, unit, t)) return null;
  if (t?.kind !== 'structure') return coverBetween(state, unit.x, unit.y, aim.x, aim.y);
  return coverBetween(state, unit.x, unit.y, clampInt(unit.x, t.x, t.x + t.tileW * S - 1), clampInt(unit.y, t.y, t.y + t.tileH * S - 1), t.id);
}

// ---------------------------------------------------------------------------
// Abilities
// ---------------------------------------------------------------------------

/** The ability working on this unit at `tick`, or null. Only a driven unit has one. */
export function activeAbility(unit: Pick<Entity, 'drive' | 'ability'>, tick: number): AbilityDefinition | null {
  return unit.drive && unit.ability && tick < unit.ability.untilTick ? ABILITIES[unit.ability.id] : null;
}

/** A driven unit's speed at `tick`, from its type's speed. */
export function driveSpeed(unit: Pick<Entity, 'drive' | 'ability'>, speed: number, tick: number): number {
  const pct = activeAbility(unit, tick)?.speedPct ?? 100;
  const road = unit.drive?.road && pct > 0 ? FINAL_RULES.road.speedPct : 0;
  return Math.floor((speed * Math.max(pct, road)) / 100);
}

/** How much of its damage a gunner on his own orders does to this driven unit, percent (MatchConfig.finalRules): less until he has its range. */
export function rangedPct({ ranged }: { readonly ranged?: number }): number {
  const { startPct, fullTicks } = FINAL_RULES.ranging;
  return ranged === undefined ? 100 : startPct + Math.floor(((100 - startPct) * ranged) / fullTicks);
}

type Mending = Pick<Entity, 'drive' | 'hp' | 'maxHp' | 'lastHitTick' | 'lastFireTick'>;

/** Ticks until the driven unit mends by itself (MatchConfig.bigFights): not hit, not firing and with the same driver for a while. 0 = it does; null = whole, or nobody drives it. */
export function mendsIn(unit: Mending, tick: number): number | null {
  if (!unit.drive || unit.hp >= unit.maxHp) return null;
  return Math.max(0, Math.max(unit.lastHitTick, unit.lastFireTick, unit.drive.sinceTick ?? -1) + BIG_FIGHTS.repair.quietTicks - tick);
}

export function mendsAlone(unit: Mending, tick: number): boolean {
  return mendsIn(unit, tick) === 0;
}

/** The side of a vehicle that a shot over (dx, dy) subtiles meets: with its heading = into the rear, across it = the flank. */
export function sideHit(heading: number, dx: number, dy: number): 'front' | 'flank' | 'rear' {
  const along = dx * headingCos(heading) + dy * headingSin(heading);
  const quarter = Math.floor((isqrt(dx * dx + dy * dy) * TRIG_ONE * 7) / 10);
  return along > quarter ? 'rear' : along >= -quarter ? 'flank' : 'front';
}

/**
 * The hostile units and defences that aim at `unit` and can reach it now, nearest first; `seen` leaves out those its nation
 * does not see. A defence reaches from the nearest point of its footprint, as in the simulation. For the player at its controls (render only).
 */
export function aimedBy(state: SimState, unit: Readonly<Entity>, reachTiles: (e: Entity) => number, seen: (e: Entity) => boolean): Entity[] {
  const near = (from: number, size: number, to: number) => clampInt(to, from, from + Math.max(0, size * S - 1));
  const far = (e: Entity) => (e.kind === 'structure' ? (near(e.x, e.tileW, unit.x) - unit.x) ** 2 + (near(e.y, e.tileH, unit.y) - unit.y) ** 2 : (e.x - unit.x) ** 2 + (e.y - unit.y) ** 2);
  return state.entities
    .filter((e) => (e.drive ? e.drive.aim : e.kind === 'structure' || e.order === 'attack' ? e.targetId : null) === unit.id && e.hp > 0 && e.ownerId !== unit.ownerId && far(e) <= ((reachTiles(e) + 1) * S) ** 2 && seen(e))
    .sort((a, b) => far(a) - far(b) || a.id - b.id);
}

const hastened = new WeakMap<object, Map<number, unknown>>();

/** The weapon as it fires in a driver's hands at `tick` (reused objects). */
export function handWeapon<W extends Pick<WeaponDefinition, 'damage' | 'rangeTiles' | 'cooldownTicks' | 'aimedRangeTiles'>>(unit: Pick<Entity, 'drive' | 'ability'>, weapon: W, tick: number): ReturnType<typeof drivenWeapon<W>> {
  const w = drivenWeapon(weapon);
  const pct = activeAbility(unit, tick)?.reloadPct ?? 100;
  if (pct === 100) return w;
  let byPct = hastened.get(w);
  if (!byPct) hastened.set(w, (byPct = new Map()));
  let fast = byPct.get(pct) as typeof w | undefined;
  if (!fast) byPct.set(pct, (fast = { ...w, cooldownTicks: Math.max(1, Math.floor((w.cooldownTicks * pct) / 100)) }));
  return fast;
}

/** The pose a unit has right now. */
export function drivePose(unit: Readonly<Entity>): DrivePose {
  return { x: unit.x, y: unit.y, heading: unit.heading, fracX: unit.drive?.fracX ?? 0, fracY: unit.drive?.fracY ?? 0 };
}

/**
 * Where `unit` is one tick later when driven with this input: exactly what the simulation computes, as
 * long as no building appears or falls in between. Hostile hulls are taken to stay where they are now, which
 * is exact for the coming tick. Heading null keeps the current one. Pass the last
 * result as `from`, and the tick it is about, to look further ahead. Never changes `state` or `unit`.
 */
export function predictDrive(
  state: SimState,
  unit: Readonly<Entity>,
  heading: number | null,
  throttle: -1 | 0 | 1,
  from: DrivePose = drivePose(unit),
  tick: number = state.tick + 1,
): DrivePose {
  const player = (id: PlayerId) => state.players.find((p) => p.id === id);
  const own = player(unit.ownerId);
  const units = own?.techTree.units;
  const speed = units && Object.prototype.hasOwnProperty.call(units, unit.typeId) ? driveSpeed(unit, units[unit.typeId].speed, tick) : 0;
  const to = stepDrive(state, unit, from, speed, heading, speed > 0 ? throttle : 0);
  if (to.x === from.x && to.y === from.y) return to;
  return keepOff(state, unit, from, to, hullsInWay(state, unit, from, (o) => o !== unit.ownerId && hostileNations(own, player(o)), false));
}

// ---------------------------------------------------------------------------
// Aim
// ---------------------------------------------------------------------------

/** What a held trigger points at: a ground point (subtiles) or an entity. */
export type DriveAim = { readonly x: number; readonly y: number } | EntityId;

/** Fixed-point length of an aim direction. */
export const AIM_ONE = 1024;

/**
 * How far (subtiles) the ray from the origin along (ux, uy), of length AIM_ONE, passes from the rectangle
 * x0..x1, y0..y1 given relative to the ray's start: 0 = through it, -1 = it lies behind.
 */
export function aimMiss(ux: number, uy: number, x0: number, y0: number, x1: number, y1: number): number {
  const xs = [x0, x1, x1, x0];
  const ys = [y0, y0, y1, y1];
  let best = -1;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) & 3;
    const c = ux * ys[i] - uy * xs[i];
    const d = ux * xs[i] + uy * ys[i];
    const c2 = ux * ys[j] - uy * xs[j];
    const d2 = ux * xs[j] + uy * ys[j];
    // This edge crosses the line: in front of the start when the crossing point's distance is positive.
    if ((c <= 0) !== (c2 <= 0) && d * Math.abs(c2) + d2 * Math.abs(c) > 0) return 0;
    if (d <= 0) continue;
    const miss = Math.floor(Math.abs(c) / AIM_ONE);
    if (best < 0 || miss < best) best = miss;
  }
  return best;
}
