'use client';

import { useEffect, useRef } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { DECK_TABS, cursorCard, deckCards } from '../game/buildDeck';
import { ORE_LOW_SECONDS, oreLeftText } from '../game/hudText';
import type { OrderTold } from '../FieldOrders';
import { PAD } from '../game/gamepad';
import { lowUpright } from '../game/tacMap';
import { DeckCards, DeckTabs, deckColumns } from './BuildDeck';
import { DECK_W } from './hudLayout';
import { Countdown } from './SuperweaponTimers';
import { Figure, HudButton, HudFact, HudLabel, KeyCap, POPOVER, STRIP, Ticker, clock, edge } from './ui';

/** What is being built and trained, soonest first. */
function underWay(hud: HudSnapshot): { id: string; name: string; left: number }[] {
  const slow = hud.lowPower ? 2 : 1;
  return DECK_TABS.flatMap((t) => deckCards(hud, t.id))
    .flatMap((c) => {
      const done = c.kind === 'structure' ? c.item.constructing : c.item.progress;
      return done === null ? [] : [{ id: c.item.id, name: c.item.name, left: Math.ceil((1 - done) * (c.item.buildSeconds ?? 0) * slow) }];
    })
    .sort((a, b) => a.left - b.left);
}

/** The field at the base is used up, or will be soon. */
function oreShort(ore: HudSnapshot['baseOre']): ore is NonNullable<HudSnapshot['baseOre']> {
  return !!ore?.low && (ore.credits === 0 || (ore.secondsLeft !== null && ore.secondsLeft < ORE_LOW_SECONDS));
}

export type RideOrder = OrderTold;

/** The army is strong enough: how whoever drives takes it to the enemy. A touch screen has a button for the call and none for the drive. */
function readyText(ready: 'call' | 'lead', pad: boolean): string {
  if (window.matchMedia('(pointer: coarse)').matches) return ready === 'call' ? `Army ready: ${lowUpright(window.innerWidth, window.innerHeight) ? 'Squad, ' : ''}Follow, then lead it to the enemy HQ` : 'Army ready: lead it to the enemy HQ';
  const [call, drive] = pad ? [PAD.follow.name, PAD.course.name] : ['1', 'R'];
  return ready === 'call' ? `Army ready: ${call}, then ${drive} to the enemy HQ` : `Army ready: ${drive} to the enemy HQ`;
}

/** The order the command view shows, in its own words; B does what it asks for, and on a touch screen (`onDo`) a tap on it. */
export function OrderLine({ hud, order, pad, riding, onDo, brief = false }: { hud: HudSnapshot; order: RideOrder | null; pad: boolean; riding: boolean; onDo?: () => void; /** A phone has room for what the button does, not for why. */ brief?: boolean }) {
  const rising = hud.structures.some((s) => s.id === 'power_plant' && s.constructing !== null);
  // Folded orders still leave low power to be told of.
  const text = order?.text ?? (hud.lowPower ? (rising ? 'Power low: Power Plant under construction…' : 'Power low: build a Power Plant') : null);
  // The warning above it says so already, and goes there.
  const defend = order?.defend ?? 0;
  // Of a fight an alert above tells already.
  const status = order?.fight && hud.alerts.length > 0 ? null : (order?.status ?? (order?.ready ? readyText(order.ready, pad) : null));
  if (!text && !status && !defend) return null;
  const asks = defend > 0 || !!(order?.build || order?.train);
  const words = defend > 0 ? `Call ${defend} units to defend your base` : text;
  const plate = `${STRIP} flex max-w-[360px] items-center gap-2.5 hud-label py-1.5 pl-6 pr-5 leading-[18px]`;
  return (
    <>
    {status && !defend && (
      <p role="status" style={edge('var(--steel)')} className={plate}>
        {status}
      </p>
    )}
    {words && asks && onDo && (
      <button type="button" onClick={onDo} data-tone="main" className="hud-btn max-w-full justify-start whitespace-normal py-1.5 pr-5 text-left leading-[18px] pointer-coarse:h-auto pointer-coarse:min-h-11">
        {brief ? words.replace(/^.*: (build|train) /, (_, deed: string) => `${deed === 'build' ? 'Build' : 'Train'} `) : words}
      </button>
    )}
    {words && !(asks && onDo) && <p role="status" style={edge(hud.lowPower ? 'var(--warn)' : asks ? 'var(--cta)' : 'var(--steel)')} className={`${plate} min-h-9`}>
      {asks && riding && !pad && <KeyCap k="B" className="text-[var(--cta)]" />}
      <span>{words}</span>
    </p>}
    </>
  );
}

/** Enemy superweapons and their countdown; `most`: only so many, the soonest. */
export function RideSuperweapons({ hud, most }: { hud: HudSnapshot; most?: number }) {
  const left = (w: HudSnapshot['enemySuperweapons'][number]) => (w.ready ? 0 : w.secondsLeft);
  return [...hud.enemySuperweapons].sort((a, b) => left(a) - left(b)).slice(0, most).map((w) => (
    <p key={w.key} role="status" style={edge('var(--err)')} className={`${STRIP} flex h-8 items-center pl-6 pr-5`}>
      <Countdown w={w} />
    </p>
  ));
}

