'use client';

import { useRef, useState, type ReactNode } from 'react';
import type { ChatMessage } from '@/shared/types';
import type { Blocker, CommandSubState, FocusTarget, Readiness } from '../model';
import Button from '../ui/Button';
import AnchoredError from '../ui/AnchoredError';
import StartChecklist from './StartChecklist';
import { useDismiss } from '../ui/useDismiss';

function names(list: string[]) {
  if (list.length <= 2) return list.join(', ');
  return `${list.slice(0, 2).join(', ')} +${list.length - 2}`;
}

/** What friends have written while the chat is off the screen: the newest line and how many are new. A tap opens the chat. */
export interface News {
  latest: ChatMessage;
  count: number;
  onOpen: () => void;
}

/** Sticky bottom bar: readiness summary (toggles the start checklist) and the one primary action. */
export default function CommandBar({
  sub,
  readiness: r,
  blockers,
  waitingOthers,
  pending,
  onPrimary,
  onSecondary,
  onFix,
  searching,
  notice,
  news,
  asked,
}: {
  sub: CommandSubState;
  readiness: Readiness;
  blockers: Blocker[];
  /** Names of the other commanders not yet ready. */
  waitingOthers: string[];
  pending: boolean;
  onPrimary: () => void;
  onSecondary?: () => void;
  onFix: (t: FocusTarget) => void;
  /** Alone in a quick-play room: waiting for commanders is expected, not a warning. */
  searching?: boolean;
  /** Why the relay took this commander's Ready away; the button then says Ready again. */
  notice?: string | null;
  news: News | null;
  /** Alone after "Again with": the friends who were asked and can still come. Starting without them is not the lit button. */
  asked: readonly string[];
}) {
  const [open, setOpen] = useState(false);
  const checklistRef = useRef<HTMLDivElement>(null);
  useDismiss(open, () => setOpen(false), checklistRef);
  const firstOther = blockers.find((b) => b.id !== 'me-ready' && b.id !== 'me-nation');
  // Playtest 13: a host alone in a briefing has one obvious step, Add AI & deploy (it readies them
  // too), offered before they ready up and never next to an amber warning.
  const soloFix = r.total === 1 && !searching ? blockers.find((b) => b.id === 'nations' && b.fix?.target === 'deploy-ai')?.fix : undefined;
  const counts = `${r.ready} of ${r.total} ready · ${r.nations} ${r.nations === 1 ? 'nation' : 'nations'}${r.aiNations ? ` (${r.aiNations} AI)` : ''}`;

  // Alone with an AI nation already in the room, readying up starts the battle at once.
  const startsNow = r.total === 1 && !searching && !blockers.some((b) => b.id === 'nations');
  const readyLabel = startsNow ? 'Deploy vs AI' : notice ? 'Ready again' : 'Ready up';

  let summary: ReactNode;
  let primary: ReactNode;
  let secondary: ReactNode = null;
  switch (sub) {
    case 'no-nation':
      summary = <span>Choose a nation to take a seat</span>;
      primary = (
        <Button variant="primary" size="lg" onClick={onPrimary} className="flex-1 sm:flex-none">
          Choose a nation
        </Button>
      );
      break;
    case 'not-ready':
      // Not ready yet: a neutral marker; the green check is kept for "you are standing by".
      summary = (
        <span>
          <span aria-hidden className="text-[var(--text-muted)]">○ </span>
          {asked.length > 0 ? `Waiting for ${names([...asked])}` : counts}
        </span>
      );
      if (soloFix && asked.length > 0) {
        primary = (
          <Button id="ready" variant="primary" size="lg" busy={pending} busyText="Readying…" onClick={onPrimary} className="flex-1 sm:flex-none">
            {readyLabel}
          </Button>
        );
        secondary = (
          <Button variant="outline" onClick={() => onFix(soloFix.target)} title={soloFix.label}>
            {soloFix.short}
          </Button>
        );
        break;
      }
      if (soloFix) {
        primary = (
          <Button variant="primary" size="lg" onClick={() => onFix(soloFix.target)} title={soloFix.label} className="flex-1 sm:flex-none">
            {soloFix.short}
          </Button>
        );
        // Ready up stays for a host waiting on invited friends.
        secondary = (
          <Button id="ready" variant="outline" busy={pending} busyText="Readying…" onClick={onPrimary} className="whitespace-nowrap">
            {readyLabel}
          </Button>
        );
        break;
      }
      primary = (
        <Button id="ready" variant={asked.length > 0 ? 'outline' : 'primary'} size="lg" busy={pending} busyText="Readying…" onClick={onPrimary} className="flex-1 sm:flex-none">
          {readyLabel}
        </Button>
      );
      secondary = onSecondary && (
        <span className="hidden sm:block">
          <Button variant="ghost" onClick={onSecondary} disabled={pending}>
            Leave nation
          </Button>
        </span>
      );
      break;
    case 'standing-by':
      summary = (
        <span>
          <span aria-hidden className="text-[var(--ok)]">✓ </span>
          Standing by.{waitingOthers.length ? ` Waiting on ${names(waitingOthers)}` : ''}
        </span>
      );
      primary = (
        <Button id="ready" variant="outline" size="lg" busy={pending} busyText="Standing down…" onClick={onPrimary} className="flex-1 sm:flex-none">
          Stand down
        </Button>
      );
      break;
    case 'blocked':
      summary = searching ? (
        <span>
          <span aria-hidden className="text-[var(--ok)]">✓ </span>
          Standing by. Searching for commanders…
        </span>
      ) : soloFix && firstOther?.id === 'nations' ? (
        <span>
          <span aria-hidden className="text-[var(--ok)]">✓ </span>
          Standing by. {asked.length > 0 ? `Waiting for ${names([...asked])}` : 'Invite a friend, or add an AI opponent'}
        </span>
      ) : (
        <span className="text-[var(--warn)]">
          <span aria-hidden>⚠ </span>All ready, but {firstOther ? (firstOther.clause ?? firstOther.text) : 'the battle cannot start yet'}
        </span>
      );
      if (!searching && firstOther?.fix) {
        // The fix (e.g. "Add AI & deploy") is the way forward, so it is the big button; standing down
        // only undoes progress (polish loop 62).
        const fix = firstOther.fix;
        primary = (
          <Button variant={asked.length > 0 ? 'outline' : 'primary'} size="lg" onClick={() => onFix(fix.target)} title={fix.label} className="flex-1 sm:flex-none">
            {fix.short}
          </Button>
        );
        secondary = (
          <Button id="ready" variant="ghost" busy={pending} onClick={onPrimary}>
            Stand down
          </Button>
        );
      } else {
        primary = (
          <Button id="ready" variant="outline" size="lg" busy={pending} onClick={onPrimary} className="flex-1 sm:flex-none">
            Stand down
          </Button>
        );
      }
      break;
    case 'reconnecting':
      summary = <span className="text-[var(--warn)]">Reconnecting…</span>;
      primary = (
        <Button variant="secondary" size="lg" unavailable className="flex-1 sm:flex-none">
          Waiting for link
        </Button>
      );
      break;
    case 'deploying':
      summary = <span>Deploying…</span>;
      primary = (
        <Button variant="primary" size="lg" unavailable className="flex-1 sm:flex-none">
          Deploying
        </Button>
      );
      break;
  }

  return (
    <section
      id="lobby-status"
      tabIndex={-1}
      aria-label="Your status"
      className="lobby-bar sticky bottom-0 z-30 focus:outline-none"
    >
      <div className="flex w-full flex-col gap-2 px-[var(--edge)] pb-[max(8px,env(safe-area-inset-bottom))] pt-2">
        <div aria-live="polite" className="empty:hidden">
          {news && (
            <button type="button" onClick={news.onOpen} className="bf-fade flex min-h-[44px] w-full items-center gap-3 border-l-[5px] border-[var(--cta)] bg-[rgba(207,214,221,0.14)] px-3 py-1.5 text-left hover:bg-[rgba(207,214,221,0.24)]">
              <span className="line-clamp-2 min-w-0 flex-1 text-[15px] leading-snug text-[var(--text)] [overflow-wrap:anywhere]">
                <b className="text-[var(--text-strong)]">{news.latest.name}:</b> {news.latest.text}
              </span>
              <span className="menu-word-small shrink-0 text-[var(--cta)]">{news.count} new</span>
              <span className="sr-only">. Open chat</span>
            </button>
          )}
        </div>
        {/* Always mounted, so a screen reader hears the text arrive. */}
        <p role="status" className={notice && sub === 'not-ready' ? 'border-l-2 border-[var(--warn)] bg-[var(--warn-bg)] px-3 py-2 text-[14px] text-[var(--text-strong)]' : 'sr-only'}>
          {notice && sub === 'not-ready' ? (
            <>
              <span className="font-semibold text-[var(--warn)]">You are no longer ready.</span> {notice}
            </>
          ) : null}
        </p>
        <AnchoredError anchor="ready" sub={sub} />
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <div ref={checklistRef} className="relative flex min-w-0 flex-1 items-center gap-2">
            <button
              type="button"
              aria-expanded={open}
              aria-controls="start-checklist"
              onClick={() => setOpen((o) => !o)}
              className="flex min-h-[44px] min-w-0 items-center gap-2 menu-word-small text-left text-[#dfe4ea] hover:text-white"
            >
              <span aria-live="polite" className="min-w-0 truncate">
                {summary}
              </span>
              <span aria-hidden className="text-[var(--text-muted)]">
                {open ? '▴' : '▾'}
              </span>
              <span className="sr-only">Start checklist</span>
            </button>
            {open && (
              <div
                id="start-checklist"
                className="absolute bottom-full left-0 z-40 mb-2 w-[min(92vw,380px)] border-l-[5px] border-[var(--cta)] bg-[#0a0d10] p-4 shadow-2xl"
              >
                <StartChecklist
                  autoFocus
                  blockers={blockers}
                  onFix={(t) => {
                    setOpen(false);
                    onFix(t);
                  }}
                />
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {secondary}
            {primary}
          </div>
        </div>
      </div>
    </section>
  );
}
