import { menuFont } from '../menu/font';

/** Loading placeholder: TopBar shell and three grey rows (no spinner). */
export default function LobbySkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the lobby" className="flex min-h-dvh flex-1 flex-col">
      <div className={`menu-topbar ${menuFont.variable}`}>
        <div className="mx-auto flex h-[52px] w-full max-w-[1360px] items-center px-2 sm:px-6">
          <span className="menu-topbar-title pl-7">Briefing</span>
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
