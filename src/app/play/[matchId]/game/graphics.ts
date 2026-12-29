/** How the battlefield is drawn: the player's choice, kept on this device. */

import { localStore } from '@/lib/localStore';
import type { Quality } from '../game3d/contract';

export const GRAPHICS_CHOICES = ['auto', 'high', 'medium', 'low', '2d'] as const;
export type GraphicsChoice = (typeof GRAPHICS_CHOICES)[number];
export const GRAPHICS_LABEL: Record<GraphicsChoice, string> = { auto: 'Auto', high: 'High', medium: 'Med', low: 'Low', '2d': '2D' };

const isChoice = (v: unknown): v is GraphicsChoice => GRAPHICS_CHOICES.includes(v as GraphicsChoice);

export const graphics = localStore<GraphicsChoice>('rts.graphics', () => 'auto', (raw) => (isChoice(raw) ? raw : null));

/** When a match on Auto last had to give up much of its picture for most of its time on this device (ms since 1970, 0 = never). */
const struggled = localStore<number>('rts.graphics.struggled', () => 0, (raw) => (typeof raw === 'number' && Number.isFinite(raw) ? raw : null));
/** Then Auto starts low for this long; after that it tries again. */
const REMEMBER_MS = 7 * 24 * 3600 * 1000;

/** Call when a match ends: Auto learns from how it ran. */
export function rememberEffort(choice: GraphicsChoice, hadToGiveWay: boolean): void {
  if (choice === 'auto' && hadToGiveWay) struggled.set(Date.now());
}

/** A battle on Auto was too much for this device in the last week. */
export const strugglesInBattle = () => Date.now() - struggled.get() < REMEMBER_MS;

/** The 3D quality to build, or null for the 2D battlefield. Phones, tablets and machines that struggled start low. */
export function graphicsQuality(choice: GraphicsChoice, touchScreen: boolean): Quality | null {
  if (choice === '2d') return null;
  if (choice === 'auto') return touchScreen || strugglesInBattle() ? 'low' : 'medium';
  return choice;
}

/** The player has ridden a unit before: the prompt that shows how has done its work. */
export const hasRidden = localStore<boolean>('rts.hasRidden', () => false, (raw) => (typeof raw === 'boolean' ? raw : null));

/** The player has flown down from orbit to a battle before: the next flights are short. */
export const hasLanded = localStore<boolean>('rts.hasLanded', () => false, (raw) => (typeof raw === 'boolean' ? raw : null));

/** Numbers that rise from what the ridden unit hits. */
export const damageNumbers = localStore<boolean>('rts.damageNumbers', () => true, (raw) => (typeof raw === 'boolean' ? raw : null));
