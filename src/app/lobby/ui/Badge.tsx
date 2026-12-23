import type { ReactNode } from 'react';

export type BadgeTone = 'ok' | 'warn' | 'err' | 'info' | 'accent' | 'slate' | 'ai' | 'closed' | 'cta';

const TONES: Record<BadgeTone, string> = {
  ok: 'text-[var(--ok)]',
  warn: 'text-[var(--warn)]',
  err: 'text-[var(--err)]',
  info: 'text-[var(--info)]',
  accent: 'text-[var(--cta)]',
  slate: 'text-[var(--text-muted)]',
  ai: 'text-[var(--ai)]',
  closed: 'text-[var(--closed)]',
  cta: 'text-[var(--cta)]',
};

/** How something stands: glyph + word (never colour alone). */
export default function Badge({
  tone = 'slate',
  glyph,
  children,
  title,
  className = '',
}: {
  tone?: BadgeTone;
  glyph?: ReactNode;
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap lobby-word ${TONES[tone]} ${className}`}
    >
      {glyph && <span aria-hidden>{glyph}</span>}
      {children}
    </span>
  );
}
