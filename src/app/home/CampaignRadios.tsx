'use client';

import { CAMPAIGN } from '@/config/campaign';
import { hasStar, isOpen, isWon } from '@/lib/campaign';
import Glyph from '@/app/components/icons/Glyph';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';
import { lookAtOperation, useCampaign } from './useCampaign';

/** The campaign's operations in order. Every one can be read; only the open ones can be launched. */
export default function CampaignRadios({ labelledBy }: { labelledBy: string }) {
  const { progress, chosen } = useCampaign();
  const radio = useRovingRadio(
    CAMPAIGN.map((op) => op.id),
    chosen.id,
    lookAtOperation,
  );
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-4 gap-1.5 lg:grid-cols-8">
      {CAMPAIGN.map((op, i) => {
        const on = op === chosen;
        const won = isWon(op, progress);
        const open = isOpen(op, progress);
        return (
          <button
            key={op.id}
            type="button"
            role="radio"
            aria-checked={on}
            {...radio(i)}
            onClick={() => lookAtOperation(op.id)}
            className={`flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-1 rounded-sm border px-1 py-2 transition-colors duration-150 ${
              on ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]' : 'border-[var(--line-strong)] bg-[var(--panel)] hover:border-[var(--accent)]'
            }`}
          >
            <span className={`text-[16px] font-bold leading-none ${won ? 'text-[var(--ok)]' : open ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`}>
              {open ? (
                i + 1
              ) : (
                <>
                  <span className="sr-only">{i + 1}</span>
                  <Glyph id="lock" className="h-4 w-4" />
                </>
              )}
              {won && <span aria-hidden> {hasStar(op, progress) ? '★' : '✓'}</span>}
              <span className="sr-only">{won ? (hasStar(op, progress) ? ', won with the star' : ', won') : open ? ', next' : ', locked'}</span>
            </span>
            <span className={`text-center text-[12px] font-semibold leading-tight ${on ? 'text-[var(--text-strong)]' : open ? 'text-[var(--text)]' : 'text-[var(--text-muted)]'}`}>{op.codename}</span>
          </button>
        );
      })}
    </div>
  );
}
