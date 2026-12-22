'use client';

import { useState } from 'react';
import NationEmblem from '@/app/components/NationEmblem';
import { nationAccent } from '@/app/theme/nations';
import { getCountry } from '@/config/countries';
import NationIntel from '../room/NationIntel';
import { blocDisclaimer, primerGroups } from '../model';
import Stencil from '../ui/Stencil';

/** "Know the nations": the board's grouping with each nation's intel. Content renders only when opened. */
export default function NationPrimer() {
  const [open, setOpen] = useState(false);
  const nations = primerGroups().reduce((n, g) => n + g.ids.length, 0);
  return (
    <details
      className="group bf-ticks rounded-sm border border-[var(--line)] bg-[var(--panel)]"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      {/* Playtest 10: 'flex' hides the browser's disclosure marker, so the panel read as a plain heading. */}
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-semibold text-[var(--text-strong)] [&::-webkit-details-marker]:hidden">
        <span>Know the nations</span>
        <span aria-hidden className="text-[13px] text-[var(--accent)]">
          <span className="group-open:hidden">Show {nations} nations +</span>
          <span className="hidden group-open:inline">Hide −</span>
        </span>
      </summary>
      {open && (
        <div className="flex flex-col gap-5 px-4 pb-4">
          <p className="text-xs text-[var(--text-muted)]">{blocDisclaimer(null)}</p>
          {primerGroups().map((g) => (
            <section key={g.id} aria-labelledby={`primer-${g.id}`} className="flex flex-col gap-2">
              <Stencil as="h3" id={`primer-${g.id}`}>
                {g.name}
              </Stencil>
              {g.rationale && <p className="text-xs text-[var(--text-muted)]">{g.rationale}</p>}
              <ul className="flex flex-col gap-2">
                {g.ids.map((id) => {
                  const c = getCountry(id);
                  return (
                    <li key={id} className="rounded-sm border border-[var(--line)] bg-[var(--panel-raised)]">
                      <details>
                        <summary className="flex min-h-[52px] cursor-pointer items-center gap-3 px-3">
                          <NationEmblem nation={c.id} size={24} />
                          <span className="flex min-w-0 flex-col">
                            <span className="font-semibold" style={{ color: nationAccent(c.id) }}>
                              {c.name}
                            </span>
                            <span className="truncate text-xs text-[var(--text-muted)]">{c.tagline}</span>
                          </span>
                          <span className="ml-auto text-xs text-[var(--accent)]">View intel</span>
                        </summary>
                        <div className="px-3 pb-3">
                          <NationIntel countryId={id} />
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </details>
  );
}
