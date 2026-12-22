'use client';

import { useState } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { countryName } from '../model';
import { lobbyActions } from '../useLobbyActions';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';

/** Host: everyone else in the room, each with Remove. */
export default function CommanderList({ lobby }: { lobby: LobbyState }) {
  const [asking, setAsking] = useState<LobbyPlayer | null>(null);
  const others = lobby.players.filter((p) => p.id !== lobby.hostId);
  return (
    <>
      {others.length === 0 && <p className="text-[13px] text-[var(--text-muted)]">Nobody else is here yet.</p>}
      <ul className="flex flex-col divide-y divide-[var(--line)]">
        {others.map((p) => (
          <li key={p.id} className="flex min-h-[52px] items-center gap-3">
            <span className="min-w-0 flex-1 text-[14px]">
              <span className="break-words font-semibold text-[var(--text-strong)]">{p.name}</span>{' '}
              <span className="text-[13px] text-[var(--text-muted)]">{p.countryId ? countryName(p.countryId) : 'No nation yet'}</span>
            </span>
            <Button size="sm" variant="danger" onClick={() => setAsking(p)}>
              Remove<span className="sr-only"> {p.name}</span>
            </Button>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={asking !== null}
        title={`Remove ${asking?.name ?? ''}?`}
        body="They cannot rejoin this room."
        confirmLabel="Remove"
        danger
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          if (asking) lobbyActions.kick(asking.id);
          setAsking(null);
        }}
      />
    </>
  );
}
