import '../lobby/briefing.css';
import AppNav from '../shell/AppNav';
import TabBar from '../shell/TabBar';

/**
 * The hub shell (docs/player-flows.md sections 3 and 8): Home, Play, Matches, Profile and Settings
 * share the briefing tokens, the top nav (desktop) and the bottom TabBar (phone). The lobby, the
 * invite landing and the game sit outside it. Toasts and the invite watcher are app-wide (root layout).
 */
export default function HubLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="briefing hub flex min-h-dvh flex-1 flex-col">
      <a
        href="#content"
        className="sr-only z-50 rounded-sm bg-[var(--cta)] px-4 py-3 font-semibold text-[var(--on-cta)] focus:not-sr-only focus:fixed focus:left-3 focus:top-2"
      >
        Skip to content
      </a>
      <AppNav />
      <main id="content" tabIndex={-1} className="flex flex-1 flex-col pb-[calc(64px+env(safe-area-inset-bottom))] focus:outline-none md:pb-0">
        {children}
      </main>
      <TabBar />
    </div>
  );
}
