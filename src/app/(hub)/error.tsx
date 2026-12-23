'use client';

import ErrorBoundaryView from '../shell/ErrorBoundaryView';
import { CardScreen } from '../shell/Screen';

/** The menus' error boundary: inside their layout, so the scene, the sound button and the way back stay (playtest 3). */
export default function HubError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <CardScreen>
      <ErrorBoundaryView error={error} retry={retry} />
    </CardScreen>
  );
}
