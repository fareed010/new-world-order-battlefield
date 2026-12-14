'use client';

import { useState } from 'react';
import type { HudStructureButton } from './game/controller';

/** The opening build, in order. Ids are base structure ids from src/config/structures.ts. */
const STEPS: ReadonlyArray<{ id: string; text: string; why: string }> = [
  { id: 'power_plant', text: 'Build a Power Plant', why: 'Everything else needs power.' },
  { id: 'refinery', text: 'Build an Ore Refinery', why: 'Its harvester brings in funds.' },
  { id: 'barracks', text: 'Build a Barracks', why: 'Train infantry to hold ground.' },
  { id: 'war_factory', text: 'Build a War Factory', why: 'Tanks win battles.' },
];

/**
 * Field orders (new commanders only): a small checklist of the opening build, ticked from the HUD's
 * owned-structure counts, then the attack hint. Hidden once dismissed or when every step is done.
 * Squared hairline panel; no game state of its own.
 */
export default function FieldOrders({ structures }: { structures: readonly HudStructureButton[] }) {
  const [hidden, setHidden] = useState(false);
  const owned = (id: string) => structures.find((s) => s.id === id)?.owned ?? 0;
  const building = (id: string) => (structures.find((s) => s.id === id)?.constructingCount ?? 0) > 0;
  const done = STEPS.map((s) => owned(s.id) > 0);
  const next = done.indexOf(false);
  if (hidden || structures.length === 0) return null;
  return (
    <section
      aria-labelledby="orders-title"
      className="pointer-events-auto absolute left-3 top-14 hidden sm:block w-[min(17rem,calc(100%-1.5rem))] rounded-sm border border-[#1f2a36] border-l-2 border-l-[#2dd4bf] bg-[#0d131a]/90 px-3 py-2.5 text-slate-200"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="orders-title" className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#2dd4bf]">
          Field orders
        </h2>
        <button
          type="button"
          onClick={() => setHidden(true)}
          className="-mr-1 min-h-[28px] px-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#7b8a99] hover:text-[#e6edf3]"
        >
          Hide<span className="sr-only"> field orders</span>
        </button>
      </div>
      <ol className="mt-1.5 flex flex-col gap-1">
        {STEPS.map((s, i) => {
          const ok = done[i];
          const current = i === next;
          return (
            <li key={s.id} className={`flex gap-2 text-[12px] leading-snug ${ok ? 'text-[#7b8a99]' : current ? 'text-[#e6edf3]' : 'text-[#7b8a99]'}`}>
              <span aria-hidden className={`mt-[3px] flex h-3 w-3 shrink-0 items-center justify-center border text-[9px] ${ok ? 'border-[#2dd4bf] text-[#2dd4bf]' : current ? 'border-[#f2b544]' : 'border-[#2a3846]'}`}>
                {ok ? '✓' : ''}
              </span>
              <span>
                <span className={ok ? 'line-through decoration-[#2a3846]' : current ? 'font-semibold' : ''}>{s.text}</span>
                <span className="sr-only">{ok ? ' (done)' : current ? ' (next)' : ''}</span>
                {current && <span className="block text-[11px] text-[#7b8a99]">{building(s.id) ? 'Under construction…' : `${s.why} Pick it in the sidebar, then click near your base.`}</span>}
              </span>
            </li>
          );
        })}
        {next === -1 && (
          <li className="text-[12px] font-semibold text-[#e6edf3]">
            Select units (drag a box), then right-click an enemy to attack, or press G and click the ground to attack-move.
          </li>
        )}
      </ol>
    </section>
  );
}
