/**
 * How the canvases over the battle are written and drawn: the HUD's kit (hud/hud.css) for a place that knows no CSS.
 * The colours are the tokens of globals.css (hud/__checks__/look.ts compares them); each says one thing, as there.
 */

/** --text-strong, --steel, --bone, --ink, --cta, --ok, --warn, --err, --info */
export const INK = '#f8fafc';
export const DIM = '#cfd6dd';
export const BONE = '#e9e5da';
export const DARK = '#14110a';
export const CTA = '#f2b544';
export const READY = '#4ade80';
export const WARN = '#fb923c';
export const HOSTILE = '#f87171';
export const INFO = '#7dd3fc';
/** --plate, --shade, --wash-hover */
export const PLATE = 'rgba(8, 11, 14, 0.92)';
export const SHADOW = 'rgba(0, 0, 0, 0.6)';
/** Round a word that has no plate: red and green stay legible on a bright sky. */
const HALO = 'rgba(8, 11, 14, 0.88)';
export const WASH = 'rgba(207, 214, 221, 0.22)';

/** What only a ridden unit's picture has: its optics, the blood round it, and the round map. */
export const OPTICS = { glass: '#a8f0b4', etching: 'rgba(8,12,11,0.88)', etchingEdge: 'rgba(225,235,228,0.28)', holo: 'rgba(255,150,90,0.9)', tube: 'rgba(3,5,6,0.97)', night: 'rgba(40,110,60,0.16)' } as const;
export const RIM = { hit: 'rgb(190,24,14)', dying: 'rgb(170,16,10)', none: 'rgba(170,16,10,0)' } as const;
export const DISC = { ground: '#0a0f12', lookFrom: 'rgba(233,229,218,0.34)', lookTo: 'rgba(233,229,218,0.02)' } as const;
export const VEIL = ['rgba(0,0,0,0)', 'rgba(0,0,0,0.75)'] as const;

/** `label`: names and words, in capitals; `fact`: what stands beside them; `figure`: numbers, a cell for each digit (Safari sets no width of a variable font on a canvas). */
export type Face = 'label' | 'fact' | 'figure';
const STYLE: Readonly<Record<Face, string>> = { label: '700', fact: '500', figure: '700' };

let family: string | null = null;
const fonts = new Map<string, string>();
const cells = new Map<string, number>();

/** The menu's lettering, as the page's fonts module named it; measured widths go when a font file arrives. */
function familyOf(canvas: HTMLCanvasElement | undefined): string {
  if (family) return family;
  const menu = typeof document === 'undefined' || !canvas?.isConnected ? '' : getComputedStyle(canvas).getPropertyValue('--font-menu').trim();
  if (!menu) return 'sans-serif';
  document.fonts?.addEventListener('loadingdone', () => cells.clear());
  return (family = `${menu}, sans-serif`);
}

/** Every word on a canvas is set with this, so that none falls back to a typewriter's letters. */
export function setFont(ctx: CanvasRenderingContext2D, face: Face, px: number): void {
  const of = familyOf(ctx.canvas);
  const id = `${face}${px}${of.length}`;
  let font = fonts.get(id);
  if (!font) fonts.set(id, (font = `${STYLE[face]} ${px}px ${of}`));
  ctx.font = font;
}

/** A word that needs no plate: a dark edge all round holds it on snow and on smoke. */
export function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px: number, align: CanvasTextAlign = 'center', face: Face = 'label'): void {
  setFont(ctx, face, px);
  ctx.textAlign = align;
  halo(ctx, px);
  ctx.strokeText(s, x, y);
  ctx.fillStyle = color;
  ctx.fillText(s, x, y);
}

function halo(ctx: CanvasRenderingContext2D, px: number): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = px < 20 ? 3 : 4;
  ctx.strokeStyle = HALO;
}

/** Width of one character of a number: every digit has the widest one's. */
function cell(ctx: CanvasRenderingContext2D, c: string, px: number): number {
  const id = c + px;
  let w = cells.get(id);
  if (w === undefined) {
    w = c >= '0' && c <= '9' ? Math.max(...Array.from('0123456789', (d) => ctx.measureText(d).width)) : ctx.measureText(c).width;
    cells.set(id, w);
  }
  return w;
}

export function figureWidth(ctx: CanvasRenderingContext2D, s: string, px: number): number {
  setFont(ctx, 'figure', px);
  let width = 0;
  for (const c of s) width += cell(ctx, c, px);
  return width;
}

