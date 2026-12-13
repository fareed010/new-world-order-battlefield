/**
 * Viewport culling for the isometric renderer (render-only, floats are fine here).
 *
 * The screen rectangle is a rotated rectangle in grid space: screen x depends only on
 * u = gx - gy and screen y only on v = gx + gy (see iso.ts). So the exact visible region is
 *   uMin <= u <= uMax  and  vMin <= v <= vMax,
 * and every grid row y has one contiguous span of visible tiles. A grid-space bounding box of the
 * viewport covers about twice as many tiles; iterating the per-row spans skips the off-screen half.
 */

import { TILE_H, TILE_W, type Camera } from './iso';

const HW = TILE_W / 2;
const HH = TILE_H / 2;

export interface ViewArea {
  /** Bounding rows / columns that contain at least one visible tile (x1 < x0 when nothing is visible). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Per grid row: first and last visible tile column (rowX1 < rowX0 = empty row). */
  rowX0: Int32Array;
  rowX1: Int32Array;
  /** Visible diagonal ranges in grid units (u = gx - gy, v = gx + gy), without margins. */
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  /** Viewport in CSS pixels (for screen-space culling of lines and overlays). */
  viewW: number;
  viewH: number;
  /** Number of tiles inside the spans (diagnostics / tests). */
  tileCount: number;
}

/**
 * Visible tiles for `cam` on a width x height map. `marginTiles` pads every side so things that
 * straddle the edge (soft fog edges, territory borders) are still drawn.
 */
export function computeViewArea(cam: Camera, width: number, height: number, marginTiles = 1): ViewArea {
  const uMin = ((-cam.viewW / 2) / cam.zoom + cam.x) / HW;
  const uMax = ((cam.viewW / 2) / cam.zoom + cam.x) / HW;
  const vMin = ((-cam.viewH / 2) / cam.zoom + cam.y) / HH;
  const vMax = ((cam.viewH / 2) / cam.zoom + cam.y) / HH;
  const m = marginTiles;
  const rowX0 = new Int32Array(height);
  const rowX1 = new Int32Array(height);
  let x0 = width;
  let x1 = -1;
  let y0 = height;
  let y1 = -1;
  let tileCount = 0;
  for (let y = 0; y < height; y++) {
    // Tile (x, y) covers u in [x-y-1, x-y+1] and v in [x+y, x+y+2]; it is visible when both
    // intervals overlap the (padded) view ranges.
    const lo = Math.max(0, Math.floor(Math.max(uMin - 1 - m + y, vMin - 2 - m - y)));
    const hi = Math.min(width - 1, Math.ceil(Math.min(uMax + 1 + m + y, vMax + m - y)));
    rowX0[y] = lo;
    rowX1[y] = hi;
    if (hi < lo) continue;
    tileCount += hi - lo + 1;
    if (y < y0) y0 = y;
    y1 = y;
    if (lo < x0) x0 = lo;
    if (hi > x1) x1 = hi;
  }
  if (y1 < 0) {
    x0 = y0 = 0;
    x1 = y1 = -1;
  }
  return { x0, y0, x1, y1, rowX0, rowX1, uMin, uMax, vMin, vMax, viewW: cam.viewW, viewH: cam.viewH, tileCount };
}

/**
 * Whether a grid-space box (tx, ty, w, h in tiles) can appear on screen. `upPx` is how far the
 * sprite may extend above its footprint at zoom 1 (building height, aircraft altitude, HP bars).
 */
export function gridBoxInView(view: ViewArea, tx: number, ty: number, w: number, h: number, upPx: number, marginTiles = 1): boolean {
  const uLo = tx - ty - h;
  const uHi = tx + w - ty;
  const vLo = tx + ty;
  const vHi = tx + w + ty + h;
  const m = marginTiles;
  if (uHi < view.uMin - m || uLo > view.uMax + m) return false;
  // Sprites rise above their footprint (toward smaller v), so a footprint just below the bottom
  // edge can still be visible: extend the bottom by upPx.
  return !(vHi < view.vMin - m || vLo > view.vMax + m + upPx / HH);
}

/** Whether a screen-space box (CSS px, any corner order) overlaps the viewport padded by `pad`. */
export function screenBoxInView(view: ViewArea, ax: number, ay: number, bx: number, by: number, pad = 0): boolean {
  return (
    Math.max(ax, bx) >= -pad && Math.min(ax, bx) <= view.viewW + pad && Math.max(ay, by) >= -pad && Math.min(ay, by) <= view.viewH + pad
  );
}
