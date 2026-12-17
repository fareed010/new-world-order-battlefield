'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RelayStatus } from '@/lib/relayClient';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useDismiss } from '../ui/useDismiss';
import UplinkStatus from './UplinkStatus';
import RoomCodeChip from './RoomCodeChip';
import { openInviteSheet } from '../room/InviteSheet';
import { lobbyActions } from '../useLobbyActions';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import IdentityChip from '@/app/shell/IdentityChip';

/**
 * Sticky header: wordmark (back to HQ; asks first while in a room), link status, the host's
 * Public / Invite-only switch, room code + Invite, and Leave room (in a ⋯ menu on phones).
 * Outside a room (the /join invite landing, the lobby before a seat) it carries the hub's call-sign
 * chip, so a friend arriving by invite link can set their name before joining (playtest 9).
 */
export default function TopBar({
  status,
  pingMs,
  room,
  onLeave,
}: {
  status: RelayStatus;
  pingMs: number | null;
  room?: { code: string; isHost: boolean; listed: boolean } | null;
  onLeave?: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menu, () => setMenu(false), menuRef);
  const [hq, setHq] = useState(false);
  const router = useRouter();
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--line)] bg-[rgba(4,7,11,0.92)] backdrop-blur">
      <div className={`mx-auto flex h-[52px] w-full max-w-[1360px] items-center px-2 sm:gap-3 sm:px-6 ${room ? 'gap-2' : 'gap-1'}`}>
        <Link
          href="/"
          onClick={(e) => {
            if (!room) return;
            e.preventDefault();
            setHq(true);
          }}
          aria-label={room ? 'Frontline Command: back to HQ (leaves this briefing)' : 'Frontline Command'}
          className={`flex min-h-[44px] min-w-[44px] items-center gap-2 whitespace-nowrap font-mono font-bold text-[var(--text-strong)] ${
            // Outside a room phones also fit the uplink word and the labelled sound chip: tighter type
            // until sm (measured at 360 / 375 / 390 / 414 px, playtest 10).
            room ? 'text-[13px] tracking-[0.1em] min-[400px]:tracking-[0.2em]' : 'shrink-0 text-[11px] tracking-[0.04em] min-[390px]:text-[12px] sm:text-[13px] sm:tracking-[0.2em]'
          }`}
        >
          {/* The hub's wordmark (AppNav): outlined diamond, mono type, so every header carries one brand mark. */}
          <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rotate-45 border border-[var(--cta)]" />
          <span>
            {/* Full wordmark on phones too (it fits beside the uplink and audio); a room bar needs the space. */}
            <span className={room ? 'sr-only sm:not-sr-only' : 'whitespace-nowrap'}>FRONTLINE COMMAND</span>
          </span>
        </Link>
        <span className="flex-1" />
        <UplinkStatus status={status} pingMs={pingMs} />
        {/* Outside a room (the /join landing) the order and labels match the hub header (AppNav): on
            phones the labelled sound chip, then the identity; from md the identity, then sound (playtest
            10: an invited player on a phone saw a bare crossed speaker after the avatar). */}
        {!room && (
          <div className="flex md:order-1">
            <AudioSettingsButton
              labelClassName="hidden text-[10px] tracking-[0.06em] min-[375px]:inline"
              mutedLabelClassName="hidden text-[10px] tracking-[0.06em] min-[375px]:inline"
            />
          </div>
        )}
        {!room && <IdentityChip />}
        {room && <AudioSettingsButton />}
        {room && (
          <>
            {room.isHost ? (
              <button
                type="button"
                role="switch"
                aria-checked={!!room.listed}
                onClick={() => lobbyActions.setListed(!room.listed)}
                title={room.listed ? 'Listed in Matches: anyone can join' : 'Invite only: link or code needed'}
                className={`hidden min-h-[36px] rounded-sm border px-2.5 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] md:block ${
                  room.listed ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                {room.listed ? 'Public' : 'Invite only'}
              </button>
            ) : (
              <span className="hidden font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--text-dim)] md:inline">
                {room.listed ? 'Public' : 'Invite only'}
              </span>
            )}
            <RoomCodeChip code={room.code} />
            <button
              type="button"
              onClick={openInviteSheet}
              className="hidden min-h-[36px] rounded-sm border border-[var(--accent)] px-3 font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)] lg:block"
            >
              Invite
            </button>
            <button
              type="button"
              onClick={() => setConfirm(true)}
              className="hidden min-h-[44px] rounded-sm px-3 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] sm:block"
            >
              Leave room
            </button>
            <div ref={menuRef} className="relative sm:hidden">
              <button
                type="button"
                aria-expanded={menu}
                aria-controls="topbar-menu"
                onClick={() => setMenu((m) => !m)}
                className="flex h-11 w-11 items-center justify-center rounded-sm text-[var(--text-muted)]"
              >
                <span aria-hidden>⋯</span>
                <span className="sr-only">More room options</span>
              </button>
              {menu && (
                <div
                  id="topbar-menu"
                  className="absolute right-0 top-12 z-40 w-44 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] p-1 shadow-xl"
                >
                  <button
                    type="button"
                    autoFocus
                    onClick={() => {
                      setMenu(false);
                      openInviteSheet();
                    }}
                    className="min-h-[44px] w-full rounded-sm px-3 text-left text-sm text-[var(--text-strong)] hover:bg-[var(--panel-raised)]"
                  >
                    Invite
                  </button>
                  {room.isHost && (
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={!!room.listed}
                      onClick={() => {
                        setMenu(false);
                        lobbyActions.setListed(!room.listed);
                      }}
                      className="min-h-[44px] w-full rounded-sm px-3 text-left text-sm text-[var(--text-strong)] hover:bg-[var(--panel-raised)]"
                    >
                      {room.listed ? 'Make invite only' : 'List in Matches'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      setConfirm(true);
                    }}
                    className="min-h-[44px] w-full rounded-sm px-3 text-left text-sm text-[var(--err)] hover:bg-[var(--err-bg)]"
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
      <ConfirmDialog
        open={hq}
        title="Leave this briefing for HQ?"
        body="Your seat is released. You can rejoin with the invite link while the briefing is open."
        confirmLabel="Leave for HQ"
        cancelLabel="Stay"
        onCancel={() => setHq(false)}
        onConfirm={() => {
          setHq(false);
          onLeave?.();
          router.push('/');
        }}
      />
    </header>
  );
}
