import type { Metadata } from 'next';
import { Suspense } from 'react';
import LobbyClient from './LobbyClient';

export const metadata: Metadata = {
  title: 'Lobby',
  description: 'Create or join a room, pick your country and get ready for battle.',
};

function LobbyFallback() {
  return (
    <div className="flex flex-1 items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Establishing uplink…
    </div>
  );
}

export default function LobbyPage() {
  return (
    <div className="flex flex-1 flex-col bg-[#05080c] text-slate-200 [background-image:linear-gradient(rgba(45,212,191,0.05)_1px,transparent_1px),linear-gradient(90deg,rgba(45,212,191,0.05)_1px,transparent_1px)] [background-size:32px_32px]">
      <Suspense fallback={<LobbyFallback />}>
        <LobbyClient />
      </Suspense>
    </div>
  );
}
