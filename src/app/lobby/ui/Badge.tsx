import type { ReactNode } from 'react';

export type BadgeTone = 'ok' | 'warn' | 'err' | 'info' | 'accent' | 'slate' | 'ai' | 'closed' | 'cta';

const TONES: Record<BadgeTone, string> = {
  ok: 'text-[var(--ok)] border-[rgba(74,222,128,0.35)] bg-[rgba(74,222,128,0.08)]',
  warn: 'text-[var(--warn)] border-[rgba(251,191,36,0.35)] bg-[var(--warn-bg)]',
  err: 'text-[var(--err)] border-[var(--err-line)] bg-[var(--err-bg)]',
  info: 'text-[var(--info)] border-[rgba(125,211,252,0.35)] bg-[var(--info-bg)]',
  accent: 'text-[var(--accent)] border-[rgba(45,212,191,0.4)] bg-[rgba(45,212,191,0.08)]',
  slate: 'text-[var(--text-muted)] border-[var(--line-strong)] bg-[var(--panel-raised)]',
  ai: 'text-[var(--ai)] border-[var(--line-strong)] bg-[var(--panel-raised)]',
  closed: 'text-[var(--closed)] border-[rgba(165,180,252,0.35)] bg-[rgba(165,180,252,0.06)]',
  cta: 'text-[var(--cta)] border-[rgba(242,181,68,0.4)] bg-[rgba(242,181,68,0.08)]',
};

/** Status chip: glyph + word (never colour alone). */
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
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 font-mono text-[12px] font-semibold uppercase tracking-[0.04em] ${TONES[tone]} ${className}`}
    >
      {glyph && <span aria-hidden>{glyph}</span>}
      {children}
    </span>
  );
}
