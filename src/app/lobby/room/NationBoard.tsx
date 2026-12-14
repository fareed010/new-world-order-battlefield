'use client';

import { useEffect, useRef, useState } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import type { BlocGroupVM, NationVM } from '../model';
import Stencil from '../ui/Stencil';
import BlocFolder from './BlocFolder';
import NationCard from './NationCard';

/** "Your nation" pinned first, then one folder per bloc, non-aligned and unaffiliated nations. */
export default function NationBoard({
  groups,
  mine,
  lobby,
  self,
  isHost,
  pending,
  expandNation,
}: {
  groups: BlocGroupVM[];
  mine: NationVM | null;
  lobby: LobbyState;
  self: LobbyPlayer | null;
  isHost: boolean;
  pending: boolean;
  /** A nation the page asked to open (a "Fix" link); changes re-open it. */
  expandNation: string | null;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const toggle = (k: string, def: boolean) => setOpen((o) => ({ ...o, [k]: !(o[k] ?? def) }));
  const isOpen = (k: string, def: boolean) => open[k] ?? def;

  // After joining a nation, move focus to my pinned nation's heading.
  const prevMine = useRef(mine?.countryId ?? null);
  useEffect(() => {
    const id = mine?.countryId ?? null;
    if (id && id !== prevMine.current) document.getElementById('pinned-heading')?.focus();
    prevMine.current = id;
  }, [mine?.countryId]);

  const empty = groups.every((g) => g.nations.length === 0);
  return (
    <section
      aria-labelledby="board-title"
      className="bf-ticks flex flex-col gap-5 max-sm:before:hidden sm:rounded-sm sm:border sm:border-[var(--line)] sm:bg-[var(--panel)] sm:p-4"
    >
      <Stencil as="h2" id="board-title">
        Forces · Nation board
      </Stencil>
      {mine && (
        <div className="flex flex-col gap-2">
          <Stencil as="h3">Your assignment</Stencil>
          <ul>
            <NationCard
              nation={mine}
              lobby={lobby}
              self={self}
              isHost={isHost}
              variant="pinned"
              expanded={isOpen('pinned', true)}
              onToggle={() => toggle('pinned', true)}
              pending={pending}
            />
          </ul>
        </div>
      )}
      {empty && <p className="text-sm text-[var(--text-muted)]">No nations are available on this build.</p>}
      {groups.map((g, i) => (
        <BlocFolder key={g.id} group={g} diplomacy={lobby.settings.diplomacy} first={i === 0}>
          {g.nations.map((n) => {
            const k = `row:${n.countryId}`;
            const def = expandNation === n.countryId;
            return (
              <NationCard
                key={n.countryId}
                nation={n}
                lobby={lobby}
                self={self}
                isHost={isHost}
                expanded={n.isMine ? false : isOpen(k, def)}
                onToggle={() => (n.isMine ? document.getElementById('pinned-heading')?.focus() : toggle(k, def))}
                pending={pending}
              />
            );
          })}
        </BlocFolder>
      ))}
    </section>
  );
}
