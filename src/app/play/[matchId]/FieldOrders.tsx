'use client';

import { useState } from 'react';
import type { HudStructureButton, RadarStatus } from './game/controller';
import { attackOrderText, noYardOrder } from './game/hudText';

/** Shown ahead of every step while the base is on low power. */
const POWER_LOW = 'Power low: build a Power Plant';

/** Units to train before the attack step. */
const ARMY_GOAL = 5;

interface OrdersState {
  owned: (id: string) => number;
  armyCount: number;
  radar: RadarStatus;
}

/** The opening, in order. Structure ids are base structure ids from src/config/structures.ts. */
const STEPS: ReadonlyArray<{ key: string; text: string; why: string; done: (s: OrdersState) => boolean; structure?: string }> = [
  { key: 'power_plant', structure: 'power_plant', text: 'Build a Power Plant', why: 'Everything else needs power.', done: (s) => s.owned('power_plant') > 0 },
  { key: 'refinery', structure: 'refinery', text: 'Build an Ore Refinery', why: 'Its harvester brings in funds.', done: (s) => s.owned('refinery') > 0 },
  { key: 'barracks', structure: 'barracks', text: 'Build a Barracks', why: 'Train infantry to hold ground.', done: (s) => s.owned('barracks') > 0 },
  {
    key: 'gun_turret',
    structure: 'gun_turret',
    text: 'Build a Gun Turret at your base edge',
    why: 'It guards the base on its own: it fires at enemy infantry and light vehicles that come close.',
    done: (s) => s.owned('gun_turret') > 0,
  },
  { key: 'war_factory', structure: 'war_factory', text: 'Build a War Factory', why: 'Tanks win battles.', done: (s) => s.owned('war_factory') > 0 },
  {
    key: 'army',
    text: `Train ${ARMY_GOAL} combat units`,
    why: 'Queue infantry and tanks in the sidebar.',
    done: (s) => s.armyCount >= ARMY_GOAL,
  },
  {
    key: 'power2',
    structure: 'power_plant',
    text: 'Build a second Power Plant',
    why: 'Radar and factories need more power than one plant gives.',
    done: (s) => s.owned('power_plant') >= 2,
  },
  {
    key: 'radar',
    text: 'Build a Radar to switch on the minimap',
    why: 'Without it the minimap stays dark.',
    // Built but unpowered does not count: the minimap is still dark.
    done: (s) => s.radar === 'online',
  },
];

/**
 * Field orders (new commanders only): a small checklist of the opening, ticked from the HUD's
 * owned-structure counts, army size and radar state, then where the enemy is and how to attack.
 * Phones get the current step as one compact line. Hidden once dismissed. No game state of its own.
 */
