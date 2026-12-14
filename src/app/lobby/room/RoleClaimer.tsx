'use client';

import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import type { ClaimOption } from '../model';
import AnchoredError from '../ui/AnchoredError';
import InlineError from '../ui/InlineError';

/** Generic role descriptions (the same for every nation). */
export const ROLE_DESCRIPTIONS: Record<number, string> = {
  [ROLE_PRESIDENT]: 'Alliances, partner choice, superweapon authority.',
  [ROLE_PREMIER]: 'Base building and production structures.',
  [ROLE_MINING]: 'Harvesters, refineries, ore economy.',
  [ROLE_MILITARY]: 'Commands combat units.',
};

function reasonText(o: ClaimOption): string | null {
  if (o.reason === 'ROLE_TAKEN') return `Claimed by ${o.takenBy}`;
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
      <legend className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">Claim your roles</legend>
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
                title={ROLE_DESCRIPTIONS[o.bit]}
                onClick={() => !off && !pending && onClaim(claimedMask ^ o.bit)}
                className={`flex min-h-[52px] flex-col items-start justify-center rounded-sm border px-3 py-2 text-left transition-colors ${
                  o.mine
                    ? 'border-[var(--accent)] bg-[rgba(45,212,191,0.08)]'
                    : 'border-[var(--line-strong)] bg-[var(--panel-raised)] hover:border-[var(--accent)]'
                } ${off ? 'cursor-not-allowed opacity-55 hover:border-[var(--line-strong)]' : ''}`}
              >
                <span className="flex w-full items-center justify-between gap-2 text-sm font-semibold text-[var(--text-strong)]">
                  {o.title}
                  <span aria-hidden className={`font-mono text-[11px] ${o.mine ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}`}>
                    {o.mine ? '✓ CLAIMED' : '○ CLAIM'}
                  </span>
                </span>
                <span className="text-xs text-[var(--text-muted)]">
                  At start: {o.holderIsMe ? 'you' : (o.holder ?? 'nobody')}
                </span>
              </button>
              <span id={descId} className="sr-only">
                {ROLE_DESCRIPTIONS[o.bit]}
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
      {claimedMask !== 0 && (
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
