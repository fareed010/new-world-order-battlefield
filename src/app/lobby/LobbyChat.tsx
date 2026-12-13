'use client';

import { useEffect, useRef, useState } from 'react';
import { CHAT_MAX_LENGTH, type ChatMessage, type LobbyPlayer, type PlayerId } from '@/shared/types';
import { getCountry, isCountryId } from '@/config/countries';

function timeOf(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Room chat: scrollback (server keeps recent history for late joiners) and a single-line input. */
export default function LobbyChat({
  messages,
  players,
  myId,
  disabled,
  onSend,
}: {
  messages: readonly ChatMessage[];
  players: readonly LobbyPlayer[];
  myId: PlayerId | null;
  disabled: boolean;
  onSend: (text: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const lastId = messages.at(-1)?.id;

  // Stick to the newest line.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastId]);

  const colorOf = (id: PlayerId | null) => {
    const c = players.find((p) => p.id === id)?.countryId;
    return c && isCountryId(c) ? getCountry(c).color : '#cbd5e1';
  };

  return (
    <div className="flex flex-col gap-2">
      <ul
        ref={listRef}
        aria-live="polite"
        aria-label="Room chat"
        className="h-40 space-y-0.5 overflow-y-auto rounded-sm border border-slate-800 bg-slate-950/80 p-2 text-sm [scrollbar-width:thin]"
      >
        {messages.length === 0 && <li className="font-mono text-[10px] uppercase tracking-widest text-slate-600">No messages yet</li>}
        {messages.map((m) => (
          <li key={m.id} className="break-words leading-snug">
            <span className="mr-1.5 font-mono text-[10px] text-slate-600">{timeOf(m.serverTime)}</span>
            {m.fromId === null ? (
              <span className="italic text-slate-500">{m.text}</span>
            ) : (
              <>
                <span className="font-semibold" style={{ color: colorOf(m.fromId) }}>
                  {m.name}
                  {m.fromId === myId ? ' (you)' : ''}:
                </span>{' '}
                <span className="text-slate-200">{m.text}</span>
              </>
            )}
          </li>
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft.trim() || disabled) return;
          onSend(draft);
          setDraft('');
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={CHAT_MAX_LENGTH}
          disabled={disabled}
          placeholder={disabled ? 'Chat offline' : 'Message the room'}
          aria-label="Chat message"
          className="min-w-0 flex-1 rounded-sm border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-teal-400 disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          className="rounded-sm border border-teal-400/60 bg-teal-500/15 px-3 py-1.5 font-mono text-xs uppercase tracking-widest text-teal-100 hover:bg-teal-500/30 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-transparent disabled:text-slate-500"
        >
          Send
        </button>
      </form>
    </div>
  );
}