/** Money and the queues in the corner of a ridden unit's view; Z opens the cards, on a touch screen a button of its own (TouchDrive). */
export function RideQueue({ hud, order, pad, onDo }: { hud: HudSnapshot; order: RideOrder | null; pad: boolean; onDo?: () => void }) {
  const queue = underWay(hud);
  const ore = hud.baseOre;
  return (
    <div data-keep className="pointer-events-none absolute left-3 top-3 z-[6] flex flex-col items-start gap-1">
      <p className={`${STRIP} flex h-11 items-center gap-4 pl-5 pr-6`}>
        <Figure className="text-[28px]">
          $<Ticker value={hud.credits} />
        </Figure>
        <span className="flex items-center gap-1.5 pointer-coarse:hidden">
          <KeyCap k={pad ? PAD.build.name : 'Z'} className="text-[var(--cta)]" />
          <HudLabel tone="main">Build</HudLabel>
        </span>
      </p>
      <RideSuperweapons hud={hud} />
      {oreShort(ore) && (
        <p className="hud-fade flex h-7 items-center pl-3 pr-12">
          <HudFact tone="warn" className="text-[17px]">
            {oreLeftText(ore.secondsLeft ?? Infinity, ore.credits)}
          </HudFact>
        </p>
      )}
      <OrderLine hud={hud} order={order} pad={pad} riding onDo={onDo} />
      {queue.length > 0 && (
        <ul aria-label="Being built" className="hud-fade py-1 pl-3 pr-14">
          {queue.slice(0, 3).map((b) => (
            <li key={b.id} className="flex h-[22px] items-center gap-2.5">
              <Figure size="s" tone="main" className="w-9">
                {clock(b.left)}
              </Figure>
              <HudFact className="text-[17px] text-[var(--text)]">{b.name}</HudFact>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const KEYS = [['Z', 'next tab'], ['Esc', 'close']] as const;
const PAD_KEYS = [
  [`${PAD.alert.name} ${PAD.course.name}`, 'tab'],
  [PAD.ability.name, 'build'],
  [PAD.next.name, 'cancel one'],
  [PAD.view.name, 'keep training'],
  [PAD.command.name, 'close'],
] as const;

/** The build cards without leaving the unit: buildings go up at the suggested spot in the base, units join the queue. */
export default function RideBuild({ hud, ctrl, narrow, touch, pad }: { hud: HudSnapshot; ctrl: GameController; narrow: boolean; touch: boolean; pad: boolean }) {
  const grid = useRef<HTMLDivElement>(null);
  const cursor = pad ? (cursorCard(deckCards(hud, hud.deck.tab), hud.deck.cursorId)?.item.id ?? null) : null;
  useEffect(() => {
    const el = grid.current;
    if (!el || !cursor) return;
    ctrl.setDeckColumns(getComputedStyle(el).gridTemplateColumns.split(' ').length);
    el.querySelector(`[data-build-card="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [ctrl, cursor]);
  return (
    <section aria-label="Build" data-keep className={`${POPOVER} hud-enter absolute z-30 ${narrow ? 'inset-x-0 bottom-0 flex h-[min(56%,460px)] flex-col short:left-1/2 short:h-[calc(100%-60px)]' : 'bottom-[140px] right-4'}`} style={narrow ? undefined : { width: DECK_W }}>
      <header className="flex h-12 shrink-0 items-center gap-3 pl-4 pr-1.5">
        <h2 className="hud-label text-[22px] text-[var(--cta)]">Build</h2>
        <Figure className="text-[22px]">${hud.credits.toLocaleString('en-US')}</Figure>
        <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-muted)]">{pad && !narrow ? '' : 'Buildings go up at your base'}</span>
        <span className="flex shrink-0 items-center gap-3 pr-2.5 pointer-coarse:hidden">
          {(pad ? PAD_KEYS : KEYS).map(([k, does]) => (
            <span key={k} className="flex items-center gap-1.5">
              <KeyCap k={k} />
              <HudFact className="text-[17px]">{does}</HudFact>
            </span>
          ))}
        </span>
        {(narrow || touch) && <HudButton label="Close" aria-label="Close the build cards" onClick={() => ctrl.releaseDeck()} />}
      </header>
      <div className="flex h-9 shrink-0 items-stretch px-1.5 pointer-coarse:h-11">
        <DeckTabs hud={hud} nextId={null} onTab={(tab) => ctrl.setDeckTab(tab)} />
      </div>
      <div ref={grid} className={`grid min-h-0 content-start gap-1.5 overflow-y-auto p-2 ${narrow ? 'flex-1' : 'min-h-[230px]'} ${deckColumns(hud, narrow)}`}>
        <DeckCards
          hud={hud}
          nextId={null}
          cursorId={cursor}
          onPick={(id, five) => ctrl.pickDeckCard(id, five)}
          onCancel={(id) => {
            const u = hud.unitGroups.flatMap((g) => g.units).find((x) => x.id === id);
            if (u) ctrl.cancelUnit(id, u.producerId);
          }}
          onRepeat={(id) => ctrl.toggleRepeat(id)}
          onDetail={() => undefined}
        />
      </div>
    </section>
  );
}
