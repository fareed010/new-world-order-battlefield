/**
 * "Simple controls" (desktop): a left-click on the ground or an enemy orders the selected units, as a
 * tap does on touch. null = never chosen: on for newcomers, off for veterans. Local only; never
 * leaves the device.
 */
import { localStore } from './localStore';

const KEY = 'rts.simpleControls';

export const simpleControls = localStore<boolean | null>(KEY, () => null, (raw) => (typeof raw === 'boolean' || raw === null ? raw : null));

/** What the setting is called wherever it can be switched. */
export const SIMPLE_CONTROLS = { label: 'Simple controls', note: 'Left-click gives orders too' } as const;

/** The setting in effect: the player's choice, or the newcomer default. */
export function simpleControlsOn(choice: boolean | null, newcomer: boolean): boolean {
  return choice ?? newcomer;
}

/**
 * Once the player has given an order with the default scheme, that scheme becomes their choice
 * (polish loop 49): the newcomer default ends after NEWCOMER_MATCHES, and a player who learned Simple
 * controls had left-click silently swapped to Classic on their 6th match. Returns the choice to store,
 * or null when nothing needs writing (the player already chose).
 */
export function learnedChoice(choice: boolean | null, inEffect: boolean): boolean | null {
  return choice === null ? inEffect : null;
}
