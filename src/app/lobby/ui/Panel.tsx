import type { ReactNode } from 'react';
import Stencil from './Stencil';

/** Framed briefing panel with corner ticks and an optional stencil header. */
export default function Panel({
  title,
  titleId,
  actions,
  children,
  className = '',
  as: Tag = 'section',
  labelledBy,
}: {
  title?: ReactNode;
  titleId?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div';
  labelledBy?: string;
}) {
  return (
    <Tag
      aria-labelledby={labelledBy ?? (title && titleId ? titleId : undefined)}
      className={`bf-ticks flex flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-3 sm:p-4 ${className}`}
    >
      {(title || actions) && (
        <div className="flex min-h-6 flex-wrap items-center justify-between gap-2">
          {title && (
            <Stencil as="h2" id={titleId}>
              {title}
            </Stencil>
          )}
          {actions}
        </div>
      )}
      {children}
    </Tag>
  );
}
