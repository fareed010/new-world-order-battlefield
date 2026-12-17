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

/**
 * How the play page mounts Field Orders (polish loop 62): 'shown', 'hidden' (folded into the 'Orders ›'
 * chip, which still pulses on urgent advice) or 'off' (not rendered). Only an explicit Settings 'off'
 * removes it: a veteran who never chose gets the chip, not nothing. Before, the panel vanished with no
 * way back in the match on the same 6th match whose default difficulty first became Seasoned.
 */
export function fieldOrdersMount(choice: boolean | null, newcomer: boolean): 'shown' | 'hidden' | 'off' {
  if (choice === false) return 'off';
  return fieldOrdersOn(choice, newcomer) ? 'shown' : 'hidden';
}

/**
 * A tap on a Field Orders action (Build, Train, ATTACK, Scout, Keep training) with no stored choice
 * pins it on (as learnedChoice does for simple controls), so the newcomer default does not fold the
 * panel away after NEWCOMER_MATCHES. Returns the choice to store, or null (the player already chose).
 */
export function usedOrdersChoice(choice: boolean | null): boolean | null {
  return choice === null ? true : null;
}
