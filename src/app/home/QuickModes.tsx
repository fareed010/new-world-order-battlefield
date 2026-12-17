'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { offlineSkirmishUrl } from '@/lib/quickPlay';

const tile =
  'flex min-h-[72px] flex-col justify-center gap-0.5 rounded-sm border border-[var(--line-control)] bg-[var(--panel)] px-3 py-2 text-left hover:border-[var(--accent)]';

/** Three squared tiles under PLAY: Skirmish vs AI (1 click), Browse matches, Join with code. */
export default function QuickModes() {
  const router = useRouter();
  return (
    <div className="grid grid-cols-3 gap-2">
      <button type="button" className={tile} onClick={() => router.push(offlineSkirmishUrl())}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-strong)]">Skirmish</span>
        <span className="text-[11px] text-[var(--text-muted)]">vs AI, offline</span>
      </button>
      <Link href="/matches" className={tile}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-strong)]">Matches</span>
        <span className="text-[11px] text-[var(--text-muted)]">Browse open</span>
      </Link>
      <Link href="/play#join" className={tile}>
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-strong)]">Code</span>
        <span className="text-[11px] text-[var(--text-muted)]">Join a friend</span>
      </Link>
    </div>
  );
}
