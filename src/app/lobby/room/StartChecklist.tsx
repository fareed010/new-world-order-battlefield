'use client';

import type { Blocker, FocusTarget } from '../model';

/** What still blocks the start, with "Fix" buttons. `autoFocus`: focus the first Fix (a popover). */
export default function StartChecklist({ blockers, onFix, autoFocus = false }: { blockers: Blocker[]; onFix: (t: FocusTarget) => void; autoFocus?: boolean }) {
  const firstFix = blockers.find((b) => b.fix && !b.done)?.id;
  if (blockers.length === 0)
    return (
      <p className="text-sm text-[var(--ok)]">
        <span aria-hidden>✓ </span>Everyone is ready. The match starts automatically.
      </p>
    );
  return (
    <ul className="flex flex-col gap-1.5" aria-label="Before the match can start">
      {blockers.map((b) => (
        <li key={b.id} className="flex min-h-[44px] items-center gap-2 text-sm">
          <span aria-hidden className={b.done ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>
            {b.done ? '✓' : '○'}
          </span>
          <span className="flex-1 text-[var(--text)]">
            <span className="sr-only">{b.done ? 'Done: ' : 'To do: '}</span>
            {b.text}
          </span>
          {b.fix && !b.done && (
            <button
              type="button"
              autoFocus={autoFocus && b.id === firstFix}
              onClick={() => onFix(b.fix!.target)}
              className="min-h-[44px] rounded-sm px-2 text-sm font-semibold text-[var(--accent)] hover:underline"
            >
              {b.fix.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
