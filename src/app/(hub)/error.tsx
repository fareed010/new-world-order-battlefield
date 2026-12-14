'use client';

import ErrorBoundaryView from '../shell/ErrorBoundaryView';

/**
 * Hub error boundary: sits inside the hub layout, so the top nav, the TabBar and the sound button
 * stay on screen and the player can move on (playtest 3).
 */
export default function HubError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorBoundaryView error={error} retry={retry} />;
}
