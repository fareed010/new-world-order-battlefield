'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { getAudio } from '@/app/audio/engine';
import Toast from '@/app/lobby/ui/Toast';
import { toastPlacementStore, toastStore } from './toastStore';

/**
 * The toast stack (docs/player-flows.md 7.7): newest on top, at most 3, polite live region. Bottom
 * right on desktop; on phones above the hub TabBar; under the plate in the main menu; and at the top in the lobby (its CommandBar owns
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
  // The main menu's lower edge holds its words and the mission: toasts go under the commander's plate.
  const inMenu = pathname === '/';
  const phone = inLobby ? 'top-[60px]' : inMenu ? 'top-[76px]' : 'bottom-[calc(72px+env(safe-area-inset-bottom))]';
  // Desktop: bottom right; in the lobby over the Earth between the columns, above the CommandBar: at the right it
  // covered the chat box.
  const place = `inset-x-0 items-center px-3 ${phone} md:w-[380px] ${inLobby ? 'md:inset-x-0 md:mx-auto' : 'md:inset-x-auto md:right-5'} md:items-stretch md:px-0 ${inMenu ? 'md:top-[120px] short:md:top-[64px]' : top ? 'md:top-5 md:bottom-auto' : `${inLobby ? 'md:bottom-24' : 'md:bottom-5'} md:top-auto`}`;
  // In a match the bottom edge holds the commands at every size, so toasts go under the top row: across
  // an upright phone, on the left of a sideways one (its Build sheet is on the right), and on a wide
  // window beside the Players drawer when that is open (--hud-toast-right, set by GameCanvas).
  // A results card asked for the top (holdToastsTop): its bottom rows hold controls (PIN).
  const placeInGame = `inset-x-0 top-[60px] items-center px-3 short:right-1/2 wide:left-auto wide:w-[380px] wide:items-stretch wide:px-0 ${top ? 'wide:top-5 wide:right-5' : 'wide:top-[124px] wide:right-[var(--hud-toast-right,12px)]'}`;
  return (
    <div
      aria-live="polite"
      className={`pointer-events-none fixed z-[60] flex flex-col gap-2 ${inGame ? placeInGame : place}`}
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}
