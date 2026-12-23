'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { getCountry } from '@/config/countries';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { defaultSkirmishDifficulty } from '@/lib/history';
import { PLAY_VS_AI, playVsAiUrl } from '@/lib/quickPlay';
import { relayStore } from '@/lib/relayClient';
import PlayButton from '@/app/components/PlayButton';
import LaunchButton from '@/app/components/LaunchButton';
import { useHistory } from '@/app/identity/useProfile';
import { fallInto } from '@/app/earth/stage';
import { warmBattle } from '@/app/earth/warm';
import { useBattlePlan } from './useBattlePlan';

/**
 * Home's two buttons. Each names the nation and the opponent before the click. They never swap places;
 * amber marks the one to press: Play vs AI until the first win (or while the relay is down), then Quick
 * match. On a phone they are docked above the tab bar, so they stay on screen while the page scrolls.
 */
export default function PlayActions() {
  const router = useRouter();
  const { nation, rivals, battlefield } = useBattlePlan();
  const history = useHistory();
  const offline = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot).status === 'closed';
  const [starting, setStarting] = useState(false);
  // cacheComponents keeps this route mounted but hidden: the cleanup runs then, so the button is live again on return.
  useEffect(() => () => setStarting(false), []);
  useEffect(() => warmBattle(battlefield), [battlefield]);
  const onlineFirst = !offline && history.some((e) => e.result === 'win');
  const name = getCountry(nation).name;
  return (
    <div
      data-home-actions
      className="grid grid-cols-2 gap-2 short:beside:-order-1 stacked:fixed stacked:inset-x-0 stacked:bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom))] stacked:z-30 stacked:border-t stacked:border-[var(--line)] stacked:bg-[var(--panel-solid)] stacked:p-2 short:stacked:static short:stacked:border-0 short:stacked:bg-transparent short:stacked:p-0 beside:gap-3"
    >
      <LaunchButton
        primary={!onlineFirst}
        label={starting ? 'Deploying…' : PLAY_VS_AI}
        sub={`${name} vs ${rivals.length} ${AI_DIFFICULTY_LABEL[defaultSkirmishDifficulty(history)]} AI`}
        disabled={starting}
        data-sfx="deploy"
        onClick={() => {
          setStarting(true);
          router.push(fallInto(playVsAiUrl()));
        }}
      />
      <PlayButton quickMatchAs={name} primary={onlineFirst} shortcut />
    </div>
  );
}
