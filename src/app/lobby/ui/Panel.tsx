import type { ReactNode } from 'react';
import Stencil from './Stencil';

/** A dark plate of the room with an optional heading. */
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
      className={`lobby-plate ${className}`}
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
