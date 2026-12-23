'use client';

import { useRef, useState } from 'react';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import Glyph from '@/app/components/icons/Glyph';
import type { HudSnapshot } from '../game/controller';
import { DECK_TABS, cardUsable, deckCards, deckTabOf, deckTabUsable, type DeckCard, type DeckTab } from '../game/buildDeck';
import { unitCardGestures } from '../game/hudText';
import { useIsMac } from '../useMedia';
import { DECK_W } from './hudLayout';
import { KeyCap, PANEL, clock } from './ui';

/** Every card is this tall whatever it says, so no card moves between seeing it and clicking it. */
export const CARD_HEIGHT_CLASS = 'h-[104px]';

/** Names too long for a card; the tooltip has the full one. */
const CARD_NAME: Readonly<Record<string, string>> = { mcv: 'MCV (mobile base)' };

/** The one line under the name: what this card is doing or what it needs, in words. */
export function cardStatus(c: DeckCard, credits: number, lowPower: boolean): { text: string; tone: 'plain' | 'bad' | 'busy' | 'warn' } {
  const slow = lowPower ? 2 : 1;
  const left = (frac: number) => clock(Math.ceil((1 - frac) * (c.item.buildSeconds ?? 0) * slow));
  if (c.item.heldBy) return { text: c.item.heldBy, tone: 'plain' };
  if (c.kind === 'structure' && c.item.constructing !== null) return { text: `Building ${left(c.item.constructing)}`, tone: 'busy' };
  if (c.kind === 'unit' && c.item.waitingForFunds) return { text: 'Waiting for funds', tone: 'bad' };
  if (c.kind === 'unit' && c.item.repeat && c.item.repeatSavingFor) return { text: `Saving for ${c.item.repeatSavingFor}`, tone: 'warn' };
  if (c.kind === 'unit' && c.item.progress !== null) return { text: `Training ${left(c.item.progress)}`, tone: 'busy' };
  if (c.kind === 'unit' && c.item.queued > 0) return { text: 'In the queue', tone: 'busy' };
  if (c.item.reason === 'Insufficient funds') return { text: `Need $${Math.max(1, c.item.cost - credits).toLocaleString('en-US')} more`, tone: 'bad' };
  if (!c.item.available) return { text: (c.item.reason ?? 'Unavailable').replace(/^Requires /, 'Needs '), tone: 'plain' };
  return { text: clock((c.item.buildSeconds ?? 0) * slow), tone: 'plain' };
}

const STATUS_TONE = { plain: 'text-[var(--text-muted)]', bad: 'text-[var(--err)]', busy: 'text-[var(--accent)]', warn: 'text-[var(--warn)]' } as const;

