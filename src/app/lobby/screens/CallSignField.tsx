'use client';

/** Call sign input (kept in localStorage). */
export default function CallSignField({
  value,
  onChange,
  error,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  error: string | null;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="callsign" className="text-sm font-semibold text-[var(--text-strong)]">
        Call sign
      </label>
      <input
        id="callsign"
        value={value}
        onChange={(e) => onChange(e.target.value.slice(0, 24))}
        maxLength={24}
        autoComplete="nickname"
        placeholder="e.g. Falcon"
        disabled={disabled}
        aria-invalid={!!error || undefined}
        aria-describedby={error ? 'callsign-help callsign-error' : 'callsign-help'}
        className="min-h-[44px] rounded-lg border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 text-[16px] text-[var(--text-strong)] placeholder:text-[var(--text-dim)] focus:border-[var(--accent)] disabled:opacity-60"
      />
      <p id="callsign-help" className="text-xs text-[var(--text-muted)]">
        Shown to others in the room. Do not use your real name.
      </p>
      {error && (
        <p id="callsign-error" role="alert" className="text-xs font-semibold text-[var(--err)]">
          <span aria-hidden>⊘ </span>
          {error}
        </p>
      )}
    </div>
  );
}
