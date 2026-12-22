import type { ReactNode } from 'react';
import '../lobby/briefing.css';
import AppNav from './AppNav';
import TabBar from './TabBar';
import SkipLink from './SkipLink';

/**
 * The hub shell (briefing tokens, top nav, bottom TabBar) for pages outside the (hub) route group that
 * still need a way home: the 404 page and the dead-end /play/<code> screens.
 */
export default function HubFrame({ children }: { children: ReactNode }) {
  return (
    <div className="briefing hub flex min-h-dvh flex-1 flex-col">
      <SkipLink />
      <AppNav />
      <main id="content" tabIndex={-1} className="flex flex-1 flex-col pb-[calc(var(--tabbar)+env(safe-area-inset-bottom))] focus:outline-none md:pb-0">
        {children}
      </main>
      <TabBar />
    </div>
  );
}