export default function FieldOrders({
  structures,
  armyCount,
  radar,
  enemyDirection,
  touch,
  simple = false,
  lowPower = false,
  mcv = 'field',
}: {
  structures: readonly HudStructureButton[];
  armyCount: number;
  radar: RadarStatus;
  /** Power use above output: production runs at half speed, defences fire at half rate and the radar is off. */
  lowPower?: boolean;
  enemyDirection: string | null;
  touch: boolean;
  /** Simple controls (desktop): a left-click on the ground already sends the selected units. */
  simple?: boolean;
  /** The nation's MCV: on the field, queued in a factory, or none (for the no-yard advice). */
  mcv?: 'field' | 'queued' | 'none';
}) {
  const [hidden, setHidden] = useState(false);
  /** Phones: tap the order line to show it whole / collapse it (null = default: whole for the final order). */
  const [expandedPref, setExpanded] = useState<boolean | null>(null);
  // A finished step stays finished (losing the Power Plant later must not un-tick the opening).
  const [ticked] = useState(() => new Set<string>());
  const owned = (id: string) => structures.find((s) => s.id === id)?.owned ?? 0;
  const building = (id: string) => (structures.find((s) => s.id === id)?.constructingCount ?? 0) > 0;
  const state: OrdersState = { owned, armyCount, radar };
  const done = STEPS.map((s) => {
    if (s.done(state)) ticked.add(s.key);
    return ticked.has(s.key);
  });
  const next = done.indexOf(false);
  const expanded = expandedPref ?? next === -1;
  if (hidden || structures.length === 0) return null;
  const attack = attackOrderText(enemyDirection, touch, simple);
  // No Construction Yard (sold or lost): nothing can be built until the MCV deploys.
  const noYard = structures.every((s) => s.reason === 'Requires Construction Yard');
  const yardOrder = noYardOrder(mcv, owned('war_factory') > 0 && owned('tech_center') > 0, touch);
  const deploy = yardOrder.long;
  const hint = (i: number) => {
    const s = STEPS[i];
    if (s.structure && noYard) return deploy;
    if (s.structure && building(s.structure)) return 'Under construction…';
    // Shared nation: another seat holds the building role, so this seat cannot pick it.
    const btn = s.structure ? structures.find((x) => x.id === s.structure) : undefined;
    if (btn && !btn.permitted) return `${btn.heldBy ?? 'Another seat builds this'}: it ticks off when they build it.`;
    if (s.structure === 'gun_turret') return `${s.why} Pick it in the sidebar, then ${touch ? 'tap' : 'click'} on the side facing the enemy.`;
    if (s.structure) return `${s.why} Pick it in the sidebar, then ${touch ? 'tap' : 'click'} near your base.`;
    if (s.key === 'army') return `${s.why} ${Math.min(armyCount, ARMY_GOAL)}/${ARMY_GOAL} ready.`;
    if (s.key === 'radar' && radar === 'low_power') return 'Radar is built but unpowered: build a Power Plant.';
    return s.why;
  };
  const hideButton = (
    <button
      type="button"
      onClick={() => setHidden(true)}
      className="-mr-1 min-h-[28px] shrink-0 px-1 pointer-coarse:min-h-10 pointer-coarse:min-w-10 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7b8a99] hover:text-[#e6edf3]"
    >
      Hide<span className="sr-only"> field orders</span>
    </button>
  );
  return (
    <>
      {/* Phones: the current step only, one line. */}
      <section
        aria-label="Field orders"
        className="pointer-events-auto flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-sm border border-[#1f2a36] border-l-2 border-l-[#2dd4bf] bg-[#0d131a]/90 px-2 py-1 text-[11px] leading-snug text-slate-200 sm:hidden"
      >
        <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.18em] text-[#2dd4bf]">Orders</span>
        {/* Tap the line to read it whole (the final attack order does not fit one phone line). */}
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className={`min-w-0 flex-1 text-left pointer-coarse:min-h-10 ${expanded ? 'whitespace-normal' : 'truncate'}`}
        >
          {noYard ? yardOrder.short : lowPower ? POWER_LOW : next === -1 ? attack : STEPS[next].text}
        </button>
        {hideButton}
      </section>
      <section
        aria-labelledby="orders-title"
        className="pointer-events-auto hidden w-[17rem] max-w-[calc(100vw-1.5rem)] shrink-0 rounded-sm border border-[#1f2a36] border-l-2 border-l-[#2dd4bf] bg-[#0d131a]/90 px-3 py-2.5 text-slate-200 sm:block"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="orders-title" className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#2dd4bf]">
            Field orders
          </h2>
          {hideButton}
        </div>
        {lowPower && !noYard && (
          <p role="status" className="mt-1.5 border-l-2 border-[#f2b544] pl-2 text-[12px] font-semibold leading-snug text-[#f2b544]">
            {POWER_LOW}
            <span className="block text-[11px] font-normal text-[#7b8a99]">Production and repairs run at half speed, turrets and emplacements fire at half rate, and the radar is off until power is back.</span>
          </p>
        )}
        <ol className="mt-1.5 flex flex-col gap-1">
          {STEPS.map((s, i) => {
            const ok = done[i];
            const current = i === next;
            return (
              <li key={s.key} className={`flex gap-2 text-[12px] leading-snug ${current && !ok ? 'text-[#e6edf3]' : 'text-[#7b8a99]'}`}>
                <span
                  aria-hidden
                  className={`mt-[3px] flex h-3 w-3 shrink-0 items-center justify-center border text-[9px] ${ok ? 'border-[#2dd4bf] text-[#2dd4bf]' : current ? 'border-[#f2b544]' : 'border-[#2a3846]'}`}
                >
                  {ok ? '✓' : ''}
                </span>
                <span>
                  <span className={ok ? 'line-through decoration-[#2a3846]' : current ? 'font-semibold' : ''}>{s.text}</span>
                  <span className="sr-only">{ok ? ' (done)' : current ? ' (next)' : ''}</span>
                  {current && <span className="block text-[11px] text-[#7b8a99]">{hint(i)}</span>}
                </span>
              </li>
            );
          })}
          {next === -1 && <li className="text-[12px] font-semibold text-[#e6edf3]">{attack}</li>}
        </ol>
      </section>
    </>
  );
}
