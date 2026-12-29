'use client';

import Link from 'next/link';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RelayStatus } from '@/lib/relayClient';
import ConfirmDialog from '../ui/ConfirmDialog';
import { useDismiss } from '../ui/useDismiss';
import UplinkStatus from './UplinkStatus';
import RoomCodeChip from './RoomCodeChip';
import { lobbyActions } from '../useLobbyActions';
import AudioSettingsButton from '@/app/audio/AudioSettingsButton';
import { isTextEntry } from '@/app/audio/textEntry';
import IdentityChip from '@/app/shell/IdentityChip';

/**
 * The briefing's top edge, as on every menu page: a big title with the way back to the main menu (Esc too; it asks first while in a
 * room), the room's code + Invite, link status, the host's
 * Open-to-all switch, and Leave room (in a ⋯ menu on phones).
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
    // What is open over the room closes first, by its own Esc; an unfolded nation lies in the page and stays.
    if ([...document.querySelectorAll('dialog[open], [role="dialog"], button[aria-expanded="true"][aria-controls]:not([data-fold]), button[aria-expanded="true"][aria-haspopup]')].some((el) => el.getClientRects().length > 0)) return;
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
    <header className="menu-topbar">
      <div className={`flex w-full items-center sm:gap-4 ${room ? 'gap-2' : 'gap-1'}`}>
        <Title className="contents">
          <Link
            href="/"
            data-back
            onClick={(e) => {
              if (!room) return;
              e.preventDefault();
              setHq(true);
            }}
            aria-label={room ? 'Room: back to the main menu (leaves this room)' : 'Room: back to the main menu'}
            className="menu-topbar-title"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="24" height="24">
              <path d="M15 4 7 12l8 8" fill="none" stroke="var(--cta)" strokeWidth="3" />
            </svg>
            {/* A room's bar needs the space on a phone. */}
            <span className={room ? 'max-lg:sr-only' : undefined}>Room</span>
          </Link>
        </Title>
        {room && <RoomCodeChip code={room.code} offline={offline} />}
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
                onClick={() => lobbyActions.setListed(!room.listed)}
                title={room.listed ? 'Listed in Battles: anyone can join' : 'Invite only: link or code needed'}
                className={`hidden menu-word-small min-h-[44px] whitespace-nowrap px-2 md:block ${room.listed ? 'text-[var(--cta)]' : 'text-[#c3ccd6] hover:text-white'}`}
              >
                Open to all{' '}
                <span aria-hidden className={`ml-1 ${room.listed ? '' : 'text-white'}`}>
                  {room.listed ? 'On' : 'Off'}
                </span>
              </button>
            ) : (
              <span className="menu-word-small hidden text-[#c3ccd6] md:inline">
                {room.listed ? 'Open to all' : 'Invite only'}
              </span>
            )}
            <button
              type="button"
              onClick={() => setConfirm(true)}
              className="menu-word-small hidden min-h-[44px] whitespace-nowrap px-2 text-[#c3ccd6] hover:text-white sm:block"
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
                  className="menu-word-small absolute right-0 top-12 z-40 w-56 bg-[#0a0d10] p-1 shadow-xl"
                >
                  {room.isHost && (
                    <button
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={!!room.listed}
                      onClick={() => {
                        setMenu(false);
                        lobbyActions.setListed(!room.listed);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-sm px-3 text-left text-[var(--text-strong)] hover:bg-[var(--panel-raised)]"
                    >
                      Open to all
                      <span aria-hidden className={room.listed ? 'text-[var(--cta)]' : 'text-[var(--text-muted)]'}>
                        {room.listed ? 'On' : 'Off'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false);
                      setConfirm(true);
                    }}
                    className="min-h-[44px] w-full rounded-sm px-3 text-left text-[var(--err)] hover:bg-[var(--err-bg)]"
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
        title="Leave this room?"
        body={room?.alone ? 'You are the only one here, so the room closes and its invite link stops working.' : 'Your seat and role claims are released.'}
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
        title="Leave this room for the main menu?"
        body={
          room?.alone
            ? 'You are the only one here, so the room closes and its invite link stops working.'
            : 'Your seat is released. You can rejoin with the invite link while the room is open.'
        }
        confirmLabel="Leave room"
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
