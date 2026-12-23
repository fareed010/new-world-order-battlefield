import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import LobbyClient from './LobbyClient';
import LobbySkeleton from './LobbySkeleton';
import './briefing.css';
import '../menu/menu.css';

export const metadata: Metadata = pageMetadata('Lobby', 'Open or join a briefing, take a seat in a nation, claim your roles and get ready.', {
  robots: { index: false, follow: false },
});

export default function LobbyPage() {
  return (
    <div className="briefing flex min-h-dvh flex-1 flex-col">
      <Suspense fallback={<LobbySkeleton />}>
        <LobbyClient />
      </Suspense>
    </div>
  );
}
