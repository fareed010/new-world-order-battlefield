/**
 * An own strike as the camera shows it: from behind and wide while the weapon comes in, nearer as it falls, and a while on what it hit.
 * Then the view is the player's again, over that place. Any input of his ends it at once. Whoever rides along is behind the weapon all
 * the way, from wherever it is now.
 */

import { flightAt, newPoint } from '../game3d/flightPath';
import type { CrisisFlight } from '../game3d/crisis';
import type { ViewState } from '../game3d/contract';

/** Tiles from the target to the camera: at most, while it looks at the blow, and after it has drawn back; and how far behind the weapon it keeps. */
const REACH = { most: 21, hold: 8, end: 10.5, behind: 3.5 } as const;
/** Riding along: how far behind the weapon and over it, and the tiles from the target between which the look goes over from the weapon to the target. */
const ALONG = { reach: 5, rise: 1.7, from: 26, to: 9 } as const;
/** Height for every tile of distance: as steep as the weapon comes in, within these. */
const SLOPE = { least: 0.5, most: 0.85, over: 0.1 } as const;
/** How long it stays on the blow, and on the target of a strike that was shot down. */
const HOLD_MS = 4800;
const LOST_MS = 2500;
/** Ticks within which the rest of a salvo still counts as the same blow. */
const SALVO_TICKS = 60;
/** The night is lifted by this share while it lasts. */
const NIGHT_LIFT = 1;
const EASE = 3.2;

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

export class StrikeView {
  private readonly orbit: NonNullable<ViewState['orbit']>;
  private readonly point = newPoint();
  private readonly ids: ReadonlySet<number>;
  private readonly lead: number;
  private lastMs: number | null = null;
  private sinceMs: number | null = null;
  private hit = false;

  constructor(
    /** Middle of the target, in tiles. */
    readonly spot: { readonly x: number; readonly y: number },
    salvo: readonly CrisisFlight[],
    tick: number,
    /** The camera goes along with the weapon. */
    readonly rides = false,
  ) {
    const first = salvo.reduce((a, b) => (b.legEnd < a.legEnd ? b : a));
    this.lead = first.id;
    this.ids = new Set(salvo.filter((f) => f.legEnd - first.legEnd < SALVO_TICKS).map((f) => f.id));
    const p = flightAt(first, tick, Infinity, this.point);
    this.orbit = { x: spot.x, z: spot.y, yaw: Math.atan2(p.z - spot.y, p.x - spot.x), reach: REACH.most, rise: REACH.most * SLOPE.least, light: NIGHT_LIFT };
    if (rides) Object.assign(this.orbit, { up: 0, reach: ALONG.reach, rise: ALONG.rise + p.high });
  }

  /** Before each picture: false once it is over. */
  step(now: number, tick: number, flights: readonly CrisisFlight[], still: boolean, view: ViewState): boolean {
    const dt = this.lastMs === null ? null : Math.min(0.1, (now - this.lastMs) / 1000);
    this.lastMs = now;
    const under = flights.filter((f) => this.ids.has(f.id) && (f.phase === 'out' || (this.rides && f.phase === 'ready')));
    const lead = under.find((f) => f.id === this.lead) ?? under[0];
    let reach: number = REACH.hold;
    let slope: number = SLOPE.least;
    /** 1 = the camera is with the weapon, 0 = with the target. */
    let along = 0;
    if (lead) {
      const p = flightAt(lead, tick, Infinity, this.point);
      const off = Math.hypot(p.x - this.spot.x, p.z - this.spot.y);
      this.hit = lead.phase === 'out' && lead.legEnd - tick < 4;
      reach = Math.min(REACH.most, Math.max(REACH.hold, off + REACH.behind));
      slope = Math.min(SLOPE.most, Math.max(SLOPE.least, p.high / Math.max(1, off) + SLOPE.over));
      if (this.rides && !still) along = smooth((off - ALONG.to) / (ALONG.from - ALONG.to));
    } else {
      this.sinceMs ??= now;
      const t = (now - this.sinceMs) / (this.hit ? HOLD_MS : LOST_MS);
      if (t >= 1) return false;
      reach = REACH.hold + (REACH.end - REACH.hold) * t;
    }
    const { orbit, point: p } = this;
    if (this.rides) {
      orbit.x = this.spot.x + (p.x - this.spot.x) * along;
      orbit.z = this.spot.y + (p.z - this.spot.y) * along;
      orbit.up = p.high * along;
      if (lead) orbit.yaw = Math.atan2(p.z - this.spot.y, p.x - this.spot.x);
    }
    const rise = reach * slope * (1 - along) + (ALONG.rise + p.high) * along;
    reach += (ALONG.reach - reach) * along;
    const k = dt === null ? 1 : 1 - Math.exp(-EASE * dt);
    if (still) {
      orbit.reach = REACH.end;
      orbit.rise = REACH.end * SLOPE.least;
    } else {
      orbit.reach += (reach - orbit.reach) * k;
      orbit.rise += (rise - orbit.rise) * k;
    }
    view.orbit = orbit;
    return true;
  }
}
