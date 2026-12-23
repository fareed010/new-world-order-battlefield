import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

/** A large two-line button that starts a battle: what it does, then exactly what you get. Amber when `primary`. */
export default function LaunchButton({
  label,
  sub,
  primary = true,
  busy = false,
  shortcut,
  className = '',
  ref,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { label: string; sub: ReactNode; primary?: boolean; busy?: boolean; shortcut?: string; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      ref={ref}
      type="button"
      aria-busy={busy || undefined}
      className={`menu-launch relative flex min-h-[72px] w-full min-w-0 flex-col items-center justify-center gap-0.5 rounded-sm border px-2 py-2.5 text-center transition-colors duration-150 disabled:opacity-60 lg:px-4 ${
        primary
          ? 'border-transparent bg-[var(--cta)] text-[var(--on-cta)] hover:bg-[var(--cta-hover)]'
          : 'border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text-strong)] hover:border-[var(--accent)]'
      } ${className}`}
      {...rest}
    >
      <span className="menu-launch-label text-[18px] font-bold leading-tight lg:text-[20px]">{label}</span>
      <span className={`text-[12px] leading-tight sm:text-[13px] ${primary ? 'opacity-80' : 'text-[var(--text-muted)]'}`}>{sub}</span>
      {shortcut && (
        <kbd aria-hidden className="absolute right-1.5 top-1.5 flex h-5 min-w-5 items-center justify-center rounded-sm border border-current px-1 font-mono text-[12px] leading-none opacity-70 max-lg:hidden">
          {shortcut}
        </kbd>
      )}
      {busy && <span aria-hidden className={`bf-pulse absolute inset-x-0 bottom-0 h-0.5 ${primary ? 'bg-[var(--on-cta)]' : 'bg-[var(--accent)]'}`} />}
    </button>
  );
}
