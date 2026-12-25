import type { CSSProperties } from 'react';

/** Letters of the longest word: the title is sized by it (globals.css .deploying-to). */
export const longestWord = (to: string) => Math.max(1, ...to.split(/\s+/).map((s) => s.length));

/** From the press of PLAY until the battle is there (globals.css .deploying): earth/stage.ts draws the same over the page change. */
export function Deploying({ to, who, children = 'Deploying' }: { to: string; who?: string; children?: string }) {
  return (
    <div role="status" className="deploying">
      <p className="deploying-now">{children}</p>
      <p className="deploying-to" style={{ '--letters': longestWord(to) } as CSSProperties}>{to}</p>
      <p className="deploying-who">{who}</p>
      <div aria-hidden className="deploying-bar">
        <i />
      </div>
    </div>
  );
}
