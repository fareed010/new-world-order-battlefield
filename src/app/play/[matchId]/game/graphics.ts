/** How the battlefield is drawn: the player's choice, kept on this device. */

import { localStore } from '@/lib/localStore';
import type { Quality } from '../game3d/contract';

export const GRAPHICS_CHOICES = ['auto', 'high', 'medium', 'low', '2d'] as const;
export type GraphicsChoice = (typeof GRAPHICS_CHOICES)[number];
export const GRAPHICS_LABEL: Record<GraphicsChoice, string> = { auto: 'Auto', high: 'High', medium: 'Med', low: 'Low', '2d': '2D' };

const isChoice = (v: unknown): v is GraphicsChoice => GRAPHICS_CHOICES.includes(v as GraphicsChoice);

export const graphics = localStore<GraphicsChoice>('rts.graphics', () => 'auto', (raw) => (isChoice(raw) ? raw : null));

/** The 3D quality to build, or null for the 2D battlefield. Phones and tablets start low. */
export function graphicsQuality(choice: GraphicsChoice, touchScreen: boolean): Quality | null {
  if (choice === '2d') return null;
  if (choice === 'auto') return touchScreen ? 'low' : 'medium';
  return choice;
}
