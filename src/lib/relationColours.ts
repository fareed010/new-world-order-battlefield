/**
 * Unit colours in a match (C key / Players drawer): true = own green, allies blue, enemies red (by
 * relation); false = team (slot) colours. null = never chosen: on for newcomers, off for veterans.
 * Local only; never leaves the device.
 */
import { localStore } from './localStore';

const KEY = 'rts.relationColours';

export const relationColours = localStore<boolean | null>(KEY, () => null, (raw) => (typeof raw === 'boolean' || raw === null ? raw : null));

/** The setting in effect: the player's choice, or the newcomer default. */
export function relationColoursOn(choice: boolean | null, newcomer: boolean): boolean {
  return choice ?? newcomer;
}
