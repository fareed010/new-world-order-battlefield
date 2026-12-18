'use client';

import { useEffect, useSyncExternalStore } from 'react';
import type { LobbyState } from '@/shared/types';
import { copyInvite, inviteUrl, shareInvite, takeInviteSheetRequest } from '@/lib/invite';
import { relayStore } from '@/lib/relayClient';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';
import Sheet from '../ui/Sheet';
import Switch from '../ui/Switch';
import { lobbyActions } from '../useLobbyActions';

// Open state shared by the TopBar Invite button, QuickPlayWait and the auto-open after Create.
let open = false;
const listeners = new Set<() => void>();
const setOpen = (v: boolean) => {
  open = v;
  for (const l of listeners) l();
};
export const openInviteSheet = () => setOpen(true);
const store = {
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => open,
  server: () => false,
};

/**
 * Invite people to this briefing (docs/player-flows.md 6, 7.3): the /join/CODE link (copy, or the
 * platform share sheet), "Copy invite" next to pinned and recent call signs, and the host's
 * "List in Matches" switch. Auto-opens once after Play with friends / Create briefing.
 */
export default function InviteSheet({ lobby, isHost }: { lobby: LobbyState; isHost: boolean }) {
  const isOpen = useSyncExternalStore(store.subscribe, store.get, store.server);
  // Playtest 13: no invite while the uplink is down (the room may not survive it); the sheet closes.
  const linked = useSyncExternalStore(relayStore.subscribe, () => relayStore.getSnapshot().status === 'open', () => true);
  const contacts = useContacts();
  const code = lobby.matchId;
  useEffect(() => {
    if (takeInviteSheetRequest(code)) setOpen(true);
  }, [code]);
  const inRoom = new Set(lobby.players.map((p) => p.name.toLowerCase()));
  const people = [...contacts.pinned.map((p) => p.name), ...contacts.recent.map((r) => r.name)]
    .filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i && !inRoom.has(n.toLowerCase()))
    .slice(0, 8);
  const url = typeof window === 'undefined' ? '' : inviteUrl(code);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    <Sheet open={isOpen && linked} onClose={() => setOpen(false)} title="Invite to briefing" titleId="invite-title">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="invite-link" className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
            Invite link
          </label>
          <input
            id="invite-link"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className="min-h-[44px] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 font-mono text-[13px] text-[var(--text-strong)]"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void copyInvite(code)}
              className="min-h-[44px] flex-1 rounded-sm border border-[var(--accent)] font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
            >
              Copy link
            </button>
            {canShare && (
              <button
                type="button"
                onClick={() => void shareInvite(code)}
                className="min-h-[44px] flex-1 rounded-sm border border-[var(--line-strong)] font-mono text-[12px] uppercase tracking-[0.16em] text-[var(--text-strong)] hover:border-[var(--accent)]"
              >
                Share…
              </button>
            )}
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Or tell them the room code <span className="font-mono tracking-[0.2em] text-[var(--text-strong)]">{code}</span>.
          </p>
        </div>

        {isHost ? (
          <div className="flex flex-col gap-0.5 border-t border-[var(--line)] pt-3">
            <Switch id="invite-listed" checked={lobby.settings.listed} onChange={(v) => lobbyActions.setListed(v)} label="List in Matches" describedBy="invite-listed-help" />
            <p id="invite-listed-help" className="text-xs text-[var(--text-muted)]">
              {lobby.settings.listed ? 'Public: anyone can join from Matches (the code is never shown there).' : 'Invite only: people need your link or code.'}
            </p>
          </div>
        ) : (
          <p className="border-t border-[var(--line)] pt-3 text-xs text-[var(--text-muted)]">
            {lobby.settings.listed ? 'This briefing is public in Matches.' : 'This briefing is invite only.'}
          </p>
        )}

        {people.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-[var(--line)] pt-3">
            <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Your squad</span>
            <ul className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)]">
              {people.map((name) => (
                <li key={name} className="flex items-center gap-2.5 px-3 py-1.5">
                  <Insignia callSign={name} size={24} />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12px] uppercase tracking-[0.08em] text-[var(--text-strong)]">{name}</span>
                  <button
                    type="button"
                    onClick={() => void copyInvite(code, name)}
                    className="min-h-[40px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
                  >
                    Copy invite<span className="sr-only"> for {name}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-[11px] text-[var(--text-dim)]">No accounts: send the link yourself, any way you like.</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}
