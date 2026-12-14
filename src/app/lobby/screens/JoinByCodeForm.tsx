'use client';

import { useState } from 'react';
import Button from '../ui/Button';
import AnchoredError from '../ui/AnchoredError';

const clean = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
/** A pasted invite link (/join/CODE or ?code=CODE) yields its code; anything else is cleaned as typed. */
const fromPaste = (v: string) => {
  const m = /(?:\/join\/|[?&]code=)([A-Za-z0-9]{5})(?![A-Za-z0-9])/.exec(v);
  return m ? m[1].toUpperCase() : clean(v);
};

/** Join a room by its 5-character code. */
export default function JoinByCodeForm({
  initialCode,
  disabled,
  busy,
  autoFocus,
  labelledBy,
  onJoin,
}: {
  /** Id of an outer heading; when given, the form's own "Join with code" heading is omitted. */
  labelledBy?: string;
  initialCode: string;
  disabled: boolean;
  busy: boolean;
  autoFocus?: boolean;
  onJoin: (code: string) => void;
}) {
  const [code, setCode] = useState(() => clean(initialCode));
  const valid = /^[A-Z0-9]{5}$/.test(code);
  return (
    <form
      className="flex flex-col gap-2"
      aria-labelledby={labelledBy ?? 'join-title'}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid && !disabled && !busy) onJoin(code);
      }}
    >
      {!labelledBy && (
        <h2 id="join-title" className="text-base font-semibold text-[var(--text-strong)]">
          Join with code
        </h2>
      )}
      <div className="flex gap-2">
        <label htmlFor="room-code" className="sr-only">
          Room code (5 characters)
        </label>
        <input
          id="room-code"
          value={code}
          onChange={(e) => setCode(clean(e.target.value))}
          onPaste={(e) => {
            e.preventDefault();
            setCode(fromPaste(e.clipboardData.getData('text')));
          }}
          inputMode="text"
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          maxLength={5}
          pattern="[A-Z0-9]{5}"
          placeholder="CODE"
          className="min-h-[44px] w-[8.5rem] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 text-center font-mono text-xl uppercase tracking-[0.3em] text-[var(--text-strong)] placeholder:text-[var(--text-dim)] focus:border-[var(--accent)]"
        />
        <Button
          id="entry-join"
          type="submit"
          variant={autoFocus ? 'primary' : 'secondary'}
          className="flex-1"
          unavailable={!valid || disabled}
          busy={busy}
          busyText={`Joining ${code}…`}
          autoFocus={autoFocus}
          aria-describedby={!valid ? 'join-hint' : undefined}
        >
          Join briefing
        </Button>
      </div>
      {!valid && (
        <p id="join-hint" className="text-xs text-[var(--text-muted)]">
          Enter the 5-character room code.
        </p>
      )}
      <AnchoredError anchor="entry-join" />
    </form>
  );
}
