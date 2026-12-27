'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { mutedStore, toggleMuted } from '@/lib/muted';
import SlotGlyph from '@/app/components/SlotGlyph';
import { CHAT_MAX_LENGTH, type ChatChannel, type ChatMessage, type LobbyPlayer, type LobbyState } from '@/shared/types';
import { chatChannels, lineChannelLabel, lineKey, mutable, type ChannelVM } from '../model';
import { lobbyActions, useLobbySession } from '../useLobbyActions';
import Panel from '../ui/Panel';
import Button from '../ui/Button';
import AnchoredError from '../ui/AnchoredError';
import { useDismiss } from '../ui/useDismiss';

/** Width of the Direct ▾ menu (14 rem). */
const DM_MENU_PX = 224;

function timeOf(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const TAG_TONE = {
  all: 'border-[var(--line-strong)] text-[var(--text-muted)]',
  nation: 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)] text-[var(--accent)]',
  dm: 'border-[rgba(251,191,36,0.45)] text-[var(--warn)]',
} as const;

function Composer({
  channel,
  label,
  disabled,
  cooldown,
  initial,
}: {
  channel: ChatChannel;
  label: string;
  disabled: boolean;
  cooldown: boolean;
  initial: string;
}) {
  const [draft, setDraft] = useState(initial);
  const off = disabled || cooldown;
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (off || !draft.trim()) return;
        lobbyActions.sendChat(draft, channel);
        setDraft('');
      }}
    >
      <label htmlFor="composer" className="sr-only">
        Message {label}
      </label>
      <div className="flex gap-2">
        <input
          id="composer"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={CHAT_MAX_LENGTH}
          disabled={disabled}
          placeholder={disabled ? 'Comms offline' : `Message ${label}`}
          autoComplete="off"
          className="min-h-[44px] min-w-0 flex-1 border-b-[3px] border-[rgba(207,214,221,0.5)] bg-[rgba(2,4,6,0.72)] px-3 text-[16px] text-[var(--text-strong)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] disabled:opacity-60 sm:text-sm"
        />
        <Button type="submit" variant="secondary" unavailable={off || !draft.trim()}>
          Send
        </Button>
      </div>
      {draft.length > 160 && (
        <span className="self-end text-[12px] tabular-nums text-[var(--text-muted)]" aria-live="polite">
          {draft.length}/{CHAT_MAX_LENGTH}
        </span>
      )}
      <AnchoredError anchor="composer" />
    </form>
  );
}

