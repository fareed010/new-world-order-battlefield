'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { parseParams, type Dev3DParams } from './params';
import type { DevBattle } from './battle';
import type { World3D, WorldStats } from '../play/[matchId]/game3d/World3D';

declare global {
  interface Window {
    /** Assets are in and a frame with them has been drawn. */
    __ready?: boolean;
    /** Why the workbench cannot show anything. */
    __error?: string;
    __stats?: () => WorldStats & { tick: number; failed: string[] };
    /** For `npm run shot -- --eval=...` and the console. */
    __world?: World3D;
    __battle?: DevBattle;
  }
}

const CardSheet = dynamic(() => import('./CardSheet'), { ssr: false });

export default function Dev3DClient() {
  const [cards, setCards] = useState<Pick<Dev3DParams, 'countryId' | 'arms' | 'longestCards' | 'drones'> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | null = null;
    const say = (text: string) => {
      if (line.current) line.current.textContent = text;
    };
    window.__ready = false;
    window.__error = undefined;
    const start = async () => {
      const params = parseParams(window.location.search);
      if (params.cards) return setCards(params);
      const { runWorkbench } = await import('./workbench');
      if (cancelled) return;
      const s = await runWorkbench(box.current!, window.location.search, say, () => cancelled);
      if (cancelled) s();
      else stop = s;
    };
    start().catch((e: unknown) => {
      if (cancelled) return;
      window.__error = e instanceof Error ? e.message : String(e);
      say(window.__error);
      console.error('[dev3d]', e);
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  if (cards) return <CardSheet nation={cards.countryId} arms={cards.longestCards ? 'longest' : cards.arms ? 'own' : null} drones={cards.drones} />;
  return (
    <>
      <div ref={box} className="absolute inset-0" />
      <pre ref={line} className="pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-2 py-1 font-mono text-xs text-slate-200 empty:hidden" />
    </>
  );
}
