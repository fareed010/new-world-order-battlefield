'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

/** First connection to the relay. After 6 s, offers a battle against the AI. */
export default function ConnectingScreen({ relayHost }: { relayHost: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  return (
    <section aria-labelledby="connecting-title" aria-busy="true" className="menu-message">
      <p className="menu-label">Multiplayer</p>
      <h1 id="connecting-title">
        <span aria-hidden className="bf-pulse mr-3 text-[var(--cta)]">
          ◆
        </span>
        Calling the game server
      </h1>
      <div className="menu-message-text">
        <p>Connecting to {relayHost}…</p>
      </div>
      {slow && (
        <div role="status" className="flex flex-col items-start gap-3">
          <p className="text-[15px] text-[var(--text)]">Still trying. Check your connection, or fight the AI meanwhile.</p>
          <Link href="/skirmish" className="menu-act">
            Custom battle
          </Link>
        </div>
      )}
    </section>
  );
}
