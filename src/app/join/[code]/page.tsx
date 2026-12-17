import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import '../../lobby/briefing.css';
import JoinClient from './JoinClient';

export const metadata: Metadata = pageMetadata('Join briefing', 'You were invited to a Frontline Command briefing.', {
  // Invite links are pasted into public chats: the short-lived room pages stay out of search results.
  robots: { index: false, follow: false },
});

/** /join/CODE: the short invite link (docs/player-flows.md D8). Outside the hub shell, like the lobby. */
export default function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <div className="briefing flex min-h-dvh flex-1 flex-col">
      <Suspense fallback={null}>
        <JoinClient params={params} />
      </Suspense>
    </div>
  );
}
