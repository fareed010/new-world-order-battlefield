'use client';

import { useEffect, useRef } from 'react';
import { createMenuScene, isMenuNation, type MenuScene } from './index';
import { POSTERS } from './posters';

declare global {
  interface Window {
    __menuScene?: MenuScene;
  }
}

/** `patch`: JSON laid over the nation's poster, to try another place, hour or lens without touching the file. `form=light`: as phones draw it. */
export default function SceneWorkbench() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const nation = q.get('nation') ?? 'usa';
    if (!isMenuNation(nation)) throw new Error(`nation=${nation}: not one of the menu's`);
    Object.assign(POSTERS[nation], JSON.parse(q.get('patch') ?? '{}'));
    const scene = createMenuScene(host.current!, { nation, form: q.get('live') === '0' ? null : q.get('form') === 'light' ? 'light' : 'full', reducedMotion: q.get('motion') === 'reduced', posed: q.get('posed') === '1' });
    window.__menuScene = scene;
    return () => scene.dispose();
  }, []);
  return <div ref={host} className="fixed inset-0 bg-[#020409]" />;
}
