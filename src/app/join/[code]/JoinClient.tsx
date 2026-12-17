'use client';

import { use, useSyncExternalStore } from 'react';
import { browser } from 'react-dom';
import { relayStore } from '@/lib/relayClient';
import LobbyShell from '@/app/lobby/shell/LobbyShell';
import TopBar from '@/app/lobby/shell/TopBar';
import StorageNotice from '@/app/shell/StorageNotice';
import InviteLanding from '../InviteLanding';

export default function JoinClient({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  use(browser('The invite landing reads the local profile and talks to the relay.'));
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  return (
    <LobbyShell topBar={<TopBar status={snap.status} pingMs={snap.pingMs} />} strip={<StorageNotice />}>
      <InviteLanding rawCode={safeDecode(code)} />
    </LobbyShell>
  );
}

/** A param that is still not valid percent-encoding (e.g. a double-encoded, cut-off link) is just an invalid code. */
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
