'use client';

import { MAP_CATALOG, type MapId } from '@/config/maps/catalog';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';

/** Every battlefield as one group of small buttons: the globe's choice for touch, keyboards and screen readers. */
export default function BattlefieldRadios({ value, onChange, labelledBy }: { value: MapId; onChange: (id: MapId) => void; labelledBy: string }) {
  const radio = useRovingRadio<string>(
    MAP_CATALOG.map((m) => m.id),
    value,
    (id) => onChange(id as MapId),
  );
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-3 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
      {MAP_CATALOG.map((m, i) => (
        <button
          key={m.id}
          type="button"
          role="radio"
          aria-checked={m.id === value}
          {...radio(i)}
          onClick={() => onChange(m.id)}
          className={`min-h-[34px] rounded-sm border px-1.5 text-[12px] font-semibold leading-tight transition-colors duration-150 pointer-coarse:min-h-11 xl:text-[13px] ${
            m.id === value ? 'border-[var(--accent)] bg-[#0c2a2b] text-[var(--text-strong)]' : 'border-[var(--line-strong)] bg-[var(--panel)] text-[var(--text)] hover:border-[var(--accent)]'
          }`}
        >
          {m.name}
        </button>
      ))}
    </div>
  );
}
