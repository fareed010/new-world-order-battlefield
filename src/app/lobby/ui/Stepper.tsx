'use client';

import type { KeyboardEvent } from 'react';

/** −/+ number control (role=spinbutton; Up/Down/Home/End keys). */
export default function Stepper({
  id,
  label,
  value,
  min,
  max,
  onChange,
  describedBy,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  describedBy?: string;
  disabled?: boolean;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const step = (d: number) => {
    const next = clamp(value + d);
    if (next !== value && !disabled) onChange(next);
  };
  const onKey = (e: KeyboardEvent) => {
    const map: Record<string, () => void> = {
      ArrowUp: () => step(1),
      ArrowRight: () => step(1),
      ArrowDown: () => step(-1),
      ArrowLeft: () => step(-1),
      Home: () => !disabled && value !== min && onChange(min),
      End: () => !disabled && value !== max && onChange(max),
    };
    const fn = map[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };
  const btn =
    'flex h-11 w-11 items-center justify-center rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] text-lg text-[var(--text-strong)] hover:border-[var(--accent)] aria-disabled:cursor-not-allowed aria-disabled:opacity-40';
  return (
    <div className="flex items-center gap-2">
      <button type="button" tabIndex={-1} aria-hidden className={btn} aria-disabled={disabled || value <= min} onClick={() => step(-1)}>
        −
      </button>
      <div
        id={id}
        role="spinbutton"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-describedby={describedBy}
        aria-disabled={disabled || undefined}
        onKeyDown={onKey}
        className="flex h-11 min-w-12 items-center justify-center rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] px-2 font-mono text-lg tabular-nums text-[var(--text-strong)]"
      >
        {value}
      </div>
      <button type="button" tabIndex={-1} aria-hidden className={btn} aria-disabled={disabled || value >= max} onClick={() => step(1)}>
        +
      </button>
    </div>
  );
}
