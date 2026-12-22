'use client';

import { announce } from '../ui/LiveRegion';
import { openInviteSheet } from '../room/InviteSheet';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Room code with Copy code and Invite (opens the InviteSheet; in the ⋯ menu on phones). `offline`:
 * the uplink is down and the room may not survive it (playtest 13: links shared then were dead), so
 * both are off, as Edit and comms are.
 */
export default function RoomCodeChip({ code, offline = false }: { code: string; offline?: boolean }) {
  const iconBtn =
    'flex h-11 w-11 items-center justify-center rounded-sm text-[var(--text-muted)] hover:bg-[rgba(148,163,184,0.08)] hover:text-[var(--text-strong)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';
  const why = offline ? 'Offline: invite once the uplink is back' : undefined;
  return (
    <div className="flex items-center gap-0.5 rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] pl-2">
      <span className="hidden pr-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] sm:inline">Room</span>
      {/* Spelled out for screen readers (an aria-label on a span is ignored; polish loop 64). */}
      <span className="sr-only">Room code {code.split('').join(' ')}</span>
      <span aria-hidden className="font-mono text-[16px] font-semibold tracking-[0.3em] text-[var(--text-strong)] max-sm:tracking-[0.2em] sm:text-[20px]">
        {code}
      </span>
      <button
        type="button"
        className={iconBtn}
        disabled={offline}
        title={why}
        onClick={async () => announce((await copy(code)) ? 'Room code copied' : 'Could not copy the room code')}
      >
        <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="9" y="9" width="11" height="11" />
          <path d="M5 15V3h12" />
        </svg>
        <span className="sr-only">Copy code</span>
      </button>
      <button type="button" className={`${iconBtn} max-sm:hidden`} disabled={offline} title={why} onClick={() => openInviteSheet()}>
        <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        <span className="sr-only">Invite</span>
      </button>
    </div>
  );
}
