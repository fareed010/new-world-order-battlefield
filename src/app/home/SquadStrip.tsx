'use client';

import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { relayStore } from '@/lib/relayClient';
import { createPrivateBriefing } from '@/lib/quickPlay';
import { copyInvite, requestInviteSheet } from '@/lib/invite';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';

/**
 * Your squad (docs/player-flows.md 6.1): pinned then recent call signs (max 6). "Invite" copies your
 * room's link (creating a private briefing first when you are not in one). Hidden without contacts.
 */
export default function SquadStrip() {
  const router = useRouter();
  const contacts = useContacts();
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [busy, setBusy] = useState(false);
  const people = [...contacts.pinned.map((p) => p.name), ...contacts.recent.map((r) => r.name)]
    .filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i)
    .slice(0, 6);
  if (people.length === 0) return null;
  const invite = async (name: string) => {
    if (busy) return;
    const lobby = snap.lobby?.phase === 'waiting' ? snap.lobby : null;
    if (lobby) return void copyInvite(lobby.matchId, name);
    setBusy(true);
    const code = await createPrivateBriefing(undefined, (url) => router.push(url));
    setBusy(false);
    if (!code) return;
    await copyInvite(code, name, { quietFail: true });
    requestInviteSheet(code, 'versus'); // the link just copied
    router.push('/lobby');
  };
  return (
    <section aria-labelledby="squad-title" className="flex flex-col gap-2">
      <h2 id="squad-title" className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-muted)]">
        Squad
      </h2>
      <ul className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)] bg-[var(--panel)]">
        {people.map((name) => (
          <li key={name} className="flex items-center gap-2.5 px-3 py-1.5">
            <Insignia callSign={name} size={24} />
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] uppercase tracking-[0.08em] text-[var(--text-strong)]">{name}</span>
            <button
              type="button"
              disabled={busy}
              onClick={() => void invite(name)}
              className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline disabled:opacity-50"
            >
              Invite<span className="sr-only"> {name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-[var(--text-dim)]">Names stay on this device. Invites are links you send yourself.</p>
    </section>
  );
}
