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
      aria-disabled={disabled || undefined}
      data-tone="danger"
      className="hud-btn w-full touch-pan-y overflow-hidden"
    >
      <span
        aria-hidden
        className="absolute inset-0 origin-left bg-[color-mix(in_srgb,var(--err)_45%,transparent)]"
        style={{ transform: `scaleX(${active ? 1 : 0})`, transition: active ? `transform ${HOLD_MS}ms linear` : 'none' }}
      />
      <span className={`relative truncate ${active ? 'text-[var(--text-strong)]' : ''}`}>{confirm.armed ? `Press again to confirm (${confirm.left})` : active ? 'Keep holding' : label}</span>
    </button>
  );
}
