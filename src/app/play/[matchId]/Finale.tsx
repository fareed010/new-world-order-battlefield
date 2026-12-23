'use client';

import type { ReactNode } from 'react';
import { wordColor, type ResultTone } from './ResultsOverlay';
import { HudFact, HudLabel } from './hud/ui';

/** The battle is decided: one word over the last of the fight, before the results. */
export default function Finale({ title, tone, line, skip, children }: { title: string; tone: ResultTone; /** How long it took; null when the camera shows no finale. */ line: string | null; skip: string; children?: ReactNode }) {
  return (
    <div role="status" aria-live="assertive" className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-end">
      <div className="hud-finale" style={wordColor(tone)}>
        <div className="hud-finale-word outcome-in">{title}</div>
        {line && (
          <>
            <HudLabel className="text-[26px]">{line}</HudLabel>
            <HudFact>{skip}</HudFact>
          </>
        )}
        {children}
      </div>
    </div>
  );
}
