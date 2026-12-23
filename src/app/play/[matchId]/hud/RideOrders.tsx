'use client';

import HardwareIcon from '@/app/components/icons/HardwareIcon';
import type { HudSnapshot } from '../game/controller';
import { PAD } from '../game/gamepad';
import { withArticle } from '../game/hudText';
import { SQUAD_ORDERS } from '../game/squad';
import type { ViewControl } from '../game/viewControl';
import { KeyCap, PANEL, clock } from './ui';

type View = NonNullable<HudSnapshot['view']>;

/** What the units around the ridden one can be told, with its keys. Gone while nobody is near. */
export function SquadOrders({ view }: { view: View }) {
  const { count, order, away } = view.squad;
  const keyOf = (o: (typeof SQUAD_ORDERS)[number], i: number) => (view.pad ? PAD[o.order].name : String(i + 1));
  if (!count && !away) return null;
  /** Follow me, told once more, brings whoever stands idle elsewhere. */
  const calls = away > 0 && (!count || order === 'follow');
  return (
    <div role="group" aria-label="Squad orders" className="min-w-[184px] border border-[var(--line)] bg-black/60 py-1 text-[13px] leading-6">
      <p className="px-2.5 text-[12px] text-[var(--text-muted)]">
        Squad <span className="font-mono font-semibold text-[var(--text-strong)]">{count}</span>
      </p>
      {SQUAD_ORDERS.filter((o) => count > 0 || o.order === 'follow').map((o, i) => (
        <p key={o.order} aria-current={order === o.order || undefined} className={`flex items-center gap-2 border-l-2 px-2 ${order === o.order ? 'border-[var(--accent)] font-medium text-[var(--text-strong)]' : 'border-transparent text-[var(--text)]'}`}>
          <KeyCap k={keyOf(o, i)} className="text-[var(--accent)]" />
          {calls && o.order === 'follow' ? `Call ${away} more` : o.label}
        </p>
      ))}
    </div>
  );
}

function Hull({ share }: { share: number }) {
  return (
    <span className="mt-1.5 block h-1 w-full bg-white/15">
      <span className={`block h-full ${share > 0.6 ? 'bg-[var(--ok)]' : share > 0.3 ? 'bg-[var(--warn)]' : 'bg-[var(--err)]'}`} style={{ width: `${Math.max(4, Math.round(share * 100))}%` }} />
    </span>
  );
}

/** The Airlift for the ridden unit: where it goes and what it costs, or what it still waits for. */
export function AirliftCall({ airlift, pad, views, onDone }: { airlift: NonNullable<View['airlift']>; pad: boolean; views: ViewControl; onDone: () => void }) {
  const { ready } = airlift;
  return (
    <button
      type="button"
      aria-disabled={!ready || undefined}
      onClick={() => {
        views.airlift();
        onDone();
      }}
      className={`pointer-events-auto flex h-8 items-center gap-2 whitespace-nowrap border bg-black/65 px-2 text-[13px] ${ready ? 'border-[var(--ok)] font-medium text-[var(--text-strong)]' : 'border-[var(--line)] text-[var(--text-muted)]'}`}
    >
      <KeyCap k={pad ? PAD.airlift.name : 'Y'} className={ready ? 'text-[var(--ok)]' : ''} />
      {ready ? `Airlift to ${airlift.to}` : 'Airlift'}
      <span className="font-mono text-[12px] tabular-nums text-[var(--text-muted)]">{airlift.wait ? clock(airlift.wait) : airlift.note}</span>
    </button>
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
    <section aria-label="Choose where to go next" className="absolute inset-x-3 top-[24%] z-30 mx-auto max-w-[640px] text-center short:top-[14%]">
      <h2 className="text-[22px] font-semibold text-[#ff6b5e] [text-shadow:0_1px_3px_#000]">{fallen.name} lost</h2>
      {options.length > 0 && (
        <>
          <p className="mb-3 mt-1 text-[14px] text-white [text-shadow:0_1px_2px_#000]">Where to next?</p>
          <div className="flex justify-center gap-2">
            {options.map((o, i) => (
              <button key={o.id} type="button" onClick={go(() => views.choose(i))} className={`${PANEL} relative min-w-0 max-w-[200px] flex-1 bg-[var(--panel-solid)] p-2.5 text-left hover:border-[var(--accent)] hover:bg-[var(--panel-raised)] ${i === 0 ? 'border-[var(--accent)]' : ''}`}>
                <span className="flex items-center justify-between gap-1 text-[12px]">
                  <span className={o.why === 'Under fire' ? 'font-medium text-[var(--err)]' : 'text-[var(--text-muted)]'}>{o.why}</span>
                  <KeyCap k={pad ? PAD_CHOICES[i] : String(i + 1)} className="text-[var(--accent)]" />
                </span>
                <HardwareIcon id={o.typeId} className="mx-auto my-1 h-9 w-16 text-[var(--text-strong)]" />
                <span className="block truncate text-[14px] font-medium text-[var(--text-strong)]">{o.name}</span>
                <span className="block text-[12px] text-[var(--text-muted)]">{o.tiles} {o.tiles === 1 ? 'tile' : 'tiles'} away</span>
                <Hull share={o.hull} />
                {i === 0 && <span aria-hidden className="absolute bottom-0 left-0 h-[3px] w-full origin-left bg-[var(--accent)] [animation:ride-choice_linear_forwards]" style={{ animationDuration: `${fallen.ms}ms` }} />}
              </button>
            ))}
          </div>
        </>
      )}
      {fallen.airlift && (
        <button type="button" onClick={go(() => views.airlift())} className={`${PANEL} mr-2 mt-2 inline-flex h-11 items-center gap-2 border-[var(--ok)] bg-[var(--panel-solid)] px-4 text-[14px] font-medium text-[var(--text-strong)] hover:bg-[var(--panel-raised)]`}>
          Airlift {withArticle(fallen.airlift)} back here <KeyCap k={pad ? PAD.airlift.name : 'Y'} className="text-[var(--ok)]" />
        </button>
      )}
      <button type="button" onClick={go(() => views.leave())} className={`${PANEL} mt-2 inline-flex h-11 items-center gap-2 bg-[var(--panel-solid)] px-4 text-[14px] hover:border-[var(--accent)] hover:text-[var(--text-strong)]`}>
        Command view <KeyCap k={pad ? PAD.command.name : 'Esc'} />
      </button>
    </section>
  );
}

