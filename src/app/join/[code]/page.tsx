import type { Metadata } from 'next';
import { Suspense } from 'react';
import '../../lobby/briefing.css';
import JoinClient from './JoinClient';

export const metadata: Metadata = { title: 'Join briefing', description: 'You were invited to a Frontline Command briefing.' };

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
