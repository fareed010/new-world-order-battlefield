'use client';

import { Toggle } from '@/app/menu/controls';
import AnchoredError from '../ui/AnchoredError';

/** First seat only: close the nation to new seats. */
export default function NationLockSwitch({ locked, onChange, disabled }: { locked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-col gap-1">
      <Toggle id="lock" value={locked} onChange={(v) => !disabled && onChange(v)} label="Nation closed" note="Nobody else can join it" />
      <AnchoredError anchor="lock" />
    </div>
  );
}
