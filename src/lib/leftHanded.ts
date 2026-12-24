/** On a touch screen the stick stands under the right thumb and everything that is pressed under the left one. Kept on this device. */
import { localStore } from './localStore';

export const leftHanded = localStore<boolean>('rts.leftHanded', () => false, (raw) => (typeof raw === 'boolean' ? raw : null));
