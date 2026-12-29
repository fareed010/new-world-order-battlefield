'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

import ChairSeal from '@/app/components/icons/ChairSeal';
import CrisisIcon from '@/app/components/icons/CrisisIcon';
import { CHAIR_SHORT } from '@/lib/crisis';
import type { CrisisHud, CrisisDesk } from '../../game/theatre/desk';
import { Figure, HudButton, HudFact, HudLabel, HudNote, HudTab, KeyCap, PANEL } from '../ui';

/** The eight chairs of the own side: who sits there, and who waits for an answer. A press opens the cabinet. */
function CabinetStrip({ crisis, onOpen, touch }: { crisis: CrisisHud; onOpen: () => void; touch: boolean }) {
  return (
    <button type="button" onClick={onOpen} aria-label="Cabinet: who sits in which chair" title="Cabinet (B)" aria-keyshortcuts="B" className={`flex shrink-0 items-center ${touch ? 'h-11 gap-1.5 px-1.5' : 'h-8 gap-1 px-1'} hover:bg-[var(--wash-hover)]`}>
      {crisis.seals.map((s) => (
        <span key={s.chair} title={`${s.title}: ${s.who}`} className="relative">
          <ChairSeal chair={s.chair} size={18} className={s.you ? 'text-[var(--cta)]' : s.bot ? 'text-[var(--text-dim)]' : 'text-[var(--ok)]'} />
          {s.asked && <span aria-hidden className="absolute -right-0.5 -top-0.5 h-2 w-2 bg-[var(--cta)]" />}
        </span>
      ))}
    </button>
  );
}

/** The one best next step, whole: its price and what it costs are at its end. What the chair only waits for is no button, but its list is one press away. */
export function NextLine({ next, touch, className = 'w-full', k = 'Z', onPress, onLook }: { next: NonNullable<CrisisHud['next']>; touch: boolean; className?: string; k?: string; onPress: () => void; onLook?: () => void }) {
  if (next.wait)
    return (
      <div role="status" className={`hud-note flex items-center gap-2 ${touch ? 'min-h-11' : 'min-h-9'} ${className}`}>
        <HudFact className="line-clamp-2 min-w-0 flex-1">{next.text}</HudFact>
        {next.look && onLook && <HudButton label="Look" className={`pointer-events-auto shrink-0 ${touch ? 'h-11' : 'h-7'}`} onClick={onLook} />}
      </div>
    );
  return <HudButton icon="play" label={next.text} k={k || undefined} tone="go" wrap className={`pointer-events-auto justify-start text-left ${touch ? 'h-auto min-h-11' : 'h-auto min-h-9'} py-1.5 ${className}`} onClick={onPress} />;
}

/** What the last press did, right over the lit step and without moving it: for places without a heading, which else gives way to it. */
export function Pressed({ answer, className = 'w-full', children }: { answer: string | null; className?: string; children: ReactNode }) {
  return (
    <div className={`relative ${className}`}>
      <p role="status" className="pointer-events-none absolute bottom-full left-0 z-20 mb-0.5 max-w-full">
        {answer && <span className="hud-note block !px-3 !py-1.5 !text-[16px]" style={{ '--edge': 'var(--ok)' } as CSSProperties}>{answer}</span>}
      </p>
      {children}
    </div>
  );
}

