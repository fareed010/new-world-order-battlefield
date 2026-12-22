'use client';

import { useRef, type PointerEvent } from 'react';
import type { HudSnapshot } from '../game/controller';
import { SQUAD_ORDERS } from '../game/squad';
import type { ViewControl } from '../game/viewControl';

const STICK_R = 58;
const KNOB_R = 26;
const ROUND = 'pointer-events-auto flex touch-none select-none items-center justify-center rounded-full border bg-black/45 font-semibold text-[var(--text-strong)] active:bg-black/70';
const FLAT = `${ROUND.replace(' rounded-full', '')} h-11 px-3.5 text-[13px]`;

/** Driving by thumb: a stick on the left, fire, sight and ability on the right, the squad and the next unit above the stick. The rest of the screen turns the view. */
export default function TouchDrive({ view, views, onBuild }: { view: NonNullable<HudSnapshot['view']>; views: ViewControl; onBuild: () => void }) {
  const knob = useRef<HTMLDivElement>(null);
  const stick = useRef<number | null>(null);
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
    <div className="pointer-events-none absolute inset-x-5 bottom-6 z-20 flex items-end justify-between">
      <div
        role="application"
        aria-label="Drive"
        className="pointer-events-auto relative flex touch-none items-center justify-center rounded-full border border-white/35 bg-black/35"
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
        <div ref={knob} className="rounded-full border border-white/60 bg-white/25" style={{ width: KNOB_R * 2, height: KNOB_R * 2 }} />
      </div>
      {view.armed && (
        <div className="flex items-end gap-3">
          <button type="button" onClick={() => views.useAbility()} className={`${ROUND} h-14 w-14 border-white/40 text-[13px]`}>
            Ability
          </button>
          <button type="button" aria-pressed={view.sight} onClick={() => views.toggleSight()} className={`${ROUND} h-14 w-14 text-[13px] ${view.sight ? 'border-[var(--accent)]' : 'border-white/40'}`}>
            Sight
          </button>
          <button
            type="button"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              views.setTrigger(true);
            }}
            onPointerUp={() => views.setTrigger(false)}
            onPointerCancel={() => views.setTrigger(false)}
            className={`${ROUND} h-[84px] w-[84px] border-[#ff6b5e] text-[15px]`}
          >
            Fire
          </button>
        </div>
      )}
      <div className="absolute -top-14 left-0 flex gap-2">
        <button type="button" onClick={() => views.next()} className={`${FLAT} border-white/40`}>
          Next unit
        </button>
        <button type="button" onClick={onBuild} className={`${FLAT} border-[var(--cta)] text-[var(--cta)]`}>
          Build
        </button>
      </div>
      {view.squad.count > 0 && (
        <div role="group" aria-label={`Squad of ${view.squad.count}`} className="absolute -top-[108px] left-0 flex gap-2 short:-top-12 short:left-auto short:right-0">
          {SQUAD_ORDERS.map((o) => (
            <button key={o.order} type="button" aria-label={`Squad: ${o.label}`} aria-pressed={view.squad.order === o.order} onClick={() => views.command(o.order)} className={`${FLAT} ${view.squad.order === o.order ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-white/40'}`}>
              {o.short}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
