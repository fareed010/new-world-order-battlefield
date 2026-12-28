'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { copyText, inviteUrl, shareInvite, takeInviteSheetRequest, type InviteMode } from '@/lib/invite';
import { relayStore } from '@/lib/relayClient';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';
import { aiDifficultyLabel } from '@/config/aiLabels';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';
import { countryName, minNations, nationCount, teamInviteBlock } from '../model';
import Segmented from '../ui/Segmented';
import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import { Toggle } from '@/app/menu/controls';
import { lobbyActions } from '../useLobbyActions';

// Open state shared by every Invite button and the auto-open after Play with friends.
let open: InviteMode | null = null;
const listeners = new Set<() => void>();
const setOpen = (v: InviteMode | null) => {
  open = v;
  for (const l of listeners) l();
};
export const openInviteSheet = (mode: InviteMode = 'team') => setOpen(mode);
const store = {
  subscribe: (fn: () => void) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => open,
  server: () => null,
};

/**
 * Invite people to this briefing (docs/player-flows.md 6, 7.3): first Same team or Versus, then the link
 * for it (copy, or the platform share sheet), "Copy invite" next to pinned and recent call signs, and
 * the host's "List in Matches" switch. Auto-opens once after Play with friends.
 */
export default function InviteSheet({ lobby, self }: { lobby: LobbyState; self: LobbyPlayer | null }) {
  const mode = useSyncExternalStore(store.subscribe, store.get, store.server);
  const isOpen = mode !== null;
  // Playtest 13: no invite while the uplink is down (the room may not survive it); the sheet closes.
  const linked = useSyncExternalStore(relayStore.subscribe, () => relayStore.getSnapshot().status === 'open', () => true);
  const code = lobby.matchId;
  useEffect(() => {
    const asked = takeInviteSheetRequest(code);
    if (asked) setOpen(asked);
  }, [code]);
  return (
    <Sheet open={isOpen && linked} onClose={() => setOpen(null)} title="Invite friends" titleId="invite-title">
      {mode && <InviteBody lobby={lobby} self={self} initial={mode} />}
    </Sheet>
  );
}

/** How long a pressed button says that the link was copied. */
const COPIED_MS = 2000;

/** The browser did not let the page copy: the link itself, selected, to take by hand. */
function LinkByHand({ url }: { url: string }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, [url]);
  return (
    <div className="flex flex-col gap-1.5 border-l-2 border-[var(--warn)] bg-[var(--warn-bg)] px-3 py-2">
      <label htmlFor="invite-link" className="text-[14px] text-[var(--text-strong)]">
        Copy this link
      </label>
      <input
        id="invite-link"
        ref={field}
        readOnly
        value={url}
        onFocus={(e) => e.currentTarget.select()}
        className="min-h-[44px] w-full min-w-0 bg-[rgba(2,4,6,0.72)] px-3 text-[16px] text-[var(--text-strong)] sm:text-sm"
      />
      <p className="text-[13px] text-[var(--text)]">Your browser does not let the game copy it for you.</p>
    </div>
  );
}

function InviteBody({ lobby, self, initial }: { lobby: LobbyState; self: LobbyPlayer | null; initial: InviteMode }) {
  const contacts = useContacts();
  const code = lobby.matchId;
  const isHost = !!self && lobby.hostId === self.id;
  const [picked, setPicked] = useState<InviteMode>(initial);
  const teamBlock = teamInviteBlock(lobby, self);
  const mode: InviteMode = teamBlock ? 'versus' : picked;
  const nation = self?.countryId ?? null;
  const team = mode === 'team' ? nation : null;
  const full = lobby.players.length >= lobby.settings.maxPlayers;
  // Everyone in one nation is one nation, and a match needs two: the host's room adds the AI when the friend joins.
  const needsAi = mode === 'team' && nationCount(lobby) < minNations(lobby);
  const sent = () => {
    if (team && isHost) lobbyActions.teamInvited(lobby);
  };
  const url = inviteUrl(code, team);
  /** Whose button was pressed last ('' is Copy link), and whether the link was copied. */
  const [answer, setAnswer] = useState<{ friend: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!answer?.ok) return;
    const t = setTimeout(() => setAnswer(null), COPIED_MS);
    return () => clearTimeout(t);
  }, [answer]);
  const copy = (friend = '') => {
    void copyText(url).then((ok) => setAnswer({ friend, ok }));
    sent();
  };
  const copied = (friend = '') => answer?.ok === true && answer.friend === friend;
  const inRoom = new Set(lobby.players.map((p) => p.name.toLowerCase()));
  const people = [...contacts.pinned.map((p) => p.name), ...contacts.recent.map((r) => r.name)]
    .filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i && !inRoom.has(n.toLowerCase()))
    .slice(0, 8);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
      <div className="flex flex-col gap-4">
        {full && (
          <p className="border-l-2 border-[var(--warn)] bg-[var(--warn-bg)] px-3 py-2 text-[14px] text-[var(--text-strong)]">
            This room is full ({lobby.players.length} of {lobby.settings.maxPlayers}).{isHost ? ' Raise Commanders in all, in Room settings.' : ''}
          </p>
        )}
        <Segmented<InviteMode>
          label="How friends join"
          layout="card"
          value={mode}
          onChange={setPicked}
          options={[
            {
              value: 'team',
              label: 'Same team',
              description: nation ? `They join you in ${countryName(nation)} and share its four roles.` : 'They join your nation and share its four roles.',
              disabled: teamBlock !== null,
              disabledReason: teamBlock ?? undefined,
            },
            { value: 'versus', label: 'Versus', description: 'They lead a nation of their own.' },
          ]}
        />
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="lg" className="flex-1" onClick={() => copy()}>
              {copied() ? '✓ Copied' : 'Copy link'}
            </Button>
            {canShare && (
              <Button
                onClick={() => {
                  void shareInvite(code, team);
                  sent();
                }}
                className="min-h-[62px]"
              >
                Share
              </Button>
            )}
          </div>
          <p role="status" className="sr-only">
            {answer?.ok ? `Invite link${answer.friend ? ` for ${answer.friend}` : ''} copied` : ''}
          </p>
          {answer?.ok === false && <LinkByHand url={url} />}
          {needsAi && (
            <p className="text-[13px] text-[var(--text-muted)]">
              {isHost
                ? `A battle needs two nations, so a ${aiDifficultyLabel(defaultVsAiDifficulty(loadHistory()))} AI opponent joins when your friend does.`
                : 'A battle needs two nations: ask the host to add an AI opponent.'}
            </p>
          )}
          <p className="flex items-baseline gap-3 text-[14px] text-[var(--text)]">
            Or read out the code <b className="menu-code">{code}</b>
          </p>
        </div>

        {isHost && (
          <Toggle id="invite-listed" label="Open to everyone" note="Anyone in Multiplayer can join" value={lobby.settings.listed} onChange={(v) => lobbyActions.setListed(v)} />
        )}

        {people.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="menu-label">Squad</h3>
            <ul className="menu-options">
              {people.map((name) => (
                <li key={name} className="menu-entry">
                  <Insignia callSign={name} size={32} />
                  <span className="menu-entry-name min-w-0 flex-1 truncate">{name}</span>
                  <button
                    type="button"
                    onClick={() => copy(name)}
                    className="menu-act menu-act-small"
                  >
                    {copied(name) ? '✓ Copied' : 'Copy invite'}
                    <span className="sr-only"> for {name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
  );
}
