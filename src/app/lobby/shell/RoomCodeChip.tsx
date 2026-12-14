'use client';

import { announce } from '../ui/LiveRegion';

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Share the invite link (navigator.share, else copy `${origin}/lobby?code=`). */
export async function shareInvite(code: string) {
  const url = `${window.location.origin}/lobby?code=${encodeURIComponent(code)}`;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Frontline Command briefing', url });
      return;
    } catch {
      /* cancelled or unavailable: fall back to copying */
    }
  }
  announce((await copy(url)) ? 'Invite link copied' : 'Could not copy the invite link');
}

/** Room code with Copy code and Share invite (Share moves to the ⋯ menu on phones). */
export default function RoomCodeChip({ code }: { code: string }) {
  const iconBtn =
    'flex h-11 w-11 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[rgba(148,163,184,0.08)] hover:text-[var(--text-strong)]';
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--panel-solid)] pl-2">
      <span className="hidden pr-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] sm:inline">Room</span>
      <span className="font-mono text-[16px] font-semibold tracking-[0.3em] text-[var(--text-strong)] max-sm:tracking-[0.2em] sm:text-[20px]" aria-label={`Room code ${code.split('').join(' ')}`}>
        {code}
      </span>
      <button
        type="button"
        className={iconBtn}
        onClick={async () => announce((await copy(code)) ? 'Room code copied' : 'Could not copy the room code')}
      >
        <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="9" y="9" width="11" height="11" rx="2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" />
        </svg>
        <span className="sr-only">Copy code</span>
      </button>
      <button type="button" className={`${iconBtn} max-sm:hidden`} onClick={() => void shareInvite(code)}>
        <svg aria-hidden viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="18" cy="5" r="3" />
          <circle cx="6" cy="12" r="3" />
          <circle cx="18" cy="19" r="3" />
          <path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" />
        </svg>
        <span className="sr-only">Share invite</span>
      </button>
    </div>
  );
}
