'use client';

import type { ReactNode } from 'react';
import LiveRegion from '../ui/LiveRegion';
import Toast from '../ui/Toast';

/** Header, main area, the optional sticky CommandBar, live regions and the toast host. */
export default function LobbyShell({
  topBar,
  strip,
  children,
  commandBar,
  inert,
  statusLink,
  fill,
}: {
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
  return (
    <div className={`flex min-h-dvh flex-1 flex-col ${fill ? 'lg:h-dvh lg:max-h-dvh lg:overflow-hidden' : ''}`}>
      <nav aria-label="Skip links" className="contents">
        <a
          href="#lobby-main"
          className="sr-only z-50 rounded-md bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:px-4 focus:py-3"
        >
          Skip to content
        </a>
        {statusLink && (
          <a
            href="#lobby-status"
            className="sr-only z-50 rounded-md bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2 focus:px-4 focus:py-3"
          >
            Skip to your status and Ready
          </a>
        )}
      </nav>
      {topBar}
      {strip}
      <main
        id="lobby-main"
        tabIndex={-1}
        inert={inert || undefined}
        aria-disabled={inert || undefined}
        className={`mx-auto flex w-full max-w-[1360px] flex-1 flex-col px-3 py-4 sm:px-6 focus:outline-none ${fill ? 'lg:min-h-0 lg:pb-0' : ''} ${inert ? 'opacity-50' : ''}`}
      >
        {children}
      </main>
      {commandBar}
      <LiveRegion />
      <Toast />
    </div>
  );
}
