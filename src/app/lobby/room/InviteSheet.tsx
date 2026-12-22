'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import type { LobbyPlayer, LobbyState } from '@/shared/types';
import { copyInvite, inviteUrl, shareInvite, takeInviteSheetRequest, type InviteMode } from '@/lib/invite';
import { relayStore } from '@/lib/relayClient';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';
import { aiDifficultyLabel } from '@/config/aiLabels';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';
import { countryName, minNations, nationCount, teamInviteBlock } from '../model';
import Segmented from '../ui/Segmented';
import Sheet from '../ui/Sheet';
import Button from '../ui/Button';
import Switch from '../ui/Switch';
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
  const copy = (friend?: string) => {
    void copyInvite(code, friend, { team });
    sent();
  };
  const inRoom = new Set(lobby.players.map((p) => p.name.toLowerCase()));
  const people = [...contacts.pinned.map((p) => p.name), ...contacts.recent.map((r) => r.name)]
    .filter((n, i, all) => all.findIndex((x) => x.toLowerCase() === n.toLowerCase()) === i && !inRoom.has(n.toLowerCase()))
    .slice(0, 8);
  const url = typeof window === 'undefined' ? '' : inviteUrl(code, team);
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
      <div className="flex flex-col gap-4">
        {full && (
          <p className="border-l-2 border-[var(--warn)] bg-[var(--warn-bg)] px-3 py-2 text-[14px] text-[var(--text-strong)]">
            This room is full ({lobby.players.length} of {lobby.settings.maxPlayers}).{isHost ? ' Raise Max commanders in Room settings to fit more.' : ''}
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
        <div className="flex flex-col gap-2">
          <label htmlFor="invite-link" className="text-[13px] font-semibold text-[var(--text-muted)]">
            {mode === 'team' ? 'Same team link' : 'Versus link'}
          </label>
          <input
            id="invite-link"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            onCopy={sent}
            className="min-h-[44px] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] px-3 font-mono text-[13px] text-[var(--text-strong)]"
          />
          <div className="flex gap-2">
            <Button variant="primary" className="flex-1" onClick={() => copy()}>
              Copy link
            </Button>
            {canShare && (
              <Button
                className="flex-1"
                onClick={() => {
                  void shareInvite(code, team);
                  sent();
                }}
              >
                Share…
              </Button>
            )}
          </div>
          {needsAi && (
            <p className="text-[13px] text-[var(--text-muted)]">
              {isHost
                ? `A match needs two nations, so a ${aiDifficultyLabel(defaultVsAiDifficulty(loadHistory()))} AI opponent joins when your friend does.`
                : 'A match needs two nations: ask the host to add an AI opponent.'}
            </p>
          )}
          <p className="text-[13px] text-[var(--text-muted)]">
            Room code <span className="font-mono tracking-[0.2em] text-[var(--text-strong)]">{code}</span>. Friends who type it lead their own nation.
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
            <span className="text-[13px] font-semibold text-[var(--text-muted)]">Your squad</span>
            <ul className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)]">
              {people.map((name) => (
                <li key={name} className="flex items-center gap-2.5 px-3 py-1.5">
                  <Insignia callSign={name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-strong)]">{name}</span>
                  <button
                    type="button"
                    onClick={() => copy(name)}
                    className="min-h-[40px] px-2 text-[13px] text-[var(--accent)] hover:underline"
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
  );
}
