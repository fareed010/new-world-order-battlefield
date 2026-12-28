'use client';

import type { ChatMessage, LobbyPlayer, LobbyState, PlayerId } from '@/shared/types';
import ChairSeal from '@/app/components/icons/ChairSeal';
import NationEmblem from '@/app/components/NationEmblem';
import { CHAIR_ORDER, CHAIR_TITLES, getTheatre } from '@/config/theatre';
import { CHAIR_LINES, CHAIR_SHORT } from '@/lib/crisis';
import CommsPanel from '../room/CommsPanel';
import InviteSheet, { openInviteSheet } from '../room/InviteSheet';
import { useReadyPress } from '../room/useReadyPress';
import { ROOM_COLUMNS } from '../shell/LobbyEarth';
import AnchoredError from '../ui/AnchoredError';
import Button from '../ui/Button';
import { countryName, me as findMe, readiness } from '../model';
import { lobbyActions, useLobbySession } from '../useLobbyActions';

interface SideProps {
  countryId: string;
  lobby: LobbyState;
  self: LobbyPlayer;
  busy: boolean;
}

/** One side's eight chairs. A free one is taken with one press, also across the table; without a person a bot sits there. */
function Side({ countryId, lobby, self, busy }: SideProps) {
  const mine = self.countryId === countryId;
  const people = lobby.players.filter((p) => p.countryId === countryId);
  const take = (chair: number) => {
    if (self.ready) lobbyActions.setReady(false);
    if (!mine) lobbyActions.selectCountry(countryId);
    lobbyActions.claimRoles(chair);
  };
  return (
    <section aria-label={countryName(countryId)} className="lobby-plate crisis-side">
      <h2 className="menu-name flex items-center gap-3">
        <NationEmblem nation={countryId} size={34} />
        {countryName(countryId)}
      </h2>
      <ul className="flex flex-col gap-1.5">
        {CHAIR_ORDER.map((chair) => {
          const holder = people.find((p) => (p.roles & chair) !== 0);
          const me = holder?.id === self.id;
          return (
            <li key={chair}>
              <button
                type="button"
                data-sfx="confirm"
                disabled={busy || holder !== undefined}
                onClick={() => take(chair)}
                title={CHAIR_LINES[chair].does}
                className={`menu-entry w-full text-left ${me ? 'crisis-mine' : ''} ${holder ? '' : 'crisis-free'}`}
              >
                <ChairSeal chair={chair} size={24} className={me ? 'text-[var(--cta)]' : 'text-[var(--text)]'} />
                <span className="menu-entry-name min-w-0 flex-1 truncate">{holder && !me ? CHAIR_SHORT[chair] : CHAIR_TITLES[chair]}</span>
                <span className={`shrink-0 text-[14px] ${me ? 'text-[var(--cta)]' : 'text-[var(--text)]'}`}>
                  {holder ? (
                    <>
                      {me ? 'You' : holder.name}
                      {holder.ready && <span className="text-[var(--ok)]"> ✓<span className="sr-only"> ready</span></span>}
                    </>
                  ) : (
                    'Bot'
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The room of a World Crisis: who sits in which chair, the chat, and one button. */
export default function CrisisRoom({ lobby, playerId, chat, connected }: { lobby: LobbyState; playerId: PlayerId | null; chat: readonly ChatMessage[]; connected: boolean }) {
  const session = useLobbySession();
  const self = findMe(lobby, playerId);
  const pressReady = useReadyPress(self?.ready ?? false);
  if (!self || lobby.settings.theatre === null) return null;
  const def = getTheatre(lobby.settings.theatre);
  const [left, right] = def.sides[1].countryId === self.countryId ? [def.sides[1], def.sides[0]] : def.sides;
  const busy = session.pending !== null || !connected;
  const waiting = readiness(lobby).waitingOn.filter((n) => n !== self.name);
  const alone = lobby.players.length === 1;
  return (
    <>
      <div className={`pointer-events-none! grid flex-1 grid-cols-1 content-start gap-4 pb-4 lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:content-stretch ${ROOM_COLUMNS}`}>
        <div className="pointer-events-auto flex min-w-0 flex-col gap-3 lg:overflow-y-auto">
          <p className="menu-word-small text-white">{def.name}</p>
          <Side countryId={left.countryId} lobby={lobby} self={self} busy={busy} />
          <AnchoredError anchor="claim-roles" />
          <p className="text-[14px] text-[var(--text)]">Press a free chair to sit there. Bots play the chairs nobody takes.</p>
        </div>
        <div className="pointer-events-auto flex min-w-0 flex-col gap-3 lg:col-start-3 lg:overflow-y-auto">
          <Side countryId={right.countryId} lobby={lobby} self={self} busy={busy} />
          <div className="flex min-h-[240px] min-w-0 flex-1 lg:min-h-[190px] flex-col">
            <CommsPanel chat={chat} lobby={lobby} self={self} visible connected={connected} />
          </div>
        </div>
      </div>
      <footer className="lobby-bar sticky bottom-0 z-30">
        <div className="flex w-full flex-wrap items-center gap-2 px-[var(--edge)] pb-[max(8px,env(safe-area-inset-bottom))] pt-2">
        <p role="status" className="min-w-0 flex-1 text-[15px] text-[var(--text)]">
          {self.ready ? `Ready.${waiting.length ? ` Waiting for ${waiting.join(', ')}` : ''}` : alone ? 'Friends can also join while you play.' : `${lobby.players.length} people here`}
        </p>
        <Button onClick={() => openInviteSheet()}>Invite</Button>
        <Button id="ready" variant={self.ready ? 'ghost' : 'primary'} size={self.ready ? 'md' : 'lg'} busy={session.pending === 'ready'} onClick={pressReady}>
          {self.ready ? 'Not ready' : alone ? 'Play' : 'Ready'}
        </Button>
        </div>
        <AnchoredError anchor="ready" />
      </footer>
      <InviteSheet lobby={lobby} self={self} />
    </>
  );
}
