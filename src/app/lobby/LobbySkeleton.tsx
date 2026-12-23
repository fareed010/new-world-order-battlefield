
/** Loading placeholder: TopBar shell and three grey rows (no spinner). */
export default function LobbySkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading the lobby" className="lobby flex min-h-dvh flex-1 flex-col">
      <div className="menu-topbar">
        <div className="flex w-full items-center">
          <span className="menu-topbar-title pl-7">Room</span>
        </div>
      </div>
      <div className="flex w-full flex-col gap-3 px-[var(--edge)] py-6 lg:w-[400px]">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 bg-[rgba(7,9,11,0.8)]" />
        ))}
      </div>
    </div>
  );
}
