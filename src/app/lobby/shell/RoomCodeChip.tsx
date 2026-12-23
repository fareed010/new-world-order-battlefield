'use client';

import { announce } from '../ui/LiveRegion';
import { showToast } from '@/app/toasts/toastStore';
import { openInviteSheet } from '../room/InviteSheet';

async function copy(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    announce('Room code copied');
    showToast({ key: 'room-code', title: `Code ${code} copied`, tone: 'ok', durationMs: 2500 });
  } catch {
    announce('Could not copy the room code');
  }
}

/**
 * The room's code, large enough to read out (a press copies it), and Invite. `offline`: the uplink is down and the room
 * may not survive it (playtest 13: links shared then were dead), so both are off, as Edit and comms are.
 */
export default function RoomCodeChip({ code, offline = false }: { code: string; offline?: boolean }) {
  const why = offline ? 'Offline: invite once the uplink is back' : undefined;
  return (
    <div className="flex items-center gap-3">
      <button type="button" className="menu-code" disabled={offline} title={why ?? 'Copy the code'} onClick={() => void copy(code)}>
        <span className="sr-only">Room code {code.split('').join(' ')}: copy it</span>
        <span aria-hidden>{code}</span>
      </button>
      <button type="button" className="menu-act menu-act-small" disabled={offline} title={why} onClick={() => openInviteSheet()}>
        Invite
      </button>
    </div>
  );
}
