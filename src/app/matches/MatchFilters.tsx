'use client';

import { MAP_CATALOG } from '@/config/maps/catalog';
import { Choice, Toggle } from '@/app/menu/controls';

export type ModeFilter = 'all' | 'ffa' | 'blocs';
export interface Filters {
  mode: ModeFilter;
  mapId: string;
  hasRoom: boolean;
}

const MODES = [
  { value: 'all', label: 'Any' },
  { value: 'ffa', label: 'Free-for-all' },
  { value: 'blocs', label: 'Alliances' },
] as const;
const MAPS = [{ value: 'all', label: 'Any' }, ...MAP_CATALOG.map((m) => ({ value: m.id as string, label: m.id === 'random' ? 'Random' : m.name }))];

/** Client-side filters over the MATCH_LIST (docs/player-flows.md 6.3). */
export default function MatchFilters({ value, onChange }: { value: Filters; onChange: (f: Filters) => void }) {
  return (
    <div role="group" aria-label="Show" className="menu-options">
      <Choice<ModeFilter> label="Mode" value={value.mode} options={MODES} onChange={(mode) => onChange({ ...value, mode })} />
      <Choice<string> label="Battlefield" value={value.mapId} options={MAPS} onChange={(mapId) => onChange({ ...value, mapId })} />
      <Toggle label="Only with a free seat" value={value.hasRoom} onChange={(hasRoom) => onChange({ ...value, hasRoom })} />
    </div>
  );
}
