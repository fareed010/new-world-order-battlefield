/** How the picture over a ridden unit is written and drawn: colours that read on snow and on smoke. */

export const FONT = 'ui-monospace, SFMono-Regular, Menlo, monospace';
export const INK = '#e8f1ec';
export const DIM = 'rgba(232,241,236,0.62)';
export const SHADOW = 'rgba(0,0,0,0.55)';
export const READY = '#7ef0c1';
export const HOSTILE = '#ff6b5e';
export const WARN = '#f2b544';
export const PANEL = 'rgba(8,13,17,0.62)';

export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px: number, align: CanvasTextAlign = 'center', weight = 600): void {
  ctx.font = `${weight} ${px}px ${FONT}`;
  ctx.textAlign = align;
  ctx.fillStyle = SHADOW;
  ctx.fillText(s, x + 1, y + 1);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

/** Strokes a path twice: a dark edge, then the line. */
export function line(ctx: CanvasRenderingContext2D, color: string, width: number, path: () => void): void {
  ctx.strokeStyle = SHADOW;
  ctx.lineWidth = width + 2;
  ctx.beginPath();
  path();
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  path();
  ctx.stroke();
}
