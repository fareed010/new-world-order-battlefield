'use client';

import { useEffect, useState } from 'react';

/**
 * A two-step confirm: arm() starts a visible countdown of `seconds`; it disarms itself at 0, and Esc
 * disarms it (capture phase, before the battlefield's own Esc, so it does not also clear the
 * selection). `enabled` false treats it as never armed (and Esc is left alone).
 */
export function useArmedConfirm(seconds: number, enabled = true): { armed: boolean; left: number; arm: () => void; disarm: () => void } {
  // Seconds left while armed; 0 = not armed.
  const [left, setLeft] = useState(0);
  const ticking = left > 0;
  useEffect(() => {
    if (!ticking) return;
    const id = setTimeout(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(id);
  }, [ticking, left]);
  const armed = ticking && enabled;
  useEffect(() => {
    if (!armed) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      setLeft(0);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [armed]);
  return { armed, left, arm: () => setLeft(seconds), disarm: () => setLeft(0) };
}
