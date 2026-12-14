'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { RelayStatus } from '@/lib/relayClient';
import ConfirmDialog from '../ui/ConfirmDialog';
import UplinkStatus from './UplinkStatus';
import RoomCodeChip, { shareInvite } from './RoomCodeChip';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';

/** Sticky header: wordmark, link status, room code and Leave room (in a ⋯ menu on phones). */
export default function TopBar({
  status,
  pingMs,
  room,
  onLeave,
}: {
  status: RelayStatus;
  pingMs: number | null;
  room?: { code: string; isHost: boolean } | null;
  onLeave?: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[rgba(4,7,11,0.92)] backdrop-blur">
      <div className="mx-auto flex h-[52px] w-full max-w-[1360px] items-center gap-2 px-2 sm:gap-3 sm:px-6">
        <Link href="/" className="flex min-h-[44px] items-center gap-2 font-bold tracking-[0.1em] text-[var(--text-strong)]">
          <span aria-hidden className="inline-block h-3 w-3 rotate-45 bg-[var(--cta)]" />
          <span className="text-[13px] sm:text-[15px]">
            <span className={room ? 'sr-only sm:not-sr-only' : 'sm:hidden'}>{room ? 'FRONTLINE COMMAND' : 'FRONTLINE'}</span>
            {!room && <span className="hidden sm:inline">FRONTLINE COMMAND</span>}
          </span>
        </Link>
        <span className="flex-1" />
        <UplinkStatus status={status} pingMs={pingMs} />
        <AudioSettingsButton />
        {room && (
          <>
            <RoomCodeChip code={room.code} />
            <button
              type="button"
              onClick={() => setConfirm(true)}
              className="hidden min-h-[44px] rounded-lg px-3 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] sm:block"
            >
              Leave room
            </button>
            <div className="relative sm:hidden">
              <button
                type="button"
                aria-expanded={menu}
                aria-controls="topbar-menu"
                onClick={() => setMenu((m) => !m)}
                className="flex h-11 w-11 items-center justify-center rounded-md text-[var(--text-muted)]"
              >
                <span aria-hidden>⋯</span>
                <span className="sr-only">More room options</span>
              </button>
              {menu && (
                <div
                  id="topbar-menu"
                  className="absolute right-0 top-12 z-40 w-44 rounded-lg border border-[var(--line-strong)] bg-[var(--panel-solid)] p-1 shadow-xl"
                  onKeyDown={(e) => e.key === 'Escape' && setMenu(false)}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      void shareInvite(room.code);
                    }}
                    className="min-h-[44px] w-full rounded-md px-3 text-left text-sm text-[var(--text-strong)] hover:bg-[var(--panel-raised)]"
                  >
                    Share invite
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      setConfirm(true);
                    }}
                    className="min-h-[44px] w-full rounded-md px-3 text-left text-sm text-[var(--err)] hover:bg-[var(--err-bg)]"
                  >
                    Leave room
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm}
        title="Leave this briefing?"
        body="Your seat and role claims are released."
        confirmLabel="Leave"
        cancelLabel="Stay"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          onLeave?.();
        }}
      />
    </header>
  );
}
