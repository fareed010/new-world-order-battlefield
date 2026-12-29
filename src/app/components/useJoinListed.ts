'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { askBeforeJoinLeaves, joinAndSeat } from '@/lib/quickPlay';
import { relayStore } from '@/lib/relayClient';
import { roomList } from '@/lib/roomList';
import { showToast } from '@/app/toasts/toastStore';

/** Join from a MatchCard (D6 seat, no auto-ready); a gone listing drops its card and refreshes. */
export function useJoinListed() {
  const router = useRouter();
  const lobby = useSyncExternalStore(relayStore.subscribe, () => relayStore.getSnapshot().lobby, () => null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Polish loop 69: the card of the briefing this tab waits in (its card leads back there, not Join). */
  const mine = (listingId: string) => lobby?.phase === 'waiting' && !!lobby.listingId && lobby.listingId === listingId;
  const join = async (listingId: string, force = false): Promise<void> => {
    if (busy) return;
    if (mine(listingId)) return router.push('/lobby');
    // Polish loop 69: the relay leaves the briefing this tab waits in; ask before dropping it.
    if (!force && askBeforeJoinLeaves({ listingId }, (url) => router.push(url), () => void join(listingId, true))) return;
    setBusy(listingId);
    const err = await joinAndSeat({ listingId }, (url) => router.push(url));
    setBusy(null);
    if (err === 'LISTING_GONE' || err === 'ROOM_FULL' || err === 'WRONG_PHASE') {
      roomList.drop(listingId);
      roomList.refresh();
    } else if (err === 'OFFLINE') {
      showToast({ title: 'Uplink offline', body: 'Could not reach the game server. Try again, or play vs AI.', tone: 'warning' });
    }
  };
  return { busy, join, mine };
}
