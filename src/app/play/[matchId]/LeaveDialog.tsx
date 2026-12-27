'use client';

import { useRef, type Ref } from 'react';
import { useSteering } from '@/app/menu/useSteering';
import { Message } from './hud/Message';
import { HudButton } from './hud/ui';

/** Leaving a running battle cannot be taken back: asked first. */
export default function LeaveDialog({ ref, skirmish, crisis = false, cost, onStay, onLeave }: { ref: Ref<HTMLElement>; skirmish: boolean; crisis?: boolean; /** What leaving does. */ cost: string; onStay: () => void; onLeave: () => void }) {
  const what = crisis ? 'the war' : skirmish ? 'skirmish' : 'match';
  const root = useRef<HTMLDivElement>(null);
  useSteering(root, { anyKey: null, back: onStay });
  return (
    <div ref={root} className="absolute inset-0 z-40 flex items-center justify-center bg-[var(--shade)] p-3">
      <Message
        ref={ref}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="back-confirm-title"
        aria-describedby="back-confirm-body"
        tone="err"
        title={`Leave ${what}?`}
        titleId="back-confirm-title"
        className="w-[min(30rem,100%)]"
        actions={
          <>
            <HudButton autoFocus label={`Stay in ${what}`} tone="go" onClick={onStay} />
            <HudButton label={`Leave ${what}`} tone="danger" onClick={onLeave} />
          </>
        }
      >
        <p id="back-confirm-body">{cost}</p>
      </Message>
    </div>
  );
}
