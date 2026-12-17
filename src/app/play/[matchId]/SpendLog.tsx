'use client';

import type { EntityId } from '@/shared/types';
import type { HudSnapshot } from './game/controller';

/**
 * Shared-nation ledger (backlog M3.4, design (i) "SpendLog" and "Production queue cancel"): who
 * spent the nation's credits on what, and every queued unit with the seat that queued it. ✕ cancels
 * an item the local seat may cancel (its own, or any as Premier / President); others are dimmed.
 */
export default function SpendLog({
  hud,
  onCancel,
}: {
  hud: HudSnapshot;
  onCancel: (producerId: EntityId, index: number, unitTypeId: string) => void;
}) {
  const queued = hud.queues.filter((q) => q.items.length > 0);
  if (!hud.spendLog.length && !queued.length) return null;
  return (
    <div className="space-y-1.5 border-b border-slate-700/80 px-3 py-1.5">
      {queued.length > 0 && (
        <div role="group" aria-label="Production queues">
          <div className="font-mono text-[9px] uppercase tracking-widest text-slate-400">Queues</div>
          <ul className="mt-0.5 space-y-0.5">
            {queued.map((q) => (
              <li key={q.producerId} className="font-mono text-[10px]">
                <span className="text-slate-400">{q.producerName}</span>
                <span className="mt-0.5 flex flex-wrap gap-1">
                  {q.items.map((it) => (
                    <span
                      key={it.index}
                      title={`${it.name}${it.owner ? ` · queued by ${it.owner}` : ''}${it.index === 0 ? ' · in production' : ''}`}
                      className={`inline-flex items-center gap-1 rounded-sm border px-1 ${
                        it.isLocal ? 'border-[#f2b544]/50 text-[#f2b544]' : 'border-slate-700 text-slate-300'
                      } ${it.index === 0 ? 'bg-white/5' : ''}`}
                    >
                      <span className="max-w-[6.5rem] truncate">{it.name}</span>
                      {it.owner && !it.isLocal && <span className="max-w-[4rem] truncate text-slate-400">{it.owner}</span>}
                      <button
                        type="button"
                        disabled={!it.cancellable}
                        onClick={() => onCancel(q.producerId, it.index, it.unitTypeId)}
                        aria-label={`Cancel ${it.name}`}
                        title={it.cancellable ? 'Cancel (refunds what was paid)' : 'Queued by another seat: Premier or President can cancel it'}
                        className="leading-none text-slate-400 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-slate-400"
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hud.spendLog.length > 0 && (
        <div role="group" aria-label="Spend log">
          <div className="font-mono text-[9px] uppercase tracking-widest text-slate-400">Spend log</div>
          <ol className="mt-0.5 space-y-px">
            {hud.spendLog.slice(0, 5).map((e) => (
              <li key={e.id} className="flex min-w-0 items-baseline gap-1.5 font-mono text-[10px] text-slate-300">
                <span className="shrink-0 tabular-nums text-slate-400">{Math.floor(e.atS / 60)}:{String(e.atS % 60).padStart(2, '0')}</span>
                <span className="shrink-0 text-sky-300">{e.seatName}</span>
                <span className="truncate">{e.text}</span>
                {e.amount !== null && <span className="ml-auto shrink-0 tabular-nums text-amber-300">−${e.amount.toLocaleString('en-US')}</span>}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
