'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { ChatMessage, LobbyState, PlayerId } from '@/shared/types';
import {
  commandSubState,
  countryName,
  me as findMe,
  myNation,
  nationBoard,
  readiness,
  roomSummaryLine,
  startBlockers,
  type FocusTarget,
} from '../model';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';
import { lobbyActions, useLobbySession } from '../useLobbyActions';
import { announce } from '../ui/LiveRegion';
import NationBoard from '../room/NationBoard';
import BriefingPanel from '../room/BriefingPanel';
import CommsPanel from '../room/CommsPanel';
import CommandBar from '../room/CommandBar';
import HostSettingsSheet from '../room/HostSettingsSheet';
import InviteSheet, { openInviteSheet } from '../room/InviteSheet';
import QuickPlayWait from '../room/QuickPlayWait';
import QuickRoster from '../room/QuickRoster';

type Tab = 'nations' | 'briefing' | 'comms';
const TABS: Tab[] = ['nations', 'briefing', 'comms'];

const phoneQuery = '(max-width: 639.98px)';
function subscribePhone(cb: () => void) {
  const m = window.matchMedia(phoneQuery);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}
const isPhoneNow = () => window.matchMedia(phoneQuery).matches;

/** The room: nation board, briefing and comms (tabs on phones), plus the CommandBar. */
export default function RoomScreen({
  lobby,
  playerId,
  chat,
  connected,
  frozen,
}: {
  lobby: LobbyState;
  playerId: PlayerId | null;
  chat: readonly ChatMessage[];
  connected: boolean;
  /** Reconnecting: shown but not actionable. */
  frozen: boolean;
}) {
  const isPhone = useSyncExternalStore(subscribePhone, isPhoneNow, () => false);
  const session = useLobbySession();
  const pending = session.pending !== null;
  const self = findMe(lobby, playerId);
  const isHost = !!self && lobby.hostId === self.id;

  const groups = useMemo(() => nationBoard(lobby, playerId), [lobby, playerId]);
  const mine = useMemo(() => myNation(lobby, playerId), [lobby, playerId]);
  const blockers = useMemo(() => startBlockers(lobby, self), [lobby, self]);
  const ready = useMemo(() => readiness(lobby), [lobby]);
  const sub = frozen ? 'reconnecting' : commandSubState(lobby, self, blockers);

  // Quick-play and one-seat briefings start collapsed (docs/player-flows.md 7.2): wait panel + roster.
  // Playtest 12: so does a host still alone in the room. The full board opened on role CLAIMs, a
  // 'close nation' toggle, bloc treaty history and intel before Ready up; the roster says what is
  // needed (share the code, Ready up).
  // Playtest 13: every room starts collapsed. A friend arriving from an invite link (and the host the
  // moment they joined) got the dense Nation Board while quick play got the simple roster; the full
  // briefing is one tap away ('Show full briefing') and stays open once chosen.
  const quick = lobby.settings.quickPlay;
  const alone = !!self && lobby.players.length === 1;
  const [full, setFull] = useState(false);
  const [tab, setTab] = useState<Tab>('nations');
  const [sheet, setSheet] = useState(false);
  const [expandNation, setExpandNation] = useState<string | null>(null);
  const briefKey = JSON.stringify([lobby.settings, lobby.blocPreview]);
  const [briefSeen, setBriefSeen] = useState(briefKey);
  const [commsSeen, setCommsSeen] = useState(() => chat.at(-1)?.id ?? 0);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ nations: null, briefing: null, comms: null });

  const maxChatId = chat.at(-1)?.id ?? 0;
  const showTab = (t: Tab) => !isPhone || tab === t;
  const changeTab = (t: Tab) => {
    if (tab === 'briefing' || t === 'briefing') setBriefSeen(briefKey);
    if (tab === 'comms' || t === 'comms') setCommsSeen(maxChatId);
    setTab(t);
  };
  const briefDot = isPhone && tab !== 'briefing' && briefKey !== briefSeen;
  const commsUnread = isPhone && tab !== 'comms' ? chat.filter((m) => m.fromId !== null && m.id > commsSeen) : [];
  const commsPrivate = commsUnread.some((m) => m.channel !== undefined && m.channel !== 'all');

  // Announce readiness changes and nation joins (polite).
  const prev = useRef({ ready: ready.ready, sub, seats: new Map(lobby.players.map((p) => [p.id, p.countryId])) });
  useEffect(() => {
    const p = prev.current;
    if (p.ready !== ready.ready || p.sub !== sub) {
      if (sub === 'blocked') {
        const b = blockers.find((x) => !x.id.startsWith('me-'));
        announce(`All ready, but ${b ? (b.clause ?? b.text) : 'the match cannot start yet'}`);
      }
      else announce(`${ready.ready} of ${ready.total} commanders ready.`);
    }
    for (const pl of lobby.players) {
      const before = p.seats.get(pl.id);
      if (pl.countryId && before !== pl.countryId && pl.id !== playerId) announce(`${pl.name} joined ${countryName(pl.countryId)}`);
    }
    prev.current = { ready: ready.ready, sub, seats: new Map(lobby.players.map((x) => [x.id, x.countryId])) };
  }, [ready.ready, ready.total, sub, lobby.players, playerId, blockers]);

  const focusLater = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));
  const onFix = (t: FocusTarget) => {
    if (t === 'deploy-ai') return lobbyActions.deployVsAI(lobby);
    if (!full && (t === 'board' || t.startsWith('nation:'))) setFull(true);
    if (t === 'board') {
      if (isPhone) changeTab('nations');
      focusLater(() => (document.querySelector('[data-join-available]') as HTMLElement | null)?.focus());
    } else if (t === 'ready') {
      focusLater(() => document.getElementById('ready')?.focus());
    } else if (t === 'host-ai' || t === 'host-map') {
      setSheet(true);
      focusLater(() => document.getElementById(t)?.focus());
    } else if (t.startsWith('nation:')) {
      const id = t.slice('nation:'.length);
      if (isPhone) changeTab('nations');
      setExpandNation(id);
      focusLater(() => document.getElementById(`join-${id}`)?.focus());
    }
  };

  const onTabKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = TABS[(i + d + TABS.length) % TABS.length];
    changeTab(next);
    tabRefs.current[next]?.focus();
  };

  const tabLabel: Record<Tab, string> = {
    nations: 'Nations',
    briefing: briefDot ? 'Briefing, updated' : 'Briefing',
    comms: commsUnread.length ? `Comms, ${commsUnread.length} unread` : 'Comms',
  };

  const panelProps = (t: Tab) =>
    isPhone ? { role: 'tabpanel' as const, id: `panel-${t}`, 'aria-labelledby': `tab-${t}` } : {};

  const commandBar = (
    <CommandBar
      sub={sub}
      readiness={ready}
      blockers={blockers}
      waitingOthers={lobby.players.filter((p) => p.id !== playerId && !(p.ready && p.countryId)).map((p) => p.name)}
      pending={session.pending === 'ready' || session.pending === 'selectCountry'}
      onFix={onFix}
      searching={quick && alone}
      nationName={self?.countryId ? countryName(self.countryId) : null}
      onChangeNation={() => {
        if (self?.ready) lobbyActions.setReady(false);
        onFix('board');
      }}
      onPrimary={() => {
        if (sub === 'no-nation') onFix('board');
        else if (sub === 'not-ready') lobbyActions.setReady(true);
        else if (sub === 'standing-by' || sub === 'blocked') lobbyActions.setReady(false);
      }}
      onSecondary={sub === 'not-ready' ? () => lobbyActions.selectCountry(null) : undefined}
    />
  );
  const sheets = (
    <>
      {isHost && <HostSettingsSheet open={sheet} onClose={() => setSheet(false)} lobby={lobby} />}
      <InviteSheet lobby={lobby} isHost={isHost} />
    </>
  );
  const toggle = (
    <button
      type="button"
      aria-expanded={full}
      onClick={() => setFull((f) => !f)}
      className="min-h-[44px] self-start font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--accent)] hover:underline"
    >
      {full ? 'Hide full briefing' : 'Show full briefing'}
    </button>
  );

  if (!full) {
    return (
      <>
        <div className="grid flex-1 grid-cols-1 content-start gap-4 pb-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:content-stretch lg:overflow-y-auto">
          <div className="flex min-w-0 flex-col gap-4">
            {quick && alone && self && <QuickPlayWait lobby={lobby} self={self} frozen={frozen} />}
            <QuickRoster lobby={lobby} playerId={playerId} />
            {!quick && (
              // Polish loop 62: 'Add AI & deploy' started the match on a map, mode and AI level the host never saw.
              <div className="flex items-center gap-2 text-[13px] text-[var(--text-muted)]">
                <p className="min-w-0 flex-1">{roomSummaryLine(lobby.settings, defaultVsAiDifficulty(loadHistory()))}</p>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => setSheet(true)}
                    disabled={frozen}
                    className="min-h-[44px] shrink-0 px-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--accent)] hover:underline disabled:opacity-50"
                  >
                    Edit<span className="sr-only"> room settings</span>
                  </button>
                )}
              </div>
            )}
            {!quick && alone && (
              // Playtest 12: the one next step for a host on their own (the roles and bloc stay in the full briefing).
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <p className="flex-1 text-sm text-[var(--text-muted)]">On your own? Press Add AI &amp; deploy. Playing with friends? Send them the invite link or room code, then Ready up. Everything else is optional.</p>
                <button
                  type="button"
                  onClick={openInviteSheet}
                  disabled={frozen || !connected}
                  className="min-h-[44px] rounded-sm border border-[var(--line-strong)] px-4 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-strong)] hover:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Invite friends
                </button>
              </div>
            )}
            {toggle}
          </div>
          {isPhone ? (
            <details className="group min-w-0">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between rounded-sm border border-[var(--line)] bg-[var(--panel)] px-3 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)] [&::-webkit-details-marker]:hidden">
                <span>Comms{chat.some((m) => m.fromId !== null) ? ` (${chat.filter((m) => m.fromId !== null).length})` : ''}</span>
                <span aria-hidden className="text-[var(--accent)]">
                  <span className="group-open:hidden">Open +</span>
                  <span className="hidden group-open:inline">Close −</span>
                </span>
              </summary>
              <div className="flex h-[360px] flex-col">
                <CommsPanel chat={chat} lobby={lobby} self={self} visible connected={connected && !frozen} />
              </div>
            </details>
          ) : (
            <div className="flex min-h-[360px] min-w-0 flex-col">
              <CommsPanel chat={chat} lobby={lobby} self={self} visible connected={connected && !frozen} />
            </div>
          )}
        </div>
        {commandBar}
        {sheets}
      </>
    );
  }

  return (
    <>
      {toggle}
      {isPhone && (
        <div
          role="tablist"
          aria-label="Room sections"
          className="sticky top-[52px] z-20 -mx-3 -mt-4 mb-3 flex border-b border-[var(--line)] bg-[rgba(4,7,11,0.94)] px-3 backdrop-blur"
        >
          {TABS.map((t, i) => (
            <button
              key={t}
              ref={(el) => {
                tabRefs.current[t] = el;
              }}
              id={`tab-${t}`}
              type="button"
              role="tab"
              aria-selected={tab === t}
              aria-controls={`panel-${t}`}
              aria-label={tabLabel[t]}
              tabIndex={tab === t ? 0 : -1}
              onKeyDown={(e) => onTabKey(e, i)}
              onClick={() => changeTab(t)}
              className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.14em] ${
                tab === t ? 'text-[var(--text-strong)] shadow-[inset_0_-2px_0_var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {t}
              {t === 'briefing' && briefDot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
              {t === 'comms' && commsUnread.length > 0 && (
                <span
                  aria-hidden
                  className={`rounded-sm px-1.5 text-[11px] ${commsPrivate ? 'bg-[var(--warn-bg)] text-[var(--warn)]' : 'bg-[var(--panel-raised)] text-[var(--text-muted)]'}`}
                >
                  {commsUnread.length}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="bf-room flex-1 pb-4">
        <div className="bf-area-board bf-col min-w-0" {...panelProps('nations')} hidden={!showTab('nations')}>
          <NationBoard
            groups={groups}
            mine={mine}
            lobby={lobby}
            self={self}
            isHost={isHost}
            pending={pending}
            expandNation={expandNation}
          />
        </div>
        <div className="bf-area-brief bf-col min-w-0" {...panelProps('briefing')} hidden={!showTab('briefing')}>
          <BriefingPanel
            lobby={lobby}
            self={self}
            isHost={isHost}
            blockers={blockers}
            onEditOrders={() => setSheet(true)}
            onFix={onFix}
            pending={pending}
          />
        </div>
        <div className="bf-area-comms bf-col flex min-w-0 flex-col" {...panelProps('comms')} hidden={!showTab('comms')}>
          <CommsPanel chat={chat} lobby={lobby} self={self} visible={showTab('comms')} connected={connected && !frozen} />
        </div>
      </div>

      {commandBar}
      {sheets}
    </>
  );
}
