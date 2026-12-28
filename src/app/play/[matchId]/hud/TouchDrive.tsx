'use client';

import { useEffect, useRef, useSyncExternalStore, type PointerEvent } from 'react';
import { leftHanded } from '@/lib/leftHanded';
import type { HudSnapshot } from '../game/controller';
import { SQUAD_ORDERS } from '../game/squad';
import { tacMapPlace } from '../game/tacMap';
import type { ViewControl } from '../game/viewControl';
import { Figure, HudButton, HudLabel } from './ui';

const STICK_R = 58;
const KNOB_R = 26;
/** A thumb that presses Fire rolls by a few pixels: only what goes further aims. */
const FIRE_SLACK = 4;

/** Driving by thumb: a stick on the left, fire, sight and ability on the right, the squad and the next unit above the stick (mirrored for the left hand). The rest of the screen turns the view. */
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
    <div className={`pointer-events-none absolute inset-x-5 bottom-6 z-20 flex items-end justify-between short:bottom-3 ${left ? 'flex-row-reverse' : ''}`}>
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
      <div className={`flex flex-col gap-2 short:gap-3 ${left ? 'items-start short:flex-row-reverse short:items-end' : 'items-end short:flex-row'}`}>
        {ability && (
          <button type="button" data-on={ability.left > 0 || undefined} onClick={() => views.useAbility()} aria-label={`Ability: ${ability.name}`} className={`hud-round h-[68px] w-[68px] px-1 ${ability.left > 0 ? '' : ability.wait > 0 ? 'text-[var(--text-muted)] [--ring:var(--text-dim)]' : '[--ring:var(--ok)]'}`}>
            {ability.name}
            {(ability.left > 0 || ability.wait > 0) && <Figure className="text-inherit">{Math.ceil(ability.left || ability.wait)}</Figure>}
          </button>
        )}
        {view.armed && (
          <div className={`flex items-end gap-3 ${left ? 'flex-row-reverse' : ''}`}>
          <button type="button" aria-pressed={view.sight} onClick={() => views.toggleSight()} data-on={view.sight || undefined} className="hud-round h-[60px] w-[60px]">
            Sight
          </button>
          <FireButton views={views} />
          </div>
        )}
      </div>
      {/* Upright they stand along the right edge: over the stick they would hide the unit itself. Held sideways, the whole map stands where they are. */}
      <div className={`absolute bottom-full right-0 flex flex-col items-end gap-1 short:-top-14 short:bottom-auto short:mb-0 short:flex-row ${left ? 'mb-16' : 'mb-2 short:left-0 short:right-auto'} ${view.wholeMap ? 'short:hidden' : ''}`}>
        <HudButton label="Next unit" onClick={() => views.next()} />
        {onBuild && <HudButton label="Build" tone="main" onClick={onBuild} />}
        {view.airlift && (
          <HudButton
            label="Airlift"
            tone={view.airlift.ready ? 'ready' : 'plain'}
            off={!view.airlift.ready}
            aria-label={view.airlift.ready ? `Airlift to ${view.airlift.to}, ${view.airlift.note}` : `Airlift: ${view.airlift.note}`}
            onClick={() => views.airlift()}
          >
            {view.airlift.wait > 0 && <Figure size="s" className="text-inherit">{view.airlift.wait}</Figure>}
          </HudButton>
        )}
      </div>
      {(view.squad.count > 0 || view.squad.away > 0) && (
        <div role="group" aria-label={`Squad of ${view.squad.count}`} className={`absolute -top-14 flex gap-1 short:-top-12 ${left ? 'right-0 short:left-0 short:right-auto' : 'left-0 short:left-auto short:right-0'} ${view.wholeMap ? 'short:hidden' : ''}`}>
          {SQUAD_ORDERS.filter((o) => view.squad.count > 0 || o.order === 'follow').map((o) => (
            <HudButton
              key={o.order}
              label={o.order === 'follow' && view.squad.away > 0 && (view.squad.order === 'follow' || !view.squad.count) ? `Call ${view.squad.away}` : o.short}
              on={view.squad.order === o.order}
              aria-label={`Squad: ${o.label}`}
              aria-pressed={view.squad.order === o.order}
              onClick={() => views.command(o.order)}
            />
          ))}
        </div>
      )}
    </div>
    </>
  );
}

/** Fires for as long as it is held, and the same thumb aims: from there on it turns the view as a finger on the picture does. */
function FireButton({ views }: { views: ViewControl }) {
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
      className="hud-round h-[92px] w-[92px] border-[3px] text-[24px] [--ring:var(--err)]"
    >
      Fire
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
      <HudLabel className="translate-y-1/2 whitespace-nowrap bg-[var(--plate)] px-2.5 py-1">Whole map</HudLabel>
    </button>
  );
}
