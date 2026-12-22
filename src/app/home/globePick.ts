/**
 * Which nation a point on the homepage globe belongs to. Pure module (no DOM), checked by
 * src/app/home/__checks__/homeGlobe.ts. Rotation is Globe.tsx's [lon, lat]: the view centre is its negative.
 */
export interface PickNation {
  id: string;
  capital: readonly [number, number];
  rings: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}
/** The globe's disc on the canvas, in CSS pixels. */
export interface Disc {
  cx: number;
  cy: number;
  r: number;
}

const D = Math.PI / 180;

/** Canvas position of a place, or null on the far side. */
export function placeOnDisc(lon: number, lat: number, rot: readonly number[], disc: Disc): { x: number; y: number } | null {
  const l = lon * D + rot[0] * D;
  const p = lat * D;
  const p0 = -rot[1] * D;
  if (Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l) <= 0) return null;
  return {
    x: disc.cx + disc.r * Math.cos(p) * Math.sin(l),
    y: disc.cy - disc.r * (Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l)),
  };
}

/** The place under a canvas position ([lon, lat] in degrees), or null off the globe. */
export function placeAt(x: number, y: number, rot: readonly number[], disc: Disc): [number, number] | null {
  const sx = (x - disc.cx) / disc.r;
  const sy = -(y - disc.cy) / disc.r;
  const r2 = sx * sx + sy * sy;
  if (r2 >= 1) return null;
  const z = Math.sqrt(1 - r2);
  const p0 = -rot[1] * D;
  const lat = Math.asin(z * Math.sin(p0) + sy * Math.cos(p0)) / D;
  const lon = -rot[0] + Math.atan2(sx, z * Math.cos(p0) - sy * Math.sin(p0)) / D;
  return [((((lon + 180) % 360) + 360) % 360) - 180, lat];
}

function inRing(ring: PickNation['rings'][number], lon: number, lat: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The nation under the pointer: its land, else the nearest capital pin within `pinRadius` (small countries). */
export function pickNation(x: number, y: number, rot: readonly number[], disc: Disc, nations: readonly PickNation[], pinRadius: number): string | null {
  const at = placeAt(x, y, rot, disc);
  if (at) for (const n of nations) if (n.rings.some((r) => inRing(r, at[0], at[1]))) return n.id;
  let best: string | null = null;
  let bestD = pinRadius;
  for (const n of nations) {
    const pin = placeOnDisc(n.capital[0], n.capital[1], rot, disc);
    const d = pin ? Math.hypot(pin.x - x, pin.y - y) : Infinity;
    if (d <= bestD) {
      best = n.id;
      bestD = d;
    }
  }
  return best;
}

/** Shortest signed angle (degrees, -180..180) that takes `from` to `to`. */
export function angleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}
