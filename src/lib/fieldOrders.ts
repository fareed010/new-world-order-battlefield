/**
 * "Show field orders" (the newcomer's in-match opening checklist). null = never chosen: on for
 * newcomers (fewer than NEWCOMER_MATCHES finished operations), off for veterans. Local only; never
 * leaves the device.
 */
import { localStore } from './localStore';

const KEY = 'rts.fieldOrders';

export const fieldOrders = localStore<boolean | null>(KEY, () => null, (raw) => (typeof raw === 'boolean' || raw === null ? raw : null));

/** The setting in effect: the player's choice, or the newcomer default. */
export function fieldOrdersOn(choice: boolean | null, newcomer: boolean): boolean {
  return choice ?? newcomer;
}
