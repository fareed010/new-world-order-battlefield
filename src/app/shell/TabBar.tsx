'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS } from './navItems';
import NavIcon from './NavIcons';

/**
 * Phone tab bar (< md): equal cells, 64 px plus the safe area, or one line of 44 px on a phone held sideways (--tabbar).
 */
export default function TabBar() {
  const pathname = usePathname() ?? '/';
  // The main menu is its own way around.
  if (pathname === '/') return null;
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel-solid)] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid h-[var(--tabbar)] grid-cols-4">
        {NAV_ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <li key={item.href} className="flex">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-1 flex-col items-center justify-center gap-1 short:flex-row short:gap-2 text-[12px] font-semibold ${
                  active ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {active && <span aria-hidden className="absolute inset-x-3 top-0 h-0.5 bg-[var(--accent)]" />}
                <NavIcon id={item.icon} />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
