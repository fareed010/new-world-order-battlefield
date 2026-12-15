'use client';

import { getCountry, isCountryId } from '@/config/countries';
import type { LobbyState, PlayerId } from '@/shared/types';
import NationEmblem from '@/app/components/NationEmblem';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import { aiDifficultyLabel } from '@/config/aiLabels';

/** The compact roster of a quick-play / one-seat briefing: insignia, call sign, nation, READY. */
export default function QuickRoster({ lobby, playerId }: { lobby: LobbyState; playerId: PlayerId | null }) {
  const profile = useProfile();
  const free = Math.max(0, lobby.settings.maxPlayers - lobby.players.length);
  return (
    <section aria-labelledby="roster-title" className="bf-ticks flex flex-col gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
      <h2 id="roster-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        Roster · {lobby.players.length}/{lobby.settings.maxPlayers}
      </h2>
      <ul className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)]">
        {lobby.players.map((p) => {
          const me = p.id === playerId;
          const c = p.countryId && isCountryId(p.countryId) ? getCountry(p.countryId) : null;
          return (
            <li key={p.id} className={`flex items-center gap-3 px-3 py-2 ${me ? 'bg-[rgba(45,212,191,0.05)]' : ''}`}>
              <Insignia callSign={p.name} emblem={me ? profile.emblem : null} size={32} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[13px] font-semibold uppercase tracking-[0.08em] text-[var(--text-strong)]">
                  {p.name}
                  {me && <span className="ml-2 text-[10px] text-[var(--accent)]">YOU</span>}
                  {p.isHost && <span className="ml-2 text-[10px] text-[var(--text-dim)]">HOST</span>}
                </p>
                <p className="flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                  {c ? (
                    <>
                      <NationEmblem color={c.color} size={16} />
                      {c.name}
                    </>
                  ) : (
                    'Choosing a nation…'
                  )}
                </p>
              </div>
              <span className={`font-mono text-[11px] font-semibold uppercase tracking-[0.14em] ${p.ready ? 'text-[var(--ok)]' : 'text-[var(--text-dim)]'}`}>
                {p.ready ? 'Ready' : 'Not ready'}
              </span>
            </li>
          );
        })}
        {lobby.settings.aiNations.map((n) => (
          <li key={`ai-${n.countryId}`} className="flex items-center gap-3 px-3 py-2">
            <span className="flex h-8 w-8 items-center justify-center border border-[var(--line-strong)] font-mono text-[10px] text-[var(--ai)]">AI</span>
            <p className="flex flex-1 items-center gap-1.5 text-sm text-[var(--text)]">
              <NationEmblem color={getCountry(n.countryId).color} size={16} />
              {getCountry(n.countryId).name} <span className="font-mono text-[10px] uppercase text-[var(--text-dim)]">{aiDifficultyLabel(n.difficulty)}</span>
            </p>
          </li>
        ))}
        {Array.from({ length: Math.min(free, 3) }, (_, i) => (
          <li key={`free-${i}`} className="flex items-center gap-3 px-3 py-2 text-xs text-[var(--text-dim)]">
            <span aria-hidden className="h-8 w-8 border border-dashed border-[var(--line-strong)]" />
            Open seat
          </li>
        ))}
      </ul>
    </section>
  );
}
