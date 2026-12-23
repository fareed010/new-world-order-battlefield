'use client';

import { use } from 'react';
import { browser } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import HubFrame from '@/app/shell/HubFrame';
import StorageNotice from '@/app/shell/StorageNotice';
import InviteLanding from '../InviteLanding';

/**
 * Playtest 13: the menus' own frame, not the lobby's TopBar, so nothing jumps between /join and every other
 * menu page.
 */
export default function JoinClient({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const team = useSearchParams().get('team');
  use(browser('The invite landing reads the local profile and talks to the relay.'));
  return (
    <HubFrame>
      <StorageNotice />
      <div className="mx-auto flex w-full max-w-[1360px] flex-1 flex-col px-3 py-4 sm:px-6">
        <InviteLanding rawCode={safeDecode(code)} rawTeam={team} />
      </div>
    </HubFrame>
  );
}

/** A param that is still not valid percent-encoding (e.g. a double-encoded, cut-off link) is just an invalid code. */
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
