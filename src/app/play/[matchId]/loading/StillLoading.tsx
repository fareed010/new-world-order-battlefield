'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { HudNote, Meter } from '../hud/ui';
import { tellArrivals } from './arrivals';
import { loadingShare } from './share';

/** Beside the view buttons of a phone, over the loading picture once the buttons are up (LoadingScreen `behind`): what is still coming, and how far it is. */
export function StillLoading() {
  const share = useSyncExternalStore(loadingShare.subscribe, loadingShare.get, () => 0);
  const [words, setWords] = useState('Loading the battlefield');
  useEffect(() => tellArrivals(setWords), []);
  return (
    <HudNote role="status" tone="main" className="max-w-[calc(100%-96px)] self-start md:max-w-full md:self-auto">
      {words}. Your orders work already.
      <Meter share={share} className="mt-2 w-full" />
    </HudNote>
  );
}
