'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent } from 'react';
import { leftHanded } from '@/lib/leftHanded';
import type { HudSnapshot } from '../game/controller';
import { SQUAD_ORDERS } from '../game/squad';
import { lowUpright, tacMapPlace } from '../game/tacMap';
import type { ViewControl } from '../game/viewControl';
import { Figure, HudButton, HudLabel } from './ui';

const STICK_R = 58;
const KNOB_R = 26;
/** A thumb that presses Fire rolls by a few pixels: only what goes further aims. */
const FIRE_SLACK = 4;

/**
 * Driving by thumb. The rest of the screen turns the view, and the middle belongs to the fight: nothing stands between the
 * crosshair and the ridden unit under it. Mirrored for the left hand.
 *
 *   stick       lower left
 *   Fire        lower right, the largest: whatever the seat does first (LAUNCH of a drone, Deploy or Unload of what has no gun)
 *   Sight       beside Fire, towards the middle; the ability (a boost) over it, held sideways beside it
 *   two rows    over the stick: the squad's orders, and Next unit, Build and Airlift. One line where they fit side by side.
 *               A low upright phone has room for one: there the squad's orders wait behind the button Squad.
 *   round map   upper right; under it, held sideways beside the view buttons, the menu (ViewSwitch.tsx)
 */
