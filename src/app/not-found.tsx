import type { Metadata } from 'next';
import Link from 'next/link';
import HubFrame from './shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from './shell/ErrorCard';

export const metadata: Metadata = { title: 'Not found' };

/** Unknown URLs (and notFound()): the menus' frame around a card, with a way back. */
export default function NotFound() {
  return (
    <HubFrame>
      <ErrorCard
        kicker="Error 404"
        title="Off the map"
        tone="warn"
        actions={
          <>
            <HqLink primary />
            <Link href="/play" className={errorBtn.outline}>
              Multiplayer
            </Link>
          </>
        }
      >
        <p>There is nothing at this address. Check the link, or go on from the main menu.</p>
      </ErrorCard>
    </HubFrame>
  );
}
