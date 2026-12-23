import type { ReactNode } from 'react';

/** One matter on a menu page, under its own heading. `id` can be linked to; the heading is `<id>-title`. */
export default function Section({ id, title, aside, className = '', children }: { id: string; title: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`menu-section ${className}`}>
      <div className="menu-section-head">
        <h2 id={`${id}-title`}>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
