'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { getAudio } from '@/app/audio/engine';
import Toast from '@/app/lobby/ui/Toast';
import { toastPlacementStore, toastStore } from './toastStore';

/**
 * The toast stack (docs/player-flows.md 7.7): newest on top, at most 3, polite live region. In
 * the menus they go under the commander's plate at the upper right; in the lobby to the top (its CommandBar owns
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

  // An open panel (a modal dialog) lies over the whole page, and only what is shown after it lies over the panel.
  const stack = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = stack.current;
    if (!el) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (toasts.length > 0 && document.querySelector('dialog:modal')) el.showPopover();
  }, [toasts]);

  // Where the focus was before it went to a toast: it goes back there when that toast is gone, not to the top of the page.
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!from.current || document.activeElement !== document.body) return;
    from.current.focus({ preventScroll: true });
    from.current = null;
  }, [toasts]);

  const inLobby = pathname.startsWith('/lobby');
  const inGame = pathname.startsWith('/play/');
  // In the menus the lower edge holds the words, the mission or a page's main action. In the lobby, on a desktop, over the
  // Earth between the columns, above the CommandBar: at the right it covered the chat box. On a phone under the line that says
  // how long the others still wait (LobbyShell's strip).
  const place = inLobby
    ? `inset-x-0 top-[calc(60px+var(--lobby-strip,0px))] mx-auto items-center px-3 md:w-[380px] md:items-stretch md:px-0 ${top ? 'md:top-5' : 'md:bottom-24 md:top-auto'}`
    : 'inset-x-0 top-[76px] items-center px-3 md:left-auto md:right-5 md:top-[120px] md:w-[380px] md:items-stretch md:px-0 short:md:top-[64px]';
  // In a match the bottom edge holds the commands at every size, so toasts go under the top row: across
  // an upright phone, on the left of a sideways one (its Build sheet is on the right), and on a wide
  // window beside the Players drawer when that is open (--hud-toast-right, set by GameCanvas).
  // A results card asked for the top (holdToastsTop): its bottom rows hold controls (PIN).
  const placeInGame = `inset-x-0 top-[60px] items-center px-3 short:right-1/2 wide:left-auto wide:w-[380px] wide:items-stretch wide:px-0 ${top ? 'wide:top-5 wide:right-5' : 'wide:top-[124px] wide:right-[var(--hud-toast-right,12px)]'}`;
  return (
    <div
      ref={stack}
      popover="manual"
      data-toasts
      aria-live="polite"
      onFocus={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) from.current = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null;
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) from.current = null;
      }}
      className={`pointer-events-none fixed bottom-auto z-[60] flex h-auto w-auto flex-col gap-2 overflow-visible bg-transparent text-inherit ${inGame ? placeInGame : place}`}
    >
      {toasts.map((t) => (
        <Toast key={t.id} toast={t} />
      ))}
    </div>
  );
}
