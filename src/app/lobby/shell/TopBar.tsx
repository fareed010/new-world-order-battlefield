'use client';

import Link from 'next/link';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RelayStatus } from '@/lib/relayClient';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useDismiss } from '../ui/useDismiss';
import UplinkStatus from './UplinkStatus';
import RoomCodeChip from './RoomCodeChip';
import { openInviteSheet } from '../room/InviteSheet';
import { lobbyActions } from '../useLobbyActions';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import { isTextEntry } from '@/app/audio/textEntry';
import { menuFont } from '@/app/menu/font';
import IdentityChip from '@/app/shell/IdentityChip';

/**
 * The briefing's top edge, as on every menu page: a big title with the way back to HQ (Esc too; it asks first while in a
 * room), link status, the host's
 * Public / Invite-only switch, room code + Invite, and Leave room (in a ⋯ menu on phones).
 * Outside a room (the /join invite landing, the lobby before a seat) it carries the call-sign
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
  /** `alone`: the only commander in the room, so leaving closes it (playtest 13). */
  room?: { code: string; isHost: boolean; listed: boolean; alone?: boolean } | null;
  onLeave?: (to?: '/' | '/play') => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  useDismiss(menu, () => setMenu(false), menuRef);
  const [hq, setHq] = useState(false);
  const router = useRouter();
  // Playtest 13: while the uplink is down the room may be gone when it returns, so no invites.
  const offline = status !== 'open';
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (e.target instanceof HTMLElement && isTextEntry(e.target)) return e.target.blur();
    // What is open over the room closes first, by its own Esc.
    if ([...document.querySelectorAll('dialog[open], [role="dialog"], button[aria-expanded="true"][aria-controls], button[aria-expanded="true"][aria-haspopup]')].some((el) => el.getClientRects().length > 0)) return;
    // Or the browser takes the same press to close the question it opens.
    e.preventDefault();
    if (room) setHq(true);
    else router.push('/');
  });
  useEffect(() => {
    // Before the page's own listeners, which would have closed what was open.
    const listen = (e: KeyboardEvent) => onKey(e);
    window.addEventListener('keydown', listen, true);
    return () => window.removeEventListener('keydown', listen, true);
  }, []);
  // The other screens of the lobby have a heading of their own.
  const Title = room ? 'h1' : 'div';
  return (
    <header className={`menu-topbar ${menuFont.variable}`}>
      <div className={`mx-auto flex h-[52px] w-full max-w-[1360px] items-center px-2 sm:gap-3 sm:px-6 ${room ? 'gap-2' : 'gap-1'}`}>
        <Title className="contents">
          <Link
            href="/"
            onClick={(e) => {
              if (!room) return;
              e.preventDefault();
              setHq(true);
            }}
            aria-label={room ? 'Briefing: back to HQ (leaves this briefing)' : 'Briefing: back to HQ'}
            className="menu-topbar-title"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="24" height="24">
              <path d="M15 4 7 12l8 8" fill="none" stroke="var(--cta)" strokeWidth="3" />
            </svg>
            {/* A room's bar needs the space on a phone. */}
            <span className={room ? 'max-sm:sr-only' : undefined}>Briefing</span>
          </Link>
        </Title>
        <span className="flex-1" />
        <UplinkStatus status={status} pingMs={pingMs} />
        {/* Outside a room (the /join landing) the order and labels match the menus' plate (menu/chrome.tsx): the
            identity, then the labelled sound chip, at every width and in DOM order, so Tab follows what
            you see (playtest 12; playtest 10 asked for the "Sound off" label on phones). */}
        {!room && <IdentityChip />}
        {!room && (
          <AudioSettingsButton
            labelClassName="hidden text-[12px] min-[375px]:inline"
            mutedLabelClassName="hidden text-[12px] min-[375px]:inline"
          />
        )}
        {room && <AudioSettingsButton />}
        {room && (
          <>
            {room.isHost ? (
              <button
                type="button"
                role="switch"
                aria-checked={!!room.listed}
                // Polish loop 66: a fixed name; the state word flipped it ("Invite only, switch, off" = private).
                aria-label="List in Matches"
                onClick={() => lobbyActions.setListed(!room.listed)}
                title={room.listed ? 'Listed in Matches: anyone can join' : 'Invite only: link or code needed'}
                className={`hidden min-h-[36px] whitespace-nowrap rounded-sm border px-2.5 text-[13px] font-semibold md:block ${
                  room.listed ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                <span aria-hidden>{room.listed ? 'Public' : 'Invite only'}</span>
              </button>
            ) : (
              <span className="hidden text-[13px] text-[var(--text-dim)] md:inline">
                {room.listed ? 'Public' : 'Invite only'}
              </span>
            )}
            <RoomCodeChip code={room.code} offline={offline} />
            <button
              type="button"
              onClick={() => openInviteSheet()}
              disabled={offline}
              title={offline ? 'Offline: invite once the uplink is back' : undefined}
              className="hidden min-h-[36px] rounded-sm border border-[var(--accent)] px-3 text-[13px] font-bold text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent lg:block"
            >
              Invite
            </button>
            <button
              type="button"
              onClick={() => setConfirm(true)}
              className="hidden min-h-[44px] whitespace-nowrap rounded-sm px-3 text-sm text-[var(--text-muted)] hover:text-[var(--text-strong)] sm:block"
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
                    disabled={offline}
                    onClick={() => {
                      setMenu(false);
                      openInviteSheet();
                    }}
                    className="min-h-[44px] w-full rounded-sm px-3 text-left text-sm text-[var(--text-strong)] hover:bg-[var(--panel-raised)] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {offline ? 'Invite (offline)' : 'Invite'}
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
        body={room?.alone ? 'You are the only one here, so the briefing closes and its invite link stops working.' : 'Your seat and role claims are released.'}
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
        body={
          room?.alone
            ? 'You are the only one here, so the briefing closes and its invite link stops working.'
            : 'Your seat is released. You can rejoin with the invite link while the briefing is open.'
        }
        confirmLabel="Leave for HQ"
        cancelLabel="Stay"
        onCancel={() => setHq(false)}
        onConfirm={() => {
          setHq(false);
          // The lobby's no-room redirect goes to HQ too (it went to /play and won the race).
          onLeave?.('/');
          router.push('/');
        }}
      />
    </header>
  );
}
