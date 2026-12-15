import type { Metadata } from 'next';
import Link from 'next/link';
import HubFrame from './shell/HubFrame';
import { ErrorCard, HqLink, errorBtn } from './shell/ErrorCard';

export const metadata: Metadata = { title: 'Not found' };

/** Unknown URLs (and notFound()): the hub shell (nav, TabBar) around a briefing-style card, with a way back. */
export default function NotFound() {
  return (
    <HubFrame>
      <ErrorCard
        kicker="Error 404"
        title="Off the map"
        tone="warn"
        actions={
          <>
            <Link href="/play" className={errorBtn.primary}>
              Play
            </Link>
            <HqLink />
          </>
        }
      >
        <p>There is nothing at this address. Check the link, or pick up from HQ.</p>
      </ErrorCard>
    </HubFrame>
  );
}
