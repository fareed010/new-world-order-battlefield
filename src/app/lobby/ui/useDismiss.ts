'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Light dismiss for a lobby popover (polish loop 43). `ref` wraps the toggle and the popover: while
 * `open`, a pointerdown outside it closes the popover, and Escape (wherever focus is, the toggle
 * included) closes it and puts focus back on the toggle (the first [aria-expanded] inside `ref`).
 */
export function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>): void {
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const root = ref.current;
      if (root && e.target instanceof Node && !root.contains(e.target)) closeRef.current();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      closeRef.current();
      ref.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, ref]);
}
