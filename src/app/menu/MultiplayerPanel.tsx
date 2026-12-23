'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import PlayButton from '@/app/components/PlayButton';
import { HomeLive } from '@/app/home/HomeLive';
import OpenMatchesStrip from '@/app/home/OpenMatchesStrip';
import SquadStrip from '@/app/home/SquadStrip';
import { useNationChoice } from '@/app/home/useNationChoice';
import JoinByCodeForm from '@/app/lobby/screens/JoinByCodeForm';
import { useJoinByCode } from '@/app/playhub/useJoinByCode';
import { getCountry } from '@/config/countries';
import { requestInviteSheet } from '@/lib/invite';
import { createPrivateBriefing, waitingBriefing } from '@/lib/quickPlay';
import { relayStore } from '@/lib/relayClient';
import Panel from './Panel';

/** Against real players: the quick way, the rooms open now, a room of your own, a friend's code. */
export default function MultiplayerPanel() {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [nation] = useNationChoice();
  const { joining, joinError, join, offlineToast } = useJoinByCode();
  const offline = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot).status === 'closed';
  const createRoom = async () => {
    // Already hosting or seated in a briefing: invite to that one, never create a second room, which
    // would leave this one (polish loop 62).
    const held = waitingBriefing();
    if (held) {
      requestInviteSheet(held.matchId);
      router.push('/lobby');
      return;
    }
    setOpening(true);
    const code = await createPrivateBriefing(undefined, (url) => router.push(url));
    setOpening(false);
    if (!code) return;
    requestInviteSheet(code);
    router.push('/lobby');
  };
  return (
    <Panel title="Multiplayer" foot={<PlayButton quickMatchAs={getCountry(nation).name} className="menu-quick" />}>
      <OpenMatchesStrip />
      <section aria-labelledby="menu-join-title">
        <h3 id="menu-join-title" className="menu-label mb-2">
          Join with a code
        </h3>
        <JoinByCodeForm
          labelledBy="menu-join-title"
          initialCode=""
          disabled={offline}
          unavailableReason="Needs the uplink, which is offline right now."
          onUnavailable={offlineToast}
          busy={joining}
          error={joinError}
          onJoin={(code, team) => void join(code, team)}
        />
      </section>
      <section aria-labelledby="menu-create-title">
        <h3 id="menu-create-title" className="menu-label mb-2">
          Your own room
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-sfx="confirm" disabled={opening} onClick={() => void createRoom()} className="menu-row">
            {opening ? 'Opening room…' : 'Create room'}
            <small>Private, with an invite link</small>
          </button>
          <Link href="/matches" className="menu-row">
            All matches
            <small>Browse and watch the list</small>
          </Link>
        </div>
      </section>
      <SquadStrip />
      <HomeLive />
    </Panel>
  );
}
