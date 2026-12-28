'use client';

import { useEffect, useRef } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { getCountry } from '@/config/countries';
import NationEmblem from '@/app/components/NationEmblem';
import Glyph from '@/app/components/icons/Glyph';
import Insignia from '@/app/identity/Insignia';
import { useProfile } from '@/app/identity/useProfile';
import { nationAccent } from '@/app/theme/nations';
import { claimOptions, lightRoleWarning, nationSeats, seatStatus, teamInviteBlock, type ClaimOption, type SeatStatus } from '../model';
import { lobbyActions } from '../useLobbyActions';
import AnchoredError from '../ui/AnchoredError';
import Button from '../ui/Button';
import InlineError from '../ui/InlineError';
import { openInviteSheet } from './InviteSheet';
import { ROLE_JOBS } from './roleCopy';

export const SEAT_STATE: Readonly<Record<SeatStatus, { glyph: string; word: string; tone: string }>> = {
  ready: { glyph: '✓', word: 'Ready', tone: 'text-[var(--ok)]' },
  standby: { glyph: '○', word: 'Not ready', tone: 'text-[var(--text-muted)]' },
  offline: { glyph: '⊘', word: 'Offline', tone: 'text-[var(--warn)]' },
};

/** Why this role cannot be taken; READY is said once above the cards. */
function blocked(o: ClaimOption): string | null {
  if (o.mine) return null;
  if (o.reason === 'ROLE_TAKEN') return 'Already chosen';
  if (o.reserved) return 'Kept for a teammate';
  if (o.reason === 'ROLE_LIMIT') return `Limit: ${o.max} ${o.max === 1 ? 'role' : 'roles'} each`;
  return null;
}

function RoleCard({ option: o, claimedMask, shared, standDown, pending }: { option: ClaimOption; claimedMask: number; shared: boolean; standDown: boolean; pending: boolean }) {
  const { icon, job } = ROLE_JOBS[o.bit];
  const why = blocked(o);
  return (
    <li className="menu-entry">
      <Glyph id={icon} className="h-6 w-6 shrink-0 text-[var(--cta)]" />
      <div className="min-w-0 flex-1">
        <h3 className="menu-entry-name">{o.title}</h3>
        <p className="text-[13px] leading-snug text-[var(--text)]">
          {job}
          {shared && why && <span className="text-[var(--text-muted)]"> {why}.</span>}
        </p>
      </div>
      <span className={`max-w-[9rem] shrink-0 truncate text-[13px] ${o.holderIsMe ? 'text-[var(--cta)]' : 'text-[var(--text)]'}`}>{o.holderIsMe ? 'You' : (o.holder ?? 'Nobody')}</span>
      {shared && !why && (
        <Button size="sm" variant={o.mine ? 'ghost' : 'secondary'} unavailable={standDown || pending} aria-describedby={standDown ? 'roles-help' : undefined} onClick={() => lobbyActions.claimRoles(claimedMask ^ o.bit)}>
          {o.mine ? 'Give up' : o.holderIsMe ? 'Keep' : 'Take'}
          <span className="sr-only"> {o.title}</span>
        </Button>
      )}
    </li>
  );
}

/**
 * My nation: who is in it and who holds which of its four roles (docs/player-flows.md 6.5). Every role
 * always has a holder, so with fewer commanders one name shows on several cards.
 */
export default function CommandChain({ lobby, self, pending, canInvite }: { lobby: LobbyState; self: LobbyPlayer | null; pending: boolean; canInvite: boolean }) {
  const profile = useProfile();
  const id = self?.countryId ?? null;
  // Choosing or switching nation removes the pressed row: focus moves here instead of being lost.
  const title = useRef<HTMLHeadingElement>(null);
  const shownNation = useRef(id);
  useEffect(() => {
    if (id && id !== shownNation.current) title.current?.focus({ preventScroll: true });
    shownNation.current = id;
  }, [id]);

  if (!self || !id)
    return (
      <section aria-labelledby="my-nation" className="lobby-plate">
        <h2 id="my-nation" className="menu-name">
          Choose a nation
        </h2>
        <p className="text-[14px] text-[var(--text-muted)]">Lead a free one, or join a commander to share theirs.</p>
      </section>
    );

  const seats = nationSeats(lobby, id);
  const shared = seats.length > 1;
  const block = teamInviteBlock(lobby, self);
  const jobs = (
    <ul aria-label="Roles" className="menu-options">
      {claimOptions(lobby, self).map((o) => (
        <RoleCard key={o.bit} option={o} claimedMask={self.claimedRoles} shared={shared} standDown={self.ready} pending={pending} />
      ))}
    </ul>
  );
  return (
    <section aria-labelledby="my-nation" className="lobby-plate" style={{ borderLeft: `6px solid ${nationAccent(id)}` }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <NationEmblem nation={id} size={52} />
        <div className="min-w-0 flex-1">
          <h2 id="my-nation" ref={title} tabIndex={-1} className="menu-name focus:outline-none">
            {getCountry(id).name}
          </h2>
        </div>
        {!block && canInvite && (
          <Button variant="secondary" size="sm" onClick={() => openInviteSheet('team')}>
            Add teammate
          </Button>
        )}
      </div>

      <ul aria-label="Commanders of your nation" className="flex flex-col gap-2">
        {seats.map((p) => {
          const st = SEAT_STATE[seatStatus(p)];
          return (
            <li key={p.id} className="flex min-w-0 items-center gap-2.5 text-[13px]">
              <Insignia callSign={p.name} emblem={p.id === self.id ? profile.emblem : null} size={32} />
              {/* A long call sign takes the line for itself, and what is said about it goes below. */}
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5">
                <span className="menu-entry-name min-w-0 [overflow-wrap:anywhere]">{p.name}</span>
                {p.id === self.id && <span className="text-[var(--accent)]">You</span>}
                {p.id === lobby.hostId && <span className="text-[var(--text-muted)]">Host</span>}
                <span className={`whitespace-nowrap ${st.tone}`}>
                  <span aria-hidden>{st.glyph} </span>
                  {st.word}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      <div id="claim-roles" className="flex flex-col gap-2">
        {shared ? (
          <>
            <p id="roles-help" className="text-[13px] text-[var(--text)]">
              {self.ready ? <span className="font-semibold">Stand down to change jobs.</span> : 'Take the jobs you want; the rest are shared out.'}
            </p>
            {jobs}
          </>
        ) : (
          // There is nothing to choose: what matters now is who else is in the room.
          <details className="group">
            <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-[14px] text-[var(--text)] hover:text-white [&::-webkit-details-marker]:hidden">
              You do all four jobs
              <span aria-hidden className="shrink-0 text-[var(--accent)]">
                <span className="group-open:hidden">Show +</span>
                <span className="hidden group-open:inline">Hide −</span>
              </span>
            </summary>
            {jobs}
          </details>
        )}
        {lightRoleWarning(lobby, self) && (
          <InlineError tone="warning" alert={false}>
            Mining Command alone is a quiet job. Take a second role if you want more to do.
          </InlineError>
        )}
        <AnchoredError anchor="claim-roles" />
      </div>
    </section>
  );
}
