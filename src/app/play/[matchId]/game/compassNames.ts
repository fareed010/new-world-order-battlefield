/** Where a ridden unit's compass stands, and the names under it, so that none touches another. Pure TypeScript. */

import type { CompassMark } from './viewControl';

/** Degrees the strip shows to each side. */
export const COMPASS_SPAN = 62;
/** Clear space between two names, and the room of the arrow before a name off the strip. */
const GAP = 10;
const ARROW = 13;

/** Room the compact view buttons take in the top right corner. */
const SWITCH_W = 234;
/** Beside them, on a phone held sideways, the button of the menu. */
const MENU_W = 46;
/** Room the full ones take. */
const WIDE_SWITCH_W = 430;
/** The notices of a window held sideways, and the war's plate in World Crisis (hud/RideHud.tsx): the compass begins beside them. */
const NOTICES_END = 210;
const WAR_END = 286;
/** Narrower than this it would show too little: then it takes what room there is, and its middle is not the screen's. */
const LEAST_W = 200;

/** The dark of the strip reaches so far past its scale at both ends. */
export const STRIP_END = 6;
/** The strip with its letters, its scale and the names on it. */
export const stripHeight = (w: number): number => (w < 1024 ? 44 : 54);
/** An upright window has no room for it beside the view buttons: it takes a row under them, and all that stands there is so much lower. */
export const compassRow = (w: number, h: number): number => (w < 1024 && h >= w ? 40 : 0);

/** Where the strip begins and how wide it is: its middle over the crosshair wherever there is room for that. */
export function compassPlace(w: number, h: number, touch: boolean, war: boolean): { x0: number; width: number; y: number } {
  const about = (width: number, y: number) => ({ x0: (w - width) / 2, width, y });
  if (w >= 1024) return about(Math.max(180, Math.min(420, w - 2 * WIDE_SWITCH_W)), 10);
  if (compassRow(w, h)) return about(w - 2 * STRIP_END, 55);
  const [left, right] = [war ? WAR_END : NOTICES_END, w - SWITCH_W - 8 - (touch ? MENU_W : 0)];
  const even = 2 * Math.min(w / 2 - left, right - w / 2);
  return even >= LEAST_W ? about(even, 8) : { x0: left, width: Math.max(0, right - left), y: 8 };
}

export interface PlacedName {
  mark: CompassMark;
  text: string;
  left: number;
  right: number;
  /** Off the strip: the end it stands at. */
  side: 'left' | 'right' | null;
}

/** Degrees from the look to a bearing, -180..180. */
export function offLook(bearing: number, heading: number): number {
  return ((((bearing - heading + 180) % 360) + 360) % 360) - 180;
}

/** Where a bearing stands on the strip, or null when it is off it. */
export function markAt(bearing: number, heading: number, x0: number, width: number): number | null {
  const off = offLook(bearing, heading);
  return Math.abs(off) <= COMPASS_SPAN ? x0 + (width / 2) * (1 + off / COMPASS_SPAN) : null;
}

/** A name reaches at least so far past its own mark, and keeps so far from another's. */
const HOLD = 6;
const CLEAR = 5;

/** The mark at x belongs to a place whose name has given way to `name`, which stands under it: it is left out with it. */
export const yields = (mark: CompassMark, x: number, names: readonly PlacedName[]): boolean => !!mark.label && names.some((n) => n.mark !== mark && x > n.left - CLEAR && x < n.right + CLEAR && n.mark.weight >= mark.weight);

/**
 * The weightier name first. One in view stands under its own mark and under no other place's: it moves aside for those, and
 * where the marks are too close for that the lighter ones go (`yields`). One out of view stands at the end to turn to (one for
 * each end). A name with no room left is left out, its mark on the strip stays.
 */
export function placeNames(marks: readonly CompassMark[], heading: number, x0: number, width: number, measure: (s: string) => number): PlacedName[] {
  const placed: PlacedName[] = [];
  const turned = { left: false, right: false };
  const named = marks.filter((m) => m.label);
  const spots = named.flatMap((mark) => {
    const x = markAt(mark.bearing, heading, x0, width);
    return x === null ? [] : [{ mark, x }];
  });
  for (const mark of named.sort((a, b) => b.weight - a.weight)) {
    const text = mark.tiles === null ? mark.label : `${mark.label} ${mark.tiles}`;
    const x = markAt(mark.bearing, heading, x0, width);
    const side = x !== null ? null : offLook(mark.bearing, heading) < 0 ? 'left' : 'right';
    if (side && turned[side]) continue;
    // Gone with its mark.
    if (x !== null && yields(mark, x, placed)) continue;
    const w = measure(text) + (side ? ARROW : 0);
    if (w > width) continue;
    const end = x0 + width - w;
    const [least, most] = x === null ? (side === 'left' ? [x0, x0] : [end, end]) : [Math.max(x0, Math.min(end, x + HOLD - w)), Math.min(end, Math.max(x0, x - HOLD))];
    const want = Math.max(least, Math.min(most, (x ?? 0) - w / 2));
    // Nothing of a place that weighs more, or that has its name already, is covered; the others only when there is no way round them.
    const others = spots.filter((s) => s.mark !== mark);
    const firm = others.filter((s) => s.mark.weight > mark.weight || placed.some((p) => p.mark === s.mark));
    for (const keep of [others, firm]) {
      const free = (left: number) => left >= least - 0.01 && left <= most + 0.01 && !keep.some((s) => s.x > left - CLEAR + 0.01 && s.x < left + w + CLEAR - 0.01) && !placed.some((p) => left < p.right + GAP - 0.01 && left + w > p.left - GAP + 0.01);
      const tries = [want, least, most, ...keep.flatMap((s) => [s.x + CLEAR, s.x - CLEAR - w]), ...placed.flatMap((p) => [p.right + GAP, p.left - GAP - w])];
      const left = tries.filter(free).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0];
      if (left === undefined) continue;
      placed.push({ mark, text, left, right: left + w, side });
      if (side) turned[side] = true;
      break;
    }
  }
  return placed;
}
