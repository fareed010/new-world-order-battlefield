'use client';

import type { ReactNode } from 'react';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { getCountry } from '@/config/countries';
import { MAP_CLIMATE } from '@/config/maps/battlefields';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import NationEmblem from '@/app/components/NationEmblem';
import { useHistory } from '@/app/identity/useProfile';
import { defaultSkirmishDifficulty } from '@/lib/history';
import { setEarthMode, useBattlePlan } from './useBattlePlan';

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3">
      <dt className="text-[var(--text-muted)]">{term}</dt>
      <dd className="text-[var(--text)]">{children}</dd>
    </div>
  );
}

/** Where Play vs AI drops you and who waits there: the ground, the weather and the rivals. */
export default function BattlePlan() {
  const { battlefield, rivals } = useBattlePlan();
  const map = getMapCatalogEntry(battlefield);
  const level = AI_DIFFICULTY_LABEL[defaultSkirmishDifficulty(useHistory())];
  return (
    <section aria-labelledby="plan-title" className="border-l-2 border-[#ff5238]/80 pl-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="plan-title" className="text-[15px] font-semibold text-[var(--text-strong)]">
          Battlefield: {map.name}
        </h2>
        <button type="button" onClick={() => setEarthMode('battlefield')} className="min-h-8 shrink-0 text-[13px] text-[var(--accent)] underline-offset-4 hover:underline pointer-coarse:min-h-11">
          Change<span className="sr-only"> battlefield</span>
        </button>
      </div>
      <dl className="mt-1 flex flex-col gap-1 text-[13px] leading-snug">
        <Row term="Terrain">{map.blurb}</Row>
        <Row term="Climate">{MAP_CLIMATE[map.id]}</Row>
        <Row term={rivals.length > 1 ? 'Rivals' : 'Rival'}>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {rivals.map((id) => (
              <span key={id} className="inline-flex items-center gap-1.5">
                <NationEmblem nation={id} size={15} />
                {getCountry(id).name}
              </span>
            ))}
            <span className="text-[var(--text-muted)]">{level} AI</span>
          </span>
        </Row>
      </dl>
    </section>
  );
}
