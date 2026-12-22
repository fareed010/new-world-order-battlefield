'use client';

import { useId, useRef, useState } from 'react';
import type { CountryId } from '@/shared/types';
import { parseTeam } from '@/lib/invite';
import Button from '../ui/Button';
import AnchoredError from '../ui/AnchoredError';

const clean = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
/**
 * A pasted invite link (/join/CODE or ?code=CODE) yields its code, and the nation to share when it is a
 * "Same team" link; anything else is cleaned as typed.
 */
const fromPaste = (v: string): { code: string; team: CountryId | null } => {
  const m = /(?:\/join\/|[?&]code=)([A-Za-z0-9]{5})(?![A-Za-z0-9])/.exec(v);
  return m ? { code: m[1].toUpperCase(), team: parseTeam(/[?&]team=([a-z_]+)/.exec(v)?.[1]) } : { code: clean(v), team: null };
};

/** Join a room by its 5-character code. */
export default function JoinByCodeForm({
  initialCode,
  disabled,
  unavailableReason,
  busy,
  autoFocus,
  labelledBy,
  onJoin,
  onUnavailable,
  error,
}: {
  /** The relay refused this code (e.g. no such briefing): shown inline while the box still holds that code. */
  error?: { code: string; message: string } | null;
  /** Why joining is unavailable while `disabled` (e.g. the uplink is offline): shown in the hint. */
  unavailableReason?: string;
  /** A join was tried while `disabled` (click or Enter): e.g. toast the reason. */
  onUnavailable?: () => void;
  /** Id of an outer heading; when given, the form's own "Join with code" heading is omitted. */
  labelledBy?: string;
  initialCode: string;
  disabled: boolean;
  busy: boolean;
  autoFocus?: boolean;
  onJoin: (code: string, team: CountryId | null) => void;
}) {
  // Home and /play can both be mounted (Cache Components), so the ids are per form.
  const uid = useId();
  const codeId = `${uid}-code`;
  const hintId = `${uid}-hint`;
  const [code, setCode] = useState(() => clean(initialCode));
  const [team, setTeam] = useState<CountryId | null>(null);
  // Set by a submit with a short code; cleared by the next edit. Drives the inline error.
  const [tried, setTried] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  /** A short code was submitted: show the error and hand focus back to the box, so typing goes on (playtest 11). */
  const tooShort = () => {
    setTried(true);
    inputRef.current?.focus();
  };
  const valid = /^[A-Z0-9]{5}$/.test(code);
  const showError = tried && !valid;
  const refused = !showError && error && error.code === code ? error.message : null;
  return (
    <form
      // The browser's own pattern check would block the submit silently: our inline hint explains it.
      noValidate
      className="flex flex-col gap-2"
      aria-labelledby={labelledBy ?? 'join-title'}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return tooShort();
        if (disabled) return onUnavailable?.();
        if (!busy) onJoin(code, team);
      }}
    >
      {!labelledBy && (
        <h2 id="join-title" className="text-base font-semibold text-[var(--text-strong)]">
          Join with code
        </h2>
      )}
      <div className="flex gap-2">
        <label htmlFor={codeId} className="sr-only">
          Room code (5 characters)
        </label>
        <input
          ref={inputRef}
          id={codeId}
          value={code}
          onChange={(e) => {
            setCode(clean(e.target.value));
            setTeam(null);
            setTried(false);
          }}
          onPaste={(e) => {
            e.preventDefault();
            const pasted = fromPaste(e.clipboardData.getData('text'));
            setCode(pasted.code);
            setTeam(pasted.team);
            setTried(false);
          }}
          aria-invalid={showError || !!refused || undefined}
          aria-describedby={hintId}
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
          type="submit"
          variant={autoFocus ? 'primary' : 'secondary'}
          className="flex-1 text-[13px]"
          // A short code still submits (Enter or click) so the inline error below can explain it.
          unavailable={disabled}
          onUnavailable={() => (valid ? onUnavailable?.() : tooShort())}
          busy={busy}
          busyText={`Joining ${code}…`}
          autoFocus={autoFocus}
          aria-describedby={!valid ? hintId : undefined}
        >
          Join briefing
        </Button>
      </div>
      {/* Always one line tall, so the panel never jumps when the code completes. */}
      <p
        id={hintId}
        role={showError || refused ? 'alert' : undefined}
        className={`min-h-4 text-xs ${showError || refused ? 'text-[#f87171]' : disabled && unavailableReason ? 'text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}
      >
        {showError
          ? `Codes are 5 characters: ${5 - code.length} more to go.`
          : refused
            ? refused
            : disabled && unavailableReason
            ? unavailableReason
            : valid
              ? `Ready: Join briefing ${code}.`
              : 'Enter the 5-character room code.'}
      </p>
      <AnchoredError anchor="entry-join" />
    </form>
  );
}
