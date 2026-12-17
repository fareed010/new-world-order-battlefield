/** Loading placeholder: TopBar shell and three grey rows (no spinner). */
export default function LobbySkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the lobby" className="flex min-h-dvh flex-1 flex-col">
      <div className="h-[52px] border-b border-[var(--line)]">
        <div className="mx-auto flex h-full w-full max-w-[1360px] items-center gap-2 whitespace-nowrap px-3 font-mono text-[13px] font-bold tracking-[0.1em] text-[var(--text-strong)] min-[400px]:tracking-[0.2em] sm:px-6">
          <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rotate-45 border border-[var(--cta)]" />
          <span>FRONTLINE COMMAND</span>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-3 px-3 py-6 sm:px-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-sm border border-[var(--line)] bg-[var(--panel)] opacity-70" />
        ))}
      </div>
    </div>
  );
}
