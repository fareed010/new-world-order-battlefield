import type { Metadata } from 'next';
import Link from 'next/link';
import './lobby/briefing.css';
import AppNav from './shell/AppNav';
import TabBar from './shell/TabBar';
import SkipLink from './shell/SkipLink';
import { ErrorCard, HqLink, errorBtn } from './shell/ErrorCard';

export const metadata: Metadata = { title: 'Not found' };

/** Unknown URLs (and notFound()): the hub shell (nav, TabBar) around a briefing-style card, with a way back. */
export default function NotFound() {
  return (
    <div className="briefing hub flex min-h-dvh flex-1 flex-col">
      <SkipLink />
      <AppNav />
      <main id="content" tabIndex={-1} className="flex flex-1 flex-col pb-[calc(64px+env(safe-area-inset-bottom))] focus:outline-none md:pb-0">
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
      </main>
      <TabBar />
    </div>
  );
}
