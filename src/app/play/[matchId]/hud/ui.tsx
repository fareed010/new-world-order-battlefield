import type { ButtonHTMLAttributes, ReactNode } from 'react';
import Glyph from '@/app/components/icons/Glyph';

/** The one panel surface of the desktop HUD: about 90% solid, no blur (frame rate and legibility). */
export const PANEL = 'pointer-events-auto border border-[var(--line)] bg-[var(--panel)] text-[var(--text)]';

/** A key hint. Touch screens have no keys to press, so they never show one. */
export function KeyCap({ k, className = '' }: { k: string; className?: string }) {
  return (
    <kbd aria-hidden className={`inline-flex h-4 min-w-4 items-center justify-center border border-current px-0.5 font-mono text-[11px] font-semibold leading-none opacity-80 pointer-coarse:hidden ${className}`}>
      {k}
    </kbd>
  );
}

/** m:ss from whole seconds. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const TONE = {
  plain: 'border-[var(--line-strong)] text-[var(--text)] hover:bg-[var(--panel-raised)] hover:text-[var(--text-strong)]',
  main: 'border-[var(--cta)] text-[var(--cta)] hover:bg-[color-mix(in_srgb,var(--cta)_14%,transparent)]',
  danger: 'border-[var(--err)] text-[var(--err)] hover:bg-[color-mix(in_srgb,var(--err)_14%,transparent)]',
} as const;

/**
 * A HUD button: icon, words, key. `on` is the armed or open state (teal). A control another seat holds
 * stays visible, dimmed, and its tooltip says who holds it.
 */
export function HudButton({
  icon,
  label,
  k,
  on = false,
  tone = 'plain',
  off = false,
  iconOnly = false,
  className = '',
  children,
  ...rest
}: {
  icon?: string;
  label: string;
  k?: string;
  on?: boolean;
  tone?: keyof typeof TONE;
  /** Not usable now: dimmed, still answers a click with the reason. */
  off?: boolean;
  /** The label is for screen readers only. */
  iconOnly?: boolean;
  children?: ReactNode;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  return (
    <button
      type="button"
      aria-disabled={off || undefined}
      aria-keyshortcuts={k}
      className={`flex h-9 min-w-0 items-center justify-center gap-1.5 border px-2 text-[13px] font-medium leading-none transition-colors duration-150 pointer-coarse:h-11 ${
        on ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-[var(--text-strong)]' : off ? 'cursor-not-allowed border-[var(--line)] text-[var(--text-dim)]' : TONE[tone]
      } ${className}`}
      {...rest}
    >
      {icon && <Glyph id={icon} className="h-4 w-4" />}
      <span className={iconOnly ? 'sr-only' : 'flex min-w-0 max-w-full items-center gap-1'}>
        <span className="truncate">{label}</span>
        {k && <KeyCap k={k} />}
      </span>
      {children}
    </button>
  );
}
