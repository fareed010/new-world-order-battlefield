'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { GA_ID, browserRefuses, screenOf, sendScreen, stopStats, usageStats } from '@/lib/usageStats';
import { menuSeen } from '@/app/menu/boot';
import { dismissToastKey, showToast } from '@/app/toasts/toastStore';

const ASK = 'usage-stats';
/** Where the question may stand: the menus. Never over a battle, a lobby or an invitation. */
const MENUS: readonly string[] = ['/', '/settings', '/matches', '/profile', '/skirmish', '/play'];

/** Asks once whether visits may be counted, and counts them after a yes. Settings > Data changes the answer. */
export default function UsageStats() {
  const pathname = usePathname() ?? '/';
  const answer = useSyncExternalStore(usageStats.subscribe, usageStats.get, () => usageStats.initial);
  useEffect(() => {
    if (GA_ID && answer === true) sendScreen(pathname);
    if (GA_ID && answer === false) stopStats();
  }, [answer, pathname]);
  // Not over the title screen: a first visit starts there.
  const inMenu = useSyncExternalStore(menuSeen.subscribe, menuSeen.get, () => menuSeen.initial);
  const ask = GA_ID !== null && answer === null && inMenu && MENUS.includes(screenOf(pathname));
  useEffect(() => {
    if (!ask || browserRefuses()) return;
    showToast({
      key: ASK,
      title: 'Count your visit?',
      body: 'Google Analytics would tell us which screens are used. It sets a cookie. No ads, no call sign, no room codes.',
      tone: 'info',
      silent: true,
      durationMs: 0,
      actions: [
        { label: 'Yes', onClick: () => usageStats.set(true) },
        { label: 'No', onClick: () => usageStats.set(false) },
      ],
    });
    return () => dismissToastKey(ASK);
  }, [ask]);
  return null;
}