export default function TouchDrive({ view, views, onBuild }: { view: NonNullable<HudSnapshot['view']>; views: ViewControl; /** Without it there is nothing to build from a unit. */ onBuild?: () => void }) {
  const knob = useRef<HTMLDivElement>(null);
  const stick = useRef<number | null>(null);
  // Taken away under a thumb (the build cards, a lost unit): no pointer event follows, so let go here.
  useEffect(
    () => () => {
      views.setStick(null);
      views.setTrigger(false);
    },
    [views],
  );
  const { ability } = view;
  const low = lowUpright(window.innerWidth, window.innerHeight);
  const orders = SQUAD_ORDERS.filter((o) => view.squad.count > 0 || (o.order === 'follow' && view.squad.away > 0));
  const [squadOpen, setSquadOpen] = useState(false);
  /** The squad's orders stand in the place of the other row. */
  const squadFolds = low && squadOpen && orders.length > 1;
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (stick.current !== e.pointerId) return;
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - r.left - r.width / 2;
    const dy = e.clientY - r.top - r.height / 2;
    const k = Math.min(1, STICK_R / Math.max(1, Math.hypot(dx, dy)));
    if (knob.current) knob.current.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    views.setStick({ ahead: (-dy * k) / STICK_R, side: (dx * k) / STICK_R });
  };
  const drop = (e: PointerEvent) => {
    if (stick.current !== e.pointerId) return;
    stick.current = null;
    if (knob.current) knob.current.style.transform = '';
    views.setStick(null);
  };
  return (
    <>
    {!view.wholeMap && <MapDisc views={views} />}
    <div className={`pointer-events-none absolute inset-x-5 z-20 flex items-end justify-between short:bottom-3 ${low ? 'bottom-4' : 'bottom-6'} ${left ? 'flex-row-reverse' : ''}`}>
      <div
        role="application"
        aria-label="Drive"
        className="pointer-events-auto relative flex shrink-0 touch-none items-center justify-center rounded-full border-2 border-[color-mix(in_srgb,var(--steel)_55%,transparent)] bg-[color-mix(in_srgb,var(--plate)_50%,transparent)]"
        style={{ width: STICK_R * 2 + 24, height: STICK_R * 2 + 24 }}
        onPointerDown={(e) => {
          stick.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          move(e);
        }}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <div ref={knob} className="rounded-full border-2 border-[var(--steel)] bg-[color-mix(in_srgb,var(--steel)_45%,transparent)]" style={{ width: KNOB_R * 2, height: KNOB_R * 2 }} />
      </div>
      <div className={`flex items-end gap-2 short:gap-3 ${left ? 'flex-row-reverse' : ''}`}>
        <div className={`flex flex-col gap-2 short:items-end short:gap-3 ${left ? 'items-start short:flex-row-reverse' : 'items-end short:flex-row'}`}>
          {ability && (
            <button type="button" data-on={ability.left > 0 || undefined} onClick={() => views.useAbility()} aria-label={`Ability: ${ability.name}`} className={`hud-round h-[68px] w-[68px] px-1 ${ability.left > 0 ? '' : ability.wait > 0 ? 'text-[var(--text-muted)] [--ring:var(--text-dim)]' : '[--ring:var(--ok)]'}`}>
              {ability.name}
              {(ability.left > 0 || ability.wait > 0) && <Figure className="text-inherit">{Math.ceil(ability.left || ability.wait)}</Figure>}
            </button>
          )}
          {view.armed && (
            <button type="button" aria-pressed={view.sight} onClick={() => views.toggleSight()} data-on={view.sight || undefined} className="hud-round h-[60px] w-[60px]">
              Sight
            </button>
          )}
        </div>
        {view.armed ? <FireButton views={views} drone={view.drone} /> : view.deed && (
          <button type="button" onClick={() => views.doDeed()} className="hud-round h-[92px] w-[92px] border-[3px] text-[22px] text-[var(--cta)] [--ring:var(--cta)]">
            {view.deed.what === 'unload' ? `Unload ${view.deed.count}` : 'Deploy'}
          </button>
        )}
      </div>
      {/* Held sideways, the whole map stands where they are. */}
      <div className={`absolute bottom-full mb-2 flex justify-between gap-1 ${low ? '-inset-x-3' : 'inset-x-0 flex-wrap-reverse short:-inset-x-3'} ${left ? 'flex-row-reverse' : ''} ${view.wholeMap ? 'short:hidden' : ''}`}>
        {orders.length > 0 && (low && !squadOpen && orders.length > 1 ? (
          <HudButton label="Squad" aria-label={`Squad of ${view.squad.count}: orders`} aria-expanded={false} onClick={() => setSquadOpen(true)} />
        ) : (
          <div role="group" aria-label={`Squad of ${view.squad.count}`} className="flex gap-1 short:order-2">
            {orders.map((o) => (
              <HudButton
                key={o.order}
                label={o.order === 'follow' && view.squad.away > 0 && (view.squad.order === 'follow' || !view.squad.count) ? `Call ${view.squad.away}` : o.short}
                on={view.squad.order === o.order}
                aria-label={`Squad: ${o.label}`}
                aria-pressed={view.squad.order === o.order}
                onClick={() => {
                  views.command(o.order);
                  setSquadOpen(false);
                }}
              />
            ))}
            {squadFolds && <HudButton icon="close" iconOnly label="Close the squad's orders" onClick={() => setSquadOpen(false)} className="w-11 px-0" />}
          </div>
        ))}
        {!squadFolds && (
          <div className={`flex gap-1 ${left ? 'mr-auto' : 'ml-auto'} short:mx-0`}>
            <HudButton label="Next unit" className="short:px-2.5" onClick={() => views.next()} />
            {onBuild && <HudButton label="Build" tone="main" className="short:pl-[18px] short:pr-2.5" onClick={onBuild} />}
            {view.airlift && (
              <HudButton
                label="Airlift"
                className="short:px-2.5"
                tone={view.airlift.ready ? 'ready' : 'plain'}
                off={!view.airlift.ready}
                aria-label={view.airlift.ready ? `Airlift to ${view.airlift.to}, ${view.airlift.note}` : `Airlift: ${view.airlift.note}`}
                onClick={() => views.airlift()}
              >
                {view.airlift.wait > 0 && <Figure size="s" className="text-inherit">{view.airlift.wait}</Figure>}
              </HudButton>
            )}
          </div>
        )}
      </div>
    </div>
    </>
  );
}

