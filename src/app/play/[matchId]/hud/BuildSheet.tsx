'use client';

import { useEffect, useRef, useState } from 'react';
import type { HudSnapshot } from '../game/controller';
import { DECK_TABS, deckCards, type DeckTab } from '../game/buildDeck';
import type { Insets } from '../game/iso';
import { CardDetail, DeckCards, DeckTabs, type DeckHandlers } from './BuildDeck';
import { HudButton, PANEL } from './ui';

export const SHEET_ID = 'build-sheet';

/**
 * The build cards on phones: a sheet over the lower half of an upright screen, or the right half of a
 * sideways one, so the battle stays in view. The cards scroll; the header, the tabs and the message
 * line keep their place, so no card moves between seeing it and tapping it.
 */
export default function BuildSheet({
  hud,
  nextId,
  message,
  onTab,
  onTool,
  onExplain,
  onClose,
  onCover,
  ...handlers
}: DeckHandlers & {
  hud: HudSnapshot;
  nextId: string | null;
  /** Why the last tap did nothing, or the newest alert. */
  message: { text: string; tone: 'info' | 'warn' | 'danger' } | null;
  onTab: (tab: DeckTab) => void;
  onTool: (mode: 'repair' | 'sell') => void;
  onExplain: (text: string) => void;
  onClose: () => void;
  /** What the sheet hides of the battlefield, so the camera keeps its subject in the rest. */
  onCover: (covered: Insets) => void;
}) {
  const root = useRef<HTMLElement>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const shown = deckCards(hud, hud.deck.tab).find((c) => c.item.id === detail);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const report = () => {
      const r = el.getBoundingClientRect();
      const beside = r.left > 1;
      onCover({ left: 0, top: 56, right: beside ? window.innerWidth - r.left : 0, bottom: beside ? 56 : window.innerHeight - r.top });
    };
    const seen = new ResizeObserver(report);
    seen.observe(el);
    return () => seen.disconnect();
  }, [onCover]);
  const tool = (label: string, icon: string, mode: 'repair' | 'sell', heldBy: string | null) => (
    <HudButton icon={icon} label={label} off={!!heldBy} onClick={() => (heldBy ? onExplain(heldBy) : onTool(mode))} />
  );
  return (
    <section
      ref={root}
      id={SHEET_ID}
      aria-label="Build"
      className={`${PANEL} absolute inset-x-0 bottom-0 z-20 flex h-[min(52%,460px)] flex-col border-x-0 border-b-0 border-t-2 border-t-[var(--cta)] bg-[var(--panel-solid)] short:left-1/2 short:top-[60px] short:h-auto short:border-l`}
    >
      {shown && <CardDetail card={shown} hud={hud} touch className="inset-x-2 bottom-full mb-2 short:inset-x-auto short:bottom-auto short:right-full short:top-0 short:mb-0 short:mr-2 short:w-[320px]" />}
      <header className="flex shrink-0 items-center gap-1.5 p-1.5 pb-0">
        <h2 className="min-w-0 flex-1 pl-1.5 text-[15px] font-semibold text-[var(--text-strong)]">Build</h2>
        {tool('Repair', 'cmd_repair', 'repair', hud.tools.repair)}
        {tool('Sell', 'cmd_sell', 'sell', hud.tools.sell)}
        <HudButton label="Close" onClick={onClose} aria-label="Close the build cards" />
      </header>
      <div className="flex h-11 shrink-0 items-stretch border-b border-[var(--line)] px-1">
        <DeckTabs hud={hud} nextId={nextId} onTab={onTab} />
      </div>
      <p
        role="status"
        className={`h-7 shrink-0 truncate px-3 text-[12px] leading-7 ${message?.tone === 'danger' ? 'font-medium text-[var(--err)]' : message?.tone === 'warn' ? 'font-medium text-[var(--warn)]' : 'text-[var(--text-muted)]'}`}
      >
        {message?.text ?? 'Hold a card to read about it'}
      </p>
      <div
        key={hud.deck.tab}
        role="tabpanel"
        aria-label={DECK_TABS.find((t) => t.id === hud.deck.tab)?.label}
        className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(104px,1fr))] content-start gap-1.5 overflow-y-auto overscroll-contain px-2 pb-2 [scrollbar-width:thin]"
      >
        <DeckCards hud={hud} nextId={nextId} onDetail={setDetail} {...handlers} />
      </div>
    </section>
  );
}
