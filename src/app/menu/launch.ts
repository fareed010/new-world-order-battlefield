'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { loadingShare } from '@/app/play/[matchId]/loading/share';
import { briefOf, type BattleBrief } from '@/lib/battleBrief';
import { upcomingSkirmishId } from '@/lib/skirmish';
import { leaveFor } from './stage';

export interface Launch {
  /** The battle that is on its way, from the press until its page takes over. */
  to: BattleBrief | null;
  /** `start` builds the battle and gives its address. */
  launch: (start: () => string) => void;
}

/** Starts one battle, however often it is pressed. */
export function useLaunch(): Launch {
  const router = useRouter();
  const [to, setTo] = useState<BattleBrief | null>(null);
  // Every battle has an address of its own, which no cache has seen: without this the press waits for a server far away.
  useEffect(() => router.prefetch(`/play/${encodeURIComponent(upcomingSkirmishId())}`, { kind: 'full' }), [router]);
  // cacheComponents keeps this route mounted but hidden: the cleanup runs then, so the menu is live again on return.
  useEffect(() => () => setTo(null), []);
  return {
    to,
    launch: (start) => {
      if (to !== null) return;
      const url = start();
      const matchId = decodeURIComponent(url.split('/').pop() ?? '');
      const brief = briefOf(matchId);
      loadingShare.reach(matchId, 'pressed', brief?.mapId);
      setTo(brief);
      router.push(leaveFor(url));
    },
  };
}
