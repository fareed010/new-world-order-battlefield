'use client';

import { use, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { relayStore } from '@/lib/relayClient';
import LobbyShell from '@/app/lobby/shell/LobbyShell';
import TopBar from '@/app/lobby/shell/TopBar';
import InviteLanding from '../InviteLanding';

export default function JoinClient({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  use(browser('The invite landing reads the local profile and talks to the relay.'));
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  return (
    <LobbyShell topBar={<TopBar status={snap.status} pingMs={snap.pingMs} />}>
      <InviteLanding rawCode={decodeURIComponent(code)} />
    </LobbyShell>
  );
}
