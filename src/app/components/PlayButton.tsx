'use client';

import { useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { getCountry } from '@/config/countries';
import { FIND_PLAYERS, QUICK_BATTLE } from '@/config/playNames';
import { cancelQuickPlay, isBusy, playVsAiUrl, quickPlay, quickPlayStore } from '@/lib/quickPlay';
import { roomList } from '@/lib/roomList';
import LaunchButton from './LaunchButton';

const LABEL = {
  idle: FIND_PLAYERS,
  connecting: 'Connecting…',
  searching: 'Finding a room…',
  joined: 'Deploying…',
  offline: FIND_PLAYERS,
  error: FIND_PLAYERS,
} as const;

/** False from a call without an answer until the next one is answered: the list of rooms keeps calling. The link's own status says "connecting" at every call. */
export const useServerAnswers = (): boolean => useSyncExternalStore(roomList.subscribe, roomList.getSnapshot, roomList.getServerSnapshot).status !== 'offline';

/** Into the best open room, for `nation` when it is known; a second press cancels. While the server does not answer, a battle against the AI instead. */
export default function PlayButton({ nation }: { nation?: string }) {
  const router = useRouter();
  const qp = useSyncExternalStore(quickPlayStore.subscribe, quickPlayStore.getSnapshot, quickPlayStore.getServerSnapshot);
  const plan = useBattlePlan();
  const answers = useServerAnswers();
  const busy = isBusy(qp.state);
  if (!answers && !busy)
    return <LaunchButton data-sfx="deploy" onClick={() => router.push(playVsAiUrl())} className="menu-quick" label={QUICK_BATTLE} sub={`${getCountry(plan.nation).name} vs ${plan.against}, against the AI`} />;
  return (
    <LaunchButton
      busy={busy}
      onClick={() => {
        if (busy) return cancelQuickPlay();
        void quickPlay((url) => router.push(url), { onlineOnly: true });
      }}
      className="menu-quick"
      label={LABEL[qp.state]}
      sub={busy ? 'Press again to cancel' : nation ? `${nation} vs real players` : 'Against real players'}
    />
  );
}