/** Room comms: All / my nation / direct channels, unread counts, log, composer. */
export default function CommsPanel({
  chat,
  lobby,
  self,
  visible,
  connected,
}: {
  chat: readonly ChatMessage[];
  lobby: LobbyState;
  self: LobbyPlayer | null;
  /** False while another phone tab is shown (unread counts keep running). */
  visible: boolean;
  connected: boolean;
}) {
  const session = useLobbySession();
  const channels = chatChannels(lobby, self);
  const [activeKey, setActiveKey] = useState('all');
  const [openDms, setOpenDms] = useState<string[]>([]);
  const [seen, setSeen] = useState<Record<string, number>>({});
  const [dmMenu, setDmMenu] = useState(false);
  // Which edge of the Direct button the menu hangs from: the right one when a left-aligned menu would
  // run past the tab row or the window (playtest 9: clipped at 1280x800 with a horizontal scrollbar).
  const [dmMenuRight, setDmMenuRight] = useState(false);
  const dmMenuRef = useRef<HTMLSpanElement>(null);
  useDismiss(dmMenu, () => setDmMenu(false), dmMenuRef);
  const muted = useSyncExternalStore(mutedStore.subscribe, mutedStore.get, () => mutedStore.initial);
  const people = mutable(lobby, self);
  const [muteMenu, setMuteMenu] = useState(false);
  const muteMenuRef = useRef<HTMLSpanElement>(null);
  useDismiss(muteMenu, () => setMuteMenu(false), muteMenuRef);
  const [atBottom, setAtBottom] = useState(true);
  const [idWhenScrolledUp, setIdWhenScrolledUp] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const byKey = new Map(channels.map((c) => [c.key, c]));
  const active: ChannelVM = byKey.get(activeKey) ?? channels[0];
  const dmChannels = channels.filter((c) => c.key.startsWith('to:'));
  const tabs = channels.filter((c) => !c.key.startsWith('to:') || openDms.includes(c.key));
  const maxId = chat.at(-1)?.id ?? 0;
  const keyOf = (m: ChatMessage) => lineKey(m, lobby, self);
  const unread = (key: string) => {
    if (visible && key === active.key) return 0;
    if (visible && active.key === 'all') return 0;
    return chat.filter((m) => m.fromId !== null && m.id > (seen[key] ?? 0) && (key === 'all' || keyOf(m) === key)).length;
  };
  const lines = active.key === 'all' ? chat : chat.filter((m) => keyOf(m) === active.key);
  const lastId = lines.at(-1)?.id ?? 0;

  const markSeen = (key: string) =>
    setSeen((s) => (key === 'all' ? Object.fromEntries([...channels.map((c) => [c.key, maxId] as const)]) : { ...s, [key]: maxId }));

  const activate = (key: string) => {
    markSeen(active.key);
    setActiveKey(key);
    setAtBottom(true);
    requestAnimationFrame(() => tabRefs.current[key]?.focus());
  };

  // Auto-scroll only when the reader is already at the bottom.
  useEffect(() => {
    const el = listRef.current;
    if (el && atBottom) el.scrollTop = el.scrollHeight;
  }, [lastId, atBottom, active.key, visible]);

  const onTabKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    activate(tabs[(i + d + tabs.length) % tabs.length].key);
  };

  const disabledTab = (c: ChannelVM) => c.key !== 'all' && !self?.countryId;

  return (
    <Panel title="Comms" titleId="comms-title" className="h-full min-h-0">
      <div className="flex flex-wrap items-center gap-1">
        <div role="tablist" aria-label="Channels" className="flex flex-wrap items-center gap-1">
          {tabs.map((c, i) => {
            const n = unread(c.key);
            const sel = c.key === active.key;
            return (
              <span key={c.key} className="flex items-center">
                <button
                  ref={(el) => {
                    tabRefs.current[c.key] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`chan-${c.key}`}
                  aria-selected={sel}
                  aria-controls="comms-log"
                  tabIndex={sel ? 0 : -1}
                  aria-disabled={disabledTab(c) || undefined}
                  title={disabledTab(c) ? 'Join a nation to use this channel' : undefined}
                  onKeyDown={(e) => onTabKey(e, i)}
                  onClick={() => !disabledTab(c) && activate(c.key)}
                  className={`flex min-h-[44px] max-w-[11rem] items-center gap-1.5 rounded-sm px-2.5 text-[13px] font-semibold ${
                    sel ? 'bg-[var(--panel-raised)] text-[var(--text-strong)] shadow-[inset_0_-2px_0_var(--accent)]' : 'text-[var(--text-muted)] hover:text-[var(--text-strong)]'
                  }`}
                >
                  <span className="truncate">{c.key === 'nation' ? `Nation: ${c.label}` : c.key.startsWith('to:') ? c.label.replace('Direct: ', 'DM ') : c.label}</span>
                  {n > 0 && (
                    <span className="rounded-sm bg-[var(--warn-bg)] px-1.5 text-[12px] text-[var(--warn)]">
                      {n}
                      <span className="sr-only"> unread</span>
                    </span>
                  )}
                </button>
                {c.key.startsWith('to:') && (
                  <button
                    type="button"
                    onClick={() => {
                      setOpenDms((d) => d.filter((k) => k !== c.key));
                      if (sel) activate('all');
                    }}
                    className="flex h-11 w-8 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-strong)]"
                  >
                    <span aria-hidden>×</span>
                    <span className="sr-only">Close {c.label}</span>
                  </button>
                )}
              </span>
            );
          })}
        </div>
        {dmChannels.length > 0 && (
          <span ref={dmMenuRef} className="relative">
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={dmMenu}
              onClick={() => {
                const at = dmMenuRef.current?.getBoundingClientRect();
                const row = dmMenuRef.current?.parentElement?.getBoundingClientRect();
                if (at) setDmMenuRight(at.left + DM_MENU_PX > Math.min(row?.right ?? Infinity, window.innerWidth - 12));
                setDmMenu((m) => !m);
              }}
              className="flex min-h-[44px] items-center gap-1 rounded-sm px-2.5 text-[13px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              Direct <span aria-hidden>▾</span>
              {dmChannels.some((c) => !openDms.includes(c.key) && unread(c.key) > 0) && (
                <span className="text-[12px] text-[var(--warn)]">
                  ●<span className="sr-only"> unread direct messages</span>
                </span>
              )}
            </button>
            {dmMenu && (
              <ul
                style={{ width: DM_MENU_PX }}
                className={`absolute ${dmMenuRight ? 'right-0' : 'left-0'} top-11 z-20 max-w-[calc(100vw-1.5rem)] rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] p-1 shadow-xl`}
              >
                {dmChannels.map((c, i) => (
                  <li key={c.key}>
                    <button
                      type="button"
                      autoFocus={i === 0}
                      onClick={() => {
                        setDmMenu(false);
                        setOpenDms((d) => (d.includes(c.key) ? d : [...d, c.key]));
                        activate(c.key);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between rounded-sm px-3 text-left text-sm text-[var(--text)] hover:bg-[var(--panel-raised)]"
                    >
                      {c.label}
                      {unread(c.key) > 0 && <span className="text-[12px] text-[var(--warn)]">{unread(c.key)} new</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </span>
        )}
        {people.length > 0 && (
          <span ref={muteMenuRef} className="relative ml-auto">
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={muteMenu}
              onClick={() => setMuteMenu((m) => !m)}
              className="flex min-h-[44px] items-center gap-1 rounded-sm px-2.5 text-[13px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-strong)]"
            >
              Mute <span aria-hidden>▾</span>
            </button>
            {muteMenu && (
              <ul style={{ width: DM_MENU_PX }} className="absolute right-0 top-11 z-20 max-h-[50dvh] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-sm border border-[var(--line-strong)] bg-[var(--panel-solid)] p-1 shadow-xl">
                {people.map((name, i) => {
                  const on = muted.includes(name);
                  return (
                    <li key={name}>
                      <button
                        type="button"
                        autoFocus={i === 0}
                        aria-pressed={on}
                        onClick={() => toggleMuted(name)}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-sm px-3 text-left text-sm text-[var(--text)] hover:bg-[var(--panel-raised)]"
                      >
                        <span className="min-w-0 truncate">{name}</span>
                        <span className={`shrink-0 text-[13px] font-semibold ${on ? 'text-[var(--ok)]' : 'text-[var(--err)]'}`}>{on ? 'Unmute' : 'Mute'}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </span>
        )}
      </div>
      {!self?.countryId && <p className="text-[13px] text-[var(--text-muted)]">Join a nation to use nation and direct channels.</p>}

      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          id="comms-log"
          ref={listRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-labelledby={`chan-${active.key}`}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            if (bottom !== atBottom) {
              setAtBottom(bottom);
              if (!bottom) setIdWhenScrolledUp(lastId);
            }
          }}
          className="flex min-h-[72px] flex-1 flex-col gap-1 overflow-y-auto bg-[rgba(2,4,6,0.5)] p-2 text-sm [scrollbar-width:thin] lg:max-h-none"
          style={{ maxHeight: 'min(60dvh, 520px)' }}
        >
          {lines.length === 0 && (
            <div className="flex flex-col gap-1 p-2 text-[var(--text-muted)]">
              <span>No messages yet. Say hello to the room.</span>
              <span className="text-[13px]">Nation and direct messages are not kept when you rejoin.</span>
            </div>
          )}
          {lines.map((m) => {
            if (m.fromId === null)
              return (
                <div key={m.id} className="italic text-[var(--text-muted)]">
                  <span className="mr-1.5 text-[12px] not-italic tabular-nums">{timeOf(m.serverTime)}</span>
                  {m.text}
                </div>
              );
            const tag = lineChannelLabel(m, lobby, self);
            const sender = lobby.players.find((p) => p.id === m.fromId);
            return (
              <div key={m.id} className="break-words leading-snug">
                <span className="mr-1.5 text-[12px] tabular-nums text-[var(--text-muted)]">{timeOf(m.serverTime)}</span>
                <span className={`mr-1.5 rounded border px-1 text-[12px] font-semibold ${TAG_TONE[tag.tone]}`}>{tag.tag}</span>
                {sender && sender.slot >= 0 && <SlotGlyph slot={sender.slot} size={11} className="mr-1 align-[-1px]" />}
                {m.fromId === self?.id ? (
                  <span className="font-semibold text-[var(--text-strong)]">{m.name} (you):</span>
                ) : (
                  <button type="button" title={`Mute ${m.name}`} onClick={() => setMuteMenu(true)} className="font-semibold text-[var(--text-strong)] hover:underline">
                    {m.name}:
                  </button>
                )}{' '}
                <span className="text-[var(--text)]">{m.text}</span>
              </div>
            );
          })}
        </div>
        {!atBottom && lastId > idWhenScrolledUp && (
          <button
            type="button"
            onClick={() => {
              const el = listRef.current;
              if (el) el.scrollTop = el.scrollHeight;
              setAtBottom(true);
            }}
            className="absolute bottom-2 left-1/2 min-h-[36px] -translate-x-1/2 bg-[var(--panel-solid)] px-3 text-[13px] font-semibold text-[var(--accent)]"
          >
            New messages ↓
          </button>
        )}
      </div>

      <Composer
        key={session.rejectedChat?.seq ?? 0}
        initial={session.rejectedChat?.text ?? ''}
        channel={active.channel}
        label={active.key === 'all' ? 'everyone' : active.label}
        disabled={!connected}
        cooldown={session.chatCooldown}
      />
    </Panel>
  );
}
