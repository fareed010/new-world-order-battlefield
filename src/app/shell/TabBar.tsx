'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS } from './navItems';
import NavIcon from './NavIcons';

/**
 * Phone tab bar (< md): five equal cells, 64 px plus the safe area. The centre cell (Play) is a
 * squared "launch key" with an amber outline, not a fill: amber fills stay for real CTAs.
 */
export default function TabBar() {
  const pathname = usePathname() ?? '/';
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--panel-solid)] pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid h-16 grid-cols-5">
        {NAV_ITEMS.map((item) => {
          const active = item.match(pathname);
          const key = item.icon === 'play';
          return (
            <li key={item.href} className="flex">
              <Link
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-1 flex-col items-center justify-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
                  active ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {active && <span aria-hidden className="absolute inset-x-3 top-0 h-0.5 bg-[var(--accent)]" />}
                {key ? (
                  <span className="flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-sm border border-[var(--cta)] text-[var(--cta)]">
                    <NavIcon id={item.icon} className="h-[20px] w-[20px]" />
                    <span className="text-[10px] leading-none">{item.label}</span>
                  </span>
                ) : (
                  <>
                    <NavIcon id={item.icon} />
                    <span>{item.label}</span>
                  </>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
