'use client';

import { useEffect, useRef, useState } from 'react';
import { useArmedConfirm } from '../useArmedConfirm';

/** Long enough that a stray click or a brushed thumb never completes it. */
const HOLD_MS = 1200;
/** Keyboard and assistive tech: seconds in which the second press confirms. */
const CONFIRM_S = 5;

/**
 * An action that cannot be undone: press and hold until the bar fills. Letting go early cancels.
 * A click with no pointer behind it (keyboard, screen reader) asks for a second press instead.
 */
export default function HoldButton({ label, disabled = false, onDone, describedBy }: { label: string; disabled?: boolean; onDone: () => void; describedBy?: string }) {
  const [holding, setHolding] = useState(false);
  const confirm = useArmedConfirm(CONFIRM_S, !disabled);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });
  const active = holding && !disabled;
  useEffect(() => {
    if (!active) return;
    const id = setTimeout(() => {
      setHolding(false);
      done.current();
    }, HOLD_MS);
    return () => clearTimeout(id);
  }, [active]);
  const release = () => setHolding(false);
  return (
    <button
      type="button"
      disabled={disabled}
      aria-describedby={describedBy}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // A touch stays captured by the button, so sliding off it would never fire pointerleave.
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        setHolding(true);
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onKeyDown={(e) => {
        // Holding Enter repeats the click: the second press has to be a real one.
        if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.detail !== 0) return;
        if (!confirm.armed) return confirm.arm();
        confirm.disarm();
        onDone();
      }}
      className="relative h-9 w-full touch-pan-y select-none overflow-hidden border border-[var(--err)] px-2 text-[13px] font-medium text-[var(--err)] hover:bg-[color-mix(in_srgb,var(--err)_14%,transparent)] disabled:cursor-not-allowed disabled:border-[var(--line)] disabled:bg-transparent disabled:text-[var(--text-dim)] pointer-coarse:h-11"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-full origin-left bg-[color-mix(in_srgb,var(--err)_45%,transparent)]"
        style={{ transform: `scaleX(${active ? 1 : 0})`, transition: active ? `transform ${HOLD_MS}ms linear` : 'none' }}
      />
      <span className="relative">{confirm.armed ? `Press again to confirm (${confirm.left})` : active ? 'Keep holding' : label}</span>
    </button>
  );
}
