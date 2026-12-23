import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * A dead end or an error in the menus' look (menu/menu.css, under a `.briefing` ancestor for its tokens): the error
 * boundaries, the 404 page, an invitation that failed and the battles that are over.
 */
export function ErrorCard({
  kicker,
  title,
  tone,
  children,
  actions,
}: {
  kicker: string;
  title: ReactNode;
  tone: 'err' | 'warn';
  children: ReactNode;
  actions: ReactNode;
}) {
  return (
    <section role={tone === 'err' ? 'alert' : undefined} data-tone={tone} className="menu-message">
      <p className="menu-label">{kicker}</p>
      <h1>{title}</h1>
      <div className="menu-message-text">{children}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </section>
  );
}

export const errorBtn = { primary: 'menu-act menu-act-main', outline: 'menu-act menu-act-plain' };

export function HqLink({ primary = false }: { primary?: boolean }) {
  return (
    <Link href="/" className={primary ? errorBtn.primary : errorBtn.outline}>
      Main menu
    </Link>
  );
}

/** A render error, or a stale code chunk after a redeploy (Reload fetches fresh chunks). */
export { isChunkError } from './chunkError';
