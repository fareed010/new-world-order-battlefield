'use client';

import { getCountry } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';
import type { CountryId } from '@/shared/types';
import NationEmblem from './NationEmblem';

/** The playable nations as one row of emblem buttons (Home and the skirmish setup). `won` ticks the ones you have won with. */
export default function NationRadios({ value, onChange, labelledBy, won = [] }: { value: string; onChange: (id: CountryId) => void; labelledBy: string; won?: readonly string[] }) {
  const radio = useRovingRadio<string>(PLAYABLE_NATION_ORDER, value, onChange);
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-5 gap-1.5 lg:gap-2">
      {PLAYABLE_NATION_ORDER.map((id, i) => {
        const on = id === value;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            {...radio(i)}
            onClick={() => onChange(id)}
            className={`relative flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-sm border px-1 py-2 transition-colors duration-150 ${
              on ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-[var(--line-strong)] bg-[var(--panel)] hover:border-[var(--accent)]'
            }`}
          >
            <NationEmblem nation={id} size={26} />
            <span className={`text-center text-[12px] font-semibold leading-tight xl:text-[13px] ${on ? 'text-[var(--text-strong)]' : 'text-[var(--text)]'}`}>{getCountry(id).name}</span>
            {won.includes(id) && (
              <span className="absolute right-1 top-1 text-[12px] font-bold leading-none text-[var(--ok)]">
                <span aria-hidden>✓</span>
                <span className="sr-only">won</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
