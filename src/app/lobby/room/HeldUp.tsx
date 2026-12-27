'use client';

import { useEffect, useState } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import type { RelaySnapshot } from '@/lib/relayClient';
import { heldUpLine } from './heldUpLine';

/** Over a quick-play room where somebody is ready and somebody is not: who is waited for, and how long still. */
export default function HeldUp({ heldUp, lobby, self }: { heldUp: RelaySnapshot['heldUp']; lobby: LobbyState; self: LobbyPlayer }) {
  const [now, setNow] = useState(() => Date.now());
  const waiting = heldUp.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const id = setInterval(tick, 500);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, [waiting]);
  const line = heldUpLine(heldUp, lobby, self, now);
  if (!line) return null;
  return (
    <div className={`border-b px-3 py-2 text-center text-[15px] sm:px-6 ${line.mine ? 'border-[rgba(251,191,36,0.35)] bg-[var(--warn-bg)] text-[var(--warn)]' : 'border-[var(--cta)] bg-[rgba(5,7,9,0.85)] text-[var(--text-strong)]'}`}>
      <span role="status">{line.text}</span> <span className="tabular-nums">{line.seconds} s</span>
    </div>
  );
}
