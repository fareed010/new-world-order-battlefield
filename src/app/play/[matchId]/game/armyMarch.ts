/**
 * Pure helpers of Field Orders' one-tap ATTACK (assault.ts): the 'following army' camera watches the front, not the empty
 * middle between the lead tanks and the trailing infantry (playtest 7), and the last stretch goes in speed bands.
 */

export interface MarchPoint {
  x: number;
  y: number;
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
