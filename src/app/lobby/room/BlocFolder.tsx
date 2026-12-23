'use client';

import { useState, type ReactNode } from 'react';
import type { RoomDiplomacy } from '@/shared/types';
import { blocDisclaimer, type BlocGroupVM } from '../model';

/** One bloc / group of nations. Every folder has identical, neutral styling. */
export default function BlocFolder({
  group,
  diplomacy,
  first,
  children,
}: {
  group: BlocGroupVM;
  diplomacy: RoomDiplomacy;
  first: boolean;
  children: ReactNode;
}) {
  const isBloc = group.id !== 'nonaligned' && group.id !== 'unaffiliated';
  const used = diplomacy === 'blocs' || diplomacy === 'locked';
  const headingId = `bloc-${group.id}`;
  const [more, setMore] = useState(false);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-col gap-1 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={headingId} className="menu-label">
            {group.name}
          </h3>
          {isBloc && (
            <span
              className="text-[13px] text-[var(--text-muted)]"
            >
              {used ? 'Starting alignment' : diplomacy === 'open' ? 'Bloc (not used: everyone starts solo)' : 'Bloc (not used: free-for-all)'}
            </span>
          )}
        </div>
        <div className="min-h-[2.5em] text-[13px] leading-snug text-[var(--text-muted)]">
          {group.rationale ? (
            <>
              {/* Clamped on phones with a More toggle; desktop shows it whole (and has no extra tab stop). */}
              <span id={`${headingId}-why`} className={`${more ? '' : 'line-clamp-2'} sm:line-clamp-none`}>
                {group.rationale}
              </span>
              <button
                type="button"
                aria-expanded={more}
                aria-controls={`${headingId}-why`}
                onClick={() => setMore((m) => !m)}
                className="-my-2 min-h-[44px] self-start pr-3 font-semibold text-[var(--cta)] sm:hidden"
              >
                {more ? 'Less' : 'More'}
              </button>
            </>
          ) : (
            <span>Nations with no starting bloc.</span>
          )}
        </div>
        {first && <p className="text-[13px] text-[var(--text-muted)]">{blocDisclaimer(diplomacy)}</p>}
      </div>
      <ul className="flex flex-col gap-2">{children}</ul>
    </section>
  );
}