export function BuildCard({
  card,
  n,
  armed,
  active,
  next,
  needed,
  cursor = false,
  credits,
  lowPower,
  onPick,
  onCancel,
  onRepeat,
  onDetail,
}: {
  card: DeckCard;
  n: number;
  /** The number keys pick cards right now. */
  armed: boolean;
  active: boolean;
  /** The current order asks for this one. */
  next: boolean;
  /** A locked card the player tried needs this one first. */
  needed: boolean;
  /** A gamepad is on it. */
  cursor?: boolean;
  credits: number;
  lowPower: boolean;
  onPick: (five: boolean) => void;
  onCancel?: () => void;
  onRepeat?: () => void;
  onDetail: (on: boolean) => void;
}) {
  const { item } = card;
  const usable = cardUsable(card);
  const poor = item.reason === 'Insufficient funds' && item.permitted;
  const status = cardStatus(card, credits, lowPower);
  const count = card.kind === 'structure' ? card.item.constructingCount : card.item.queued;
  const progress = card.kind === 'structure' ? card.item.constructing : card.item.progress;
  const repeat = card.kind === 'unit' && card.item.repeat;
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const endHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  const edge = active
    ? 'border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_18%,var(--panel-raised))]'
    : needed
      ? 'border-[var(--cta)] ring-1 ring-[var(--cta)] bg-[color-mix(in_srgb,var(--cta)_12%,var(--panel-raised))]'
      : next && (usable || poor)
        ? 'border-[var(--cta)] bg-[var(--panel-raised)] hover:bg-[var(--line)]'
        : usable || poor
          ? 'border-[var(--line-strong)] bg-[var(--panel-raised)] hover:bg-[var(--line)]'
          : 'border-[var(--line)] bg-[var(--panel-solid)]';
  return (
    <div className="relative" onPointerEnter={(e) => e.pointerType === 'mouse' && onDetail(true)} onPointerLeave={() => onDetail(false)}>
      <button
        type="button"
        data-sfx="none"
        data-build-card={item.id}
        aria-disabled={!usable || undefined}
        aria-label={`${item.name}, $${item.cost.toLocaleString('en-US')}. ${status.text}${count > 1 ? `, ${count} in all` : ''}`}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && onDetail(true)}
        onBlur={() => onDetail(false)}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType === 'mouse') return;
          hold.current = setTimeout(() => {
            held.current = true;
            onDetail(true);
          }, 400);
        }}
        onPointerUp={endHold}
        onPointerCancel={endHold}
        onClick={(e) => {
          if (held.current) return;
          if ((e.ctrlKey || e.metaKey) && onRepeat) onRepeat();
          else onPick(e.shiftKey);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (hold.current || held.current) return;
          if (e.ctrlKey && e.button === 0) onRepeat?.();
          else onCancel?.();
        }}
        className={`relative flex w-full flex-col overflow-hidden border px-1.5 py-1 text-left transition-colors duration-150 ${CARD_HEIGHT_CLASS} ${cursor ? 'outline outline-[3px] outline-offset-[-1px] outline-[var(--text-strong)]' : ''} ${usable ? '' : 'cursor-not-allowed'} ${edge}`}
      >
        <span className="flex h-4 w-full shrink-0 items-center justify-between font-mono text-[12px] font-semibold tabular-nums leading-none">
          <span className="flex items-center gap-1">
            {armed && !cursor && <KeyCap k={String(n)} className="text-[var(--accent)]" />}
            {count > 0 && <span className="bg-[var(--accent)] px-1 leading-4 text-[var(--on-accent)]">×{count}</span>}
          </span>
          <span className={poor ? 'text-[var(--err)]' : usable ? 'text-[var(--text-strong)]' : 'text-[var(--text-dim)]'}>${item.cost.toLocaleString('en-US')}</span>
        </span>
        <HardwareIcon id={item.id} className={`mx-auto h-7 w-14 ${card.kind === 'unit' ? 'pointer-coarse:ml-0' : ''} ${usable || poor ? 'text-[var(--text-strong)]' : 'text-[var(--text-dim)] opacity-70'}`} />
        <span className={`mt-auto w-full ${card.kind === 'unit' && (usable || count > 0 || repeat) ? 'pointer-coarse:pr-9' : ''}`}>
          <span className={`line-clamp-2 text-[12px] font-medium leading-[13px] ${usable || poor ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`}>{CARD_NAME[item.id] ?? item.name}</span>
          <span className={`line-clamp-2 text-[11px] leading-[12px] tabular-nums ${STATUS_TONE[status.tone]}`}>{status.text}</span>
        </span>
        {progress !== null && <span aria-hidden className="absolute bottom-0 left-0 h-[3px] bg-[var(--accent)]" style={{ width: `${Math.round(progress * 100)}%` }} />}
      </button>
      {card.kind === 'unit' && (usable || count > 0 || repeat) && (
        // On touch both stay up while the card is usable: one appearing under a thumb would take the next tap.
        <span className={`absolute right-0.5 top-5 ${count > 0 || repeat ? 'flex' : 'hidden pointer-coarse:flex'} flex-col gap-0.5 pointer-coarse:bottom-0 pointer-coarse:right-0 pointer-coarse:top-auto pointer-coarse:gap-0`}>
          {onRepeat && (
            <button
              type="button"
              data-sfx="none"
              aria-pressed={repeat}
              aria-label={`Keep training ${item.name}`}
              title={repeat ? `Keeps training ${item.name}. Click to stop.` : `Keep training ${item.name} while you have the money`}
              onClick={onRepeat}
              className={`flex h-5 w-5 items-center justify-center border text-[12px] leading-none pointer-coarse:h-11 pointer-coarse:w-11 ${repeat ? 'border-[var(--ok)] bg-[var(--ok)] text-black' : 'border-[var(--line-strong)] bg-[var(--panel-solid)] text-[var(--text-muted)] hover:text-[var(--text-strong)]'}`}
            >
              ↻
            </button>
          )}
          <button
            type="button"
            data-sfx="none"
            disabled={!onCancel}
            aria-label={`Cancel one ${item.name}`}
            title={`Cancel one ${item.name}`}
            onClick={onCancel}
            className={`h-5 w-5 items-center justify-center border border-[var(--line-strong)] bg-[var(--panel-solid)] text-[13px] leading-none pointer-coarse:h-11 pointer-coarse:w-11 ${onCancel ? 'flex text-[var(--text-muted)] hover:border-[var(--err)] hover:text-[var(--err)]' : 'hidden text-[var(--text-dim)] pointer-coarse:flex'}`}
          >
            −
          </button>
        </span>
      )}
    </div>
  );
}

