'use client';

import { useState } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import NationEmblem from '@/app/components/NationEmblem';
import { aiDifficultyLabel } from '@/config/aiLabels';
import { JOIN_REASON_COPY, countryName, nationSeats, type NationVM } from '../model';
import { lobbyActions } from '../useLobbyActions';
import AnchoredError from '../ui/AnchoredError';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import { SEAT_STATE } from './CommandChain';

/** Commanders first, then the AI, then the free nations. */
const rank = (n: NationVM) => (n.seatCount > 0 ? 0 : n.ai ? 1 : 2);

/** Every nation but mine: who leads it, and one button to share it or lead it instead. */
export default function NationList({ nations, lobby, self, pending, target }: { nations: NationVM[]; lobby: LobbyState; self: LobbyPlayer | null; pending: boolean; target: string | null }) {
  const [asking, setAsking] = useState<NationVM | null>(null);
  const others = nations.filter((n) => !n.isMine).sort((a, b) => rank(a) - rank(b));
  const undecided = lobby.players.filter((p) => p.countryId === null && p.id !== self?.id);
  const go = (n: NationVM) => {
    // Ask only when something is lost: a teammate left behind, or roles chosen.
    if (self?.countryId && (self.claimedRoles !== 0 || nationSeats(lobby, self.countryId).length > 1)) setAsking(n);
    else lobbyActions.selectCountry(n.countryId);
  };
  return (
    <section aria-labelledby="nations-title" className="flex flex-col gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-3">
      <h2 id="nations-title" className="text-[15px] font-semibold text-[var(--text-strong)]">
        {self?.countryId ? 'Other nations' : 'Nations'}
      </h2>
      {self?.ready && <p className="text-[13px] text-[var(--text-muted)]">Stand down first to change nation.</p>}
      <ul className="flex flex-col divide-y divide-[var(--line)]">
        {others.map((n) => {
          const reason = !n.join.ok && n.join.reason !== 'MINE' && n.join.reason !== 'READY' && n.join.reason !== 'AI_CONTROLLED' ? JOIN_REASON_COPY[n.join.reason](n.seatCap) : null;
          const label = n.seatCount > 0 ? 'Join team' : self?.countryId ? 'Switch' : 'Lead';
          return (
            <li key={n.countryId} className="flex flex-col py-1.5">
              <div className="flex min-h-11 items-center gap-2.5">
                <NationEmblem nation={n.countryId} size={22} />
                <div className="min-w-0 flex-1 text-[13px] leading-snug">
                  <p className="text-[14px] font-semibold text-[var(--text-strong)]">{n.name}</p>
                  {n.ai ? (
                    <p className="text-[var(--ai)]">AI · {aiDifficultyLabel(n.ai.difficulty)}</p>
                  ) : n.seatCount > 0 ? (
                    n.seats
                      .filter((s) => s.player)
                      .map((s) => (
                        <p key={s.player!.id} className="break-words text-[var(--text)]">
                          {s.player!.name}
                          {s.player!.id === lobby.hostId && <span className="text-[var(--text-muted)]"> Host</span>}{' '}
                          <span className={`whitespace-nowrap ${SEAT_STATE[s.status].tone}`}>
                            <span aria-hidden>{SEAT_STATE[s.status].glyph} </span>
                            {SEAT_STATE[s.status].word}
                          </span>
                        </p>
                      ))
                  ) : (
                    <p className="text-[var(--text-muted)]">Free</p>
                  )}
                  {reason && <p className="text-[var(--text-muted)]">{reason}</p>}
                </div>
                {n.join.ok && (
                  <Button
                    id={`join-${n.countryId}`}
                    data-join-available="true"
                    size="sm"
                    variant={self?.countryId ? 'secondary' : 'outline'}
                    disabled={pending && target !== n.countryId}
                    busy={pending && target === n.countryId}
                    onClick={() => go(n)}
                  >
                    {label}
                    <span className="sr-only">: {n.name}</span>
                  </Button>
                )}
              </div>
              <AnchoredError anchor={`join-${n.countryId}`} />
            </li>
          );
        })}
      </ul>
      {undecided.length > 0 && <p className="text-[13px] text-[var(--text-muted)]">Choosing a nation: {undecided.map((p) => p.name).join(', ')}</p>}
      <ConfirmDialog
        open={asking !== null}
        title={`Switch to ${asking?.name ?? ''}?`}
        body={`You leave ${self?.countryId ? countryName(self.countryId) : 'your nation'} and the roles you chose there.`}
        confirmLabel="Switch"
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          const n = asking;
          setAsking(null);
          if (n) lobbyActions.selectCountry(n.countryId);
        }}
      />
    </section>
  );
}
