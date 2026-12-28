'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import type { ChatMessage, LobbyState, PlayerId } from '@/shared/types';
import {
  commandSubState,
  countryName,
  me as findMe,
  myNation,
  nationBoard,
  readiness,
  roomRulesLine,
  roomSummaryLine,
  startBlockers,
  type FocusTarget,
} from '../model';
import { defaultVsAiDifficulty, loadHistory } from '@/lib/history';
import { getRelay } from '@/lib/relayClient';
import { lobbyActions, useLobbySession } from '../useLobbyActions';
import { announce } from '../ui/LiveRegion';
import NationBoard from '../room/NationBoard';
import BriefingPanel from '../room/BriefingPanel';
import CommsPanel from '../room/CommsPanel';
import CommandBar from '../room/CommandBar';
import HostSettingsSheet from '../room/HostSettingsSheet';
import InviteSheet from '../room/InviteSheet';
import QuickPlayWait from '../room/QuickPlayWait';
import CommandChain from '../room/CommandChain';
import NationList from '../room/NationList';
import { useReadyPress } from '../room/useReadyPress';
import { ROOM_COLUMNS } from '../shell/LobbyEarth';
import Button from '../ui/Button';

type Tab = 'nations' | 'briefing' | 'comms';
const TABS: Tab[] = ['nations', 'briefing', 'comms'];

const phoneQuery = '(max-width: 639.98px)';
function subscribePhone(cb: () => void) {
  const m = window.matchMedia(phoneQuery);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
}
const isPhoneNow = () => window.matchMedia(phoneQuery).matches;

/** Is the end of the chat, where the newest line stands, between the top bar and the bottom bar? Then it counts as read. */
function useInSight(): [(el: HTMLElement | null) => void, boolean] {
  const [shown, setShown] = useState(false);
  const watch = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const o = new IntersectionObserver((seen) => setShown(seen[seen.length - 1].isIntersecting), { rootMargin: '-60px 0px' });
    o.observe(el);
    return () => {
      o.disconnect();
      setShown(false);
    };
  }, []);
  return [watch, shown];
}

