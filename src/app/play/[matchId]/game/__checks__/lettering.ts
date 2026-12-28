/**
 * A canvas for checks that writes down what is written on it, each word with the box it takes. Node has no fonts, so the
 * widths are those of the game's lettering (Saira Extra Condensed at 100 px, from the space to the tilde), measured in Chrome.
 */

import type { Box } from '../../game3d/hudBoxes';

const WIDTHS: Readonly<Record<string, readonly number[]>> = {
  '500': [15.8, 19.9, 28.8, 44.9, 35.8, 59.1, 44.4, 15.9, 23.0, 23.0, 38.8, 45.2, 19.0, 27.6, 19.0, 26.8, 39.9, 24.3, 36.5, 35.0, 38.8, 36.5, 39.0, 33.7, 40.1, 39.0, 19.0, 19.0, 45.3, 45.2, 45.3, 31.2, 58.2, 41.3, 40.7, 32.1, 41.2, 34.7, 32.6, 40.1, 43.5, 19.6, 21.6, 40.0, 30.7, 58.1, 43.7, 42.5, 39.0, 42.5, 41.3, 36.3, 34.1, 42.5, 38.5, 59.9, 40.6, 36.5, 34.9, 23.0, 26.8, 23.0, 38.5, 31.6, 11.6, 36.5, 38.8, 29.7, 38.8, 36.8, 24.6, 38.8, 39.0, 17.6, 17.6, 35.5, 17.6, 59.7, 39.0, 37.9, 38.8, 38.8, 25.3, 31.8, 24.0, 39.0, 35.2, 53.3, 35.5, 39.0, 31.9, 25.1, 20.4, 25.1, 42.4],
  '700': [15.0, 22.7, 33.9, 48.7, 35.4, 65.2, 46.1, 18.8, 25.7, 25.7, 39.0, 44.7, 21.8, 27.0, 21.8, 29.0, 40.0, 26.7, 37.8, 36.2, 39.3, 37.8, 39.2, 35.2, 40.4, 39.2, 21.8, 21.8, 44.8, 44.7, 44.8, 33.5, 60.2, 42.2, 41.0, 32.3, 41.6, 34.5, 32.1, 40.8, 43.6, 21.0, 24.5, 41.0, 31.1, 61.1, 43.9, 42.3, 40.1, 42.3, 41.9, 36.8, 34.9, 42.6, 40.4, 64.3, 42.1, 38.7, 36.2, 26.1, 29.0, 26.1, 37.4, 34.3, 14.7, 37.0, 39.0, 29.4, 39.0, 37.0, 26.4, 39.0, 39.2, 19.1, 19.1, 37.0, 19.1, 59.1, 39.2, 38.1, 39.0, 39.0, 27.1, 31.7, 25.8, 39.2, 36.1, 55.7, 36.7, 39.2, 33.5, 28.6, 21.1, 28.6, 43.9],
};
/** Height of the capitals, as a share of the size. */
const CAPS = 0.72;

/** `font`: a canvas font, such as '700 19px sans-serif'. */
export function widthOf(s: string, font: string): number {
  const [weight, px] = font.split(' ');
  return Array.from(s).reduce((a, c) => a + (WIDTHS[weight][c.charCodeAt(0) - 32] ?? 40), 0) * (parseFloat(px) / 100);
}

export interface Written extends Box {
  text: string;
  px: number;
}

export interface Paper {
  ctx: CanvasRenderingContext2D;
  written: Written[];
  /** Corners of every path that was filled or stroked. */
  drawn: { x: number; y: number }[];
}

/** Knows the words and the lines of a canvas; whatever else is asked of it does nothing. */
export function paper(): Paper {
  const written: Written[] = [];
  const drawn: Paper['drawn'] = [];
  const state: Record<string, unknown> = { font: '700 10px x', textAlign: 'left' };
  const known: Record<string, unknown> = {
    measureText: (s: string) => ({ width: widthOf(s, state.font as string) }),
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    lineTo: (x: number, y: number) => void drawn.push({ x, y }),
    arc: (x: number, y: number, r: number, from: number, to: number) => {
      for (let i = 0; i <= 8; i++) drawn.push({ x: x + r * Math.cos(from + ((to - from) * i) / 8), y: y + r * Math.sin(from + ((to - from) * i) / 8) });
    },
    fillText: (s: string, x: number, y: number) => {
      const font = state.font as string;
      const px = parseFloat(font.split(' ')[1]);
      const width = widthOf(s, font);
      const x0 = state.textAlign === 'center' ? x - width / 2 : state.textAlign === 'right' ? x - width : x;
      written.push({ text: s, px, x0, y0: y - (px * CAPS) / 2, x1: x0 + width, y1: y + (px * CAPS) / 2 });
    },
  };
  const ctx = new Proxy(state, { get: (t, k: string) => known[k] ?? (k in t ? t[k] : () => {}), set: (t, k: string, v) => ((t[k] = v), true) }) as unknown as CanvasRenderingContext2D;
  return { ctx, written, drawn };
}
