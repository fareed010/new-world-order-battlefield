'use client';

import { useId, useState } from 'react';
import { CALL_SIGN_MAX, generateCallSign, restrictCallSign } from '@/lib/callSign';

/**
 * Call sign editor (docs/player-flows.md D3), generalised from the lobby's old CallSignField. Commits
 * on blur / Enter (an empty value keeps the old one); "New" generates another. The value is cleaned
 * exactly as the relay cleans names, so what you see is what others see.
 */
export default function CallSignInput({
  value,
  onCommit,
  label = 'Call sign',
  autoFocus,
  compact,
}: {
  value: string;
  onCommit: (v: string) => void;
  label?: string;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  // Set when the last commit dropped characters outside A-Z, 0-9, space, - _ . (cleared by typing).
  const [notice, setNotice] = useState(false);
  const shown = draft ?? value;
  const invalid = draft !== null && restrictCallSign(draft).removed;
  const commit = () => {
    if (draft === null) return;
    const { value: clean, removed } = restrictCallSign(draft);
    if (clean && clean !== value) onCommit(clean);
    setNotice(removed);
    setDraft(null);
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
        {label}
      </label>
      <div className="flex gap-2">
        <input
          id={id}
          value={shown}
          autoFocus={autoFocus}
          onChange={(e) => {
            setDraft(e.target.value.slice(0, CALL_SIGN_MAX));
            setNotice(false);
          }}
          aria-invalid={invalid || undefined}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit();
            } else if (e.key === 'Escape' && draft !== null) {
              e.stopPropagation();
              setDraft(null);
            }
          }}
          maxLength={CALL_SIGN_MAX}
          autoComplete="nickname"
          spellCheck={false}
          aria-describedby={`${id}-help`}
          className="min-h-[44px] min-w-0 flex-1 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 font-mono text-[16px] uppercase tracking-[0.08em] text-[var(--text-strong)] focus:border-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => {
            setDraft(null);
            onCommit(generateCallSign());
          }}
          className="min-h-[44px] rounded-sm border border-[var(--line-strong)] px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-muted)] hover:border-[var(--accent)] hover:text-[var(--text-strong)]"
        >
          New
        </button>
      </div>
      {invalid || notice ? (
        <p id={`${id}-help`} role="status" className="text-xs text-[#fbbf24]">
          {invalid
            ? 'Only letters A-Z, digits, spaces, - _ and . are kept; the rest is removed when you save.'
            : 'Saved without the characters call signs cannot use (letters A-Z, digits, spaces, - _ . only).'}
        </p>
      ) : (
        !compact && (
          <p id={`${id}-help`} className="text-xs text-[var(--text-muted)]">
            Shown to others in a briefing. Stored on this device only. Do not use your real name.
          </p>
        )
      )}
    </div>
  );
}
