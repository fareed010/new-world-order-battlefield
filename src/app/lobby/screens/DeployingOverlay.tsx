'use client';

import { useEffect, useRef } from 'react';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import NationEmblem from '@/app/components/NationEmblem';
import SlotGlyph from '@/app/components/SlotGlyph';
import { RELATION_COLORS, displaySlot, slotColor } from '@/app/components/slotColors';
import { relationColours, relationColoursOn } from '@/lib/relationColours';
import { NEWCOMER_MATCHES, finishedCount, loadHistory } from '@/lib/history';
import type { CountryId, LobbyState, PlayerId } from '@/shared/types';
import { slotOrder, projectedAiSlots, countryName, deployRelation, me } from '../model';

const RELATION_WORD = { self: 'You', ally: 'Ally', enemy: 'Enemy' } as const;

/**
 * Full-screen "Deploying" while /play loads. Focus moves to its heading. Playtest 13: each nation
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
          <span className="text-[13px]" style={{ color }}>
            {RELATION_WORD[rel]}
          </span>
        )}
      </>
    );
  };
  return (
    <div className="bf-fade fixed inset-0 z-50 flex items-center bg-[rgba(4,6,8,0.72)] px-[var(--edge)]">
      <div className="lobby-plate w-full max-w-xl">
        <h1 ref={ref} tabIndex={-1} className="lobby-drawer-title outline-none">
          Deploying
        </h1>
        {lobby && <p className="menu-entry-says">{getMapCatalogEntry(lobby.settings.mapId).name}</p>}
        <ul className="menu-options">
          {nations.map((n) => (
            <li key={n.countryId} className="menu-entry">
              <NationEmblem nation={n.countryId} size={30} />
              <span className="menu-entry-name flex-1">{countryName(n.countryId)}</span>
              {mark(n.countryId, n.slot)}
              {n.seats > 1 && <span className="text-[13px] text-[var(--text)]">{n.seats} commanders</span>}
            </li>
          ))}
          {ai.map(([id, slot]) => (
            <li key={id} className="menu-entry">
              <NationEmblem nation={id} size={30} />
              <span className="menu-entry-name flex-1">{countryName(id)}</span>
              {mark(id, slot)}
              <span className="menu-entry-says">AI</span>
            </li>
          ))}
        </ul>
        <p role="status" className="sr-only">
          Loading battlefield…
        </p>
        <div aria-hidden className="deploying-bar">
          <i />
        </div>
      </div>
    </div>
  );
}
