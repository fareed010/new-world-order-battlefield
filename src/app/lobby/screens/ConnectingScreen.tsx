'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import Stencil from '../ui/Stencil';

/** First connection to the relay. After 6 s, offers Skirmish vs AI. */
export default function ConnectingScreen({ relayHost }: { relayHost: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(t);
  }, []);
  return (
    <section aria-labelledby="connecting-title" className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center" aria-busy="true">
      <Stencil as="h1" id="connecting-title" className="text-[13px] text-[var(--accent)]">
        <span aria-hidden className="bf-pulse mr-2">
          ◌
        </span>
        Establishing uplink
      </Stencil>
      <p className="text-[var(--text)]">Connecting to the command network…</p>
      <p className="font-mono text-xs text-[var(--text-muted)]">Relay {relayHost}</p>
      {slow && (
        <div role="status" className="mt-4 flex flex-col items-center gap-3">
          <p className="max-w-sm text-sm text-[var(--text-muted)]">Still trying. Check your connection, or play Skirmish vs AI meanwhile.</p>
          <Link
            href="/skirmish"
            className="flex min-h-[44px] items-center rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-4 text-sm text-[var(--text-strong)] hover:border-[var(--accent)]"
          >
            Skirmish vs AI
          </Link>
        </div>
      )}
    </section>
  );
}
