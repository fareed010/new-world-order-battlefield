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
      <legend className="text-[13px] font-semibold text-[var(--text-muted)]">Claim your roles</legend>
      <p id="claim-help" className="text-xs text-[var(--text-muted)]">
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
                className={`flex min-h-[52px] flex-col items-start justify-center rounded-sm border px-3 py-2 text-left transition-colors ${
                  o.mine
                    ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]'
                    : 'border-[var(--line-strong)] bg-[var(--panel-raised)] hover:border-[var(--accent)]'
                } ${off ? 'cursor-not-allowed opacity-55 hover:border-[var(--line-strong)]' : ''}`}
              >
                <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-[var(--text-strong)]">
                  {o.title}
                  <span aria-hidden className={`font-mono text-[11px] ${o.mine ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                    {o.mine ? '✓ Chosen' : '○ Take'}
                  </span>
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  At start: {o.holderIsMe ? 'you' : (o.holder ?? 'nobody')}
                </span>
              </button>
              <span id={descId} className="text-xs text-[var(--text-muted)]">
                {describe(o.bit)}
              </span>
              {reason && (
                <span id={reasonId} className="text-xs text-[var(--text-muted)]">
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
          className="min-h-[44px] self-start text-sm text-[var(--accent)] hover:underline"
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
