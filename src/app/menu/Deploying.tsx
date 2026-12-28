'use client';

import { useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { tellArrivals } from '@/app/play/[matchId]/loading/arrivals';
import { loadingShare } from '@/app/play/[matchId]/loading/share';
import type { BattleBrief } from '@/lib/battleBrief';

/** Letters of the longest word: the title is sized by it (globals.css .deploying-to). */
export const longestWord = (to: string) => Math.max(1, ...to.split(/\s+/).map((s) => s.length));

/** Its lines, from above; `now` stands over them. earth/stage.ts writes the same ones. */
export const BRIEF_LINES = ['to', 'who', 'wins', 'tip'] as const satisfies readonly Exclude<keyof BattleBrief, 'mapId'>[];
export const DEPLOYING_TO = 'Deploying to';

/**
 * From the press of PLAY until the battle is there (globals.css .deploying): earth/stage.ts draws the same over the page change.
 * Without a `brief` it is not known yet which battle it is. `children`: what is happening, where it is not simply loading.
 */
export function Deploying({ brief, children }: { brief: BattleBrief | null; children?: string }) {
  const share = useSyncExternalStore(loadingShare.subscribe, loadingShare.get, () => 0);
  const [slow, setSlow] = useState<string>();
  useEffect(() => tellArrivals(setSlow), []);
  return (
    <div role="status" className="deploying">
      <p className="deploying-now">{children ?? slow ?? (brief ? DEPLOYING_TO : 'Deploying')}</p>
      {brief && BRIEF_LINES.map((line) => (
        <p key={line} className={`deploying-${line}`} style={line === 'to' ? ({ '--letters': longestWord(brief.to) } as CSSProperties) : undefined}>
          {brief[line]}
        </p>
      ))}
      <div aria-hidden className="deploying-bar">
        <i data-share style={{ width: `${share * 100}%` }} />
      </div>
    </div>
  );
}
