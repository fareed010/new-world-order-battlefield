'use client';

import { useSyncExternalStore } from 'react';

const never = () => () => {};

/** False on the server and in the first pass over its page, true once this device's own choices may be shown. */
export const useHydrated = (): boolean => useSyncExternalStore(never, () => true, () => false);
