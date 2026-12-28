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
const NOTICES_END = 208;
const WAR_END = 286;
/** Narrower than this it would show too little: then it takes what room there is, and its middle is not the screen's. */
const LEAST_W = 200;

/** Where the strip begins and how wide it is: its middle over the crosshair wherever there is room for that. */
export function compassPlace(w: number, h: number, touch: boolean, war: boolean): { x0: number; width: number } {
  const about = (width: number) => ({ x0: (w - width) / 2, width });
  if (w >= 1024) return about(Math.max(180, Math.min(420, w - 2 * WIDE_SWITCH_W)));
  if (h >= w) return { x0: 8, width: w - SWITCH_W - 16 };
  const [left, right] = [war ? WAR_END : NOTICES_END, w - SWITCH_W - 8 - (touch ? MENU_W : 0)];
  const even = 2 * Math.min(w / 2 - left, right - w / 2);
  return even >= LEAST_W ? about(even) : { x0: left, width: Math.max(0, right - left) };
}

export interface PlacedName {
  mark: CompassMark;
  text: string;
  left: number;
  right: number;
  row: number;
  /** Off the strip: the end it stands at. */
  side: 'left' | 'right' | null;
}

/** Degrees from the look to a bearing, -180..180. */
export function offLook(bearing: number, heading: number): number {
  return ((((bearing - heading + 180) % 360) + 360) % 360) - 180;
}

/**
 * The weightier name first. One in view stands under its mark, one out of view at the end to turn to (one for each
 * end); a name with no room left in any row is left out, its mark on the strip stays.
 */
export function placeNames(marks: readonly CompassMark[], heading: number, x0: number, width: number, rows: number, measure: (s: string) => number): PlacedName[] {
  const placed: PlacedName[] = [];
  const turned = { left: false, right: false };
  for (const mark of [...marks].sort((a, b) => b.weight - a.weight)) {
    if (!mark.label) continue;
    const text = mark.tiles === null ? mark.label : `${mark.label} ${mark.tiles}`;
    const off = offLook(mark.bearing, heading);
    const side = Math.abs(off) <= COMPASS_SPAN ? null : off < 0 ? 'left' : 'right';
    if (side && turned[side]) continue;
    const w = measure(text) + (side ? ARROW : 0);
    if (w > width) continue;
    const at = x0 + width / 2 + (off / COMPASS_SPAN) * (width / 2) - w / 2;
    const left = side === 'left' ? x0 : side === 'right' ? x0 + width - w : Math.max(x0, Math.min(x0 + width - w, at));
    const right = left + w;
    for (let row = 0; row < rows; row++) {
      if (placed.some((p) => p.row === row && left < p.right + GAP && right > p.left - GAP)) continue;
      placed.push({ mark, text, left, right, row, side });
      if (side) turned[side] = true;
      break;
    }
  }
  return placed;
}
