/**
 * "Simple controls" (desktop): a left-click on the ground or an enemy orders the selected units, as a
 * tap does on touch. null = never chosen: on for newcomers, off for veterans. Local only; never
 * leaves the device.
 */
import { localStore } from './localStore';

const KEY = 'rts.simpleControls';

export const simpleControls = localStore<boolean | null>(KEY, () => null, (raw) => (typeof raw === 'boolean' || raw === null ? raw : null));

/** The setting in effect: the player's choice, or the newcomer default. */
export function simpleControlsOn(choice: boolean | null, newcomer: boolean): boolean {
  return choice ?? newcomer;
}
