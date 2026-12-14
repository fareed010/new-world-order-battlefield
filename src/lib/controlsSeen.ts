/**
 * Whether this device has been shown the in-match Controls card once (newcomers get it automatically).
 * Local only; never leaves the device.
 */
import { localStore } from './localStore';

const KEY = 'rts.controlsSeen';

export const controlsSeen = localStore<boolean>(KEY, () => false, (raw) => (typeof raw === 'boolean' ? raw : null));
