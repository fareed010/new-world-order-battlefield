/**
 * Direct control of one unit (DRIVE / FIRE_AT, SIM_VERSION 77): the integer maths of a driven unit's
 * movement and of its aim line. Pure functions, shared by the simulation and by the client, which
 * predicts its own unit between ticks with `predictDrive`.
 *
 * Headings are 0..255, clockwise from east (y grows south): 64 = south, 128 = west, 192 = north.
 */

import type { EntityId } from '@/shared/types';
import { ABILITIES, drivenWeapon, type AbilityDefinition } from '@/config/driving';
import type { WeaponDefinition } from '@/config/units';
import { DRIVE_BODY_RADIUS } from './constants';
import { clampInt } from './math';
import { SUBTILES_PER_TILE, isTerrainNavigable, isTerrainPassable, type Entity, type SimState } from './types';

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
  if (pose.x !== from.x + dx) pose.fracX = 0;
  if (pose.y !== from.y + dy) pose.fracY = 0;
  return pose;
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
  const a = activeAbility(unit, tick);
  return a ? Math.floor((speed * a.speedPct) / 100) : speed;
}

const hastened = new WeakMap<object, Map<number, unknown>>();

/** The weapon as it fires in a driver's hands at `tick` (reused objects). */
export function handWeapon<W extends Pick<WeaponDefinition, 'damage' | 'rangeTiles' | 'cooldownTicks'>>(unit: Pick<Entity, 'drive' | 'ability'>, weapon: W, tick: number): W {
  const w = drivenWeapon(weapon);
  const pct = activeAbility(unit, tick)?.reloadPct ?? 100;
  if (pct === 100) return w;
  let byPct = hastened.get(w);
  if (!byPct) hastened.set(w, (byPct = new Map()));
  let fast = byPct.get(pct) as W | undefined;
  if (!fast) byPct.set(pct, (fast = { ...w, cooldownTicks: Math.max(1, Math.floor((w.cooldownTicks * pct) / 100)) }));
  return fast;
}

/** The pose a unit has right now. */
export function drivePose(unit: Readonly<Entity>): DrivePose {
  return { x: unit.x, y: unit.y, heading: unit.heading, fracX: unit.drive?.fracX ?? 0, fracY: unit.drive?.fracY ?? 0 };
}

/**
 * Where `unit` is one tick later when driven with this input: exactly what the simulation computes, as
 * long as no building appears or falls in between. Heading null keeps the current one. Pass the last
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
  const units = state.players.find((p) => p.id === unit.ownerId)?.techTree.units;
  const speed = units && Object.prototype.hasOwnProperty.call(units, unit.typeId) ? driveSpeed(unit, units[unit.typeId].speed, tick) : 0;
  return stepDrive(state, unit, from, speed, heading, speed > 0 ? throttle : 0);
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
