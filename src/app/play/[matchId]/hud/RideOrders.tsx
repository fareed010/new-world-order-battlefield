'use client';

import { useContext } from 'react';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import { withArticle } from '../game/hudText';
import { SQUAD_ORDERS } from '../game/squad';
import type { ViewControl } from '../game/viewControl';
import { hullTone } from './SelectionTiles';
import { Figure, HudButton, HudFact, HudLabel, KeyCap, Meter, OnGamepad, clock } from './ui';

type View = NonNullable<HudSnapshot['view']>;

/** What the units around the ridden one can be told, with its keys. Gone while nobody is near. */
export function SquadOrders({ view, waits = false }: { view: View; /** Its keys do something else now. */ waits?: boolean }) {
  const { count, order, away } = view.squad;
  const keyOf = (o: (typeof SQUAD_ORDERS)[number], i: number) => (view.pad ? PAD[o.order].name : String(i + 1));
  if (!count && !away) return null;
  /** Follow me, told once more, brings whoever stands idle elsewhere. */
  const calls = away > 0 && (!count || order === 'follow');
  return (
    <div role="group" aria-label="Squad orders" className={`hud-fade min-w-[224px] py-1.5 pl-3 pr-10 short:flex short:items-center short:gap-3 short:py-0.5 ${waits ? 'opacity-45' : ''}`}>
      <p className="mb-0.5 flex items-baseline gap-2 short:mb-0">
        <HudFact className="text-[17px] short:max-[680px]:sr-only">Squad</HudFact>
        <Figure>{count}</Figure>
      </p>
      {SQUAD_ORDERS.filter((o) => count > 0 || o.order === 'follow').map((o, i) => (
        <p key={o.order} aria-current={order === o.order || undefined} className={`flex h-[26px] items-center gap-2 ${order === o.order ? 'text-[var(--cta)]' : 'text-[var(--steel)]'}`}>
          {!waits && <KeyCap k={keyOf(o, i)} className="text-inherit" />}
          <HudLabel tone={order === o.order ? 'main' : undefined}>
            {calls && o.order === 'follow' ? (
              `Call ${away} more`
            ) : (
              <>
                <span className="short:hidden">{o.label}</span>
                <span className="hidden short:inline">{o.short}</span>
              </>
            )}
          </HudLabel>
        </p>
      ))}
    </div>
  );
}

/** The Airlift for the ridden unit: where it goes and what it costs, or what it still waits for. */
export function AirliftCall({ airlift, pad, views, onDone }: { airlift: NonNullable<View['airlift']>; pad: boolean; views: ViewControl; onDone: () => void }) {
  const { ready } = airlift;
  return (
    <HudButton
      label={ready ? `Airlift to ${airlift.to}` : 'Airlift'}
      k={pad ? PAD.airlift.name : 'Y'}
      tone={ready ? 'ready' : 'plain'}
      off={!ready}
      onClick={() => {
        views.airlift();
        onDone();
      }}
    >
      {airlift.wait ? <Figure size="s" className="text-inherit">{clock(airlift.wait)}</Figure> : <HudFact className="normal-case">{airlift.note}</HudFact>}
    </HudButton>
  );
}

/** What takes each choice after a loss on a gamepad. */
const PAD_CHOICES = [PAD.next.name, PAD.attack.name, PAD.hold.name] as const;

