'use client';

import './lobby/briefing.css';
import './menu/menu.css';
import ErrorBoundaryView from './shell/ErrorBoundaryView';

/**
 * App-wide error boundary (below the root layout) for pages outside the hub (lobby, invite, game): a
 * render throw, or a stale code chunk after a redeploy (ChunkLoadError), lands here instead of Next's
 * unbranded page. Hub pages have their own boundary inside the nav ((hub)/error.tsx).
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="briefing flex min-h-dvh flex-1 flex-col justify-center p-6">
      <ErrorBoundaryView error={error} retry={retry} />
    </div>
  );
}
