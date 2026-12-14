/** Loading placeholder: TopBar shell and three grey rows (no spinner). */
export default function LobbySkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading the lobby" className="flex min-h-dvh flex-1 flex-col">
      <div className="h-[52px] border-b border-[var(--line)]">
        <div className="mx-auto flex h-full w-full max-w-[1360px] items-center gap-2 px-3 font-bold tracking-[0.1em] text-[var(--text-strong)] sm:px-6">
          <span aria-hidden className="inline-block h-3 w-3 rotate-45 bg-[var(--cta)]" />
          <span className="text-[13px] sm:text-[15px]">FRONTLINE COMMAND</span>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-[1360px] flex-col gap-3 px-3 py-6 sm:px-6">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 rounded-xl border border-[var(--line)] bg-[var(--panel)] opacity-70" />
        ))}
      </div>
    </div>
  );
}