/** The line over the cards while one is armed: what it asks for, what it would mean there, and how many. */
function Armed({ armed, desk, touch }: { armed: NonNullable<CrisisHud['armed']>; desk: CrisisDesk; touch: boolean }) {
  const tall = touch ? 'h-11' : 'h-8';
  return (
    <div role="status" className={`${PANEL} flex w-full flex-col gap-1.5 p-2 pl-3`}>
      <div className="flex min-w-0 items-center gap-1.5">
        <HudLabel tone="main" className="min-w-0 flex-1 truncate">
          {armed.label}
        </HudLabel>
        {armed.withOne && <HudButton label={armed.withOne.text} on={armed.withOne.on} className={`${tall} shrink-0`} onClick={() => desk.toggleWith()} />}
        {armed.count !== null && (
          <>
            <HudButton label="−" aria-label="One less" className={`${tall} ${touch ? 'w-11' : 'w-9'}`} onClick={() => desk.addCount(-1)} />
            <Figure className="w-7 text-center">{armed.count}</Figure>
            <HudButton label="+" aria-label="One more" className={`${tall} ${touch ? 'w-11' : 'w-9'}`} off={armed.count >= armed.most} onClick={() => desk.addCount(1)} />
          </>
        )}
        {armed.aimed && <HudButton label="Go" tone="go" className={`${tall} px-4`} onClick={() => desk.confirm()} />}
        <HudButton icon="close" iconOnly label="Cancel" className={tall} onClick={() => desk.disarm()} />
      </div>
      {armed.lines.length === 0 ? (
        <HudFact>{armed.ask}</HudFact>
      ) : (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {armed.lines.map((l) => (
            <li key={l.text} className={`text-[13px] leading-snug ${l.bad ? 'text-[var(--err)]' : 'text-[var(--text-strong)]'}`}>
              {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A phone while a place is chosen: all the orders at the bottom, in one line on its side and in two upright, so that the map has the screen. */
export function AimStrip({ armed, desk, refused, onChange }: { armed: NonNullable<CrisisHud['armed']>; desk: CrisisDesk; /** Why the last press did nothing. */ refused: string | null; onChange: () => void }) {
  return (
    <div role="status" className={`${PANEL} pointer-events-auto flex w-full flex-wrap items-center gap-1.5 pl-3 short:h-11 short:flex-nowrap`} onClick={onChange}>
      <HudLabel tone="main" className="min-w-0 flex-1 truncate short:flex-none short:overflow-visible">
        {armed.label}
      </HudLabel>
      {armed.count !== null && (
        <span className="flex shrink-0 gap-0.5">
          <HudButton label="−" aria-label="One less" className="h-11 w-11" onClick={() => desk.addCount(-1)} />
          <HudButton label="+" aria-label="One more" className="h-11 w-11" off={armed.count >= armed.most} onClick={() => desk.addCount(1)} />
        </span>
      )}
      <span className="order-1 flex min-h-11 w-full min-w-0 items-center gap-1.5 short:contents">
      <span className="line-clamp-3 short:line-clamp-2 min-w-0 flex-1 text-[13px] leading-[17px] text-[var(--text-strong)]">
        {refused
          ? <span className="text-[var(--warn)]">{refused}</span>
          : armed.lines.length
            ? armed.lines.map((l, i) => (
                <span key={l.text} className={l.bad ? 'text-[var(--err)]' : undefined}>
                  {i > 0 && ' · '}
                  {l.text}
                </span>
              ))
            : `${armed.ask}: tap it on the map`}
      </span>
      {armed.withOne && <HudButton label="Together" aria-label={armed.withOne.text} on={armed.withOne.on} className="h-11 shrink-0" onClick={() => desk.toggleWith()} />}
      </span>
      {armed.aimed && <HudButton label="Go" tone="go" className="h-11 shrink-0 px-5" onClick={() => desk.confirm()} />}
      <HudButton icon="close" iconOnly label="Cancel" className="h-11 w-11 shrink-0" onClick={() => desk.disarm()} />
    </div>
  );
}

/** A phone on its side: the lit step stands in the bottom row, between the buttons, with the name of the chair where there is room. */
export function ChairStep({ crisis, desk, onChange }: { crisis: CrisisHud; desk: CrisisDesk; onChange: () => void }) {
  if (crisis.gone || !crisis.chair || !crisis.next) return null;
  // Two lines of the usual letters hold about so many beside the buttons.
  const long = crisis.next.text.length > 50;
  return (
    <div className="pointer-events-auto flex min-w-0 items-center gap-2" onClick={onChange}>
      <span className={`${PANEL} ${long ? 'hidden' : 'flex max-[760px]:hidden'} h-11 shrink-0 items-center gap-1.5 px-2.5`}>
        <ChairSeal chair={crisis.chair} size={18} className="text-[var(--cta)]" />
        <HudLabel>{CHAIR_SHORT[crisis.chair]}</HudLabel>
      </span>
      <Pressed answer={crisis.answer} className="min-w-0 flex-1">
        <NextLine next={crisis.next} touch className={`w-full !py-0 ${long ? '!text-[14px] [&_.line-clamp-2]:line-clamp-3 [&_.line-clamp-2]:!text-[14px] [&_.line-clamp-2]:!leading-[14px]' : ''}`} onPress={() => desk.doNext()} onLook={() => desk.lookNext()} />
      </Pressed>
    </div>
  );
}

/**
 * A chair's screen: its name, who else is in the cabinet, the one best next step, and at most six cards. Holding more than one
 * chair, its tabs change between them.
 */
export default function ChairDeck({ crisis, desk, touch, narrow = false, aside = false, folded = false, onTall, onChange }: { crisis: CrisisHud; desk: CrisisDesk; touch: boolean; narrow?: boolean; /** A phone on its side: a column of cards, and the lit step elsewhere (ChairStep). */ aside?: boolean; /** A phone while the camera is with a strike: only the lit step. */ folded?: boolean; /** How tall the cards with their heading are (px of the HUD), for a map that keeps clear of them. */ onTall?: (px: number, chairs: number) => void; onChange: () => void }) {
  const plate = useRef<HTMLDivElement>(null);
  const chairs = crisis.held.length;
  const shown = !crisis.gone && crisis.chair !== 0 && !folded;
  useEffect(() => {
    const el = plate.current;
    if (!el || !shown || !onTall) return;
    const seen = new ResizeObserver(() => onTall(el.offsetHeight, chairs));
    seen.observe(el);
    return () => seen.disconnect();
  }, [shown, chairs, onTall]);
  /** The line of a chosen weapon takes the place of the heading: together they are hardly taller than before, and the map under them stays in sight. */
  /** A deck with weapons has a line more for their names, on all its cards: they stand in one row. A phone has no room to grow: there the lines move together. */
  const named = crisis.cards.some((card) => card.name);
  /** The same for what a weapon does otherwise than the enemy's. On a phone that stands where the count would, while the card can be pressed. */
  const traits = crisis.cards.some((card) => card.trait);
  const aiming = crisis.armed !== null && !narrow;
  if (crisis.gone)
    return (
      <section aria-label="Your chair" className={`${PANEL} pointer-events-auto flex w-full flex-col gap-2 p-3`} onClick={onChange}>
        <HudLabel tone="main" className="text-[20px]">
          A bot has your chair
        </HudLabel>
        <HudFact>{crisis.gone}: {crisis.behind ? 'your page or connection fell behind the others. You are back in it as soon as you keep up.' : 'you were silent for three minutes.'}</HudFact>
        {!crisis.behind && <HudButton icon="play" label="Take it back" k="Z" tone="go" className={`w-full justify-start ${touch ? 'h-11' : 'h-9'}`} onClick={() => desk.takeBack()} />}
      </section>
    );
  // Just come in: the chair is on its way.
  if (!crisis.chair) return null;
  if (folded) return !aside && crisis.next && <Pressed answer={crisis.answer}><NextLine next={crisis.next} touch onPress={() => (desk.doNext(), onChange())} /></Pressed>;
  return (
    <section aria-label={crisis.title} className={`pointer-events-auto flex w-full flex-col gap-1.5 `} onClick={onChange}>
      {crisis.armed && !narrow && <Armed armed={crisis.armed} desk={desk} touch={touch} />}
      {crisis.job && !crisis.armed && !narrow && (
        <HudNote role="status" tone="main" className="w-full">
          {crisis.job}
        </HudNote>
      )}
      <div ref={plate} className={`${PANEL} flex w-full flex-col gap-1.5 p-1.5`}>
        {!aiming && <header className="flex min-w-0 items-center gap-2 pl-1.5 short:hidden">
          <ChairSeal chair={crisis.chair} size={20} className="text-[var(--cta)]" />
          <h2 className={crisis.answer ? 'sr-only' : 'hud-label min-w-0 flex-1 truncate text-[20px]'}>{narrow ? (CHAIR_SHORT[crisis.chair] ?? crisis.title) : crisis.title}</h2>
          <p role="status" className={crisis.answer ? `flex min-w-0 flex-1 items-center ${touch ? 'min-h-11' : 'min-h-8'}` : 'sr-only'}>
            {crisis.answer && <HudFact className="line-clamp-2 !text-[16px] !leading-[17px] text-[var(--ok)]">{crisis.answer}</HudFact>}
          </p>
          {!crisis.answer && <CabinetStrip crisis={crisis} touch={touch} onOpen={() => desk.setPanel('cabinet')} />}
        </header>}
        {crisis.held.length > 1 && !aiming && (
          <div role="tablist" aria-label="Your chairs" className="flex gap-0.5 overflow-x-auto">
            {crisis.held.map((chair) => (
              <HudTab key={chair} role="tab" label={CHAIR_SHORT[chair]} chosen={chair === crisis.chair} onClick={() => desk.setChair(chair)} className="shrink-0" />
            ))}
          </div>
        )}
        {crisis.next && !aside && <NextLine next={crisis.next} touch={touch} onPress={() => desk.doNext()} onLook={() => desk.lookNext()} />}
        <div className={`grid gap-1 ${aside ? `grid-cols-2 ${chairs > 1 ? '[@media(max-height:385px)]:grid-cols-3' : ''}` : narrow ? 'grid-cols-3 short:grid-flow-col short:grid-cols-none short:auto-cols-fr' : 'grid-flow-col auto-cols-fr'}`}>
          {crisis.cards.map((card, i) => (
            <button
              key={card.id}
              type="button"
              aria-disabled={card.off || undefined}
              aria-pressed={card.armed}
              aria-keyshortcuts={String(i + 1)}
              title={`${card.label}${card.name ? `, ${card.name}` : ''}${card.trait ? ` (${card.trait})` : ''}: ${card.line}`}
              data-active={card.armed || undefined}
              data-next={card.next || undefined}
              data-poor={card.off || undefined}
              onClick={() => desk.press(card.id)}
              className={`hud-card relative overflow-hidden ${narrow ? `h-[62px] short:h-11 ${named ? '!py-[3px] short:!py-px' : ''}` : traits ? 'h-[130px]' : named ? 'h-[117px]' : 'h-[104px]'}`}
            >
              <span className={`flex w-full shrink-0 items-center justify-between ${narrow && named ? 'h-3.5' : 'h-[18px]'} ${narrow ? 'short:hidden' : ''}`}>
                <KeyCap k={String(i + 1)} />
                {card.cost && (
                  <Figure size="s" className="ml-auto">
                    {card.cost}
                  </Figure>
                )}
              </span>
              <CrisisIcon id={card.picture} className={`mx-auto ${narrow ? 'hidden' : 'h-7 w-14'} ${card.off ? 'opacity-60' : ''}`} />
              <span className="mt-auto w-full min-w-0">
                <HudLabel className="line-clamp-1 text-[16px] leading-[16px] tracking-[0.02em] short:leading-[15px]">{card.label}</HudLabel>
                {card.name && <HudFact className="line-clamp-1 leading-[13px] text-[var(--text)]">{card.name}</HudFact>}
                {card.trait && !narrow && <HudFact className="line-clamp-1 leading-[13px] text-[var(--text-strong)]">{card.trait}</HudFact>}
                <HudFact className={`leading-[13px] ${narrow && named ? '' : 'mt-0.5'} ${narrow ? 'line-clamp-1' : 'line-clamp-2'}`}>{narrow && card.trait && !card.off ? card.trait : card.line}</HudFact>
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
