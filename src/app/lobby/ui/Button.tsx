'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'menu-act-main',
  secondary: '',
  outline: '',
  ghost: 'menu-act-bare',
  danger: 'menu-act-danger',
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
  const sizing = size === 'lg' ? 'lobby-go' : size === 'sm' ? 'menu-act-small' : '';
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
      className={`menu-act gap-2 ${sizing} ${VARIANTS[variant]} ${className}`}
      {...rest}
    >
      {busy && busyText ? busyText : children}
    </button>
  );
});

export default Button;
