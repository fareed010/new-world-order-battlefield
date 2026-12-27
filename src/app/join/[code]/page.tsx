import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import '../../lobby/briefing.css';
import JoinClient from './JoinClient';

export const metadata: Metadata = pageMetadata('Join room', 'You were invited to a New World Order Battlefield room.', {
  // Invite links are pasted into public chats: the short-lived room pages stay out of search results.
  robots: { index: false, follow: false },
});

/** /join/CODE: the short invite link (docs/player-flows.md D8), in the hub frame (JoinClient). */
export default function JoinPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <Suspense fallback={null}>
        <JoinClient params={params} />
      </Suspense>
    </div>
  );
}
