'use client';

import type { EntityId } from '@/shared/types';
import type { HudSnapshot } from './game/controller';
import { Figure, HudFact, HudLabel, clock, edge } from './hud/ui';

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
    <div className="space-y-3 px-4 pb-4">
      {queued.length > 0 && (
        <div role="group" aria-label="Production queues">
          <HudLabel tone="main">Queues</HudLabel>
          <ul className="mt-1 space-y-1.5">
            {queued.map((q) => (
              <li key={q.producerId}>
                <HudFact>{q.producerName}</HudFact>
                <span className="mt-0.5 flex flex-wrap gap-1">
                  {q.items.map((it) => (
                    <span
                      key={it.index}
                      title={`${it.name}${it.owner ? ` · queued by ${it.owner}` : ''}${it.index === 0 ? ' · in production' : ''}`}
                      style={it.isLocal ? edge('var(--cta)') : undefined}
                      className="hud-row inline-flex items-center gap-1.5 pl-3"
                    >
                      <HudLabel tone={it.index === 0 ? undefined : 'dim'} className="max-w-[8rem] truncate">
                        {it.name}
                      </HudLabel>
                      {it.owner && !it.isLocal && <HudFact className="max-w-[5rem] truncate">{it.owner}</HudFact>}
                      <button
                        type="button"
                        disabled={!it.cancellable}
                        onClick={() => onCancel(q.producerId, it.index, it.unitTypeId)}
                        aria-label={`Cancel ${it.name}`}
                        title={it.cancellable ? 'Cancel (refunds what was paid)' : 'Queued by another seat: Premier or President can cancel it'}
                        className="hud-corner h-7 w-7 disabled:cursor-not-allowed pointer-coarse:h-11 pointer-coarse:w-11"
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
          <HudLabel tone="main">Spend log</HudLabel>
          <ol className="mt-1 space-y-1">
            {hud.spendLog.slice(0, 5).map((e) => (
              <li key={e.id} className="flex min-w-0 items-baseline gap-2">
                <HudFact className="shrink-0">{clock(e.atS)}</HudFact>
                <HudLabel tone="dim" className="shrink-0">
                  {e.seatName}
                </HudLabel>
                <HudFact className="truncate text-[var(--text-strong)]">{e.text}</HudFact>
                {e.amount !== null && (
                  <Figure size="s" tone="main" className="ml-auto shrink-0">
                    −${e.amount.toLocaleString('en-US')}
                  </Figure>
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
