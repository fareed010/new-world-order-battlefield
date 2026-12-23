'use client';

import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  disabledReason?: string;
}

/** Radiogroup with roving tabindex (arrow keys move and select). `card` renders stacked cards. */
export default function Segmented<T extends string>({
  label,
  labelledBy,
  value,
  options,
  onChange,
  layout = 'row',
  disabled,
  id,
  size = 'md',
}: {
  label?: string;
  labelledBy?: string;
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (v: T) => void;
  layout?: 'row' | 'card';
  disabled?: boolean;
  id?: string;
  size?: 'md' | 'sm';
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const enabled = options.map((o, i) => (!o.disabled && !disabled ? i : -1)).filter((i) => i >= 0);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));
  const tabIndexOwner = enabled.includes(selectedIndex) ? selectedIndex : (enabled[0] ?? selectedIndex);

  const move = (from: number, dir: 1 | -1) => {
    if (!enabled.length) return;
    const pos = enabled.indexOf(from);
    const next = enabled[(pos + dir + enabled.length) % enabled.length] ?? enabled[0];
    refs.current[next]?.focus();
    onChange(options[next].value);
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      move(i, 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(i, -1);
    }
  };

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      className={layout === 'row' ? 'flex flex-wrap gap-1 rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] p-1' : 'grid gap-2'}
    >
      {options.map((o, i) => {
        const checked = o.value === value;
        const off = disabled || o.disabled;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-disabled={off || undefined}
            title={o.disabledReason}
            tabIndex={i === tabIndexOwner ? 0 : -1}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => !off && onChange(o.value)}
            className={
              layout === 'row'
                ? // Grow to share the row, but never shrink below the label (wrapped rows stay readable).
                  `min-h-[44px] flex-[1_0_auto] whitespace-nowrap rounded-sm px-3 text-[13px] font-semibold transition-colors ${size === 'sm' ? 'min-w-[64px]' : ''} ${
                    checked
                      ? 'bg-[color-mix(in_srgb,var(--accent)_12%,transparent)] text-[var(--accent)] shadow-[inset_0_0_0_1px_var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                  } ${off ? 'cursor-not-allowed opacity-50' : ''}`
                : `flex min-h-[44px] flex-col items-start gap-0.5 rounded-sm border p-3 text-left transition-colors ${
                    checked
                      ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_7%,transparent)]'
                      : 'border-[var(--line-strong)] bg-[var(--panel-raised)] hover:border-[var(--accent)]'
                  } ${off ? 'cursor-not-allowed opacity-50' : ''}`
            }
          >
            {layout === 'card' ? (
              <>
                <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-[var(--text-strong)]">
                  {o.label}
                  {checked && (
                    <span aria-hidden className="text-[var(--accent)]">
                      ✓
                    </span>
                  )}
                </span>
                {o.description && <span className="text-xs leading-snug text-[var(--text-muted)]">{o.description}</span>}
                {off && o.disabledReason && <span className="text-xs text-[var(--warn)]">{o.disabledReason}</span>}
              </>
            ) : (
              o.label
            )}
          </button>
        );
      })}
    </div>
  );
}
