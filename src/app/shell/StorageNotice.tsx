'use client';

import { useSyncExternalStore } from 'react';
import { storageBlocked } from '@/lib/localStore';

const never = () => () => {};

/**
 * One line over the top edge when the browser blocks storage (playtest 10): the call sign, insignia and
 * sound settings then reset on every reload, and this says why instead of leaving the player guessing.
 */
export default function StorageNotice() {
  const blocked = useSyncExternalStore(never, storageBlocked, () => false);
  if (!blocked) return null;
  return (
    <p role="status" className="fixed inset-x-0 top-0 z-50 border-b border-[var(--warn)]/50 bg-[var(--panel-solid)] px-4 py-2 text-center text-[13px] text-[var(--warn)]">
      Your browser is blocking storage: call sign and sound settings won&apos;t be saved.
    </p>
  );
}
