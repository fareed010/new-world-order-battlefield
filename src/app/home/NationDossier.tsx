'use client';

import type { ReactNode } from 'react';
import { getCountry, getCountryTechTree } from '@/config/countries';
import NationEmblem from '@/app/components/NationEmblem';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import Glyph from '@/app/components/icons/Glyph';
import { nationAccent } from '@/app/theme/nations';
import { useNationChoice } from './useNationChoice';

function Line({ mark, title, children }: { mark: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span aria-hidden className="flex h-5 w-9 shrink-0 items-center justify-center text-[var(--text-muted)]">
        {mark}
      </span>
      <span className="min-w-0 text-[14px] leading-snug text-[var(--text-muted)]">
        <span className="font-semibold text-[var(--text-strong)]">{title}.</span> {children}
      </span>
    </li>
  );
}

/** Who you are about to lead: the nation's name, what it is good at, its own unit and its superweapon. */
export default function NationDossier() {
  const [id] = useNationChoice();
  const c = getCountry(id);
  const unit = c.exclusiveUnits[0];
  const superweapon = getCountryTechTree(id).superweapon;
  return (
    <section aria-labelledby="dossier-name" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-3">
          <NationEmblem nation={id} size={36} />
          <h2 id="dossier-name" className="text-[30px] font-bold leading-none tracking-tight text-[var(--text-strong)] lg:text-[40px]">
            {c.name}
          </h2>
        </div>
        <p className="text-[15px] text-[var(--text)] lg:text-[17px]">{c.tagline}</p>
        <span aria-hidden className="mt-1 h-0.5 w-16" style={{ background: nationAccent(id) }} />
      </div>
      <ul className="flex flex-col gap-2.5">
        {c.passives.map((p) => (
          <Line key={p.name} mark={<span className="text-[var(--ok)]">✓</span>} title={p.name}>
            {p.description}
          </Line>
        ))}
        {unit && (
          <Line mark={<HardwareIcon id={unit.id} className="h-[18px] w-9" />} title={unit.name}>
            {unit.description}
          </Line>
        )}
        <Line mark={<Glyph id="superweapon" className="h-5 w-5" />} title={superweapon.name}>
          {superweapon.description}
        </Line>
      </ul>
    </section>
  );
}
