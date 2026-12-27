'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { relayStore } from '@/lib/relayClient';
import { cancelQuickPlay, isBusy, quickPlay, quickPlayStore } from '@/lib/quickPlay';
import LaunchButton from './LaunchButton';

const LABEL = {
  idle: 'Quick battle',
  connecting: 'Contacting HQ…',
  searching: 'Finding a room…',
  joined: 'Deploying…',
  offline: 'Quick battle',
  error: 'Quick battle',
} as const;

/** QUICK MATCH (docs/player-flows.md 7.1): into the best open room, for `nation` when it is known. A second press cancels. */
export default function PlayButton({ nation }: { nation?: string }) {
  const router = useRouter();
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const busy = isBusy(qp.state);
  return (
    <LaunchButton
      busy={busy}
      onClick={() => {
        if (busy) return cancelQuickPlay();
        void quickPlay((url) => router.push(url), { onlineOnly: true });
      }}
      className="menu-quick"
      label={LABEL[qp.state]}
      sub={busy ? 'Press again to cancel' : relay.status === 'closed' ? 'Offline. Press to try again' : nation ? `${nation} vs real players` : 'Against real players'}
    />
  );
}
