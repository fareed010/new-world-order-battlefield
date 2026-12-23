'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { useNationChoice } from '@/app/home/useNationChoice';
import { graphics } from '@/app/play/[matchId]/game/graphics';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { showPictures, type PanelId } from './boot';
import { usePanel } from './panels';
import { isMenuNation } from './scene/posters';
import { directScene, showScene, type SceneUse } from './stage';
import { useHydrated } from './useHydrated';

/** Pages whose panel leaves nearly nothing of the scene to see. */
const WIDE = ['/matches', '/profile'];

function useOf(path: string, panel: PanelId | null): SceneUse {
  if (path === '/skirmish' || (path === '/' && (panel === 'battlefield' || panel === 'campaign'))) return 'earth';
  // A battle's own dead ends (/play/CODE) and the lobby want no more than a picture.
  return WIDE.includes(path) || path.startsWith('/play/') || path === '/lobby' ? 'covered' : 'live';
}

/**
 * What stands behind every menu page: the nation's forward base, live where the machine can, a picture of it at once. It
 * belongs to the pages' common frame, so it goes on while they change. Until React knows this device the boot script's
 * picture shows.
 */
export default function Backdrop() {
  const host = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  const path = usePathname() ?? '/';
  const use = useOf(path, usePanel());
  const [nation] = useNationChoice();
  const calm = useReducedMotion();
  const choice = useSyncExternalStore(graphics.subscribe, graphics.get, () => graphics.initial);

  useEffect(() => {
    if (!hydrated || !isMenuNation(nation)) return;
    showPictures(nation);
    directScene(nation, use);
  }, [hydrated, nation, use]);
  // `calm` is read by the scene itself: a change of it builds another one.
  useEffect(() => (hydrated && host.current ? showScene(host.current, choice) : undefined), [hydrated, choice, calm]);

  return (
    <div aria-hidden data-use={use} className="menu-backdrop">
      <div className="menu-still" />
      <div ref={host} className="menu-scene" />
    </div>
  );
}
