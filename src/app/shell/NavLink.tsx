'use client';

import Link from 'next/link';
import type { NavItem } from './navItems';

/** Desktop nav link: mono uppercase; the active one gets a 2 px teal underline and aria-current. */
export default function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return (
    <Link
      href={item.href}
      aria-current={active ? 'page' : undefined}
      className={`relative flex h-14 items-center whitespace-nowrap px-2 font-mono lg:px-3 text-[12px] font-semibold uppercase tracking-[0.14em] transition-colors duration-150 ${
        active ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
      }`}
    >
      {item.label}
      {active && <span aria-hidden className="absolute inset-x-2 bottom-0 h-0.5 bg-[var(--accent)] lg:inset-x-3" />}
    </Link>
  );
}
