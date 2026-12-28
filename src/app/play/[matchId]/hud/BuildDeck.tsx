'use client';

import { useContext, useRef, useState } from 'react';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import Glyph from '@/app/components/icons/Glyph';
import type { HudSnapshot } from '../game/controller';
import { DECK_TABS, cardUsable, cursorCard, deckCards, deckTabOf, deckTabUsable, tabWork, type DeckCard, type DeckTab } from '../game/buildDeck';
import { unitCardGestures } from '../game/hudText';
import { useIsMac } from '../useMedia';
import { DECK_W } from './hudLayout';
import { Figure, HudButton, HudFact, HudLabel, HudTab, KeyCap, OnGamepad, PANEL, POPOVER, clock, type Tone } from './ui';

/** Every card is this tall whatever it says, so no card moves between seeing it and clicking it. */
export const CARD_HEIGHT_CLASS = 'h-[116px]';
/** The same on a tab with a nation's own weapons, whose cards also say what each is for and what is special about it. */
export const OWN_CARD_HEIGHT_CLASS = 'h-[158px] pointer-coarse:h-[140px]';

const showsOwnArms = (cards: readonly DeckCard[]) => cards.some((c) => c.kind === 'unit' && c.item.own);
/** Columns of the open tab, in the desktop deck and in a sheet. Under a thumb the words of a nation's own weapon need more width beside the corner buttons. */
export function deckColumns(hud: HudSnapshot, sheet: boolean): string {
  const own = showsOwnArms(deckCards(hud, hud.deck.tab));
  if (sheet) return own ? 'grid-cols-[repeat(auto-fill,minmax(168px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(104px,1fr))]';
  return own ? 'grid-cols-5 pointer-coarse:grid-cols-3' : 'grid-cols-5';
}

/** Names too long for a card; the tooltip has the full one. */
const CARD_NAME: Readonly<Record<string, string>> = { mcv: 'MCV (base)' };

/** The one line under the name: what this card is doing or what it needs, in words. */
export function cardStatus(c: DeckCard, credits: number, lowPower: boolean): { text: string; tone: 'plain' | 'busy' | 'warn' } {
  const slow = lowPower ? 2 : 1;
  const left = (frac: number) => clock(Math.ceil((1 - frac) * (c.item.buildSeconds ?? 0) * slow));
  if (c.item.heldBy) return { text: c.item.heldBy, tone: 'plain' };
  if (c.kind === 'structure' && c.item.constructing !== null) return { text: `Building ${left(c.item.constructing)}`, tone: 'busy' };
  if (c.kind === 'unit' && c.item.waitingForFunds) return { text: 'Waiting for funds', tone: 'warn' };
  if (c.kind === 'unit' && c.item.repeat && c.item.repeatSavingFor) return { text: `Saving for ${c.item.repeatSavingFor}`, tone: 'warn' };
  if (c.kind === 'unit' && c.item.progress !== null) return { text: `Training ${left(c.item.progress)}`, tone: 'busy' };
  if (c.kind === 'unit' && c.item.queued > 0) return { text: 'In the queue', tone: 'busy' };
  if (c.item.reason === 'Insufficient funds') return { text: `Need $${Math.max(1, c.item.cost - credits).toLocaleString('en-US')} more`, tone: 'plain' };
  if (!c.item.available) return { text: (c.item.reason ?? 'Unavailable').replace(/^Requires /, 'Needs '), tone: 'plain' };
  return { text: clock((c.item.buildSeconds ?? 0) * slow), tone: 'plain' };
}

const STATUS_TONE: Record<ReturnType<typeof cardStatus>['tone'], Tone> = { plain: 'dim', busy: 'main', warn: 'warn' };

