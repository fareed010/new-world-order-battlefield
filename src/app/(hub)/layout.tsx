import '../lobby/briefing.css';
import '../menu/menu.css';
import Backdrop from '../menu/Backdrop';
import SkipLink from '../shell/SkipLink';
import StorageNotice from '../shell/StorageNotice';

/**
 * The menus (docs/player-flows.md sections 3 and 8): the main menu, Play, Matches, Custom battle, Profile and Settings lie
 * over one scene, which goes on while they change. The lobby, the invite landing and the game sit outside it.
 * Toasts and the invite watcher are app-wide (root layout).
 */
export default function HubLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="briefing hub flex min-h-dvh flex-1 flex-col">
      <SkipLink />
      <Backdrop />
      <StorageNotice />
      <main id="content" tabIndex={-1} className="focus:outline-none">
        {children}
      </main>
    </div>
  );
}
