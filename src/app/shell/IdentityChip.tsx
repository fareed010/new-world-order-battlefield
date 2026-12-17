'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { saveProfile } from '@/lib/profile';
import Insignia from '@/app/identity/Insignia';
import CallSignInput from '@/app/identity/CallSignInput';
import { useProfile } from '@/app/identity/useProfile';

/** Insignia + call sign; a popover renames it or opens the insignia editor (/profile). */
export default function IdentityChip() {
  const profile = useProfile();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current || root.current.contains(e.target as Node)) return;
      // Blur first so the call sign input commits its draft while still attached: closing unmounts
      // it before the click moves focus, and a detached node's blur never reaches React (polish loop 64).
      const active = document.activeElement;
      if (active instanceof HTMLElement && root.current.contains(active)) active.blur();
      setOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open]);
  return (
    <div
      ref={root}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          // Back to the chip, as the audio popover does (playtest 9: focus fell to <body>).
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        title={profile.callSign}
        className="flex h-9 shrink-0 items-center gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-1 hover:border-[var(--accent)] 2xl:pr-2.5"
      >
        <Insignia callSign={profile.callSign} emblem={profile.emblem} size={24} />
        {/* The call sign shows on the widest bars only; the insignia (and the tooltip) stand in below. */}
        <span className="hidden max-w-[10ch] truncate font-mono 2xl:inline text-[12px] font-semibold uppercase tracking-[0.1em] text-[var(--text-strong)]" suppressHydrationWarning>
          {profile.callSign}
        </span>
        <span className="sr-only">Your call sign: change it</span>
      </button>
      {open && (
        <div role="dialog" aria-label="Your identity" className="bf-ticks absolute right-0 top-full z-50 mt-2 flex w-72 flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] p-3 shadow-md shadow-black/40">
          <CallSignInput value={profile.callSign} onCommit={(callSign) => saveProfile({ callSign })} autoFocus compact />
          <Link href="/profile" onClick={() => setOpen(false)} className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
            Edit insignia →
          </Link>
        </div>
      )}
    </div>
  );
}
