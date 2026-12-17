'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { getCountry, isPlayableCountryId } from '@/config/countries';
import { HOME_NATION_ORDER } from '@/config/countryFacts';
import { setGlobeFocus } from './globeFocus';

/** The five superpowers in homepage order (backlog M5.3). */
const HOME_PICKS = HOME_NATION_ORDER.filter(isPlayableCountryId);

/**
 * "Or pick your nation": one chip per playable superpower, straight into a skirmish. Hovering or
 * focusing a chip turns the globe behind to that nation's capital (globeFocus, no React state).
 */
export default function NationPicks() {
  useEffect(() => () => setGlobeFocus(null), []);
  return (
    <nav aria-labelledby="pick-nation-title" className="@container flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="pick-nation-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.2em] text-slate-300">
          Or pick your nation
        </h2>
        <a href="#nations" className="inline-flex items-center pointer-coarse:min-h-10 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline">
          Compare nations ↓
        </a>
      </div>
      {/* Columns follow the launcher column's width, not the viewport (polish loop 33: at 768 px the
          column shrinks beside the globe and three columns cut 'United Kingdom' to 'United S…'). Phones
          (narrower than sm) use three columns too, names on two lines, so all five picks are above the
          TabBar (playtest 11: three rows put Iran behind it). */}
      <div className="grid grid-cols-2 gap-2 max-sm:grid-cols-3 @min-[30rem]:grid-cols-3" onPointerLeave={() => setGlobeFocus(null)}>
        {HOME_PICKS.map((id) => {
          const c = getCountry(id);
          return (
            <Link
              key={id}
              href={`/skirmish?country=${id}`}
              aria-label={`Play ${c.name} in a skirmish`}
              // A real mouse only (polish loop 36): touch sends no leave until the next tap elsewhere.
              // On a move, not on enter (playtest 11): a cursor left resting where a pick appears (back from
              // a match) faded the live panels to ghost text with no hover meant.
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse') setGlobeFocus(id);
              }}
              onFocus={() => setGlobeFocus(id)}
              onBlur={() => setGlobeFocus(null)}
              className="flex min-h-[44px] items-center gap-2 rounded-sm border border-[var(--line-control)] bg-[var(--panel-raised)] px-3 text-[13px] font-semibold text-slate-100 transition-colors hover:border-[var(--accent)] focus-visible:border-[var(--accent)]"
            >
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 rotate-45" style={{ background: c.color }} />
              <span className="line-clamp-2 min-w-0 leading-tight">{c.name}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
