'use client';

import { useRef, type KeyboardEvent } from 'react';

/**
 * The ARIA radiogroup keyboard pattern of Segmented, for radio buttons that keep their own visuals
 * (the skirmish country, alliance mode, map and difficulty tiles): only the checked option (or the
 * first enabled one) is a Tab stop, and the arrow keys move to the next / previous enabled option
 * and press it. Spread `radioProps(i)` onto option i's button, beside its onClick.
 */
export function useRovingRadio<T>(values: readonly T[], value: T, isDisabled?: (v: T) => boolean) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = values.map((v, i) => (isDisabled?.(v) ? -1 : i)).filter((i) => i >= 0);
  const selected = values.indexOf(value);
  const owner = enabled.includes(selected) ? selected : (enabled[0] ?? -1);

  const move = (from: number, dir: 1 | -1) => {
    if (!enabled.length) return;
    const pos = enabled.indexOf(from);
    const next = pos === -1 ? enabled[0] : enabled[(pos + dir + enabled.length) % enabled.length];
    refs.current[next]?.focus();
    // As a click, which is also heard (AudioBinder).
    refs.current[next]?.click();
  };

  return (i: number) => ({
    ref: (el: HTMLButtonElement | null) => {
      refs.current[i] = el;
    },
    tabIndex: i === owner ? 0 : -1,
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        move(i, 1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        move(i, -1);
      }
    },
  });
}
