'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { joinAndSeat } from '@/lib/quickPlay';
import { roomList } from '@/lib/roomList';
import { showToast } from '@/app/toasts/toastStore';

/** Join from a MatchCard (D6 seat, no auto-ready); a gone listing drops its card and refreshes. */
export function useJoinListed() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const join = async (listingId: string) => {
    if (busy) return;
    setBusy(listingId);
    const err = await joinAndSeat({ listingId }, (url) => router.push(url));
    setBusy(null);
    if (err === 'LISTING_GONE' || err === 'ROOM_FULL' || err === 'WRONG_PHASE') {
      roomList.drop(listingId);
      roomList.refresh();
    } else if (err === 'OFFLINE') {
      showToast({ title: 'Uplink offline', body: 'Could not reach HQ. Try again, or PLAY vs AI.', tone: 'warning' });
    }
  };
  return { busy, join };
}
