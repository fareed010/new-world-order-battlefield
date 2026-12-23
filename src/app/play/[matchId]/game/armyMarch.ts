/**
 * Field Orders' one-tap ATTACK as a march (playtest 7): the army first gathers at a point short of
 * the enemy, then goes in together; the 'following army' camera watches the front, not the empty
 * middle between the lead tanks and the trailing infantry. Pure helpers (display and client-side
 * order timing only: the orders themselves are ordinary lockstep MOVE commands).
 */

export interface MarchPoint {
  x: number;
  y: number;
}

/** The army gathers this many tiles short of the enemy (beyond turret and artillery range). */
export const GATHER_STANDOFF_TILES = 16;
/** A unit this close (tiles) to the gather point has arrived. */
export const GATHER_RADIUS_TILES = 6;
/** Share of the army that must have arrived before it goes in. */
export const GATHER_SHARE = 0.75;
/** Seconds after the first arrival that the army goes in anyway (stragglers catch up). */
export const GATHER_WAIT_S = 25;
/**
 * An all-idle army only counts as "cannot get closer" this many seconds after the march order
 * (playtest 7 re-run: on the frame of the order the units had not received their lockstep MOVE yet,
 * so they were all still idle and the gather step was skipped at once).
 */
export const GATHER_IDLE_GRACE_S = 2;

/**
 * Where the army gathers on its way from `from` to `target` (tiles): GATHER_STANDOFF_TILES short of
 * the target along the straight line, or null when the army is already about that close.
 */
export function gatherPoint(from: MarchPoint, target: MarchPoint, standOff = GATHER_STANDOFF_TILES): MarchPoint | null {
  const dx = target.x - from.x;
  const dy = target.y - from.y;
  const d = Math.hypot(dx, dy);
  if (d <= standOff + GATHER_RADIUS_TILES) return null;
  const k = (d - standOff) / d;
  return { x: Math.round(from.x + dx * k), y: Math.round(from.y + dy * k) };
}

/**
 * Whether a gathering army goes in now: enough of it has arrived, every unit has stopped (some
 * cannot get closer), or GATHER_WAIT_S have passed since the first arrival. `units` in tiles.
 */
export function gatherReady(
  units: ReadonlyArray<MarchPoint & { idle: boolean }>,
  gather: MarchPoint,
  firstArrivalS: number | null,
  nowS: number,
  startS = Number.NEGATIVE_INFINITY,
): boolean {
  if (!units.length) return false;
  const r2 = GATHER_RADIUS_TILES * GATHER_RADIUS_TILES;
  let arrived = 0;
  for (const u of units) if ((u.x - gather.x) ** 2 + (u.y - gather.y) ** 2 <= r2) arrived++;
  if (arrived >= Math.ceil(units.length * GATHER_SHARE)) return true;
  if (nowS - startS >= GATHER_IDLE_GRACE_S && units.every((u) => u.idle)) return true;
  return firstArrivalS !== null && nowS - firstArrivalS >= GATHER_WAIT_S;
}

/** Whether any unit has reached the gather point. */
export function anyArrived(units: readonly MarchPoint[], gather: MarchPoint): boolean {
  const r2 = GATHER_RADIUS_TILES * GATHER_RADIUS_TILES;
  return units.some((u) => (u.x - gather.x) ** 2 + (u.y - gather.y) ** 2 <= r2);
}

/**
 * The point the 'following army' camera centres on: the fighting units if any fired lately, else the
 * front of the main body (the unit nearest the march's target among those with at least half as many
 * others around them as the thickest group has), widened to the centre of every unit within `radius`
 * of that anchor. Two riflemen who walk ahead of the tanks are not the army. Playtest 7: the centre of the whole army was empty ground between the lead tanks
 * and the trailing infantry.
 */
