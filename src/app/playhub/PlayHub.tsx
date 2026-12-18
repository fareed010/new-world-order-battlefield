'use client';

import Link from 'next/link';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import type { RoomSettings } from '@/shared/types';
import { relayStore } from '@/lib/relayClient';
import { PLAY_VS_AI, askBeforeJoinLeaves, awaitReopen, createPrivateBriefing, joinAndSeat, joinCodeErrorCopy, joinErrorToast, offlineSkirmishUrl } from '@/lib/quickPlay';
import { requestInviteSheet } from '@/lib/invite';
import PlayButton from '@/app/components/PlayButton';
import ContinueCard from '@/app/home/ContinueCard';
import CreateRoomCard from '@/app/lobby/screens/CreateRoomCard';
import JoinByCodeForm from '@/app/lobby/screens/JoinByCodeForm';
import NationPrimer from '@/app/lobby/screens/NationPrimer';
import MenuMusic from '@/app/audio/MenuMusic';
import { showToast } from '@/app/toasts/toastStore';
import { lobbyActions, useLobbySession } from '@/app/lobby/useLobbyActions';
import { useProfile } from '@/app/identity/useProfile';
import { lastSkirmishSummary } from '@/lib/skirmish';

/**
 * Shown on Join / Create briefing while the relay is unreachable (they need it; a skirmish does not).
 * Short on purpose: the one full message, with its Play vs AI action, is the offline notice above the
 * tiles (playtest 8: the same sentence showed under both forms and again as a toast).
 */
const OFFLINE_REASON = 'Needs the uplink: see the notice above.';

function Tile({ id, title, copy, children }: { id: string; title: string; copy: string; children: React.ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="bf-ticks flex scroll-mt-20 flex-col gap-3 rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4"
    >
      <div>
        <h2 id={`${id}-title`} className="font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-[var(--text-strong)]">
          {title}
        </h2>
        <p className="mt-0.5 text-[13px] text-[var(--text-muted)]">{copy}</p>
      </div>
      {children}
    </section>
  );
}