/** The friends who were asked into this room by "Again with", have not come yet and still can. */
function useAsked(lobby: LobbyState): readonly string[] {
  const squad = getRelay().squadAsked(lobby.matchId);
  const [over, setOver] = useState<string | null>(null);
  const untilMs = squad?.untilMs;
  useEffect(() => {
    if (untilMs === undefined) return;
    const t = setTimeout(() => setOver(lobby.matchId), untilMs - Date.now());
    return () => clearTimeout(t);
  }, [untilMs, lobby.matchId]);
  return !squad || over === lobby.matchId ? [] : squad.names.filter((n) => !lobby.players.some((p) => p.name === n));
}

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

  // Playtests 12 and 13: every room opens on the simple view (my nation's roles, the other nations, chat).
  // The dense Nation Board, bloc history and map are one press away and stay open once chosen.
  const quick = lobby.settings.quickPlay;
  const alone = !!self && lobby.players.length === 1;
  const asked = useAsked(lobby);
  const [full, setFull] = useState(false);
  const [tab, setTab] = useState<Tab>('nations');
  const [sheet, setSheet] = useState(false);
  const [expandNation, setExpandNation] = useState<string | null>(null);
  const briefKey = JSON.stringify([lobby.settings, lobby.blocPreview]);
  const [briefSeen, setBriefSeen] = useState(briefKey);
  const [commsRef, commsInSight] = useInSight();
  const [chatOpen, setChatOpen] = useState(false);
  // The numbers of the lines start again in every room, and this screen can outlive one.
  const [commsSeen, setCommsSeen] = useState(() => ({ room: lobby.matchId, id: chat.at(-1)?.id ?? 0 }));
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ nations: null, briefing: null, comms: null });

  const maxChatId = chat.at(-1)?.id ?? 0;
  if (commsSeen.room !== lobby.matchId) setCommsSeen({ room: lobby.matchId, id: 0 });
  else if (commsInSight && commsSeen.id !== maxChatId) setCommsSeen({ room: lobby.matchId, id: maxChatId });
  const showTab = (t: Tab) => !isPhone || tab === t;
  const changeTab = (t: Tab) => {
    if (tab === 'briefing' || t === 'briefing') setBriefSeen(briefKey);
    setTab(t);
  };
  const briefDot = isPhone && tab !== 'briefing' && briefKey !== briefSeen;
  const commsUnread = commsInSight ? [] : chat.filter((m) => m.fromId !== null && m.fromId !== playerId && m.id > commsSeen.id);
  const commsPrivate = commsUnread.some((m) => m.channel !== undefined && m.channel !== 'all');

  // Announce readiness changes and nation joins (polite).
  const prev = useRef({ ready: ready.ready, sub, seats: new Map(lobby.players.map((p) => [p.id, p.countryId])) });
  useEffect(() => {
    const p = prev.current;
    if (p.ready !== ready.ready || p.sub !== sub) {
      if (sub === 'blocked') {
        const b = blockers.find((x) => !x.id.startsWith('me-'));
        announce(`All ready, but ${b ? (b.clause ?? b.text) : 'the battle cannot start yet'}`);
      }
      else announce(`${ready.ready} of ${ready.total} commanders ready.`);
    }
    for (const pl of lobby.players) {
      const before = p.seats.get(pl.id);
      if (pl.countryId && before !== pl.countryId && pl.id !== playerId) announce(`${pl.name} joined ${countryName(pl.countryId)}`);
    }
    prev.current = { ready: ready.ready, sub, seats: new Map(lobby.players.map((x) => [x.id, x.countryId])) };
  }, [ready.ready, ready.total, sub, lobby.players, playerId, blockers]);

  // 'Join a nation' from a ready seat: stand down first (the relay refuses it otherwise), then offer the nations.
  const joinAfterStandDown = useRef(false);
  const selfReady = self?.ready ?? false;
  const pressReady = useReadyPress(selfReady);
  useEffect(() => {
    if (selfReady || !joinAfterStandDown.current) return;
    joinAfterStandDown.current = false;
    (document.querySelector('[data-join-available]') as HTMLElement | null)?.focus();
  }, [selfReady]);

  const focusLater = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));
  const onFix = (t: FocusTarget) => {
    if (t === 'deploy-ai') return lobbyActions.deployVsAI(lobby);
    if (!full && t.startsWith('nation:')) setFull(true);
    if (t === 'board') {
      if (full && isPhone) changeTab('nations');
      if (selfReady) {
        joinAfterStandDown.current = true;
        return lobbyActions.setReady(false);
      }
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

  const newest = commsUnread.at(-1);
  const openChat = () => {
    if (full && isPhone) changeTab('comms');
    setChatOpen(true);
    focusLater(() => document.querySelector('[data-room-chat]')?.scrollIntoView({ block: 'end' }));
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
    briefing: briefDot ? 'Battle plan, updated' : 'Battle plan',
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
      notice={session.unready?.reason}
      news={newest ? { latest: newest, count: commsUnread.length, onOpen: openChat } : null}
      asked={alone ? asked : []}
      onPrimary={() => {
        if (sub === 'no-nation') onFix('board');
        else if (sub === 'not-ready' || sub === 'standing-by' || sub === 'blocked') pressReady();
      }}
      onSecondary={sub === 'not-ready' ? () => lobbyActions.selectCountry(null) : undefined}
    />
  );
  const sheets = (
    <>
      {isHost && <HostSettingsSheet open={sheet} onClose={() => setSheet(false)} lobby={lobby} />}
      <InviteSheet lobby={lobby} self={self} />
    </>
  );
  const toggle = (
    <button
      type="button"
      aria-expanded={full}
      onClick={() => setFull((f) => !f)}
      className="menu-act menu-act-small menu-act-plain mb-2 shrink-0 self-start"
    >
      {full ? 'Fewer details' : 'All details'}
    </button>
  );

  if (!full) {
    return (
      <>
        <div className={`pointer-events-none! grid flex-1 grid-cols-1 content-start gap-4 pb-4 lg:min-h-0 lg:grid-rows-[minmax(0,1fr)] lg:content-stretch ${ROOM_COLUMNS}`}>
          {/* On a low window the columns scroll above what must stay in reach: "All details" here, the chat's field there. */}
          <div className="pointer-events-auto flex min-w-0 flex-col gap-4 lg:min-h-0">
            <div className="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:overflow-y-auto">
            {quick && alone && self && <QuickPlayWait lobby={lobby} self={self} frozen={frozen} />}
            {/* Polish loop 62: 'Add AI & deploy' started the match on a map, mode and AI level the host never saw. */}
            <div className="flex min-h-11 items-center gap-3 text-[14px] text-[var(--text)]">
              <p className="menu-word-small min-w-0 flex-1 text-white">{quick || (!alone && lobby.settings.aiNations.length === 0) ? roomRulesLine(lobby.settings) : roomSummaryLine(lobby.settings, defaultVsAiDifficulty(loadHistory()))}</p>
              {isHost && (
                <Button size="sm" className="menu-act-plain" onClick={() => setSheet(true)} disabled={frozen}>
                  Room settings
                </Button>
              )}
            </div>
            <CommandChain lobby={lobby} self={self} pending={pending} canInvite={connected && !frozen} />
            {asked.length > 0 && (
              <p role="status" className="text-[14px] text-[var(--text-strong)]">
                {asked.join(', ')} {asked.length === 1 ? 'has' : 'have'} been asked to join.
              </p>
            )}
            {!quick && alone && asked.length === 0 && (
              // Playtest 12: the one next step for a host on their own.
              <p className="text-[14px] text-[var(--text)]">
                {blockers.some((b) => b.id === 'nations') ? 'Add AI & deploy starts at once. Or invite friends first.' : 'Deploy vs AI starts at once. Or invite friends first.'}
              </p>
            )}
            </div>
            {toggle}
          </div>
          <div className="pointer-events-auto flex min-w-0 flex-col gap-4 lg:col-start-3 lg:min-h-0">
            <div className="min-w-0 lg:min-h-0 lg:overflow-y-auto">
              <NationList
                nations={groups.flatMap((g) => g.nations)}
                lobby={lobby}
                self={self}
                pending={pending}
                target={session.pending === 'selectCountry' ? (session.last?.target ?? null) : null}
              />
            </div>
          {isPhone ? (
            <details data-room-chat open={chatOpen} onToggle={(e) => setChatOpen(e.currentTarget.open)} className="group min-w-0 scroll-mb-[150px]">
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between menu-word-small bg-[rgba(7,9,11,0.88)] px-4 text-white [&::-webkit-details-marker]:hidden">
                <span>Comms{commsUnread.length > 0 && <span className="text-[var(--cta)]"> {commsUnread.length} new</span>}</span>
                <span aria-hidden className="text-[var(--accent)]">
                  <span className="group-open:hidden">Open +</span>
                  <span className="hidden group-open:inline">Close −</span>
                </span>
              </summary>
              <div className="flex h-[360px] flex-col">
                <CommsPanel chat={chat} lobby={lobby} self={self} visible connected={connected && !frozen} />
                <div ref={commsRef} aria-hidden className="h-px shrink-0" />
              </div>
            </details>
          ) : (
            <div data-room-chat className="flex min-h-[260px] min-w-0 flex-1 scroll-mb-[90px] flex-col">
              <CommsPanel chat={chat} lobby={lobby} self={self} visible connected={connected && !frozen} />
              <div ref={commsRef} aria-hidden className="h-px shrink-0" />
            </div>
          )}
          </div>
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
          className="sticky top-[52px] z-20 -mx-3 mb-3 mt-2 flex bg-[rgba(5,7,9,0.95)] px-3"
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
              className={`flex min-h-[44px] flex-1 items-center justify-center menu-word-small gap-1.5 ${
                tab === t ? 'text-[var(--text-strong)] shadow-[inset_0_-2px_0_var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {t === 'briefing' ? 'Battle plan' : t}
              {t === 'briefing' && briefDot && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />}
              {t === 'comms' && commsUnread.length > 0 && (
                <span
                  aria-hidden
                  className={`px-1.5 text-[13px] ${commsPrivate ? 'bg-[var(--warn-bg)] text-[var(--warn)]' : 'bg-[var(--panel-raised)] text-[var(--text-muted)]'}`}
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
          />
        </div>
        <div data-room-chat className="bf-area-comms bf-col flex min-w-0 scroll-mb-[150px] flex-col" {...panelProps('comms')} hidden={!showTab('comms')}>
          <CommsPanel chat={chat} lobby={lobby} self={self} visible={showTab('comms')} connected={connected && !frozen} />
          <div ref={commsRef} aria-hidden className="h-px shrink-0" />
        </div>
      </div>

      {commandBar}
      {sheets}
    </>
  );
}