/** A number, whose digits keep their place while it changes. Returns its width. */
export function figure(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, color: string, px: number, align: 'left' | 'center' | 'right' = 'left'): number {
  const width = figureWidth(ctx, s, px);
  const from = align === 'left' ? x : align === 'right' ? x - width : x - width / 2;
  ctx.textAlign = 'center';
  halo(ctx, px);
  let at = from;
  for (const c of s) {
    const w = cell(ctx, c, px);
    ctx.strokeText(c, at + w / 2, y);
    at += w;
  }
  ctx.fillStyle = color;
  at = from;
  for (const c of s) {
    const w = cell(ctx, c, px);
    ctx.fillText(c, at + w / 2, y);
    at += w;
  }
  return width;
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

/** The outline of a unit on a map: a dot, and for an enemy the triangle he has over his head on the battlefield. */
export function unitSpot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, enemy: boolean): void {
  ctx.beginPath();
  if (!enemy) {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    return;
  }
  ctx.moveTo(x - r * 1.35, y - r);
  ctx.lineTo(x + r * 1.35, y - r);
  ctx.lineTo(x, y + r * 1.35);
  ctx.closePath();
}

/** How far the slanted sides lean over a plate's height. */
const LEAN = 10;

function slanted(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lean: number): void {
  ctx.moveTo(x + lean, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w - lean, y + h);
  ctx.lineTo(x, y + h);
  ctx.closePath();
}

/** The kit's STRIP: one slanted dark bar, `edge` the colour of its left end. */
export function plate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, edge?: string, fill = PLATE): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  slanted(ctx, x, y, w, h, LEAN);
  ctx.fill();
  if (!edge) return;
  ctx.fillStyle = edge;
  ctx.beginPath();
  slanted(ctx, x, y, LEAN + 5, h, LEAN);
  ctx.fill();
}

const BLOCK = 8;

/** The kit's Meter: a level in slanted blocks. `was`: the level before the last blow, still pale. */
export function meter(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, share: number, color: string, was = 0): void {
  const lean = h * 0.27;
  const level = w * Math.max(0, Math.min(1, share));
  const ghost = w * Math.max(0, Math.min(1, was));
  for (const [from, to, fill] of [[Math.max(level, ghost), w, WASH], [level, ghost, BONE], [0, level, color]] as const) {
    if (to - from < 0.5) continue;
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = Math.floor(from / BLOCK) * BLOCK; i < to; i += BLOCK) {
      const [a, b] = [Math.max(i, from), Math.min(i + BLOCK - 2, to)];
      if (b <= a) continue;
      ctx.moveTo(x + a + lean, y);
      ctx.lineTo(x + b + lean, y);
      ctx.lineTo(x + b, y + h);
      ctx.lineTo(x + a, y + h);
      ctx.closePath();
    }
    ctx.fill();
  }
}

const KEY_H = 18;

export function keyWidth(ctx: CanvasRenderingContext2D, k: string): number {
  setFont(ctx, 'label', 15);
  return Math.max(KEY_H, ctx.measureText(k).width + 8);
}

/** The kit's KeyCap, its left edge at x and its middle at y. Returns its width. */
export function key(ctx: CanvasRenderingContext2D, k: string, x: number, y: number, color = DIM): number {
  const w = keyWidth(ctx, k);
  ctx.fillStyle = color;
  ctx.fillRect(x, y - KEY_H / 2, w, KEY_H);
  ctx.fillStyle = DARK;
  ctx.textAlign = 'center';
  ctx.fillText(k, x + w / 2, y + 1);
  return w;
}

let band: { of: CanvasRenderingContext2D; paint: CanvasGradient } | null = null;

/** Dark behind words with no frame: it thins out to both sides. */
export function shadeBand(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  if (band?.of !== ctx) {
    const paint = ctx.createLinearGradient(0, 0, 1, 0);
    for (const [at, a] of [[0, 0], [0.08, 0.22], [0.22, 0.72], [0.78, 0.72], [0.92, 0.22], [1, 0]]) paint.addColorStop(at, `rgba(8,11,14,${a})`);
    band = { of: ctx, paint };
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w, h);
  ctx.fillStyle = band.paint;
  ctx.fillRect(0, 0, 1, 1);
  ctx.restore();
}
