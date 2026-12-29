'use client';

import { useCallback, useRef, type ReactNode } from 'react';
import Backdrop from '@/app/menu/Backdrop';
import { Hints } from '@/app/menu/chrome';
import { useSteering } from '@/app/menu/useSteering';
import LiveRegion from '../ui/LiveRegion';

/** Header, main area, the optional sticky CommandBar and live regions (toasts: the app-wide ToastHost). */
export default function LobbyShell({
  backdrop,
  topBar,
  strip,
  children,
  commandBar,
  inert,
  statusLink,
  fill,
}: {
  /** The Earth, behind the whole page; on a phone or tablet a band above the content. Without it, a picture of the nation's base. */
  backdrop?: ReactNode;
  topBar: ReactNode;
  strip?: ReactNode;
  children: ReactNode;
  commandBar?: ReactNode;
  inert?: boolean;
  /** Room screens: offer a skip link to the sticky status / Ready bar. */
  statusLink?: boolean;
  /** Room screens: on desktop the page is exactly one viewport tall and the columns scroll. */
  fill?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  // On a phone the notices stand under it (toasts/ToastHost.tsx).
  const stripRef = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const page = document.documentElement.style;
    const sizes = new ResizeObserver(() => page.setProperty('--lobby-strip', `${el.offsetHeight}px`));
    sizes.observe(el);
    return () => {
      sizes.disconnect();
      page.removeProperty('--lobby-strip');
    };
  }, []);
  const device = useSteering(root, { anyKey: null });
  return (
    <div ref={root} className={`lobby relative flex min-h-dvh flex-1 flex-col ${fill ? 'lg:h-dvh lg:max-h-dvh lg:overflow-hidden' : ''}`}>
      <nav aria-label="Skip links" className="contents">
        <a
          href="#lobby-main"
          className="sr-only z-50 rounded-sm bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:px-4 focus:py-3"
        >
          Skip to content
        </a>
        {statusLink && (
          <a
            href="#lobby-status"
            className="sr-only z-50 rounded-sm bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:px-4 focus:py-3"
          >
            Skip to your status and Ready
          </a>
        )}
      </nav>
      {backdrop ?? (
        <>
          <Backdrop />
          <div aria-hidden className="menu-dim" />
        </>
      )}
      {topBar}
      {/* In front of the Earth, which is painted over whatever has no place of its own. */}
      {strip && (
        <div ref={stripRef} className="relative z-10">
          {strip}
        </div>
      )}
      <main
        id="lobby-main"
        tabIndex={-1}
        inert={inert || undefined}
        aria-disabled={inert || undefined}
        className={`relative mx-auto flex w-full flex-1 flex-col px-[var(--edge)] pb-4 focus:outline-none ${backdrop ? 'pointer-events-none pt-[176px] *:pointer-events-auto max-lg:short:pt-4 lg:pt-4' : 'pt-4'} ${fill ? 'lg:min-h-0 lg:pb-0' : ''} ${inert ? 'opacity-50' : ''}`}
      >
        {children}
      </main>
      {commandBar}
      <Hints device={device} canGoBack sound={false} />
      <LiveRegion />
    </div>
  );
}
