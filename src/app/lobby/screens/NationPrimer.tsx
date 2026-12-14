'use client';

import { useState } from 'react';
import NationEmblem from '@/app/components/NationEmblem';
import { getCountry } from '@/config/countries';
import NationIntel from '../room/NationIntel';
import { primerGroups } from '../model';
import Stencil from '../ui/Stencil';
import { BLOC_DISCLAIMER } from '../room/BlocFolder';

/** "Know the nations": the board's grouping with each nation's intel. Content renders only when opened. */
export default function NationPrimer() {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="bf-ticks rounded-sm border border-[var(--line)] bg-[var(--panel)]"
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="flex min-h-[52px] cursor-pointer items-center px-4 text-sm font-semibold text-[var(--text-strong)]">
        Know the nations
      </summary>
      {open && (
        <div className="flex flex-col gap-5 px-4 pb-4">
          <p className="text-xs text-[var(--text-muted)]">{BLOC_DISCLAIMER}</p>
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
                          <NationEmblem color={c.color} size={24} />
                          <span className="flex min-w-0 flex-col">
                            <span className="font-semibold" style={{ color: c.color }}>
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
