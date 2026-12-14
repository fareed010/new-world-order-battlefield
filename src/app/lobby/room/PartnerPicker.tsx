'use client';

import { DOMESTIC_PARTNER, type PartnerId } from '@/shared/types';
import type { PartnerOption } from '../model';
import Segmented from '../ui/Segmented';
import AnchoredError from '../ui/AnchoredError';

/** President only (partnerMode 'bonus'): pick the nation's partner grant. */
export default function PartnerPicker({
  options,
  value,
  onChange,
  disabled,
}: {
  options: PartnerOption[];
  value: PartnerId | null;
  onChange: (p: PartnerId | null) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <span id="partner-label" className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        Partner
      </span>
      <Segmented<string>
        id="partner"
        labelledBy="partner-label"
        layout="card"
        value={value ?? DOMESTIC_PARTNER}
        disabled={disabled}
        onChange={(v) => onChange(v === DOMESTIC_PARTNER ? null : v)}
        options={options.map((o) => ({
          value: o.id,
          label: o.grant.name,
          description: (
            <>
              {o.grant.description}
              <span className="mt-0.5 block font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                {o.id === DOMESTIC_PARTNER ? 'Default' : o.name}
              </span>
            </>
          ),
        }))}
      />
      <p className="text-xs text-[var(--text-muted)]">
        Partners are shared: other nations may pick the same one. Changing it unreadies your nation.
      </p>
      <AnchoredError anchor="partner" />
    </div>
  );
}