/** In a drone, and over the place where one ended: the picture is dragged to look, so all it needs is what to press. */
export function TouchDrone({ drone, views }: { drone: NonNullable<NonNullable<HudSnapshot['view']>['drone']>; views: ViewControl }) {
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
  const { boost } = drone;
  return (
    <div data-drone className={`pointer-events-none absolute inset-x-5 bottom-6 z-20 flex items-end justify-between short:bottom-3 ${left ? 'flex-row-reverse' : ''}`}>
      <div className={`flex flex-col gap-2 ${left ? 'items-end' : 'items-start'}`}>
        {drone.alarm && <HudButton tone="danger" wrap label="Base under attack" className="max-w-[118px]" onClick={() => views.help()} />}
        <HudButton label="Command" onClick={() => views.leave()} />
      </div>
      <div className={`flex items-end gap-3 ${left ? 'flex-row-reverse' : ''}`}>
        {boost !== null && (
          <button type="button" data-on={drone.boosts || undefined} onClick={() => views.useAbility()} aria-label="Boost" className={`hud-round h-[68px] w-[68px] px-1 ${drone.boosts ? '' : boost > 0 ? 'text-[var(--text-muted)] [--ring:var(--text-dim)]' : '[--ring:var(--ok)]'}`}>
            Boost
            {boost > 0 && !drone.boosts && <Figure className="text-inherit">{Math.ceil(boost)}</Figure>}
          </button>
        )}
        <FireButton views={views} drone={drone} />
      </div>
    </div>
  );
}

/** Fires for as long as it is held, and the same thumb aims: from there on it turns the view as a finger on the picture does. */
function FireButton({ views, drone = null }: { views: ViewControl; drone?: NonNullable<HudSnapshot['view']>['drone'] }) {
  const thumb = useRef<{ id: number; x: number; y: number; aims: boolean } | null>(null);
  const letGo = (e: PointerEvent) => {
    if (thumb.current?.id !== e.pointerId) return;
    thumb.current = null;
    views.setTrigger(false);
  };
  return (
    <button
      type="button"
      onPointerDown={(e) => {
        if (thumb.current) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        thumb.current = { id: e.pointerId, x: e.clientX, y: e.clientY, aims: false };
        views.setTrigger(true);
      }}
      onPointerMove={(e) => {
        const t = thumb.current;
        if (t?.id !== e.pointerId) return;
        let [dx, dy] = [e.clientX - t.x, e.clientY - t.y];
        if (!t.aims) {
          const far = Math.hypot(dx, dy);
          if (far <= FIRE_SLACK) return;
          t.aims = true;
          const k = 1 - FIRE_SLACK / far;
          [dx, dy] = [dx * k, dy * k];
        }
        [t.x, t.y] = [e.clientX, e.clientY];
        views.dragLook(dx, dy);
      }}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      aria-disabled={drone ? !drone.ready : undefined}
      className={`hud-round h-[92px] w-[92px] border-[3px] px-1.5 text-center leading-none ${!drone ? 'text-[24px] [--ring:var(--err)]' : `${drone.word.length > 6 ? 'text-[17px]' : 'text-[21px]'} ${drone.lit ? 'text-[var(--cta)] [--ring:var(--cta)]' : 'text-[var(--text-muted)] [--ring:var(--text-dim)]'}`}`}
    >
      {drone ? drone.word : 'Fire'}
    </button>
  );
}

/** The round map drawn on the battlefield's canvas (game/tacMap.ts) is the button for the whole one. */
function MapDisc({ views }: { views: ViewControl }) {
  const disc = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const place = () => {
      const { x, y, r } = tacMapPlace(window.innerWidth, window.innerHeight, true);
      if (disc.current) Object.assign(disc.current.style, { left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, []);
  return (
    <button ref={disc} type="button" onClick={() => views.toggleMap()} className="absolute z-20 flex touch-none items-end justify-center rounded-full active:bg-[var(--wash-hover)]">
      <HudLabel className="translate-y-1/2 whitespace-nowrap bg-[var(--plate)] px-1.5 py-1">Whole map</HudLabel>
    </button>
  );
}
