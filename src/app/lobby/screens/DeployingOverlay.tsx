'use client';

import { useEffect, useRef } from 'react';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import type { LobbyState } from '@/shared/types';
import NationEmblem from '@/app/components/NationEmblem';
import SlotGlyph from '@/app/components/SlotGlyph';
import { getCountry, isCountryId } from '@/config/countries';
import { slotOrder, projectedAiSlots, countryName } from '../model';

/** Full-screen "DEPLOYING" while /play loads. Focus moves to its heading. */
export default function DeployingOverlay({ lobby }: { lobby: LobbyState | null }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const nations = lobby ? slotOrder(lobby) : [];
  const ai = lobby ? [...projectedAiSlots(lobby)] : [];
  return (
    <div className="bf-fade fixed inset-0 z-50 flex items-center justify-center bg-[rgba(4,7,11,0.96)] p-6">
      <div className="flex w-full max-w-md flex-col gap-4 text-center">
        <h1 ref={ref} tabIndex={-1} className="font-mono text-2xl font-semibold tracking-[0.3em] text-[var(--cta)] outline-none">
          DEPLOYING
        </h1>
        {lobby && <p className="text-[var(--text-muted)]">{getMapCatalogEntry(lobby.settings.mapId).name}</p>}
        <ul className="flex flex-col gap-2 text-left">
          {nations.map((n) => (
            <li key={n.countryId} className="flex items-center gap-3 rounded-lg border border-[var(--line)] bg-[var(--panel)] px-3 py-2">
              <NationEmblem color={isCountryId(n.countryId) ? getCountry(n.countryId).color : '#64748B'} size={24} />
              <span className="flex-1 font-semibold text-[var(--text-strong)]">{countryName(n.countryId)}</span>
              <SlotGlyph slot={n.slot} label />
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {n.seats} {n.seats === 1 ? 'commander' : 'commanders'}
              </span>
            </li>
          ))}
          {ai.map(([id, slot]) => (
            <li key={id} className="flex items-center gap-3 rounded-lg border border-dashed border-[var(--line-strong)] px-3 py-2">
              <NationEmblem color={isCountryId(id) ? getCountry(id).color : '#64748B'} size={24} dim />
              <span className="flex-1 text-[var(--text)]">{countryName(id)}</span>
              {slot !== null && <SlotGlyph slot={slot} label />}
              <span className="font-mono text-xs text-[var(--ai)]">AI</span>
            </li>
          ))}
        </ul>
        <p role="status" className="font-mono text-xs uppercase tracking-[0.2em] text-[var(--text-muted)]">
          Loading battlefield…
        </p>
      </div>
    </div>
  );
}
