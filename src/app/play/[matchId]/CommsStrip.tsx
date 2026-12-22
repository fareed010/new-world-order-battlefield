'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { getRelay, relayStore, type ChatLine } from '@/lib/relayClient';
import { CHAT_MAX_LENGTH, CHAT_MAX_PER_WINDOW, CHAT_WINDOW_MS, type ChatChannel } from '@/shared/types';
import { SUGGESTION_PREFIX } from './game/diplomacy';
import { hasSquadmates } from './game/hudText';

/** Lines shown at once, and how long a new line stays before it fades (while the input is closed). */
const VISIBLE_LINES = 3;
const LINE_VISIBLE_MS = 10_000;

/** In a match, a `{to}` line is always alliance traffic (allied chat and pings fan out per ally; START_MATCH clears lobby lines). */
export function channelLabel(c: ChatChannel | undefined): string {
  if (c === undefined || c === 'all') return 'All';
  if (c === 'nation') return 'Nation';
  return 'Allies';
}

export type CommsTarget = 'nation' | 'allies' | 'all';

/** The channels the input can send on, default (Enter) first: own nation's seats, then allies, then everyone. */
export function commsTargets(squad: boolean, allies: boolean): CommsTarget[] {
  return [...(squad ? (['nation'] as const) : []), ...(allies ? (['allies'] as const) : []), 'all'];
}

const TARGET_LABEL: Record<CommsTarget, string> = { nation: 'Nation', allies: 'Allies', all: 'All' };

/**
 * In-match comms (online only): the last few chat lines and map pings, fading out, and a one-line
 * input. Enter (on the battlefield) opens it. Enter sends on the picked channel: by default this
 * nation's seats (with squadmates), else the alliance (with allies), else everyone; Tab or the channel
 * chip cycles the channel, Shift+Enter always sends to everyone. Esc closes. Reads the relay snapshot (never sim state), and asks the controller only whether
 * allies exist.
 */
