/**
 * Orthographic ring clipping for the homepage globe (playtest 7: a land polygon partly behind the
 * horizon filled an olive wedge over the Indian Ocean).
 *
 * The old projection pushed every back-side point radially onto the limb and joined the points with
 * straight lines. A visible point next to a back-side point far behind the globe then drew a chord
 * straight across the visible sea. Here each edge that crosses the horizon gets its exact crossing
 * point, and the back-side run between two crossings follows the limb as arcs (the back points,
 * pushed radially onto the limb, only give the direction and the sweep of that arc).
 *
 * Pure module: no DOM, so `npm run test:relay` checks it (src/app/home/__checks__/homeGlobe.ts).
 */

/** One clipped ring point on the unit disc: x right, y up; `limb` points lie on the horizon. */
export interface ClipPoint {
  x: number;
  y: number;
  limb: boolean;
}

/** A clipped ring: its outline, and whether that outline bounds the visible sea instead of the land. */
export interface ClippedRing {
  points: ClipPoint[];
  /**
   * The ring encloses the point straight behind the globe (e.g. the Americas seen from over China):
   * its clipped outline then bounds the rest of the disc, so fill it with the whole disc added as a
   * second subpath and the even-odd rule.
   */
  invert: boolean;
}

const EMPTY: ClippedRing = { points: [], invert: false };

/** Even-odd point-in-polygon on the plain lon/lat ring (degrees): the data's own sense of inside. */
function insideLonLat(pts: ReadonlyArray<readonly [number, number]>, lon: number, lat: number): boolean {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/**
 * Clips one closed lon/lat ring (degrees) to the visible hemisphere of an orthographic view centred
 * on (lon0, lat0) radians. Returns no points when no point faces the viewer. Consecutive `limb`
 * points are meant to be joined along the limb (see limbSweep), every other pair by a straight line.
 */
export function clipRing(pts: ReadonlyArray<readonly [number, number]>, lon0: number, lat0: number): ClippedRing {
  const n = pts.length;
  if (n === 0) return EMPTY;
  const D = Math.PI / 180;
  const sp0 = Math.sin(lat0);
  const cp0 = Math.cos(lat0);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const zs = new Float64Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    const l = pts[i][0] * D - lon0;
    const p = pts[i][1] * D;
    xs[i] = Math.cos(p) * Math.sin(l);
    ys[i] = cp0 * Math.sin(p) - sp0 * Math.cos(p) * Math.cos(l);
    zs[i] = sp0 * Math.sin(p) + cp0 * Math.cos(p) * Math.cos(l);
    if (zs[i] > 0) any = true;
  }
  if (!any) return EMPTY;
  const out: ClipPoint[] = [];
  const onLimb = (x: number, y: number) => {
    const m = Math.hypot(x, y) || 1;
    out.push({ x: x / m, y: y / m, limb: true });
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (zs[i] > 0) out.push({ x: xs[i], y: ys[i], limb: false });
    else onLimb(xs[i], ys[i]);
    // The edge crosses the horizon: its exact crossing point (on the chord, pushed onto the limb).
    if (zs[i] > 0 !== zs[j] > 0) {
      const t = zs[i] / (zs[i] - zs[j]);
      onLimb(xs[i] + (xs[j] - xs[i]) * t, ys[i] + (ys[j] - ys[i]) * t);
    }
  }
  // Winding of the whole ring around the view axis: non-zero when it separates the point facing the
  // viewer from the one straight behind. Then the ring encloses exactly one of them, and when that is
  // not the facing point the clipped outline bounds the visible sea.
  let turn = 0;
  let prevA = Math.atan2(ys[n - 1], xs[n - 1]);
  for (let i = 0; i < n; i++) {
    const a = Math.atan2(ys[i], xs[i]);
    let d = a - prevA;
    if (d > Math.PI) d -= 2 * Math.PI;
    else if (d < -Math.PI) d += 2 * Math.PI;
    turn += d;
    prevA = a;
  }
  let invert = false;
  if (Math.abs(turn) > Math.PI) {
    const lon = ((((lon0 / D) % 360) + 540) % 360) - 180;
    invert = !insideLonLat(pts, lon, lat0 / D);
  }
  return { points: out, invert };
}

/** Signed sweep (radians, in (-PI, PI]) along the limb from limb point a to limb point b. */
export function limbSweep(a: ClipPoint, b: ClipPoint): number {
  let d = Math.atan2(b.y, b.x) - Math.atan2(a.y, a.x);
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}
