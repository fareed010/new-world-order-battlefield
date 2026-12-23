import type { ReactNode } from 'react';

/** Section label. */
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
    <Tag id={id} className={`menu-label ${className}`}>
      {children}
    </Tag>
  );
}
