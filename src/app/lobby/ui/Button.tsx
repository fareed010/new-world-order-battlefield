'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--cta)] text-[var(--on-cta)] font-semibold hover:bg-[var(--cta-hover)] border border-transparent',
  secondary:
    'border border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text-strong)] hover:border-[var(--accent)]',
  outline: 'border border-[var(--accent)] text-[var(--accent)] hover:bg-[color-mix(in_srgb,var(--accent)_8%,transparent)] font-semibold',
  ghost: 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)] hover:bg-[rgba(148,163,184,0.08)]',
  danger: 'border border-[var(--err-line)] bg-[var(--err-bg)] text-[var(--err)] hover:border-[var(--err)] font-semibold',
};

export interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> {
  variant?: ButtonVariant;
  size?: 'md' | 'lg' | 'sm';
  busy?: boolean;
  busyText?: ReactNode;
  /** Native disabled: only while an action is pending. */
  disabled?: boolean;
  /** Unavailable but still focusable (reason via aria-describedby). */
  unavailable?: boolean;
  /** Called instead of onClick when an unavailable button is clicked (to say why). */
  onUnavailable?: () => void;
}

/**
 * Lobby button. `unavailable` uses aria-disabled so the control stays focusable and its reason can be
 * read; clicks are swallowed. Native `disabled` is used only while pending (`busy`).
 */
const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', busy, busyText, disabled, unavailable, onUnavailable, className = '', children, onClick, type = 'button', ...rest },
  ref,
) {
  const sizing =
    size === 'lg' ? 'min-h-[52px] px-5 text-[15px]' : size === 'sm' ? 'min-h-[44px] px-3 text-[13px]' : 'min-h-[44px] px-4 text-sm';
  const off = unavailable || busy || disabled;
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-disabled={off ? true : undefined}
      aria-busy={busy || undefined}
      onClick={(e) => {
        if (unavailable) {
          e.preventDefault();
          onUnavailable?.();
          return;
        }
        onClick?.(e);
      }}
      className={`inline-flex items-center justify-center gap-2 rounded-sm transition-colors duration-[120ms] ${sizing} ${VARIANTS[variant]} ${
        off ? 'cursor-not-allowed opacity-55 hover:bg-inherit' : ''
      } ${className}`}
      {...rest}
    >
      {busy && busyText ? busyText : children}
    </button>
  );
});

export default Button;