export function followFocus(units: ReadonlyArray<MarchPoint & { firing: boolean }>, target: MarchPoint | null, radius: number): MarchPoint | null {
  if (!units.length) return null;
  const firing = units.filter((u) => u.firing);
  let anchor: MarchPoint;
  if (firing.length) anchor = centre(firing);
  else if (target) {
    const around = units.map((u) => units.reduce((n, o) => ((o.x - u.x) ** 2 + (o.y - u.y) ** 2 <= radius * radius ? n + 1 : n), 0));
    const most = Math.max(...around);
    let best = units[0];
    let bd = Infinity;
    for (const [i, u] of units.entries()) {
      if (around[i] * 2 < most) continue;
      const d = (u.x - target.x) ** 2 + (u.y - target.y) ** 2;
      if (d < bd) {
        bd = d;
        best = u;
      }
    }
    anchor = best;
  } else anchor = centre(units);
  const near = units.filter((u) => (u.x - anchor.x) ** 2 + (u.y - anchor.y) ** 2 <= radius * radius);
  return near.length ? centre(near) : anchor;
}

function centre(ps: readonly MarchPoint[]): MarchPoint {
  let x = 0;
  let y = 0;
  for (const p of ps) {
    x += p.x;
    y += p.y;
  }
  return { x: x / ps.length, y: y / ps.length };
}

/** The go-in leg never holds a band back longer than this (seconds of match time). */
export const GO_IN_MAX_DELAY_S = 10;
/** Speed bands closer than this (ticks) go in together. */
export const GO_IN_BAND_MERGE_TICKS = 10;

/**
 * The go-in leg in speed bands (polish loop 41: one MOVE from the gather point let a Recon Buggy reach
 * the turret line ~10 s before the riflemen). Each unit waits distance / slowest speed - distance /
 * its own speed, so the whole army arrives about together; bands closer than GO_IN_BAND_MERGE_TICKS
 * merge. `speed` in subtiles per tick, `distSub` the distance to the target in subtiles. The slowest
 * band (delay 0) comes first; returns [] for no units.
 */
export function goInBands(units: ReadonlyArray<{ id: number; speed: number }>, distSub: number): { ids: number[]; delayTicks: number }[] {
  const moving = units.filter((u) => u.speed > 0);
  if (!moving.length) return units.length ? [{ ids: units.map((u) => u.id), delayTicks: 0 }] : [];
  const slow = Math.min(...moving.map((u) => u.speed));
  const delays = units
    .map((u) => ({ id: u.id, delay: u.speed > 0 ? Math.max(0, Math.round(distSub / slow - distSub / u.speed)) : 0 }))
    .sort((a, b) => a.delay - b.delay || a.id - b.id);
  const bands: { ids: number[]; delayTicks: number }[] = [];
  for (const d of delays) {
    const last = bands.at(-1);
    if (last && d.delay - last.delayTicks < GO_IN_BAND_MERGE_TICKS) last.ids.push(d.id);
    else bands.push({ ids: [d.id], delayTicks: d.delay });
  }
  return bands;
}

/**
 * The notice when the march goes in. Playtest 13 (phone): hit by a probe at its own base, the army
 * regrouped on its own centre and a few seconds later read 'Army gathered', as if it had reached the
 * standoff point short of the enemy. After a regroup it says that instead.
 * `together`: how many of the `n` really stand side by side. Only they attack together; it used to name the
 * whole army while one tank stood at the front alone.
 */
export function marchGoInText(n: number, underFire: boolean, regrouped: boolean, together = n): string {
  const count = `${n} unit${n === 1 ? '' : 's'}`;
  if (underFire) return n === 1 ? 'Under fire: your 1 unit attacking now' : `Under fire: all ${count} attacking now`;
  const how = n === 1 ? '1 unit attacking' : together >= n ? `${count} attacking together` : `${together} of ${count} attacking, the rest still on the way`;
  return `${regrouped ? 'Regrouped after contact' : 'Army gathered short of the enemy'}: ${how}`;
}

/** The unit with the most others within GATHER_RADIUS_TILES: the middle of the main body, not of the gaps in a column. */
export function centreOfMost(units: readonly MarchPoint[]): MarchPoint | null {
  let best: MarchPoint | null = null;
  let most = 0;
  for (const u of units) {
    const n = countNear(units, u);
    if (n > most) [best, most] = [u, n];
  }
  return best;
}

/** How many units are within GATHER_RADIUS_TILES of a point. */
export function countNear(units: readonly MarchPoint[], at: MarchPoint | null): number {
  if (!at) return 0;
  return units.filter((u) => (u.x - at.x) ** 2 + (u.y - at.y) ** 2 <= GATHER_RADIUS_TILES * GATHER_RADIUS_TILES).length;
}
