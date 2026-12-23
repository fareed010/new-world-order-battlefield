'use client';

import { useState } from 'react';
import NationEmblem from '@/app/components/NationEmblem';
import SlotGlyph from '@/app/components/SlotGlyph';
import { slotColor } from '@/app/components/slotColors';
import { getCountry } from '@/config/countries';
import UnitSprite from '../ui/UnitSprite';
import { ROLE_ORDER, ROLE_TITLES } from '@/shared/roles';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import {
  JOIN_REASON_COPY,
  canLock,
  canPickPartner,
  claimOptions,
  countryName,
  isPresident,
  lightRoleWarning,
  nationSeats,
  partnerLabel,
  partnerOptions,
  type NationVM,
} from '../model';
import { lobbyActions } from '../useLobbyActions';
import Badge from '../ui/Badge';
import Button from '../ui/Button';
import ConfirmDialog from '../ui/ConfirmDialog';
import Stencil from '../ui/Stencil';
import AnchoredError from '../ui/AnchoredError';
import SeatPlacard from './SeatPlacard';
import RoleChip from './RoleChip';
import RoleClaimer from './RoleClaimer';
import NationLockSwitch from './NationLockSwitch';
import PartnerPicker from './PartnerPicker';
import NationIntel from './NationIntel';
import { aiDifficultyLabel } from '@/config/aiLabels';

function statusTag(n: NationVM) {
  if (n.isMine)
    return (
      <Badge tone="accent" glyph="▣">
        Your nation
      </Badge>
    );
  if (n.ai)
    return (
      <Badge tone="ai" glyph="◆">
        AI · {aiDifficultyLabel(n.ai.difficulty)}
      </Badge>
    );
  if (n.locked)
    return (
      <Badge tone="closed" glyph="✕">
        Closed
      </Badge>
    );
  if (n.seatCount >= n.seatCap)
    return (
      <Badge tone="slate" glyph="●">
        Full
      </Badge>
    );
  if (n.startsSolo)
    return (
      <Badge tone="info" glyph="◇" title="Bloc is at the alliance cap; this nation starts unaligned.">
        Starts solo
      </Badge>
    );
  if (n.seatCount === 0)
    return (
      <Badge tone="slate" glyph="○">
        Open · {n.openRoles} roles
      </Badge>
    );
  const open = n.seatCap - n.seatCount;
  return (
    <Badge tone="slate" glyph="○">
      {open} open {open === 1 ? 'seat' : 'seats'}
    </Badge>
  );
}

function Pips({ n }: { n: NationVM }) {
  return (
    <span aria-hidden className="flex gap-0.5 font-mono text-[12px] leading-none">
      {n.seats.map((s, i) => (
        <span
          key={i}
          className={
            s.kind === 'filled'
              ? 'text-[var(--text-strong)]'
              : s.kind === 'ai'
                ? 'text-[var(--ai)]'
                : s.kind === 'closed'
                  ? 'text-[var(--closed)]'
                  : 'text-[var(--text-muted)]'
          }
        >
          {s.kind === 'filled' ? '●' : s.kind === 'ai' ? '◆' : s.kind === 'closed' ? '✕' : '○'}
        </span>
      ))}
    </span>
  );
}

/**
 * One nation "dossier": a collapsed row (disclosure button + a sibling Join button) and an expanded
 * body with seats, roles, my claims / lock / partner, and intel.
 */
