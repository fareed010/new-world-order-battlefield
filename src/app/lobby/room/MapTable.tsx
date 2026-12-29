'use client';

import { getMapCatalogEntry } from '@/config/maps/catalog';
import SlotGlyph from '@/app/components/SlotGlyph';
import type { MapMarker } from '../model';
import Stencil from '../ui/Stencil';
import MapPreview from './MapPreview';

/** The map as a lit "map table": preview with spawn markers, a legend list (also the text alternative). */
export default function MapTable({ mapId, markers }: { mapId: string; markers: MapMarker[] }) {
  const map = getMapCatalogEntry(mapId);
  const taken = markers.filter((m) => m.kind !== 'free').length;
  const label = `Map ${map.name}: ${taken} of ${map.maxPlayers} spawns taken`;
  return (
    <div className="flex flex-col gap-2">
      <Stencil as="h3">Battlefield: {map.name}</Stencil>
      <div className="relative mx-auto w-full max-w-[360px] overflow-hidden bg-[var(--wash)] p-1.5">
        <MapPreview mapId={mapId} nations={taken} markers={markers} label={label} />
      </div>
      <p className="text-[13px] text-[var(--text-muted)]">
        {map.blurb} <span className="whitespace-nowrap tabular-nums">Up to {map.maxPlayers} nations.</span>
      </p>
      <ul className="flex flex-col gap-1 text-[13px]" aria-label="Spawns">
        {markers.map((m) => (
          <li key={m.slot} className="flex items-center gap-2">
            <SlotGlyph slot={m.kind === 'free' ? -1 : m.slot} hollow={m.kind !== 'human'} />
            <span className="tabular-nums text-[var(--text-muted)]">{m.slot + 1}</span>
            <span className={m.kind === 'free' ? 'text-[var(--text-muted)]' : 'text-[var(--text)]'}>{m.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