export default function CommsStrip({
  open,
  onClose,
  touch = false,
  hasAllies = () => false,
  onAllyChat,
  onGoToPing,
  onOpenPlayers,
}: {
  open: boolean;
  onClose: () => void;
  /** Coarse pointer: no keyboard hints (the channel chip switches the channel). */
  touch?: boolean;
  /** Read when the input opens / re-renders: does the local nation have live allies now? */
  hasAllies?: () => boolean;
  /** Send a line to the alliance (fanned out per ally by the controller); 'limited' = held back by the chat limit. */
  onAllyChat?: (text: string) => 'sent' | 'none' | 'limited';
  /** A map ping's line was clicked / tapped: centre the battlefield on that tile. */
  onGoToPing?: (x: number, y: number) => void;
  /** Given to a President with teammates: their alliance suggestions get a button that opens the Players drawer. */
  onOpenPlayers?: () => void;
}) {
  const snap = useSyncExternalStore(relayStore.subscribe, relayStore.getSnapshot, relayStore.getServerSnapshot);
  const [text, setText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  // Wall clock for the fade. Lines carry receivedAt in this browser's clock (the relay's serverTime
  // corrected by the measured offset), so a skewed local clock neither hides nor pins them.
  const [now, setNow] = useState(() => Date.now());

  const squad = hasSquadmates(snap.match, snap.playerId);
  const targets = commsTargets(squad, !!onAllyChat && hasAllies());
  // Picked channel (Tab or the channel chip cycles it); falls back to the default when it goes away.
  const [picked, setPicked] = useState<CommsTarget | null>(null);
  const target: CommsTarget = picked && targets.includes(picked) ? picked : targets[0];
  const cycle = () => setPicked(targets[(targets.indexOf(target) + 1) % targets.length]);
  // Playtest 8: a line over the relay's chat limit is held back here (kept in the input with a note)
  // instead of being sent and silently dropped by the relay.
  const [held, setHeld] = useState(false);
  /** False when the line was held back by the chat limit (the draft stays for a retry). */
  const send = (to: CommsTarget): boolean => {
    if (!text.trim()) return true;
    if (to === 'allies' && onAllyChat) return onAllyChat(text) !== 'limited';
    const relay = getRelay();
    if (relay.chatRoom() < 1) return false;
    relay.sendChat(text, to === 'nation' ? 'nation' : 'all');
    return true;
  };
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
    setPicked(null);
    setHeld(false);
    onClose();
  };

  const submit = (to: typeof target) => {
    if (send(to)) close();
    else setHeld(true);
  };

  // Polish loop 63: nothing to show keeps the (empty) log mounted, out of layout, instead of unmounting
  // it: a live region inserted together with its first line is not announced, so the first chat line
  // after every quiet spell was silent for screen-reader players.
  const idle = !open && shown.length === 0;
  return (
    // In the bottom-left column's flow, above the selection and the commands, so it never covers them.
    <div
      className={idle ? 'sr-only' : 'pointer-events-none flex w-full max-w-[28rem] flex-col gap-1'}
    >
      <ol role="log" aria-live="polite" aria-label="Match chat" className="flex flex-col gap-0.5">
        {shown.map((l) => {
          const suggestion = !!onOpenPlayers && l.channel === 'nation' && l.fromId !== snap.playerId && l.text.startsWith(SUGGESTION_PREFIX);
          return (
          <li
            key={l.id}
            className={`w-fit max-w-full whitespace-normal rounded-none bg-black/70 px-2 py-0.5 text-[13px] [overflow-wrap:anywhere] ${suggestion ? '' : 'line-clamp-2'} ${l.fromId === null ? 'text-[#f2b544]' : 'text-slate-200'}`}
          >
            <span className="text-slate-400">[{channelLabel(l.channel)}]</span>{' '}
            {l.fromId === null && l.pingAt && onGoToPing ? (
              // Playtest 10: an ally's ping off-screen (no radar, so no minimap) could not be found.
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onGoToPing(l.pingAt!.x, l.pingAt!.y)}
                className="pointer-events-auto text-left underline decoration-dotted underline-offset-2 hover:text-amber-200 pointer-coarse:min-h-11"
              >
                {l.text} · {touch ? 'tap' : 'click or Space'}: go there
              </button>
            ) : l.fromId === null ? l.text : (
              <>
                <span className="text-sky-300">{l.name}:</span> {l.text}
                {suggestion && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={onOpenPlayers}
                    className="pointer-events-auto ml-2 border border-[var(--cta)] px-1.5 font-sans font-medium text-[var(--cta)] hover:bg-[color-mix(in_srgb,var(--cta)_14%,transparent)] pointer-coarse:min-h-11"
                  >
                    Open Players
                  </button>
                )}
              </>
            )}
          </li>
          );
        })}
      </ol>
      {open && (
        <div className="pointer-events-auto flex w-full items-stretch">
          {targets.length > 1 && (
            <button
              type="button"
              // Keep focus in the input (a blur closes the strip).
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={cycle}
              aria-label={`Channel: ${TARGET_LABEL[target]}. Change channel`}
              className="shrink-0 border border-r-0 border-[#f2b544]/60 bg-black/85 px-2 text-[13px] text-[#f2b544] pointer-coarse:min-h-11"
            >
              {TARGET_LABEL[target]}
            </button>
          )}
          <input
            ref={inputRef}
            type="text"
            enterKeyHint="send"
            value={text}
            maxLength={CHAT_MAX_LENGTH}
            aria-label={`Chat message to ${TARGET_LABEL[target].toLowerCase()}. Enter sends${targets.length > 1 ? ', Tab changes channel' : ''}${target !== 'all' ? ', Shift+Enter sends to everyone' : ''}, Esc closes`}
            placeholder={
              touch
                ? `Message to ${TARGET_LABEL[target].toLowerCase()}${targets.length > 1 ? ' · tap the channel to switch' : ''}`
                : targets.length > 1
                  ? `Enter: ${TARGET_LABEL[target].toLowerCase()} · Tab: channel${target !== 'all' ? ' · Shift+Enter: all' : ''} · Esc: close`
                  : 'Enter: all · Esc: close'
            }
            onChange={(e) => {
              setText(e.target.value);
              setHeld(false);
            }}
            // Focus moved away (a click on the minimap or sidebar): close, but keep the draft for next time.
            onBlur={onClose}
            onKeyDown={(e) => {
              // An IME composition (Japanese, Chinese, Korean...) owns Enter / Esc / Tab until it ends:
              // Enter confirms the candidate there, it must not send the unconverted text.
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                close();
              } else if (e.key === 'Tab' && targets.length > 1) {
                e.preventDefault();
                cycle();
              } else if (e.key === 'Enter') {
                e.preventDefault();
                submit(e.shiftKey ? 'all' : target);
              }
            }}
            className="min-w-0 flex-1 rounded-none border border-[#f2b544]/60 bg-black/85 px-2 py-1 text-[13px] text-slate-100 outline-none pointer-coarse:text-[16px] placeholder:text-slate-400"
          />
          {touch && (
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => submit(target)}
              className="min-h-10 shrink-0 border border-l-0 border-[#f2b544]/60 bg-black/85 px-3 text-[13px] font-semibold text-[#f2b544]"
            >
              Send
            </button>
          )}
        </div>
      )}
      {open && held && (
        <p role="status" className="w-fit rounded-none bg-black/80 px-2 py-0.5 text-[13px] text-[#f2b544]">
          Not sent: chat is limited to {CHAT_MAX_PER_WINDOW} lines in {CHAT_WINDOW_MS / 1000} s. Your line is kept; press {touch ? 'send' : 'Enter'} again in a moment.
        </p>
      )}
    </div>
  );
}
