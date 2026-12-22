'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { createPrivateBriefing, waitingBriefing } from '@/lib/quickPlay';
import { requestInviteSheet } from '@/lib/invite';
import { relayStore } from '@/lib/relayClient';
import JoinByCodeForm from '@/app/lobby/screens/JoinByCodeForm';
import { useJoinByCode } from '@/app/playhub/useJoinByCode';
import SquadStrip from './SquadStrip';
import { setEarthMode } from './useBattlePlan';

const row =
  'flex min-h-[52px] w-full items-center justify-between gap-3 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-3 py-2 text-left hover:border-[var(--accent)] disabled:opacity-60';

function Copy({ title, note }: { title: string; note: string }) {
  return (
    <>
      <span className="text-[14px] font-semibold text-[var(--text-strong)]">{title}</span>
      <span className="text-right text-[13px] text-[var(--text-muted)]">{note}</span>
    </>
  );
}

/** Everything beyond the two big buttons, folded away: friends, a room code, open rooms, a custom skirmish. */
export default function MoreWays() {
  const router = useRouter();
  const [friends, setFriends] = useState(false);
  const { joining, joinError, join, offlineToast } = useJoinByCode();
  const offline = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot).status === 'closed';
  const playWithFriends = async () => {
    // Already hosting or seated in a briefing: invite to that one, never create a second room, which
    // would leave this one (polish loop 62).
    const held = waitingBriefing();
    if (held) {
      requestInviteSheet(held.matchId);
      router.push('/lobby');
      return;
    }
    setFriends(true);
    const code = await createPrivateBriefing(undefined, (url) => router.push(url));
    setFriends(false);
    if (!code) return;
    requestInviteSheet(code);
    router.push('/lobby');
  };
  return (
    <details className="group">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-sm pr-2 text-[14px] font-semibold text-[var(--text)] hover:text-[var(--text-strong)] [&::-webkit-details-marker]:hidden">
        <span aria-hidden className="text-[var(--accent)] transition-transform duration-150 group-open:rotate-90 motion-reduce:transition-none">
          ▸
        </span>
        More ways to play
      </summary>
      <div className="mt-1 flex flex-col gap-2">
        <button type="button" onClick={() => setEarthMode('campaign')} className={row}>
          <Copy title="Campaign" note="Eight operations around the Earth" />
        </button>
        <button type="button" disabled={friends} onClick={() => void playWithFriends()} className={row}>
          <Copy title={friends ? 'Opening a private room…' : 'Play with friends'} note="Private room and invite link" />
        </button>
        <Link href="/matches" className={row}>
          <Copy title="Browse matches" note="Rooms open right now" />
        </Link>
        <Link href="/skirmish" className={row}>
          <Copy title="Custom skirmish" note="Pick map, rivals and alliances" />
        </Link>
        <div className="rounded-sm border border-[var(--line)] bg-[var(--panel)] p-3">
          <h3 id="home-join-title" className="mb-2 text-[14px] font-semibold text-[var(--text-strong)]">
            Join with a code
          </h3>
          <JoinByCodeForm
            labelledBy="home-join-title"
            initialCode=""
            disabled={offline}
            unavailableReason="Needs the uplink, which is offline right now."
            onUnavailable={offlineToast}
            busy={joining}
            error={joinError}
            onJoin={(code, team) => void join(code, team)}
          />
        </div>
        <SquadStrip />
      </div>
    </details>
  );
}