/** After a loss: up to three units to go on with, and the way back to the command view. The first takes over by itself. */
export function AfterLoss({ fallen, pad, views, onDone }: { pad: boolean; fallen: NonNullable<View['fallen']>; views: ViewControl; onDone: () => void }) {
  const go = (act: () => void) => () => {
    act();
    onDone();
  };
  const { options } = fallen;
  return (
    <section aria-label="Choose where to go next" className="absolute inset-x-3 top-[20%] z-30 mx-auto max-w-[680px] text-center short:top-[60px]">
      <h2 className="hud-label hud-bare text-[clamp(28px,5vw,52px)] leading-none text-[var(--err)] short:text-[28px]">{fallen.name} lost</h2>
      <p className="mt-2 short:mt-0.5">
        <HudFact className="hud-bare block text-[21px] text-[var(--text-strong)] short:text-[17px]">{fallen.cause}</HudFact>
        <HudFact className="hud-bare block text-[18px] text-[var(--text-strong)] short:text-[16px]">{fallen.ride}</HudFact>
      </p>
      {options.length > 0 && (
        <>
          <p className="hud-label hud-bare mb-3 mt-2 text-[21px] short:mb-1.5 short:mt-0.5">Where to next?</p>
          <div className="flex justify-center gap-1">
            {options.map((o, i) => (
              <button key={o.id} type="button" data-next={i === 0 || undefined} onClick={go(() => views.choose(i))} className="hud-card pointer-events-auto relative min-w-0 max-w-[224px] flex-1 pb-3 pl-5 pr-4 pt-2.5 max-[480px]:pl-4 max-[480px]:pr-3">
                <span className="flex min-h-[18px] items-center justify-between gap-1">
                  <HudFact tone={o.why === 'Under fire' ? 'err' : 'dim'} className="text-[17px]">{o.why}</HudFact>
                  <span className="flex shrink-0 items-center gap-1.5">
                    {i === 0 && <HudFact aria-hidden className="text-[17px] normal-case text-[var(--cta)]">in {fallen.inS} s</HudFact>}
                    <KeyCap k={pad ? PAD_CHOICES[i] : String(i + 1)} className={i === 0 ? 'text-[var(--cta)]' : ''} />
                  </span>
                </span>
                <HardwareIcon id={o.icon} className="mx-auto my-1.5 h-12 w-24 max-w-full short:h-8" />
                <HudLabel className="line-clamp-2 text-[21px] short:text-[18px] max-[480px]:text-[17px] max-[480px]:tracking-[0.02em]">{o.own?.role ?? o.name}</HudLabel>
                {o.own && <HudFact className="line-clamp-2 text-[var(--text)]">{o.name}</HudFact>}
                <HudFact className="mb-1.5 mt-0.5">
                  {o.tiles} {o.tiles === 1 ? 'tile' : 'tiles'} away
                </HudFact>
                <Meter share={Math.max(0.04, o.hull)} tone={hullTone(o.hull)} className="mt-auto w-full shrink-0" />
                {i === 0 && <span aria-hidden className="absolute bottom-0 left-0 h-1 w-full origin-left bg-[var(--cta)] [animation:ride-choice_linear_forwards]" style={{ animationDuration: `${fallen.ms}ms`, animationPlayState: fallen.held ? 'paused' : 'running' }} />}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="mt-2 flex flex-wrap justify-center gap-1">
        {fallen.airlift && <HudButton tone="ready" label={`Airlift ${withArticle(fallen.airlift)} back here`} k={pad ? PAD.airlift.name : 'Y'} onClick={go(() => views.airlift())} className="h-11 px-6" />}
        <HudButton label="Command view" k={pad ? PAD.command.name : 'Esc'} onClick={go(() => views.leave())} className="h-11 px-6" />
      </div>
    </section>
  );
}

/** Another own unit is being shot at: one key (or tap) and the player is in it. */
export function TroubleCall({ trouble, pad, views, touch, compact = false, onDone }: { /** A narrow column: the name comes before the distance and the hull. */ compact?: boolean; trouble: NonNullable<View['trouble']>; pad: boolean; views: ViewControl; touch: boolean; onDone: () => void }) {
  return (
    <HudButton
      tone="danger"
      label={compact ? `Help ${trouble.short}` : touch ? `Help ${trouble.name}` : `${trouble.name} under fire: take over`}
      wrap={compact}
      onClick={() => {
        views.help();
        onDone();
      }}
      className="h-10 max-w-full pl-6 pr-5 pointer-coarse:h-11 pointer-coarse:pr-3 text-[var(--text-strong)] [--bar-w:12px] [--bar:var(--err)]"
    >
      {!touch && <KeyCap k={pad ? PAD.alert.name : 'G'} className="text-[var(--cta)]" />}
      {!compact && (
        <>
          <HudFact className="shrink-0 normal-case pointer-coarse:hidden">
            {trouble.tiles} {trouble.tiles === 1 ? 'tile' : 'tiles'}
          </HudFact>
          <Meter share={Math.max(0.06, trouble.hull)} tone={hullTone(trouble.hull)} className="w-12 shrink-0 pointer-coarse:hidden" />
        </>
      )}
    </HudButton>
  );
}

/** The one thing a newcomer is asked to try: take a unit over. Gone for good after the first ride. */
export function FirstRide({ ask, views, narrow, onDone }: { /** "Drive the Light Tank". */ ask: string; views: ViewControl; narrow: boolean; onDone: () => void }) {
  const pad = useContext(OnGamepad);
  return (
    <button
      type="button"
      data-hud="first-ride"
      data-keep
      data-tone="main"
      onClick={() => {
        views.takeFirstRide();
        onDone();
      }}
      // On a phone it stands in the column over the dock, where it covers nothing; held sideways there is room at the top.
      className={`hud-btn h-[52px] gap-3 pl-6 pr-6 text-left pointer-coarse:h-[52px] ${narrow ? 'max-w-full self-center short:fixed short:left-1/2 short:top-2 short:h-12 short:-translate-x-1/2' : 'absolute left-1/2 top-[68px] z-[6] -translate-x-1/2'}`}
    >
      <KeyCap k="V" className="h-7 min-w-7 text-[21px] text-[var(--cta)]" />
      <span className="min-w-0">
        <HudLabel tone="main" className="block truncate text-[21px]">
          {ask}
        </HudLabel>
        <HudFact className="block truncate normal-case">
          <span className="pointer-coarse:hidden">{pad ? PAD.command.name : 'Esc'} brings you back here</span>
          <span className="hidden pointer-coarse:inline">Tap to get in. Command brings you back</span>
        </HudFact>
      </span>
    </button>
  );
}
