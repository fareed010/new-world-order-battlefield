'use client';

import { useEffect, useRef } from 'react';
import type { GameController, HudSnapshot } from '../game/controller';
import { DECK_TABS, cursorCard, deckCards } from '../game/buildDeck';
import { ORE_LOW_SECONDS, oreLeftText } from '../game/hudText';
import type { OrderTold } from '../FieldOrders';
import { PAD } from '../game/gamepad';
import { DeckCards, DeckTabs } from './BuildDeck';
import { DECK_W } from './hudLayout';
import { KeyCap, PANEL, clock } from './ui';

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

/** The order the command view shows, in its own words; B does what it asks for. */
export function OrderLine({ hud, order, pad, riding }: { hud: HudSnapshot; order: RideOrder | null; pad: boolean; riding: boolean }) {
  const rising = hud.structures.some((s) => s.id === 'power_plant' && s.constructing !== null);
  // Folded orders still leave low power to be told of.
  const text = order?.text ?? (hud.lowPower ? (rising ? 'Power low: Power Plant under construction…' : 'Power low: build a Power Plant') : null);
  if (!text) return null;
  return (
    <p role="status" className={`flex min-h-8 max-w-[340px] items-center gap-2 border bg-black/70 px-2.5 py-1 text-[13px] font-medium leading-tight ${hud.lowPower ? 'border-[var(--warn)] text-[var(--warn)]' : order?.build || order?.train ? 'border-[var(--cta)] text-[var(--text-strong)]' : 'border-[var(--line)] text-[var(--text)]'}`}>
      {(order?.build || order?.train) && riding && !pad && <KeyCap k="B" className="shrink-0 text-[var(--cta)]" />} {text}
    </p>
  );
}

/** Enemy superweapons and their countdown. */
export function RideSuperweapons({ hud }: { hud: HudSnapshot }) {
  return hud.enemySuperweapons.map((w) => (
    <p key={w.key} role="status" className="flex min-h-7 items-center gap-2 border border-[var(--err)] bg-black/75 px-2.5 text-[12px] font-medium leading-tight text-[var(--text-strong)]">
      Enemy {w.name}
      <span className="font-mono tabular-nums text-[var(--err)]">{w.ready ? 'READY' : clock(w.secondsLeft)}</span>
    </p>
  ));
}

/** Money and the queues in the corner of a ridden unit's view; Z opens the cards. */
export function RideQueue({ hud, order, pad }: { hud: HudSnapshot; order: RideOrder | null; pad: boolean }) {
  const queue = underWay(hud);
  const ore = hud.baseOre;
  return (
    <div className="pointer-events-none absolute left-4 top-3 z-[6] flex flex-col items-start gap-1 text-[13px]">
      <p className="flex h-9 items-center gap-3 border border-[var(--line)] bg-black/65 px-3">
        <span className="font-mono text-[16px] font-semibold tabular-nums text-[var(--text-strong)]">${hud.credits.toLocaleString('en-US')}</span>
        <span className="flex items-center gap-1.5 text-[var(--cta)]">
          <KeyCap k={pad ? PAD.build.name : 'Z'} /> Build
        </span>
      </p>
      <RideSuperweapons hud={hud} />
      {oreShort(ore) && <p className="flex h-6 items-center bg-black/70 px-2.5 text-[12px] font-medium text-[var(--warn)]">{oreLeftText(ore.secondsLeft ?? Infinity, ore.credits)}</p>}
      <OrderLine hud={hud} order={order} pad={pad} riding />
      {queue.slice(0, 3).map((b) => (
        <p key={b.id} className="flex h-6 items-center gap-2 bg-black/60 px-2.5 text-[12px] text-[var(--text)]">
          {b.name} <span className="font-mono tabular-nums text-[var(--accent)]">{clock(b.left)}</span>
        </p>
      ))}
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
export default function RideBuild({ hud, ctrl, narrow, pad }: { hud: HudSnapshot; ctrl: GameController; narrow: boolean; pad: boolean }) {
  const grid = useRef<HTMLDivElement>(null);
  const cursor = pad ? (cursorCard(deckCards(hud, hud.deck.tab), hud.deck.cursorId)?.item.id ?? null) : null;
  useEffect(() => {
    const el = grid.current;
    if (!el || !cursor) return;
    ctrl.setDeckColumns(getComputedStyle(el).gridTemplateColumns.split(' ').length);
    el.querySelector(`[data-build-card="${cursor}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [ctrl, cursor]);
  return (
    <section aria-label="Build" className={`${PANEL} absolute z-30 border-[var(--accent)] bg-[var(--panel-solid)] ${narrow ? 'inset-x-0 bottom-0 flex h-[min(56%,460px)] flex-col short:left-1/2 short:h-[calc(100%-60px)]' : 'bottom-[148px] right-5'}`} style={narrow ? undefined : { width: DECK_W }}>
      <header className="flex h-10 pointer-coarse:h-[45px] shrink-0 items-center gap-3 border-b border-[var(--line)] px-3 text-[13px]">
        <h2 className="text-[14px] font-semibold text-[var(--cta)]">Build</h2>
        <span className="font-mono font-semibold tabular-nums text-[var(--text-strong)]">${hud.credits.toLocaleString('en-US')}</span>
        <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--text-muted)]">{pad && !narrow ? '' : 'Buildings go up at your base'}</span>
        <span className="flex shrink-0 items-center gap-3 text-[12px] text-[var(--text-muted)] pointer-coarse:hidden">
          {(pad ? PAD_KEYS : KEYS).map(([k, does]) => (
            <span key={k}><KeyCap k={k} /> {does}</span>
          ))}
        </span>
        {narrow && (
          <button type="button" onClick={() => ctrl.releaseDeck()} className="h-full shrink-0 px-3 text-[14px] text-[var(--text-strong)]">
            Close
          </button>
        )}
      </header>
      <div className="flex h-10 shrink-0 items-stretch border-b border-[var(--line)] pointer-coarse:h-[45px]">
        <DeckTabs hud={hud} nextId={null} onTab={(tab) => ctrl.setDeckTab(tab)} />
      </div>
      <div ref={grid} className={`grid min-h-0 content-start gap-1.5 overflow-y-auto p-2 ${narrow ? 'flex-1 grid-cols-[repeat(auto-fill,minmax(104px,1fr))]' : 'min-h-[230px] grid-cols-5'}`}>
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
