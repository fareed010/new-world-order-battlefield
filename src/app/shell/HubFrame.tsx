import type { ReactNode } from 'react';
import '../lobby/briefing.css';
import '../menu/menu.css';
import Backdrop from '../menu/Backdrop';
import { CardScreen } from './Screen';
import SkipLink from './SkipLink';

/**
 * The menus' frame for a single card on a page outside the (hub) route group: the 404 page, an invitation and
 * the dead-end /play/<code> screens.
 */
export default function HubFrame({ children }: { children: ReactNode }) {
  return (
    <div className="briefing hub flex min-h-dvh flex-1 flex-col">
      <SkipLink />
      <Backdrop />
      <main id="content" tabIndex={-1} className="focus:outline-none">
        <CardScreen>{children}</CardScreen>
      </main>
    </div>
  );
}
