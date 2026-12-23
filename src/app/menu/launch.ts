'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { fallInto } from '@/app/earth/stage';
import { loadSkirmish } from '@/lib/skirmish';

export interface Launch {
  /** The battlefield's name from the press until the battle's page takes over. */
  to: string | null;
  /** `start` builds the battle and gives its address. */
  launch: (start: () => string) => void;
}

/** Starts one battle, however often it is pressed. */
export function useLaunch(): Launch {
  const router = useRouter();
  const [to, setTo] = useState<string | null>(null);
  // cacheComponents keeps this route mounted but hidden: the cleanup runs then, so the menu is live again on return.
  useEffect(() => () => setTo(null), []);
  return {
    to,
    launch: (start) => {
      if (to !== null) return;
      const url = start();
      const map = loadSkirmish(decodeURIComponent(url.split('/').pop() ?? ''))?.config.mapId;
      setTo(map ? getMapCatalogEntry(map).name : '');
      router.push(fallInto(url));
    },
  };
}
