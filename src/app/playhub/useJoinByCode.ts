'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { QUICK_BATTLE } from '@/config/playNames';
import { askBeforeJoinLeaves, joinAndSeat, joinCodeErrorCopy, joinErrorToast, playVsAiUrl } from '@/lib/quickPlay';
import type { CountryId } from '@/shared/types';
import { showToast } from '@/app/toasts/toastStore';

/** Join with a room code (Home and /play): asks before leaving a held briefing, and keeps refusals about the code inline. */
export function useJoinByCode() {
  const router = useRouter();
  const [joining, setJoining] = useState(false);
  // A refusal about the typed code, shown inline under the code box (until the code is edited).
  const [joinError, setJoinError] = useState<{ code: string; message: string } | null>(null);
  const offlineToast = () =>
    showToast({
      key: 'playhub-offline',
      title: 'Uplink offline',
      body: "Can't reach the game server right now. Play a battle vs AI, or try again in a moment.",
      tone: 'warning',
      actions: [{ label: QUICK_BATTLE, onClick: () => router.push(playVsAiUrl()) }],
    });
  const join = async (code: string, team: CountryId | null = null, force = false): Promise<void> => {
    // Polish loop 69: joining another room drops the briefing this tab waits in; ask first.
    if (!force && askBeforeJoinLeaves({ code }, (url) => router.push(url), () => void join(code, team, true))) return;
    setJoining(true);
    setJoinError(null);
    const err = await joinAndSeat({ code }, (url) => router.push(url), { toastErrors: false, team });
    setJoining(false);
    if (!err) return;
    const inline = joinCodeErrorCopy(err, code);
    if (inline) setJoinError({ code, message: inline });
    else if (err === 'OFFLINE') offlineToast();
    else joinErrorToast(err);
  };
  return { joining, joinError, join, offlineToast };
}
