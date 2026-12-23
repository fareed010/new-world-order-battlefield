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
  const { icon, job, also } = ROLE_JOBS[o.bit];
  const why = blocked(o);
  const chosen = o.mine || o.takenBy !== null;
  return (
    <li className={`flex min-w-0 flex-col gap-2 rounded-sm border p-3 ${o.holderIsMe ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_6%,transparent)]' : 'border-[var(--line-strong)] bg-[var(--panel-raised)]'}`}>
      <h3 className="flex items-center gap-2 text-[15px] font-semibold leading-tight text-[var(--text-strong)]">
        <Glyph id={icon} className="h-5 w-5 text-[var(--text-muted)]" />
        {o.title}
      </h3>
      <p className="text-[13px] leading-snug text-[var(--text)]">
        {job} <span className="text-[var(--text-muted)]">{also}</span>
      </p>
      <div className="mt-auto flex flex-col gap-2 pt-1">
        <p className="min-w-0 text-[13px]">
          <span className={`break-words font-semibold ${o.holderIsMe ? 'text-[var(--accent)]' : 'text-[var(--text-strong)]'}`}>{o.holderIsMe ? 'You' : (o.holder ?? 'Nobody yet')}</span>
          {shared && <span className="text-[var(--text-muted)]"> · {chosen ? 'chosen' : 'auto-assigned'}</span>}
        </p>
        {shared &&
          (why ? (
            <p className="flex min-h-11 items-center text-[13px] text-[var(--text-muted)]">{why}</p>
          ) : (
            <Button
              size="sm"
              variant={o.mine ? 'ghost' : 'secondary'}
              unavailable={standDown || pending}
              aria-describedby={standDown ? 'roles-help' : undefined}
              onClick={() => lobbyActions.claimRoles(claimedMask ^ o.bit)}
              className="w-full"
            >
              {o.mine ? 'Give up' : o.holderIsMe ? 'Keep' : 'Take'}
              <span className="sr-only"> {o.title}</span>
            </Button>
          ))}
      </div>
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
      <section aria-labelledby="my-nation" className="flex flex-col gap-1 rounded-sm border border-[var(--line-strong)] bg-[var(--panel)] p-4">
        <h2 id="my-nation" className="text-[20px] font-bold text-[var(--text-strong)]">
          Choose a nation
        </h2>
        <p className="text-[14px] text-[var(--text-muted)]">Lead a free one, or join a commander to share theirs.</p>
      </section>
    );

  const seats = nationSeats(lobby, id);
  const shared = seats.length > 1;
  const block = teamInviteBlock(lobby, self);
  return (
    <section aria-labelledby="my-nation" className="flex flex-col gap-4 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4" style={{ borderTop: `2px solid ${nationAccent(id)}` }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <NationEmblem nation={id} size={36} />
        <div className="min-w-0 flex-1">
          <h2 id="my-nation" ref={title} tabIndex={-1} className="text-[22px] font-bold leading-tight text-[var(--text-strong)] focus:outline-none">
            {getCountry(id).name}
          </h2>
          <p className="text-[13px] text-[var(--text-muted)]">Your nation{shared ? `, shared by ${seats.length} commanders` : ''}</p>
        </div>
        {!block && canInvite && (
          <Button variant="secondary" size="sm" onClick={() => openInviteSheet('team')}>
            Invite a teammate
          </Button>
        )}
      </div>

      <ul aria-label="Commanders of your nation" className="flex flex-wrap gap-2">
        {seats.map((p) => {
          const st = SEAT_STATE[seatStatus(p)];
          return (
            <li key={p.id} className="flex min-w-0 items-center gap-2 rounded-sm border border-[var(--line)] px-2.5 py-1.5 text-[13px]">
              <Insignia callSign={p.name} emblem={p.id === self.id ? profile.emblem : null} size={24} />
              <span className="min-w-0 break-words font-semibold text-[var(--text-strong)]">{p.name}</span>
              {p.id === self.id && <span className="text-[var(--accent)]">You</span>}
              {p.id === lobby.hostId && <span className="text-[var(--text-muted)]">Host</span>}
              <span className={`whitespace-nowrap ${st.tone}`}>
                <span aria-hidden>{st.glyph} </span>
                {st.word}
              </span>
            </li>
          );
        })}
      </ul>

      <div id="claim-roles" className="flex flex-col gap-2">
        <p id="roles-help" className="text-[13px] text-[var(--text-muted)]">
          {!shared ? (
            'You hold all four roles. When a teammate joins, you share them.'
          ) : self.ready ? (
            <span className="font-semibold text-[var(--text)]">You are ready. Stand down first to change roles.</span>
          ) : (
            'Take the roles you want. The rest are shared out automatically.'
          )}
        </p>
        <ul aria-label="Roles" className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
          {claimOptions(lobby, self).map((o) => (
            <RoleCard key={o.bit} option={o} claimedMask={self.claimedRoles} shared={shared} standDown={self.ready} pending={pending} />
          ))}
        </ul>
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
