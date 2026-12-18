'use client';

import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { relayStore } from '@/lib/relayClient';
import { PLAY_VS_AI, cancelQuickPlay, isBusy, quickPlay, quickPlayStore } from '@/lib/quickPlay';
import { roomList } from '@/lib/roomList';
import { getProfileSnapshot, getServerProfile, subscribeProfile } from '@/lib/profile';
import { letterKey } from '@/app/audio/muteKey';

const LABEL = {
  idle: 'PLAY',
  connecting: 'Contacting HQ…',
  searching: 'Finding a briefing…',
  joined: 'Deploying…',
  // The sub-line already says 'Uplink offline': a short label stays on one line on phones.
  offline: PLAY_VS_AI,
  error: 'PLAY',
} as const;

function useListCount(enabled: boolean): number | null {
  const snap = useSyncExternalStore(enabled ? roomList.subscribe : noop, roomList.getSnapshot, roomList.getServerSnapshot);
  if (!enabled || snap.status !== 'ready') return null;
  return snap.matches.filter((m) => m.humans < m.maxPlayers).length;
}
const noop = () => () => {};

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

/** Focus is inside a dialog, or a dialog / popover / sheet is open on screen (rendered, not hidden). */
const dialogOpen = (target: EventTarget | null) =>
  (target instanceof Element && target.closest('[role="dialog"], [role="alertdialog"], dialog') !== null) ||
  Array.from(document.querySelectorAll('dialog[open], [role="dialog"], [role="alertdialog"]')).some((el) => el.getClientRects().length > 0);

/**
 * The one PLAY button (docs/player-flows.md 7.1): quick play into the best open briefing, or an offline
 * skirmish when the relay is down (D9). `hero` is the launcher's 72 px button with a status sub-label
 * and the P shortcut; `compact` sits in the nav. Esc or a second click while busy cancels.
 */
export default function PlayButton({ variant = 'hero', shortcut = false, className = '' }: { variant?: 'hero' | 'compact'; shortcut?: boolean; className?: string }) {
  const router = useRouter();
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const open = useListCount(variant === 'hero');
  // Advertise P only while the key works (playtest 7: with single-key shortcuts off in Settings the
  // sub-line still said 'press P' and aria-keyshortcuts was still set).
  const letterShortcuts = useSyncExternalStore(subscribeProfile, () => getProfileSnapshot().prefs.letterShortcuts, () => getServerProfile().prefs.letterShortcuts);
  const hintP = shortcut && letterShortcuts;
  const ref = useRef<HTMLButtonElement>(null);
  const labelId = useId();
  const busy = isBusy(qp.state);
  const offline = relay.status === 'closed' && !busy;
  const label = busy ? LABEL[qp.state] : offline ? LABEL.offline : LABEL.idle;

  const act = () => {
    if (busy) return cancelQuickPlay();
    void quickPlay((url) => router.push(url));
  };

  useEffect(() => {
    if (!shortcut) return;
    const onKey = (e: KeyboardEvent) => {
      // Key repeat (polish loop 27): holding P clicked the now-busy button and cancelled the search.
      if (e.repeat || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || typing(e.target)) return;
      if (letterKey(e) === 'p') {
        // WCAG 2.1.4: single-key shortcuts can be switched off in Settings; and P never fires behind
        // an open dialog, popover or sheet (polish loop 34).
        if (!getProfileSnapshot().prefs.letterShortcuts || dialogOpen(e.target)) return;
        e.preventDefault();
        // P only starts a search; Esc or a click cancels it.
        if (isBusy(quickPlayStore.getSnapshot().state)) return;
        ref.current?.focus();
        ref.current?.click();
      } else if (e.key === 'Escape' && isBusy(quickPlayStore.getSnapshot().state)) cancelQuickPlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shortcut]);

  const sub = busy
    ? 'Esc to cancel'
    : offline
      ? 'Uplink offline · skirmish vs AI'
      : relay.status === 'connecting'
        ? 'Linking to HQ…'
        : // No open briefing (or the list not loaded yet): quick play still joins one that opens first,
          // and only then creates one, so the same wording on every page (playtest 6: Home said
          // "Start a new briefing" while /play said "Quick match").
          open === null || open === 0
          ? 'Quick match · about 1 min'
          : `${open} open briefing${open === 1 ? '' : 's'}`;

  if (variant === 'compact') {
    return (
      <button
        ref={ref}
        type="button"
        onClick={act}
        aria-busy={busy || undefined}
        className={`relative flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-sm bg-[var(--cta)] px-4 font-mono text-[13px] font-bold uppercase tracking-[0.18em] text-[var(--on-cta)] hover:bg-[var(--cta-hover)] ${className}`}
      >
        {busy ? (qp.state === 'connecting' ? 'Linking…' : 'Searching…') : offline ? PLAY_VS_AI : 'Play'}
        {busy && <span aria-hidden className="bf-pulse absolute inset-x-0 bottom-0 h-px bg-[var(--on-cta)]" />}
      </button>
    );
  }

  return (
    <button
      ref={ref}
      type="button"
      onClick={act}
      aria-keyshortcuts={hintP ? 'P' : undefined}
      aria-busy={busy || undefined}
      aria-labelledby={labelId}
      aria-describedby="play-sub"
      className={`bf-ticks relative flex min-h-[72px] w-full flex-col items-center justify-center gap-0.5 rounded-sm bg-[var(--cta)] px-4 py-2.5 text-[var(--on-cta)] sm:px-6 transition-colors duration-150 hover:bg-[var(--cta-hover)] ${className}`}
    >
      <span id={labelId} className="whitespace-nowrap font-mono text-[18px] font-bold uppercase tracking-[0.12em] sm:text-[20px] sm:tracking-[0.18em]">{label}</span>
      <span id="play-sub" className="font-mono text-[11px] uppercase tracking-[0.14em] opacity-75">
        {sub}
        {hintP && !busy && <span className="max-md:hidden"> · press P</span>}
      </span>
      {busy && <span aria-hidden className="bf-pulse absolute inset-x-0 bottom-0 h-px bg-[var(--on-cta)]" />}
    </button>
  );
}
