import type { ReactNode } from 'react';

/** Mono uppercase section label. */
export default function Stencil({
  children,
  as: Tag = 'span',
  id,
  className = '',
}: {
  children: ReactNode;
  as?: 'span' | 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'legend';
  id?: string;
  className?: string;
}) {
  return (
    <Tag id={id} className={`font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] ${className}`}>
      {children}
    </Tag>
  );
}