/** Another own unit is being shot at: one key (or tap) and the player is in it. */
export function TroubleCall({ trouble, pad, views, touch, onDone }: { trouble: NonNullable<View['trouble']>; pad: boolean; views: ViewControl; touch: boolean; onDone: () => void }) {
  return (
    <button
      type="button"
      onClick={() => {
        views.help();
        onDone();
      }}
      className="pointer-events-auto flex min-h-8 max-w-full items-center gap-2 border border-[var(--err)] bg-black/75 px-2.5 text-[13px] font-medium text-[var(--text-strong)] pointer-coarse:min-h-11"
    >
      {!touch && <KeyCap k={pad ? PAD.alert.name : 'G'} className="text-[var(--err)]" />}
      <span className="truncate">
        {touch ? `Help ${trouble.name}` : `Take over the ${trouble.name}: under fire`}
      </span>
      <span className="shrink-0 font-mono text-[12px] tabular-nums text-[var(--text-muted)]">{trouble.tiles} {trouble.tiles === 1 ? 'tile' : 'tiles'}</span>
      <span aria-hidden className="h-1.5 w-10 pointer-coarse:hidden shrink-0 bg-white/15">
        <span className={`block h-full ${trouble.hull > 0.4 ? 'bg-[var(--warn)]' : 'bg-[var(--err)]'}`} style={{ width: `${Math.max(6, Math.round(trouble.hull * 100))}%` }} />
      </span>
    </button>
  );
}

/** The one thing a newcomer is asked to try: take a unit over. Gone for good after the first ride. */
export function FirstRide({ name, views, narrow, onDone }: { name: string; views: ViewControl; narrow: boolean; onDone: () => void }) {
  return (
    <button
      type="button"
      data-hud="first-ride"
      onClick={() => {
        views.takeFirstRide();
        onDone();
      }}
      className={`pointer-events-auto absolute left-1/2 z-[6] flex -translate-x-1/2 items-center gap-3 whitespace-nowrap border-2 border-[var(--cta)] bg-[var(--panel-solid)] text-left shadow-[0_6px_24px_rgba(0,0,0,0.5)] hover:bg-[var(--panel-raised)] ${narrow ? 'bottom-[184px] px-3 py-2 short:bottom-auto short:top-2' : 'top-[68px] px-4 py-2.5'}`}
    >
      <kbd className="flex h-8 min-w-8 items-center justify-center bg-[var(--cta)] px-1.5 font-mono text-[17px] font-bold text-black pointer-coarse:hidden">V</kbd>
      <span>
        <span className="block text-[15px] font-semibold leading-5 text-[var(--text-strong)]">Drive the {name} yourself</span>
        <span className="block text-[12px] leading-4 text-[var(--text-muted)]">
          <span className="pointer-coarse:hidden">Esc brings you back here</span>
          <span className="hidden pointer-coarse:inline">Tap to get in. Map brings you back here</span>
        </span>
      </span>
    </button>
  );
}
