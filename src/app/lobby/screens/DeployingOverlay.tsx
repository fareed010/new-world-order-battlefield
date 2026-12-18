'use client';

import { useEffect, useRef } from 'react';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import NationEmblem from '@/app/components/NationEmblem';
import SlotGlyph from '@/app/components/SlotGlyph';
import { getCountry, isCountryId } from '@/config/countries';
import { RELATION_COLORS, displaySlot, slotColor } from '@/app/components/slotColors';
import { relationColours, relationColoursOn } from '@/lib/relationColours';
import { NEWCOMER_MATCHES, finishedCount, loadHistory } from '@/lib/history';
import type { CountryId, LobbyState, PlayerId } from '@/shared/types';
import { slotOrder, projectedAiSlots, countryName, deployRelation, me } from '../model';

const RELATION_WORD = { self: 'You', ally: 'Ally', enemy: 'Enemy' } as const;

/**
 * Full-screen "DEPLOYING" while /play loads. Focus moves to its heading. Playtest 13: each nation
 * wears the colour it will have in the match (you green / ally blue / enemy red, or team colours
 * with your nation first), not its raw lobby slot colour.
 */
export default function DeployingOverlay({ lobby, playerId }: { lobby: LobbyState | null; playerId: PlayerId | null }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const nations = lobby ? slotOrder(lobby) : [];
  const ai = lobby ? [...projectedAiSlots(lobby)] : [];
  const mine = me(lobby, playerId)?.countryId ?? null;
  const mySlot = nations.find((n) => n.countryId === mine)?.slot;
  // Same rule as the match controller: the saved choice, else on for newcomers.
  const byRelation =
    !!lobby && mine !== null && relationColoursOn(relationColours.get(), finishedCount(loadHistory().filter((e) => e.id !== lobby.matchId)) < NEWCOMER_MATCHES);
  const mark = (countryId: CountryId, slot: number | null) => {
    const rel = lobby && mine !== null ? deployRelation(lobby, mine, countryId) : null;
    const shown = slot === null ? null : displaySlot(slot, mySlot);
    const color = byRelation && rel ? RELATION_COLORS[rel] : shown === null ? '#64748B' : slotColor(shown);
    return (
      <>
        {shown !== null && <SlotGlyph slot={shown} color={color} label={rel ? undefined : true} />}
        {rel && (
          <span className="font-mono text-xs uppercase tracking-[0.12em]" style={{ color }}>
            {RELATION_WORD[rel]}
          </span>
        )}
      </>
    );
  };
  return (
    <div className="bf-fade fixed inset-0 z-50 flex items-center justify-center bg-[rgba(4,7,11,0.96)] p-6">
      <div className="flex w-full max-w-md flex-col gap-4 text-center">
        <h1 ref={ref} tabIndex={-1} className="font-mono text-2xl font-semibold tracking-[0.3em] text-[var(--cta)] outline-none">
          DEPLOYING
        </h1>
        {lobby && <p className="text-[var(--text-muted)]">{getMapCatalogEntry(lobby.settings.mapId).name}</p>}
        <ul className="flex flex-col gap-2 text-left">
          {nations.map((n) => (
            <li key={n.countryId} className="flex items-center gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 py-2">
              <NationEmblem color={isCountryId(n.countryId) ? getCountry(n.countryId).color : '#64748B'} size={24} />
              <span className="flex-1 font-semibold text-[var(--text-strong)]">{countryName(n.countryId)}</span>
              {mark(n.countryId, n.slot)}
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {n.seats} {n.seats === 1 ? 'commander' : 'commanders'}
              </span>
            </li>
          ))}
          {ai.map(([id, slot]) => (
            <li key={id} className="flex items-center gap-3 rounded-sm border border-dashed border-[var(--line-strong)] px-3 py-2">
              <NationEmblem color={isCountryId(id) ? getCountry(id).color : '#64748B'} size={24} dim />
              <span className="flex-1 text-[var(--text)]">{countryName(id)}</span>
              {mark(id, slot)}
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
