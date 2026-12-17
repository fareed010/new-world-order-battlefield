/** Renderer palette. Team colors are per lobby slot (two players may share a country). */

export { SLOT_COLORS, slotColor } from '@/app/components/slotColors';

/** Multiply an #rrggbb color's channels by f (0..2) and return rgb(). */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((n >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((n >> 8) & 255) * f));
  const b = Math.min(255, Math.round((n & 255) * f));
  return `rgb(${r},${g},${b})`;
}

/** Fog of war: black shroud over unexplored tiles, gray mist over explored-but-not-visible tiles. */
export const FOG_COLORS = {
  shroud: '#000',
  /** Darkening band on explored/visible tiles bordering the shroud (soft shroud edge). */
  shroudEdge: 'rgba(0,0,0,0.38)',
  /** Desaturating gray wash over remembered terrain. */
  mist: 'rgba(60,64,72,0.62)',
  /** Lighter wash on visible tiles bordering the mist (soft vision edge). */
  mistEdge: 'rgba(60,64,72,0.22)',
} as const;

export const TERRAIN_COLORS = {
  grass: ['#3d6a33', '#43703a', '#39632f'],
  rock: '#6d655b',
  rockDark: '#5a534a',
  water: '#1d4c78',
  waterDeep: '#183f66',
  oreLow: '#9c8530',
  oreMid: '#c09f37',
  oreHigh: '#e0bd4a',
  beach: '#c9b27c',
  beachLight: '#d4bf8a',
  river: '#2a6390',
  riverDark: '#245a84',
  ford: '#5f8ea6',
} as const;

export type HpCondition = 'healthy' | 'damaged' | 'critical';

/** One source for the HP bar colour and the condition word (Sidebar, phone army chip). */
export function hpCondition(frac: number): HpCondition {
  return frac > 0.5 ? 'healthy' : frac > 0.25 ? 'damaged' : 'critical';
}

const HP_CONDITION_COLOR: Readonly<Record<HpCondition, string>> = { healthy: '#4ade80', damaged: '#facc15', critical: '#ef4444' };

export function hpColor(frac: number): string {
  return HP_CONDITION_COLOR[hpCondition(frac)];
}

/** Short label for a structure / unit name: initials of each word ("War Factory" -> "WF"). */
export function initials(name: string): string {
  const parts = name.split(/[\s_-]+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return parts
    .slice(0, 3)
    .map((p) => p[0])
    .join('')
    .toUpperCase();
}
