'use client';

import { useSyncExternalStore } from 'react';
import { storageBlocked } from '@/lib/localStore';

const never = () => () => {};

/**
 * One line under the header when the browser blocks storage (playtest 10): the call sign, insignia and
 * sound settings then reset on every reload, and this says why instead of leaving the player guessing.
 */
export default function StorageNotice() {
  const blocked = useSyncExternalStore(never, storageBlocked, () => false);
  if (!blocked) return null;
  return (
    <p role="status" className="border-b border-[var(--warn)]/50 bg-[var(--panel)] px-4 py-2 text-center font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--warn)]">
      Your browser is blocking storage: call sign and sound settings won&apos;t be saved.
    </p>
  );
}
