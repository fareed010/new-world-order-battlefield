'use client';

import type { ClaimOption } from '../model';
import AnchoredError from '../ui/AnchoredError';
import InlineError from '../ui/InlineError';
import { ROLE_JOBS } from './roleCopy';

const describe = (bit: number) => `${ROLE_JOBS[bit].job} ${ROLE_JOBS[bit].also}`;

function reasonText(o: ClaimOption): string | null {
  if (o.reason === 'ROLE_TAKEN') return `Claimed by ${o.takenBy}`;
  if (o.reserved) return 'Kept for a teammate who has not chosen yet';
  if (o.reason === 'ROLE_LIMIT') return `Limit: ${o.max} role${o.max === 1 ? '' : 's'} while ${o.seats} seats share this nation`;
  if (o.reason === 'READY') return 'Stand down to change roles';
  return null;
}

/** My role claims (own nation only): one aria-pressed toggle per role. */
export default function RoleClaimer({
  options,
  claimedMask,
  lightWarning,
  pending,
  onClaim,
}: {
  options: ClaimOption[];
  claimedMask: number;
  lightWarning: boolean;
  pending: boolean;
  onClaim: (mask: number) => void;
}) {
  const standingBy = options.some((o) => o.reason === 'READY');
  return (
    <fieldset id="claim-roles" className="flex flex-col gap-2" aria-describedby="claim-help">
      <legend className="menu-label">Claim your roles</legend>
      <p id="claim-help" className="text-[13px] text-[var(--text-muted)]">
        Unclaimed roles are shared out automatically by join order.
        {standingBy && <span className="block font-semibold text-[var(--warn)]">Stand down to change roles.</span>}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => {
          // READY applies to every role: said once above the grid instead of under each option.
          const reason = o.reason === 'READY' ? null : !o.mine ? reasonText(o) : null;
          const off = o.reason === 'READY' || (!o.mine && o.disabled);
          const descId = `role-desc-${o.bit}`;
          const reasonId = `role-reason-${o.bit}`;
          return (
            <div key={o.bit} className="flex flex-col gap-1">
              <button
                type="button"
                aria-pressed={o.mine}
                aria-disabled={off || pending || undefined}
                aria-describedby={`${descId}${reason ? ` ${reasonId}` : ''}`}
                onClick={() => !off && !pending && onClaim(claimedMask ^ o.bit)}
                className={`menu-option ${o.mine ? 'lobby-chosen' : ''} ${off ? 'cursor-not-allowed opacity-55' : ''}`}
              >
                <span className="menu-option-name">
                  {o.title}
                  <small>At start: {o.holderIsMe ? 'you' : (o.holder ?? 'nobody')}</small>
                </span>
                <span aria-hidden className={`lobby-word ${o.mine ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'}`}>
                  {o.mine ? 'Chosen' : 'Take'}
                </span>
              </button>
              <span id={descId} className="text-[13px] text-[var(--text-muted)]">
                {describe(o.bit)}
              </span>
              {reason && (
                <span id={reasonId} className="text-[13px] text-[var(--text-muted)]">
                  {reason}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {/* A ready seat may not change its claims: the relay refuses it (the line above says what to do). */}
      {claimedMask !== 0 && !standingBy && (
        <button
          type="button"
          onClick={() => !pending && onClaim(0)}
          className="menu-act menu-act-small menu-act-plain self-start"
        >
          Clear my claims
        </button>
      )}
      {lightWarning && (
        <InlineError tone="warning" alert={false}>
          Mining Command alone is a light role. Consider also claiming Chief of Defence or Premier.
        </InlineError>
      )}
      <AnchoredError anchor="claim-roles" />
    </fieldset>
  );
}