export default function NationCard({
  nation: n,
  lobby,
  self,
  isHost,
  expanded,
  onToggle,
  variant = 'row',
  pending,
}: {
  nation: NationVM;
  lobby: LobbyState;
  self: LobbyPlayer | null;
  isHost: boolean;
  expanded: boolean;
  onToggle: () => void;
  variant?: 'row' | 'pinned';
  pending: boolean;
}) {
  const [confirmSwitch, setConfirmSwitch] = useState(false);
  const key = `${variant}-${n.countryId}`;
  const bodyId = `nation-body-${key}`;
  const reasonId = `join-reason-${key}`;
  const showJoin = !n.isMine && variant === 'row';
  const switching = !!self?.countryId && !n.isMine;
  const reason = !n.join.ok && n.join.reason !== 'MINE' ? JOIN_REASON_COPY[n.join.reason](n.seatCap) : null;
  // The status badge already says AI / Full / Closed; other reasons are printed under the row.
  const reasonShownByBadge = !n.join.ok && (n.join.reason === 'AI_CONTROLLED' || n.join.reason === 'FULL' || n.join.reason === 'LOCKED');
  const partnerOn = lobby.settings.partnerMode === 'bonus';
  const seatsText = n.ai ? 'AI nation' : `${n.seatCount} of ${n.seatCap} seats taken`;
  // Identity follows the in-game slot colour (never the nation's own colour); grey until a slot exists.
  const markSlot = n.slot ?? n.ai?.projectedSlot ?? null;
  const markColor = markSlot !== null ? slotColor(markSlot) : '#64748B';
  const exclusive = getCountry(n.countryId).exclusiveUnits[0] ?? null;

  const join = () => {
    if (!n.join.ok || pending) return;
    if (switching) setConfirmSwitch(true);
    else lobbyActions.selectCountry(n.countryId);
  };

  const mineBody = n.isMine && self && (
    <div className="flex flex-col gap-4 border-t border-[var(--line)] pt-3">
      <RoleClaimer
        options={claimOptions(lobby, self)}
        claimedMask={self.claimedRoles}
        lightWarning={lightRoleWarning(lobby, self)}
        pending={pending}
        onClaim={(m) => lobbyActions.claimRoles(m)}
      />
      {/* The host closes it in Room settings, with the other host tools. */}
      {isHost ? null : canLock(self) ? (
        <NationLockSwitch locked={n.locked} onChange={(v) => lobbyActions.lockNation(v)} disabled={pending} />
      ) : (
        <p className="text-xs text-[var(--text-muted)]">
          {self.order === 0
            ? 'Stand down to open or close this nation.'
            : `Only the first seat (${n.firstSeatName ?? 'first commander'}) can close this nation.`}
          {n.locked && ' This nation is closed to new seats.'}
        </p>
      )}
      {partnerOn &&
        (isPresident(self) ? (
          <PartnerPicker
            options={partnerOptions(n.countryId)}
            value={n.partner}
            onChange={(p) => lobbyActions.selectPartner(p)}
            disabled={!canPickPartner(lobby, self) || pending}
          />
        ) : (
          <p className="text-sm text-[var(--text)]">
            Partner: {n.partner ? `${partnerLabel(n.partner).replace(' (default)', '')} (chosen by the President)` : partnerLabel(null)}
          </p>
        ))}
      <div className="flex flex-col gap-1">
        <Button
          variant="ghost"
          className="self-start"
          unavailable={self.ready}
          disabled={pending}
          aria-describedby={self.ready ? `leave-reason-${key}` : undefined}
          onClick={() => lobbyActions.selectCountry(null)}
        >
          Leave nation
        </Button>
        {self.ready && (
          <span id={`leave-reason-${key}`} className="text-xs text-[var(--text-muted)]">
            Stand down to leave your nation.
          </span>
        )}
      </div>
    </div>
  );

  return (
    <li
      className={`overflow-hidden rounded-sm border bg-[var(--panel)] ${
        n.isMine ? 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)]' : 'border-[var(--line)]'
      } ${variant === 'pinned' ? 'bf-ticks' : ''}`}
    >
      {expanded && <div aria-hidden className="h-0.5" style={{ background: markColor, opacity: 0.6 }} />}
      <div className="flex items-stretch gap-1 pr-2">
        <button
          type="button"
          id={variant === 'pinned' ? 'pinned-heading' : undefined}
          aria-expanded={expanded}
          aria-controls={bodyId}
          onClick={onToggle}
          className="bf-inset-focus flex min-h-16 min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left"
        >
          <NationEmblem nation={n.countryId} color={markColor} size={30} dim={!!n.ai} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex flex-wrap items-center gap-2">
              <span className="whitespace-nowrap text-[17px] font-semibold text-[var(--text-strong)] sm:text-[18px]">{n.name}</span>
              {n.slot !== null && <SlotGlyph slot={n.slot} label />}
              {n.ai?.projectedSlot !== null && n.ai?.projectedSlot !== undefined && (
                <SlotGlyph slot={n.ai.projectedSlot} hollow label={`Projected slot ${n.ai.projectedSlot + 1}`} />
              )}
            </span>
            <span className="line-clamp-2 text-[13px] leading-snug text-[var(--text-muted)]">{n.tagline}</span>
          </span>
          {/* The unit portrait only on wide screens: at 1280 px it squeezed names and taglines. */}
          {exclusive && (
            <span
              aria-hidden
              className="hidden h-[52px] w-[64px] shrink-0 items-center justify-center rounded-sm border border-[var(--line)] bg-[var(--table)] 2xl:flex"
            >
              <UnitSprite unitId={exclusive.id} color={markSlot !== null ? markColor : null} size={60} className={n.ai ? 'opacity-70' : ''} />
            </span>
          )}
          {/* Seats over status, stacked so the name and tagline keep the row's width. */}
          <span className="hidden shrink-0 flex-col items-end gap-1.5 md:flex">
            <span className="flex items-center gap-2">
              <Pips n={n} />
              {/* Read once, as "N of M seats taken" below. */}
              <span aria-hidden className="text-[12px] tabular-nums text-[var(--text-muted)]">
                {n.ai ? 'AI nation' : `${n.seatCount}/${n.seatCap} seats`}
              </span>
            </span>
            {statusTag(n)}
          </span>
          <span className="sr-only">, {seatsText}</span>
          <span aria-hidden className={`text-[var(--text-muted)] transition-transform duration-[200ms] ${expanded ? 'rotate-180' : ''}`}>
            ▾
          </span>
        </button>
        {showJoin && (
          <div className="flex flex-col items-end justify-center py-2">
            <Button
              id={`join-${n.countryId}`}
              data-join-available={n.join.ok ? 'true' : undefined}
              variant={n.join.ok ? 'outline' : 'secondary'}
              size="sm"
              unavailable={!n.join.ok}
              busy={pending}
              aria-describedby={reason ? reasonId : undefined}
              aria-label={`${switching ? 'Switch to' : 'Join'} ${n.name}`}
              title={reason ?? undefined}
              onClick={join}
            >
              {switching ? 'Switch here' : 'Join'}
            </Button>
          </div>
        )}
      </div>
      {/* Phone: status and seats under the name; disabled reason visible. */}
      <div className="flex flex-wrap items-center gap-2 px-3 pb-2 md:hidden" aria-hidden>
        <Pips n={n} />
        <span className="text-[12px] tabular-nums text-[var(--text-muted)]">
          {n.ai ? 'AI nation' : `${n.seatCount}/${n.seatCap} seats`}
        </span>
        {statusTag(n)}
      </div>
      {reason && showJoin && (
        <p id={reasonId} className={reasonShownByBadge ? 'sr-only' : 'px-3 pb-2 text-[13px] text-[var(--text-muted)] sm:-mt-1 sm:text-right'}>
          {reason}
        </p>
      )}
      {showJoin && <AnchoredError anchor={`join-${n.countryId}`} className="px-3 pb-2" />}

      <div id={bodyId} hidden={!expanded} className="flex flex-col gap-4 border-t border-[var(--line)] bg-[rgba(17,26,35,0.5)] px-3 py-3">
        {expanded && (
          <>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[var(--text-muted)]">
              <span>DOSSIER · {n.iso3 ?? n.countryId.toUpperCase()}</span>
              {n.slot !== null && (
                <span className="flex items-center gap-1">
                  SLOT {n.slot + 1} <SlotGlyph slot={n.slot} size={12} />
                </span>
              )}
              <span>{n.blocName ?? 'Non-aligned'}</span>
            </p>

            <div className="flex flex-col gap-2">
              <Stencil as="h4">Seats</Stencil>
              <ul className="flex flex-col gap-2">
                {n.seats.map((s, i) => (
                  <SeatPlacard
                    key={s.player?.id ?? `${s.kind}-${i}`}
                    seat={s}
                    hostId={lobby.hostId}
                    canKick={isHost && s.kind === 'filled' && !s.isMe}
                    onKick={(id) => lobbyActions.kick(id)}
                    aiDifficulty={n.ai ? aiDifficultyLabel(n.ai.difficulty) : undefined}
                  />
                ))}
              </ul>
            </div>

            {/* My own nation: the role claimer below already lists every role and its holder. */}
            {!n.isMine && (
              <div className="flex flex-col gap-2">
                <Stencil as="h4">Roles</Stencil>
                {n.ai ? (
                  <p className="text-sm text-[var(--text-muted)]">The AI commander holds all four roles.</p>
                ) : n.seatCount === 0 ? (
                  <p className="text-sm text-[var(--text-muted)]">All four roles open.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {ROLE_ORDER.map((bit) => {
                      const holder = nationSeats(lobby, n.countryId).find((p) => (p.roles & bit) !== 0);
                      return (
                        <RoleChip
                          key={bit}
                          title={ROLE_TITLES[bit]}
                          holder={holder?.name ?? null}
                          claimed={!!holder && (holder.claimedRoles & bit) !== 0}
                        />
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {mineBody}

            {!n.isMine && n.seatCount > 0 && partnerOn && <p className="text-sm text-[var(--text)]">Partner: {partnerLabel(n.partner)}</p>}

            <details className="group rounded-sm border border-[var(--line)] bg-[var(--panel-solid)]">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 px-3 text-sm font-semibold text-[var(--text-strong)] [&::-webkit-details-marker]:hidden">
                <span>Intel: passives, units, superweapon</span>
                <span aria-hidden className="font-mono text-xs text-[var(--accent)]">
                  <span className="group-open:hidden">Show +</span>
                  <span className="hidden group-open:inline">Hide −</span>
                </span>
              </summary>
              <div className="px-3 pb-3">
                <NationIntel countryId={n.countryId} />
              </div>
            </details>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmSwitch}
        title={`Switch to ${n.name}?`}
        body={`You leave ${self?.countryId ? countryName(self.countryId) : 'your nation'} and your role claims reset.`}
        confirmLabel="Switch"
        onCancel={() => setConfirmSwitch(false)}
        onConfirm={() => {
          setConfirmSwitch(false);
          lobbyActions.selectCountry(n.countryId);
        }}
      />
    </li>
  );
}
