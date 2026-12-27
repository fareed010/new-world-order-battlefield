'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { matchup } from '@/lib/matchup';
import { loadSkirmish, upcomingSkirmishId } from '@/lib/skirmish';
import { leaveFor } from './stage';

export interface Launch {
  /** The battlefield's name from the press until the battle's page takes over. */
  to: string | null;
  /** Who fights whom there. */
  who: string;
  /** `start` builds the battle and gives its address. */
  launch: (start: () => string) => void;
}

/** Starts one battle, however often it is pressed. */
export function useLaunch(): Launch {
  const router = useRouter();
  const [to, setTo] = useState<{ to: string; who: string } | null>(null);
  // Every battle has an address of its own, which no cache has seen: without this the press waits for a server far away.
  useEffect(() => router.prefetch(`/play/${encodeURIComponent(upcomingSkirmishId())}`, { kind: 'full' }), [router]);
  // cacheComponents keeps this route mounted but hidden: the cleanup runs then, so the menu is live again on return.
  useEffect(() => () => setTo(null), []);
  return {
    to: to?.to ?? null,
    who: to?.who ?? '',
    launch: (start) => {
      if (to !== null) return;
      const url = start();
      const battle = loadSkirmish(decodeURIComponent(url.split('/').pop() ?? ''));
      setTo(battle ? { to: getMapCatalogEntry(battle.config.mapId).name, who: matchup(battle.config.players, battle.playerId) } : { to: '', who: '' });
      router.push(leaveFor(url));
    },
  };
}
