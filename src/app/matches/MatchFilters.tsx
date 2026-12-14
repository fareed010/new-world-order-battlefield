'use client';

import { MAP_CATALOG } from '@/config/maps/catalog';
import Segmented from '@/app/lobby/ui/Segmented';
import Switch from '@/app/lobby/ui/Switch';

export type ModeFilter = 'all' | 'ffa' | 'blocs';
export interface Filters {
  mode: ModeFilter;
  mapId: string;
  hasRoom: boolean;
}

/** Client-side filters over the MATCH_LIST (docs/player-flows.md 6.3). */
export default function MatchFilters({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  return (
    <div className="flex flex-col gap-3 border border-[var(--line)] bg-[var(--panel)] p-3 md:flex-row md:items-end md:gap-6">
      <Segmented<ModeFilter>
        label="Mode"
        size="sm"
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: 'all', label: 'All' },
          { value: 'ffa', label: 'Free-for-all' },
          { value: 'blocs', label: 'Alliances' },
        ]}
      />
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-[var(--text-strong)]">Map</span>
        <select
          value={value.mapId}
          onChange={(e) => onChange({ ...value, mapId: e.target.value })}
          className="min-h-[44px] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-2 text-sm text-[var(--text-strong)]"
        >
          <option value="all">All maps</option>
          {MAP_CATALOG.map((m) => (
            <option key={m.id} value={m.id}>
              {m.id === 'random' ? 'Random (procedural)' : m.name}
            </option>
          ))}
        </select>
      </label>
      <Switch id="filter-room" checked={value.hasRoom} onChange={(hasRoom) => onChange({ ...value, hasRoom })} label="Has room" />
    </div>
  );
}
