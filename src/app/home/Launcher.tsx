'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createPrivateBriefing, waitingBriefing } from '@/lib/quickPlay';
import { requestInviteSheet } from '@/lib/invite';
import PlayButton from '@/app/components/PlayButton';
import ContinueCard from './ContinueCard';
import NationPicks from './NationPicks';
import QuickModes from './QuickModes';
import OpenMatchesStrip from './OpenMatchesStrip';
import SquadStrip from './SquadStrip';
import { PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { PLAYABLE_COUNT_WORD } from '@/lib/playableCount';

/** The heading counts the nations a player can pick today, so it stays true as more become playable. */
const PLAYABLE_COUNT = PLAYABLE_COUNT_WORD;

/** The launcher column (docs/player-flows.md 6.1): PLAY first, then everything else. */
export default function Launcher() {
  const router = useRouter();
  const [friends, setFriends] = useState(false);
  return (
    <div className="flex w-full max-w-[520px] flex-col gap-4">
      {/* Hidden on phones (playtest 11): the header already names the game, and the line pushed the fifth nation pick under the TabBar. */}
      <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--accent)] max-sm:hidden">Frontline Command · Theatre open</p>
      <h1 className="text-balance text-[28px] font-bold leading-tight tracking-tight text-[var(--text-strong)] sm:text-4xl">
        {PLAYABLE_COUNT} {PLAYABLE_COUNTRY_IDS.length === 1 ? 'nation' : 'nations'}. One world at war.
      </h1>
      <div className="flex flex-col gap-1.5">
        <PlayButton shortcut />
        <button
          type="button"
          disabled={friends}
          onClick={async () => {
            // Already hosting or seated in a briefing: invite to that one (as SquadStrip does), never
            // create a second room, which would leave this one (polish loop 62).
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
          }}
          className="flex min-h-[48px] items-center justify-between gap-3 rounded-sm border border-[var(--line-control)] bg-[var(--panel-solid)] px-4 text-left hover:border-[var(--accent)] disabled:opacity-60"
        >
          <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--text-strong)]">
            {friends ? 'Opening a private briefing…' : 'Play with friends'}
          </span>
          <span className="text-[12px] text-[var(--text-muted)]">Private room + invite link</span>
        </button>
      </div>
      <ContinueCard />
      <QuickModes />
      {/* Pick a nation first (polish loop 54): fixed height, above the variable strips, so on a phone the
          five superpowers are above the fold instead of under a mostly empty Open briefings box. */}
      <NationPicks />
      <OpenMatchesStrip />
      <SquadStrip />
    </div>
  );
}
