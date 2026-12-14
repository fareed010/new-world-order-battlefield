'use client';

import type { ReactNode } from 'react';

/** An error line under the control that caused it. `alert` only right after a user action. */
export default function InlineError({
  id,
  title,
  children,
  tone = 'error',
  alert = true,
  action,
}: {
  id?: string;
  title?: string;
  children: ReactNode;
  tone?: 'error' | 'warning' | 'info';
  alert?: boolean;
  action?: ReactNode;
}) {
  const tones = {
    error: 'border-[var(--err-line)] bg-[var(--err-bg)] text-[var(--err)]',
    warning: 'border-[rgba(251,191,36,0.35)] bg-[var(--warn-bg)] text-[var(--warn)]',
    info: 'border-[rgba(125,211,252,0.35)] bg-[var(--info-bg)] text-[var(--info)]',
  };
  const glyph = tone === 'error' ? '⊘' : tone === 'warning' ? '⚠' : 'ℹ';
  return (
    <div
      id={id}
      role={alert ? 'alert' : undefined}
      className={`flex flex-wrap items-start gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-[13px] leading-snug ${tones[tone]}`}
    >
      <span aria-hidden>{glyph}</span>
      <span className="min-w-0 flex-1">
        {title && <strong className="mr-1 font-semibold">{title}.</strong>}
        <span className="text-[var(--text)]">{children}</span>
      </span>
      {action}
    </div>
  );
}