/** What a card is, what it is good against and what it leads to, in plain words. */
export function CardDetail({ card, hud, touch = false, className }: { card: DeckCard; hud: HudSnapshot; touch?: boolean; className: string }) {
  const mac = useIsMac();
  const { item } = card;
  const status = cardStatus(card, hud.credits, hud.lowPower);
  const balance = hud.powerProduced - hud.powerConsumed + hud.powerPending;
  const lines: { text: string; cls?: string }[] = [];
  if (card.kind === 'structure') {
    const s = card.item;
    if (s.defence) lines.push({ text: s.defence });
    if (s.power !== 0) lines.push({ text: s.power > 0 ? `Adds ${s.power} power` : `Uses ${-s.power} power` });
    if (s.power < 0 && balance + s.power < 0) lines.push({ text: 'Your power cannot carry it: build a Power Plant first', cls: 'text-[var(--err)]' });
    if (s.unlocks?.length) lines.push({ text: `Unlocks ${s.unlocks.join(', ')}` });
    if (cardUsable(card)) lines.push({ text: touch ? 'Tap it, then tap the map to place it.' : 'Click, then click the map to place it. Shift keeps placing.', cls: 'text-[var(--text-dim)]' });
    else if (s.reason === 'Insufficient funds' && s.permitted) lines.push({ text: 'It cannot be placed until you have the money.', cls: 'text-[var(--text-dim)]' });
  } else {
    const u = card.item;
    if (u.matchup) lines.push({ text: u.matchup });
    if (u.exclusive) lines.push({ text: `Only ${hud.countryName} has it` });
    if (u.reason === 'Insufficient funds' && cardUsable(card)) lines.push({ text: 'You can queue it now: it starts when the money is there.' });
    if (cardUsable(card)) lines.push({ text: unitCardGestures(touch, mac), cls: 'text-[var(--text-dim)]' });
  }
  return (
    <div role="tooltip" className={`${PANEL} pointer-events-none absolute bg-[var(--panel-solid)] p-3 text-[13px] leading-[18px] ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <strong className="text-[14px] font-semibold text-[var(--text-strong)]">{item.name}</strong>
        <span className="shrink-0 font-mono text-[13px] tabular-nums">
          ${item.cost.toLocaleString('en-US')} · {clock(item.buildSeconds ?? 0)}
        </span>
      </div>
      <p className="mt-1 text-[var(--text-muted)]">{item.description}</p>
      {lines.map((l) => (
        <p key={l.text} className={`mt-1 ${l.cls ?? ''}`}>
          {l.text}
        </p>
      ))}
      {!cardUsable(card) && <p className={`mt-1 font-medium ${status.tone === 'bad' ? 'text-[var(--err)]' : 'text-[var(--cta)]'}`}>{status.text}</p>}
    </div>
  );
}

/** The five build categories: which is open, which has something under way, where the next step is. */
export function DeckTabs({ hud, nextId, onTab }: { hud: HudSnapshot; nextId: string | null; onTab: (tab: DeckTab) => void }) {
  const { open, tab } = hud.deck;
  const nextTab = nextId ? deckTabOf(hud, nextId) : null;
  return (
    <div role="tablist" aria-label="Build categories" className="flex min-w-0 flex-1">
      {DECK_TABS.map((t) => {
        const usable = deckTabUsable(hud, t.id);
        const busy = deckCards(hud, t.id).reduce((n, c) => n + (c.kind === 'structure' ? c.item.constructingCount : c.item.queued), 0);
        const on = open && tab === t.id;
        return (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onTab(t.id)}
            title={usable ? undefined : `${t.label}: another commander's job`}
            className={`relative flex min-w-0 flex-auto items-center justify-center gap-1 border-b-2 px-1 text-[13px] transition-colors duration-150 ${
              on ? 'border-[var(--accent)] text-[var(--text-strong)]' : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-strong)]'
            } ${usable ? '' : 'opacity-60'}`}
          >
            {!usable && <Glyph id="lock" className="h-3 w-3" />}
            <span className="truncate">{t.label}</span>
            {busy > 0 && <span className="font-mono text-[11px] tabular-nums text-[var(--accent)]">{busy}</span>}
            {nextTab === t.id && !on && (
              <span className="absolute right-1 top-1 h-1.5 w-1.5 bg-[var(--cta)]">
                <span className="sr-only">Next step is here</span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export interface DeckHandlers {
  onPick: (id: string, five: boolean) => void;
  onCancel: (unitId: string) => void;
  onRepeat: (unitId: string) => void;
}

/** The open tab's cards. `onDetail` tracks the card whose explanation is showing. */
export function DeckCards({
  hud,
  nextId,
  cursorId = null,
  onPick,
  onCancel,
  onRepeat,
  onDetail,
}: DeckHandlers & { hud: HudSnapshot; nextId: string | null; cursorId?: string | null; onDetail: (next: (shown: string | null) => string | null) => void }) {
  const { armed, tab, needId } = hud.deck;
  return (
    <>
      {deckCards(hud, tab).map((c, i) => (
        <BuildCard
          key={c.item.id}
          card={c}
          n={i + 1}
          armed={armed}
          active={hud.placing === c.item.id}
          next={nextId === c.item.id}
          needed={needId === c.item.id}
          cursor={cursorId === c.item.id}
          credits={hud.credits}
          lowPower={hud.lowPower}
          onPick={(five) => onPick(c.item.id, five)}
          onCancel={c.kind === 'unit' && c.item.cancellable > 0 ? () => onCancel(c.item.id) : undefined}
          onRepeat={c.kind === 'unit' && (cardUsable(c) || c.item.repeat) ? () => onRepeat(c.item.id) : undefined}
          onDetail={(on) => onDetail((d) => (on ? c.item.id : d === c.item.id ? null : d))}
        />
      ))}
    </>
  );
}

/**
 * Everything a nation can build, in five fixed tabs that never scroll. Z opens it and gives it the
 * number keys (the teal frame says so); Esc or a click on the map folds it and gives them back to control groups.
 * The Build button opens it to stay.
 */
export default function BuildDeck({
  hud,
  nextId,
  onOpen,
  onTab,
  onPick,
  onCancel,
  onRepeat,
}: DeckHandlers & {
  hud: HudSnapshot;
  /** The structure the current order asks for. */
  nextId: string | null;
  onOpen: (open: boolean) => void;
  onTab: (tab: DeckTab) => void;
}) {
  const [detail, setDetail] = useState<string | null>(null);
  const { open, armed, tab } = hud.deck;
  const shown = open ? deckCards(hud, tab).find((c) => c.item.id === detail) : undefined;
  return (
    <section aria-label="Build" className="relative" style={{ width: DECK_W }}>
      {shown && <CardDetail card={shown} hud={hud} className="bottom-full right-0 mb-2 w-[340px]" />}
      <div className={`${PANEL} ${armed ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : ''}`}>
        <div className="flex h-9 items-stretch border-b border-[var(--line)] pointer-coarse:h-[45px]">
          <button
            type="button"
            onClick={() => onOpen(!open)}
            aria-expanded={open}
            aria-keyshortcuts="Z"
            title={open ? 'Fold the build cards' : 'Open the build cards and keep them open (Z or a tab: until you click the map)'}
            className="flex shrink-0 items-center gap-1.5 border-r border-[var(--line)] px-2.5 text-[13px] font-semibold text-[var(--cta)] hover:bg-[var(--panel-raised)]"
          >
            Build <KeyCap k="Z" />
            <span aria-hidden className={`text-[11px] ${open ? '' : 'rotate-180'}`}>
              ▾
            </span>
          </button>
          <DeckTabs hud={hud} nextId={nextId} onTab={onTab} />
        </div>
        {open && (
          <div role="tabpanel" aria-label={DECK_TABS.find((t) => t.id === tab)?.label} className="grid min-h-[230px] grid-cols-5 content-start gap-1.5 p-2">
            <DeckCards hud={hud} nextId={nextId} onPick={onPick} onCancel={onCancel} onRepeat={onRepeat} onDetail={setDetail} />
          </div>
        )}
      </div>
    </section>
  );
}
