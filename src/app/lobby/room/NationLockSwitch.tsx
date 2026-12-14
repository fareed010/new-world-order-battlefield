'use client';

import Switch from '../ui/Switch';
import AnchoredError from '../ui/AnchoredError';

/** First seat only: close the nation to new seats. */
export default function NationLockSwitch({ locked, onChange, disabled }: { locked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <Switch id="lock" checked={locked} onChange={onChange} label="Close nation to new seats" describedBy="lock-desc" disabled={disabled} />
      <p id="lock-desc" className="text-xs text-[var(--text-muted)]">
        Only seats already here stay. Reopens when everyone leaves.
      </p>
      <AnchoredError anchor="lock" />
    </div>
  );
}
