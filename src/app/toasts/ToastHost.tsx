'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { getAudio } from '@/app/audio/engine';
import Toast from '@/app/lobby/ui/Toast';
import { toastPlacementStore, toastStore } from './toastStore';

/**
 * The toast stack (docs/player-flows.md 7.7): newest on top, at most 3, polite live region. Bottom
 * right on desktop; on phones above the hub TabBar, and at the top in the lobby (its CommandBar owns
 * the bottom edge; on desktop the stack sits above it). Plays the UI notify / error cue for each new toast.
 */
export default function ToastHost() {
  const toasts = useSyncExternalStore(toastStore.subscribe, toastStore.getSnapshot, toastStore.getServerSnapshot);
  const pathname = usePathname() ?? '/';
  const top = useSyncExternalStore(toastPlacementStore.subscribe, toastPlacementStore.getSnapshot, toastPlacementStore.getServerSnapshot);
  const lastId = useRef(0);
  useEffect(() => {
    const newest = toasts[0];
    if (!newest || newest.id <= lastId.current) return;
    lastId.current = newest.id;
    if (!newest.silent) getAudio().playUi(newest.tone === 'error' ? 'ui_error' : 'ui_notify');
  }, [toasts]);

  const inLobby = pathname.startsWith('/lobby') || pathname.startsWith('/join');
  const inGame = pathname.startsWith('/play/');
  const phone = inLobby || inGame ? 'top-[60px]' : 'bottom-[calc(72px+env(safe-area-inset-bottom))]';
  // Desktop: bottom right, lifted above the lobby's CommandBar so it never covers Ready.
  // In a match, keep clear of the 300 px command sidebar (build grid, Leave) on the right.
  // A results card asked for the top (holdToastsTop): its bottom rows hold controls (PIN).
  const desk = `${top ? 'md:top-5 md:bottom-auto' : `${inLobby ? 'md:bottom-24' : 'md:bottom-5'} md:top-auto`} ${inGame ? 'md:right-[316px]' : 'md:right-5'}`;
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-3 ${phone} md:inset-x-auto ${desk} md:w-[380px] md:items-stretch md:px-0`}
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}
