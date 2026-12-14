'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getRelay, relayStore, type ChatLine } from '@/lib/relayClient';
import { CHAT_MAX_LENGTH, type ChatChannel } from '@/shared/types';
import { hasSquadmates } from './game/hudText';

/** Lines shown at once, and how long a new line stays before it fades (while the input is closed). */
const VISIBLE_LINES = 5;
const LINE_VISIBLE_MS = 10_000;

function channelLabel(c: ChatChannel | undefined): string {
  if (c === undefined || c === 'all') return 'All';
  if (c === 'nation') return 'Nation';
  return 'Direct';
}

/**
 * In-match comms (online only): the last few chat lines and map pings, fading out, and a one-line
 * input. Enter (on the battlefield) opens it; with squadmates Enter sends to this nation's seats and
 * Shift+Enter to everyone; alone in a nation Enter (either way) sends to everyone. Esc closes. Reads the relay snapshot only (never sim state).
 */
export default function CommsStrip({ open, onClose }: { open: boolean; onClose: () => void }) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // Wall clock for the fade. Lines carry receivedAt in this browser's clock (the relay's serverTime
  // corrected by the measured offset), so a skewed local clock neither hides nor pins them.
  const [now, setNow] = useState(() => Date.now());

  const squad = hasSquadmates(snap.match, snap.playerId);
  const lines = snap.chat.slice(-VISIBLE_LINES);
  const fresh = (l: ChatLine) => now - l.receivedAt < LINE_VISIBLE_MS;
  const shown = open ? lines : lines.filter(fresh);
  const anyFresh = lines.some(fresh);

  // Tick once a second while something is still showing.
  useEffect(() => {
    if (!anyFresh) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [anyFresh]);

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  /** Sent or dismissed (Enter / Esc): the draft is done with. */
  const close = () => {
    setText('');
    onClose();
  };

  if (!open && shown.length === 0) return null;
  return (
    <div className="pointer-events-none absolute bottom-16 left-1/2 z-10 flex w-[min(28rem,calc(100%-1.5rem))] -translate-x-1/2 flex-col gap-1">
      <ol role="log" aria-live="polite" aria-label="Match chat" className="flex flex-col gap-0.5">
        {shown.map((l) => (
          <li
            key={l.id}
            className={`w-fit max-w-full whitespace-normal rounded-none bg-black/70 px-2 py-0.5 font-mono text-[11px] [overflow-wrap:anywhere] ${open ? '' : 'line-clamp-3'} ${l.fromId === null ? 'text-[#f2b544]' : 'text-slate-200'}`}
          >
            <span className="text-slate-500">[{channelLabel(l.channel)}]</span>{' '}
            {l.fromId === null ? l.text : (
              <>
                <span className="text-sky-300">{l.name}:</span> {l.text}
              </>
            )}
          </li>
        ))}
      </ol>
      {open && (
        <input
          ref={inputRef}
          type="text"
          value={text}
          maxLength={CHAT_MAX_LENGTH}
          aria-label={
            squad
              ? 'Chat message. Enter sends to your nation, Shift+Enter to everyone, Esc closes'
              : 'Chat message. Enter sends to everyone, Esc closes'
          }
          placeholder={squad ? 'Enter: nation · Shift+Enter: all · Esc: close' : 'Enter: all · Esc: close'}
          onChange={(e) => setText(e.target.value)}
          // Focus moved away (a click on the minimap or sidebar): close, but keep the draft for next time.
          onBlur={onClose}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              close();
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (text.trim()) getRelay().sendChat(text, squad && !e.shiftKey ? 'nation' : 'all');
              close();
            }
          }}
          className="pointer-events-auto w-full rounded-none border border-[#f2b544]/60 bg-black/85 px-2 py-1 font-mono text-[12px] text-slate-100 outline-none placeholder:text-slate-500"
        />
      )}
    </div>
  );
}