/** /play (docs/player-flows.md 6.2): PLAY, then four ways in. */
export default function PlayHub({ initialCode = '' }: { initialCode?: string }) {
  const router = useRouter();
  const relay = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  // A refusal about the typed code, shown inline under the code box (until the code is edited).
  const [joinError, setJoinError] = useState<{ code: string; message: string } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const { lostRoom } = useLobbySession();
  // Polish loop 62: Quick skirmish replays the last setup, whose AI level may have stepped up: say which.
  const last = useProfile().lastSkirmish;
  const lastCopy = last?.ai.length
    ? `Last: ${lastSkirmishSummary(last, { levels: true })}. One click.`
    : null;
  const connected = relay.status !== 'closed';
  // Already holding a briefing (the Continue card above says so): the create form starts folded.
  const holding = relay.lobby?.phase === 'waiting';
  /** Join / Create briefing pressed while offline: point at the one offline notice instead of repeating it. */
  const showOfflineNotice = () => {
    const el = document.getElementById('playhub-offline');
    if (!el) return offlineToast();
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.focus({ preventScroll: true });
  };
  const offlineToast = () =>
    showToast({
      key: 'playhub-offline',
      title: 'Uplink offline',
      body: "Can't reach HQ right now. Play a skirmish vs AI, or try again in a moment.",
      tone: 'warning',
      actions: [{ label: PLAY_VS_AI, onClick: () => router.push(offlineSkirmishUrl()) }],
    });
  // Home's CODE card links to /play#join: put the cursor in the code box.
  useEffect(() => {
    if (window.location.hash !== '#join') return;
    const id = requestAnimationFrame(() => document.getElementById('room-code')?.focus({ preventScroll: false }));
    return () => cancelAnimationFrame(id);
  }, []);

  // A guest of a room lost to a relay restart (polish loop 62): wait for the host to reopen it under the
  // same code, then join it, instead of only saying the room is gone.
  const waitCode = lostRoom && !lostRoom.settings ? lostRoom.code : null;
  /** The code whose wait ended without a reopen (the notice then falls back to 'ask for a new invite'). */
  const [waitEnded, setWaitEnded] = useState<string | null>(null);
  const awaiting = waitCode && waitEnded !== waitCode ? waitCode : null;
  useEffect(() => {
    if (!waitCode) return;
    let alive = true;
    void awaitReopen(waitCode, { stillWanted: () => alive }).then((open) => {
      if (!alive) return;
      setWaitEnded(waitCode);
      if (!open) return;
      lobbyActions.clearLostRoom();
      void joinAndSeat({ code: waitCode }, (url) => router.push(url));
    });
    return () => {
      alive = false;
    };
  }, [waitCode, router]);

  const create = async (settings: Partial<RoomSettings>, reopen?: string) => {
    setCreating(true);
    const code = await createPrivateBriefing(settings, (url) => router.push(url), reopen ? { reopen, invite: false } : { invite: false });
    setCreating(false);
    if (!code) return;
    // The relay falls back to a fresh code when it cannot honour the old one (taken, or this address
    // is out of lookup tokens): say so, or the host trusts the old invite the card just promised.
    if (reopen && code !== reopen) {
      showToast({
        key: 'reopen-new-code',
        title: `Room ${reopen} could not be reopened`,
        body: `Share the new invite for ${code}: the old link will not find it.`,
        tone: 'warning',
        durationMs: 10_000,
      });
      requestInviteSheet(code);
    }
    // Playtest 13: the room opens on the roster and Ready up; INVITE FRIENDS is one tap away there
    // (the sheet opened by itself covered the Ready bar on a phone).
    router.push('/lobby');
  };

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5 px-4 py-6 md:px-8 md:py-10">
      <MenuMusic />
      <div className="flex flex-col gap-1">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--accent)]">Operations</p>
        <h1 className="text-3xl font-bold tracking-tight text-[var(--text-strong)]">Play</h1>
      </div>
      <PlayButton shortcut />
      <ContinueCard rematch={false} />
      {lostRoom && (
        <div
          id="playhub-lost-room"
          role="status"
          className="flex flex-col gap-3 rounded-sm border border-[var(--warn)]/60 bg-[var(--panel)] p-4 sm:flex-row sm:items-center"
        >
          <div className="flex flex-1 flex-col gap-1">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--warn)]">Room lost</p>
            <p className="text-[13px] text-[var(--text-muted)]">
              Room {lostRoom.code} closed while the link was down (HQ may have restarted).{' '}
              {lostRoom.settings
                ? 'Reopen it with the same settings and code: your invite link works again.'
                : awaiting === lostRoom.code
                  ? `Waiting for the host to reopen ${lostRoom.code}…`
                  : 'Press PLAY or ask your host for a new invite.'}
            </p>
          </div>
          <div className="flex gap-2">
            {lostRoom.settings && (
              <button
                type="button"
                disabled={creating || !connected}
                onClick={() => {
                  const { settings, code } = lostRoom;
                  lobbyActions.clearLostRoom();
                  if (settings) void create(settings, code);
                }}
                className="min-h-[44px] flex-1 rounded-sm bg-[var(--cta)] px-4 font-mono text-[12px] font-bold uppercase tracking-[0.16em] text-[var(--on-cta)] hover:bg-[var(--cta-hover)] disabled:opacity-60 sm:flex-none"
              >
                {creating ? 'Reopening…' : 'Reopen room'}
              </button>
            )}
            <button
              type="button"
              onClick={() => lobbyActions.clearLostRoom()}
              className="min-h-[44px] rounded-sm border border-[var(--line-strong)] px-4 font-mono text-[12px] uppercase tracking-[0.16em] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
      {!connected && (
        <div
          id="playhub-offline"
          role="status"
          tabIndex={-1}
          className="flex flex-col gap-1 rounded-sm border border-[var(--warn)]/60 bg-[var(--panel)] p-4 outline-none focus:ring-2 focus:ring-[var(--warn)]"
        >
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--warn)]">Uplink offline</p>
          {/* No button of its own (playtest 10: PLAY vs AI above, this and Quick skirmish were three
              stacked buttons doing the same thing): the hero PLAY already starts the offline skirmish. */}
          <p className="text-[13px] text-[var(--text-muted)]">
            Can&apos;t reach HQ right now, so joining and opening briefings are paused. PLAY vs AI above starts a skirmish offline.
          </p>
        </div>
      )}
      {/* items-start: an open briefing form never stretches its neighbour into a tall empty tile. */}
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        <Tile id="browse" title="Browse matches" copy="Open briefings other commanders listed. Pick one and join.">
          {/* Offline it reads as paused (the list needs the uplink); still a link: Matches explains why. */}
          <Link
            href="/matches"
            className={`flex min-h-[44px] items-center justify-center rounded-sm border font-mono text-[12px] font-semibold uppercase tracking-[0.16em] ${
              connected ? 'border-[var(--accent)] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'
            }`}
          >
            Open Matches
          </Link>
        </Tile>
        <Tile id="skirmish" title="Skirmish vs AI" copy={lastCopy ? `Offline, against computer commanders. ${lastCopy}` : 'Offline, against computer commanders. Your last setup, one click.'}>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => router.push(offlineSkirmishUrl())}
              className="min-h-[44px] flex-1 rounded-sm border border-[var(--accent)] font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
            >
              Quick skirmish
            </button>
            <Link
              href="/skirmish"
              className="flex min-h-[44px] items-center rounded-sm border border-[var(--line-strong)] px-4 font-mono text-[12px] uppercase tracking-[0.16em] text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              Customise
            </Link>
          </div>
        </Tile>
        <Tile id="join" title="Join with code" copy="A friend's 5-character room code, or their invite link.">
          <JoinByCodeForm
            labelledBy="join-title"
            initialCode={initialCode}
            disabled={!connected}
            unavailableReason={OFFLINE_REASON}
            onUnavailable={showOfflineNotice}
            busy={joining}
            error={joinError}
            onJoin={async function onJoin(code: string, force = false): Promise<void> {
              // Polish loop 69: joining another room drops the briefing this tab waits in; ask first.
              if (!force && askBeforeJoinLeaves({ code }, (url) => router.push(url), () => void onJoin(code, true))) return;
              setJoining(true);
              setJoinError(null);
              const err = await joinAndSeat({ code }, (url) => router.push(url), { toastErrors: false });
              setJoining(false);
              if (!err) return;
              const inline = joinCodeErrorCopy(err, code);
              if (inline) setJoinError({ code, message: inline });
              else if (err === 'OFFLINE') offlineToast();
              else joinErrorToast(err);
            }}
          />
        </Tile>
        {/* Opens in its own cell (playtest 11: going full width moved it to a new row, leaving a hole beside Join). */}
        <Tile id="create" title="Create briefing" copy="Your own room: map, mode, seats and AI. Invite only unless you list it.">
          {createOpen && !holding ? (
            <CreateRoomCard
              disabled={!connected}
              unavailableReason={OFFLINE_REASON}
              onUnavailable={showOfflineNotice}
              busy={creating}
              onCreate={(s) => void create(s)}
              primary={false}
            />
          ) : holding ? (
            // Polish loop 67: already hosting a waiting briefing, the form never opened and the click did
            // nothing visible. Lead back to that briefing instead.
            <button
              type="button"
              onClick={() => router.push('/lobby')}
              className="min-h-[44px] rounded-sm border border-[var(--accent)] font-mono text-[12px] font-semibold uppercase tracking-[0.16em] text-[var(--accent)] hover:bg-[rgba(45,212,191,0.08)]"
            >
              Back to briefing {relay.lobby?.matchId}
            </button>
          ) : (
            <>
              <button
                type="button"
                aria-expanded={false}
                aria-disabled={!connected}
                onClick={() => {
                  // Polish loop 67: offline it looked fully active and opened a form that could not create.
                  if (!connected) return showOfflineNotice();
                  setCreateOpen(true);
                  // The button unmounts: move focus to the form's first control instead of dropping it to <body>.
                  requestAnimationFrame(() => {
                    document.querySelector<HTMLElement>('#create input, #create select, #create button, #create [tabindex="0"]')?.focus({ preventScroll: true });
                    // Bring the form's Create briefing button into view (the least scroll that shows it).
                    document.getElementById('entry-create')?.scrollIntoView({ block: 'nearest' });
                  });
                }}
                className={`min-h-[44px] rounded-sm border font-mono text-[12px] font-semibold uppercase tracking-[0.16em] ${
                  connected ? 'border-[var(--line-strong)] text-[var(--text-strong)] hover:border-[var(--accent)]' : 'border-[var(--line-strong)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                }`}
              >
                Set up a briefing
              </button>
              {!connected && <p className="min-h-4 text-xs text-[var(--warn)]">{OFFLINE_REASON}</p>}
            </>
          )}
        </Tile>
      </div>
      <NationPrimer />
    </div>
  );
}
