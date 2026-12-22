/**
 * Dashed lines between places on the ground. In the 3D view a place behind the camera projects to hundreds of
 * thousands of pixels away, and the browser cuts a dashed line into its dashes over the whole length, seen or not:
 * twenty such lines took 80 ms a frame. So only the part inside the view is ever stroked.
 */

import type { Point } from './iso';

/** Room beyond the edge of the view (px), so line ends and widths are not cut in sight. */
const MARGIN = 8;

/** The part of a-b inside the view as shares of its length, or null when none of it is. */
export function shareInView(a: Point, b: Point, view: { viewW: number; viewH: number }): [number, number] | null {
  let from = 0;
  let to = 1;
  for (const [start, end, size] of [[a.x, b.x, view.viewW], [a.y, b.y, view.viewH]] as const) {
    const run = end - start;
    if (run === 0) {
      if (start < -MARGIN || start > size + MARGIN) return null;
      continue;
    }
    const t0 = (-MARGIN - start) / run;
    const t1 = (size + MARGIN - start) / run;
    from = Math.max(from, Math.min(t0, t1));
    to = Math.min(to, Math.max(t0, t1));
  }
  return from < to ? [from, to] : null;
}

/** Stroke `lines` (screen px) in the context's style with `dash`. */
export function strokeDashed(ctx: CanvasRenderingContext2D, view: { viewW: number; viewH: number }, lines: readonly (readonly [Point, Point])[], dash: readonly [number, number]): void {
  const period = dash[0] + dash[1];
  const cut: { a: Point; b: Point; offset: number }[] = [];
  ctx.setLineDash([...dash]);
  ctx.beginPath();
  for (const [a, b] of lines) {
    const share = shareInView(a, b, view);
    if (!share) continue;
    const [from, to] = share;
    if (from === 0) ctx.moveTo(a.x, a.y);
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const end = { x: a.x + dx * to, y: a.y + dy * to };
    if (from === 0) {
      ctx.lineTo(end.x, end.y);
      continue;
    }
    // Dashes are counted from the end nearer to the view: the far one leaps about as the camera moves.
    const length = Math.hypot(dx, dy);
    cut.push({ a: { x: a.x + dx * from, y: a.y + dy * from }, b: end, offset: from <= 1 - to ? (from * length) % period : -(((1 - from) * length) % period) });
  }
  ctx.stroke();
  for (const { a, b, offset } of cut) {
    ctx.lineDashOffset = offset;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
}