export function BuildCard({
  card,
  n,
  armed,
  active,
  next,
  needed,
  cursor = false,
  tall = false,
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
  /** A nation's own weapons are on this tab. */
  tall?: boolean;
  credits: number;
  lowPower: boolean;
  onPick: (five: boolean) => void;
  onCancel?: () => void;
  onRepeat?: () => void;
  onDetail: (on: boolean) => void;
}) {
  const { item } = card;
  const own = card.kind === 'unit' ? card.item.own : null;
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
  return (
    <div className="relative" onPointerEnter={(e) => e.pointerType === 'mouse' && onDetail(true)} onPointerLeave={() => onDetail(false)}>
      <button
        type="button"
        data-sfx="none"
        data-build-card={item.id}
        aria-disabled={!usable || undefined}
        aria-label={`${own ? `${own.role}: ` : ''}${item.name}, $${item.cost.toLocaleString('en-US')}. ${status.text}${count > 1 ? `, ${count} in all` : ''}`}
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
        data-active={active || undefined}
        data-needed={needed || undefined}
        data-next={(next && (usable || poor)) || undefined}
        data-poor={poor || undefined}
        data-cursor={cursor || undefined}
        className={`hud-card relative overflow-hidden ${tall ? OWN_CARD_HEIGHT_CLASS : CARD_HEIGHT_CLASS}`}
      >
        <span className="flex h-[18px] w-full shrink-0 items-center justify-between">
          <span className="flex items-center gap-1">
            {armed && !cursor && <KeyCap k={String(n)} className={active ? '' : 'text-[var(--cta)]'} />}
            {count > 0 && <Figure size="s" tone="main">×{count}</Figure>}
            {/* While some are being trained there is room for their number alone. */}
            {count === 0 && card.kind === 'unit' && card.item.limit && <HudFact className="whitespace-nowrap">{card.item.limit.have} of {card.item.limit.most}</HudFact>}
          </span>
          <Figure size="s">
            ${item.cost.toLocaleString('en-US')}
          </Figure>
        </span>
        <HardwareIcon id={(card.kind === 'unit' && card.item.icon) || item.id} className={`${card.kind === 'unit' ? '-ml-1 pointer-coarse:h-7 pointer-coarse:w-14' : 'mx-auto'} h-8 w-16 ${poor || !usable ? 'opacity-60' : ''}`} />
        <span className={`mt-auto w-full ${card.kind === 'unit' && (usable || count > 0 || repeat) ? 'pointer-coarse:pr-9' : ''}`}>
          <HudLabel className="-mb-1 pb-1 line-clamp-2 text-[16px] leading-[14px] tracking-[0.02em]">{own?.role ?? CARD_NAME[item.id] ?? item.name}</HudLabel>
          {own && (
            <>
              <HudFact className="mt-px -mb-1 pb-1 line-clamp-2 text-[14px] leading-[13px] tracking-[0.01em] text-[var(--text-strong)]">{item.name}</HudFact>
              {own.trait && <HudFact className="mt-px -mb-1 pb-1 block truncate text-[14px] leading-[13px] tracking-[0.01em]">{own.trait}</HudFact>}
            </>
          )}
          <HudFact tone={STATUS_TONE[status.tone]} className="mt-0.5 -mb-1 pb-1 line-clamp-2 leading-[13px] tracking-[0.01em]">
            {status.text}
          </HudFact>
        </span>
        {progress !== null && <WorkBar share={progress} />}
      </button>
      {card.kind === 'unit' && (usable || count > 0 || repeat) && (
        // On touch both stay up while the card is usable: one appearing under a thumb would take the next tap.
        <span className={`absolute right-1.5 top-6 ${count > 0 || repeat ? 'flex' : 'hidden pointer-coarse:flex'} flex-col gap-0.5 pointer-coarse:bottom-0 pointer-coarse:right-0 pointer-coarse:top-auto pointer-coarse:gap-0`}>
          {onRepeat && (
            <button
              type="button"
              data-sfx="none"
              aria-pressed={repeat}
              aria-label={`Keep training ${item.name}`}
              title={repeat ? `Keeps training ${item.name}. Click to stop.` : `Keep training ${item.name} while you have the money`}
              onClick={onRepeat}
              className="hud-corner"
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
            className={`hud-corner ${onCancel ? '' : 'hidden pointer-coarse:flex'}`}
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
  const pad = useContext(OnGamepad);
  const { item } = card;
  const own = card.kind === 'unit' ? card.item.own : null;
  const status = cardStatus(card, hud.credits, hud.lowPower);
  const poor = item.reason === 'Insufficient funds';
  const balance = hud.powerProduced - hud.powerConsumed + hud.powerPending;
  const lines: { text: string; cls?: string }[] = [];
  if (card.kind === 'structure') {
    const s = card.item;
    if (s.defence) lines.push({ text: s.defence });
    if (s.power !== 0) lines.push({ text: s.power > 0 ? `Adds ${s.power} power` : `Uses ${-s.power} power` });
    if (s.power < 0 && balance + s.power < 0) lines.push({ text: 'Your power cannot carry it: build a Power Plant first', cls: 'text-[var(--err)]' });
    if (s.unlocks?.length) lines.push({ text: `Unlocks ${s.unlocks.join(', ')}` });
    if (cardUsable(card)) lines.push({ text: pad ? 'A picks it, A again builds it at the outline.' : touch ? 'Tap it, then tap the map to place it.' : 'Click, then click the map to place it. Shift keeps placing.', cls: 'text-[var(--text-dim)]' });
    else if (s.reason === 'Insufficient funds' && s.permitted) lines.push({ text: 'It cannot be placed until you have the money.', cls: 'text-[var(--text-dim)]' });
  } else {
    const u = card.item;
    if (u.matchup) lines.push({ text: u.matchup });
    if (u.exclusive) lines.push({ text: `Only ${hud.countryName} has it` });
    if (u.reason === 'Insufficient funds' && cardUsable(card)) lines.push({ text: 'You can queue it now: it starts when the money is there.' });
    if (cardUsable(card)) lines.push({ text: pad ? 'A trains one · Y keeps training · X cancels one' : unitCardGestures(touch, mac), cls: 'text-[var(--text-dim)]' });
  }
  return (
    <div role="tooltip" className={`${POPOVER} pointer-events-none absolute p-3.5 text-[13px] leading-[18px] ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <HudLabel className="text-[21px]">{own?.role ?? item.name}</HudLabel>
        <Figure size="s" className="shrink-0">
          ${item.cost.toLocaleString('en-US')} · {clock(item.buildSeconds ?? 0)}
        </Figure>
      </div>
      {own && (
        <p className="font-medium text-[var(--text-strong)]">
          {item.name}
          {own.trait && ` · ${own.trait}`}
        </p>
      )}
      <p className="mt-1 text-[var(--text-muted)]">{item.description}</p>
      {lines.map((l) => (
        <p key={l.text} className={`mt-1 ${l.cls ?? ''}`}>
          {l.text}
        </p>
      ))}
      {!cardUsable(card) && <p className={`mt-1 font-medium ${poor ? 'text-[var(--text-strong)]' : 'text-[var(--cta)]'}`}>{status.text}</p>}
    </div>
  );
}

/** How far the work has come. It glides from one figure of the HUD to the next; the next piece of work begins at its own figure at once. */
function WorkBar({ share, waiting = false }: { share: number; waiting?: boolean }) {
  const [run, setRun] = useState({ n: 0, share });
  if (share !== run.share) setRun({ n: share < run.share ? run.n + 1 : run.n, share });
  return <span key={run.n} aria-hidden className="hud-card-work" style={{ transform: `scaleX(${share})`, background: waiting ? 'var(--warn)' : undefined }} />;
}

/** The five build categories: which is open, which has something under way, where the next step is. */
export function DeckTabs({ hud, nextId, onTab }: { hud: HudSnapshot; nextId: string | null; onTab: (tab: DeckTab) => void }) {
  const { open, tab } = hud.deck;
  const nextTab = nextId ? deckTabOf(hud, nextId) : null;
  return (
    <div role="tablist" aria-label="Build categories" className="flex min-w-0 flex-1 gap-0.5">
      {DECK_TABS.map((t) => {
        const usable = deckTabUsable(hud, t.id);
        const busy = deckCards(hud, t.id).reduce((n, c) => n + (c.kind === 'structure' ? c.item.constructingCount : c.item.queued), 0);
        const on = open && tab === t.id;
        const work = tabWork(hud, t.id);
        return (
          <HudTab
            key={t.id}
            role="tab"
            label={t.label}
            chosen={on}
            onClick={() => onTab(t.id)}
            title={usable ? undefined : `${t.label}: another commander's job`}
            className={`h-full flex-auto gap-1 px-1.5 max-[480px]:px-1 max-[480px]:text-[15px] max-[480px]:tracking-[0.01em] short:max-[760px]:px-0.5 short:max-[760px]:text-[15px] short:max-[760px]:tracking-normal ${usable ? '' : 'opacity-60'}`}
          >
            {!usable && <Glyph id="lock" className="h-3.5 w-3.5" />}
            {busy > 0 && (
              <Figure size="s" className={on ? 'text-inherit' : 'text-[var(--cta)]'}>
                {busy}
              </Figure>
            )}
            {nextTab === t.id && !on && (
              <span className="h-2 w-2 shrink-0 bg-[var(--cta)]">
                <span className="sr-only">Next step is here</span>
              </span>
            )}
            {work && <WorkBar share={work.share} waiting={work.waiting} />}
          </HudTab>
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
  const cards = deckCards(hud, tab);
  const tall = showsOwnArms(cards);
  return (
    <>
      {cards.map((c, i) => (
        <BuildCard
          key={c.item.id}
          card={c}
          n={i + 1}
          armed={armed}
          active={hud.placing === c.item.id}
          next={nextId === c.item.id}
          needed={needId === c.item.id}
          cursor={cursorId === c.item.id}
          tall={tall}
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
 * number keys (the caps on the cards say so); Esc or a click on the map folds it and gives them back to control groups.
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
  const { open, armed, tab, cursorId } = hud.deck;
  const cursor = useContext(OnGamepad) && armed && !hud.placing ? (cursorCard(deckCards(hud, tab), cursorId)?.item.id ?? null) : null;
  const shown = open ? deckCards(hud, tab).find((c) => c.item.id === (cursor ?? detail)) : undefined;
  return (
    <section aria-label="Build" data-keep className="relative" style={{ width: DECK_W }}>
      {shown && <CardDetail card={shown} hud={hud} className="bottom-full right-0 mb-2 w-[340px]" />}
      <div className="flex flex-col gap-0.5">
        <div className="flex h-10 items-stretch gap-0.5 pointer-coarse:h-[45px]">
          <HudButton
            label="Build"
            k="Z"
            tone="main"
            onClick={() => onOpen(!open)}
            aria-expanded={open}
            title={open ? 'Fold the build cards' : 'Open the build cards and keep them open (Z or a tab: until you click the map)'}
            className="h-full shrink-0 text-[20px]"
          />
          <DeckTabs hud={hud} nextId={nextId} onTab={onTab} />
        </div>
        {open && (
          <div role="tabpanel" aria-label={DECK_TABS.find((t) => t.id === tab)?.label} className={`${PANEL} hud-enter grid min-h-[250px] ${deckColumns(hud, false)} content-start gap-1 p-1.5`}>
            <DeckCards hud={hud} nextId={nextId} cursorId={cursor} onPick={onPick} onCancel={onCancel} onRepeat={onRepeat} onDetail={setDetail} />
          </div>
        )}
      </div>
    </section>
  );
}
