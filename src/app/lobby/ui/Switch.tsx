'use client';

/** On/off toggle (role=switch). */
export default function Switch({
  id,
  checked,
  onChange,
  label,
  describedBy,
  disabled,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  describedBy?: string;
  disabled?: boolean;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-describedby={describedBy}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onChange(!checked)}
      className={`flex min-h-[44px] items-center gap-3 rounded-sm text-left text-sm font-semibold text-[var(--text-strong)] ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      }`}
    >
      <span
        aria-hidden
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-sm border transition-colors ${
          checked ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--line-strong)] bg-[var(--panel-solid)]'
        }`}
      >
        <span
          className={`absolute h-4 w-4 rounded-[1px] transition-transform duration-[120ms] ${
            checked ? 'translate-x-6 bg-[var(--on-accent)]' : 'translate-x-1 bg-[var(--text-muted)]'
          }`}
        />
      </span>
      <span>
        {label}
        {/* Visual only (playtest 10): in the name it read 'Auto-ready in quick playON'; aria-checked says the state. */}
        <span aria-hidden className="ml-2 font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
          {checked ? 'On' : 'Off'}
        </span>
      </span>
    </button>
  );
}
