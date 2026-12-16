'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';
import { isPinned, pin, unpin } from '@/lib/contacts';
import { holdToastsTop } from '@/app/toasts/toastStore';

export interface ResultAction {
  label: string;
  onClick: () => void;
  /** The one amber action. */
  primary?: boolean;
  busy?: boolean;
}

/** Actions ignore activations this long after the card opens. */
const ARM_DELAY_MS = 500;

const TONE = {
  win: { rule: 'border-l-[#2dd4bf]', text: 'text-[#2dd4bf]' },
  loss: { rule: 'border-l-[#f87171]', text: 'text-[#f87171]' },
  neutral: { rule: 'border-l-[#f2b544]', text: 'text-[#f2b544]' },
} as const;

/**
 * End-of-match card (docs/player-flows.md 7.5): outcome, scoreboard, service-record line, the
 * commanders you fought with (Pin), and the next step first: Rematch / Play again, then Regroup.
 * Squared, hairline military panel; the battlefield stays visible behind it.
 */
export default function ResultsOverlay({
  title,
  body,
  tone,
  badge,
  eyebrow = 'After-action report',
  recordLine,
  roster,
  actions,
  lead,
  children,
}: {
  title: string;
  /** The small line above the title (playtest 8: a connection error is no after-action report). */
  eyebrow?: string;
  /** Small marker beside the title (e.g. "Eliminated" on an allied victory, backlog M3.6). */
  badge?: string | null;
  body: string;
  tone: keyof typeof TONE;
  recordLine?: string | null;
  roster?: ReadonlyArray<{ name: string; country: string }>;
  actions: ResultAction[];
  /** One line right above the actions (e.g. the next-challenge offer). */
  lead?: ReactNode;
  /** Scoreboard and details: below the actions, so a phone reaches the next step without scrolling. */
  children?: ReactNode;
}) {
  useContacts(); // re-render on Pin
  const t = TONE[tone];
  const titleRef = useRef<HTMLHeadingElement>(null);
  // Unique per card: two cards (Connection lost under Defeat) never share one title id.
  const titleId = useId();
  /** Actions ignore activations until this time (a key still held from play must not commit one). */
  const armedAt = useRef(Number.POSITIVE_INFINITY);
  useEffect(() => {
    // Focus the title, not a committing action: this card opens mid-play (Defeat, Connection lost),
    // when Space / Enter may be held, and either would fire a focused Play again / Rematch button.
    armedAt.current = performance.now() + ARM_DELAY_MS;
    titleRef.current?.focus({ preventScroll: true });
  }, []);
  // Toasts (the 60 s regroup offer) move to the top while this card is up: its bottom row holds PIN.
  useEffect(() => holdToastsTop(), []);
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-3 backdrop-blur-[2px]">
      <section
        role="dialog"
        aria-modal="false"
        aria-labelledby={titleId}
        className={`max-h-[92%] w-[min(60rem,100%)] overflow-y-auto rounded-sm border border-l-2 border-[#1f2a36] bg-[#0d131a]/95 p-5 shadow-md shadow-black/40 sm:p-7 ${t.rule}`}
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#7b8a99]">{eyebrow}</p>
        <h2
          id={titleId}
          ref={titleRef}
          tabIndex={-1}
          className={`mt-1 font-mono outline-none text-3xl font-bold uppercase tracking-[0.24em] sm:text-4xl ${t.text}`}>
          {title}
          {badge && (
            <span className="ml-3 inline-block translate-y-[-0.35em] border border-[#f87171]/60 px-1.5 py-0.5 align-middle text-[11px] font-normal tracking-[0.2em] text-[#f87171]">
              {badge}
            </span>
          )}
        </h2>
        <p className="mt-2 text-sm text-[#c4ced8]">{body}</p>
        {recordLine && (
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.16em] text-[#7b8a99]">
            <span aria-hidden className="mr-1.5 inline-block h-1.5 w-1.5 bg-[#2dd4bf] align-middle" />
            {recordLine}
          </p>
        )}
        {lead}
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                if (performance.now() >= armedAt.current) a.onClick();
              }}
              disabled={a.busy}
              className={
                a.primary
                  ? 'min-h-[48px] rounded-sm bg-[#f2b544] px-6 font-mono text-[13px] font-bold uppercase tracking-[0.18em] text-[#1a1204] hover:bg-[#f5c265] disabled:opacity-60'
                  : 'min-h-[48px] rounded-sm border border-[#2a3846] px-4 font-mono text-[12px] uppercase tracking-[0.16em] text-[#c4ced8] hover:border-[#2dd4bf] hover:text-[#e6edf3]'
              }
            >
              {a.busy ? `${a.label}…` : a.label}
            </button>
          ))}
        </div>
        {children}
        {roster && roster.length > 0 && (
          <div className="mt-4">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#7b8a99]">Commanders in this battle</p>
            <ul className="mt-1.5 grid grid-cols-1 gap-px border border-[#1f2a36] bg-[#1f2a36] sm:grid-cols-2">
              {roster.map((r, i) => {
                const pinned = isPinned(r.name);
                return (
                  <li key={`${i}:${r.name}`} className="flex items-center gap-2.5 bg-[#0d131a] px-3 py-1.5 sm:odd:last:col-span-2">
                    <Insignia callSign={r.name} size={24} />
                    <span className="min-w-0 flex-1 truncate font-mono text-[12px] uppercase tracking-[0.08em] text-[#e6edf3]">{r.name}</span>
                    <span className="hidden text-xs text-[#7b8a99] sm:inline">{r.country}</span>
                    <button
                      type="button"
                      aria-pressed={pinned}
                      onClick={() => (pinned ? unpin(r.name) : pin(r.name))}
                      className={`min-h-[36px] px-2 font-mono text-[11px] uppercase tracking-[0.14em] ${pinned ? 'text-[#2dd4bf]' : 'text-[#7b8a99] hover:text-[#e6edf3]'}`}
                    >
                      {pinned ? 'Pinned' : 'Pin'}
                      <span className="sr-only"> {r.name}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
