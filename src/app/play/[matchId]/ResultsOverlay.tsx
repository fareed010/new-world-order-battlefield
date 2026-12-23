'use client';

import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import { getAudio } from '@/app/audio/engine';
import Insignia from '@/app/identity/Insignia';
import { useContacts } from '@/app/identity/useProfile';
import { useSteering } from '@/app/menu/useSteering';
import { isPinned, pin, unpin } from '@/lib/contacts';
import { holdToastsTop } from '@/app/toasts/toastStore';
import { HudButton, HudFact, HudLabel } from './hud/ui';

export interface ResultAction {
  label: string;
  /** A second, smaller line: where, against whom. */
  note?: string;
  onClick: () => void;
  /** The next step. */
  primary?: boolean;
  busy?: boolean;
  /** It starts a battle at once: the deploy sound, played only by a press that counts. */
  launches?: boolean;
}

/** Actions ignore activations this long after the card opens. */
const ARM_DELAY_MS = 500;
/** A longer title is written smaller. */
const SHORT_TITLE = 9;

const WORD = { win: 'var(--cta)', loss: 'var(--err)', neutral: 'var(--bone)' } as const;
export type ResultTone = keyof typeof WORD;
/** The colour of the word the battle ends with. */
export const wordColor = (tone: ResultTone) => ({ '--word': WORD[tone] }) as CSSProperties;

/**
 * The end of the battle (docs/player-flows.md 7.5), over the battlefield: the outcome and the next step at the left, laid
 * out like the main menu; medals, score and the commanders you fought with (Pin) at the right.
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
  /** Small marker under the title (e.g. "Eliminated" on an allied victory, backlog M3.6). */
  badge?: string | null;
  body: string;
  tone: ResultTone;
  recordLine?: string | null;
  roster?: ReadonlyArray<{ name: string; country: string }>;
  actions: ResultAction[];
  /** One line right above the actions (e.g. the next-challenge offer). */
  lead?: ReactNode;
  /** Medals and score: after the actions, so a phone reaches the next step without scrolling. */
  children?: ReactNode;
}) {
  useContacts(); // re-render on Pin
  const root = useRef<HTMLElement>(null);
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
  // Arrow keys and the gamepad, as in the menus.
  useSteering(root, { anyKey: null });
  // Toasts (the 60 s regroup offer) move to the top while this card is up: its bottom row holds PIN.
  useEffect(() => holdToastsTop(), []);
  const next = actions.findIndex((a) => a.primary);
  return (
    <section ref={root} role="dialog" aria-modal="false" aria-labelledby={titleId} style={wordColor(tone)} className="hud-results bf-fade absolute inset-0 z-10">
      <div className="hud-results-front">
        <HudLabel tone="dim">{eyebrow}</HudLabel>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} data-long={title.length > SHORT_TITLE || undefined} className="hud-results-word mt-1">
          {title}
        </h2>
        {badge && (
          <HudLabel tone="err" className="mt-2">
            {badge}
          </HudLabel>
        )}
        <p className="mt-3 text-[15px] leading-snug text-[var(--text-strong)]">{body}</p>
        {recordLine && <HudFact className="mt-2">{recordLine}</HudFact>}
        {lead}
        <div className="hud-results-acts">
          {actions.map((a, i) => (
            <HudButton
              key={a.label}
              label={a.busy ? `${a.label}…` : a.label}
              tone={i === next ? 'go' : a.primary ? 'main' : 'plain'}
              onClick={() => {
                if (performance.now() < armedAt.current) return;
                if (a.launches) getAudio().playUi('ui_deploy');
                a.onClick();
              }}
              disabled={a.busy}
              data-sfx={a.launches ? 'none' : undefined}
            >
              {a.note && <small>{a.note}</small>}
            </HudButton>
          ))}
        </div>
      </div>
      <div className="hud-results-more" data-scroller>
        {children}
        {roster && roster.length > 0 && (
          <div className="hud-plate">
            <HudLabel tone="main">Commanders in this battle</HudLabel>
            <ul className="mt-2 grid grid-cols-1 gap-1 sm:grid-cols-2">
              {roster.map((r, i) => {
                const pinned = isPinned(r.name);
                return (
                  <li key={`${i}:${r.name}`} className="hud-row flex items-center gap-2.5 py-1 pl-3 pr-1 sm:odd:last:col-span-2">
                    <Insignia callSign={r.name} size={32} />
                    <HudLabel className="min-w-0 flex-1 truncate text-[19px]">{r.name}</HudLabel>
                    <HudFact className="max-sm:hidden">{r.country}</HudFact>
                    <HudButton label={pinned ? 'Pinned' : 'Pin'} aria-label={`${pinned ? 'Pinned' : 'Pin'} ${r.name}`} on={pinned} aria-pressed={pinned} className="shrink-0" onClick={() => (pinned ? unpin(r.name) : pin(r.name))} />
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
