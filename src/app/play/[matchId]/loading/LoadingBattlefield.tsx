'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { Deploying } from '@/app/menu/Deploying';
import { briefOf } from '@/lib/battleBrief';
import { loadingShare } from './share';

const never = () => () => undefined;

/** The battle that was pressed, else the one this page was opened with. It asks no route: the page's static shell draws this too. */
function coming(): string | null {
  const id = loadingShare.coming() ?? /^\/play\/([^/]+)/.exec(window.location.pathname)?.[1];
  try {
    return id ? decodeURIComponent(id) : null;
  } catch {
    return null;
  }
}

/** The battle's page and code are on their way; what is fought is known already. */
export function LoadingBattlefield() {
  // The server knows no battle: its words are the same for all.
  const here = useSyncExternalStore(never, () => true, () => false);
  const matchId = useMemo(() => (here ? coming() : null), [here]);
  const brief = useMemo(() => (matchId ? briefOf(matchId) : null), [matchId]);
  useEffect(() => {
    if (matchId) loadingShare.reach(matchId, 'page', brief?.mapId);
  }, [matchId, brief]);
  return (
    <div className="absolute inset-0 bg-[var(--bg)]">
      <Deploying brief={brief} />
    </div>
  );
}
