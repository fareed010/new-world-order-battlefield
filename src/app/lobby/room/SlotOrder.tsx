'use client';

import SlotGlyph from '@/app/components/SlotGlyph';
import type { CountryId } from '@/shared/types';
import { countryName } from '../model';
import Stencil from '../ui/Stencil';
import AnchoredError from '../ui/AnchoredError';
import { announce } from '../ui/LiveRegion';

/** Host: reorder the joined nations' spawn slots. */
export default function SlotOrder({
  nations,
  onReorder,
  disabled,
}: {
  nations: Array<{ countryId: CountryId; slot: number; seats: number }>;
  onReorder: (order: CountryId[]) => void;
  disabled?: boolean;
}) {
  const ids = nations.map((n) => n.countryId);
  const slots = nations.map((n) => n.slot);
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= ids.length || disabled) return;
    const next = [...ids];
    [next[i], next[j]] = [next[j], next[i]];
    onReorder(next);
    announce(`${countryName(ids[i])} moved to slot ${slots[j] + 1}. Affected commanders were unreadied.`);
    requestAnimationFrame(() => document.getElementById(`move-${ids[i]}-${d < 0 ? 'up' : 'down'}`)?.focus());
  };
  const btn =
    'group relative flex h-11 w-11 items-center justify-center rounded-md border border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text-strong)] hover:border-[var(--accent)] aria-disabled:cursor-not-allowed aria-disabled:opacity-40';
  return (
    <div className="flex flex-col gap-2">
      <Stencil as="h3">Slot order</Stencil>
      {nations.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">Slots appear when nations are joined.</p>
      ) : (
        <ol id="host-reorder" className="flex flex-col gap-1.5">
          {nations.map((n, i) => (
            <li key={n.countryId} className="flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--panel-raised)] px-2 py-1">
              <SlotGlyph slot={n.slot} label={`Slot ${n.slot + 1}`} />
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">{n.slot + 1}</span>
              <span className="min-w-0 flex-1 truncate text-sm text-[var(--text-strong)]">{countryName(n.countryId)}</span>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">{n.seats}×</span>
              <button type="button" id={`move-${n.countryId}-up`} className={btn} aria-disabled={i === 0 || disabled || undefined} onClick={() => move(i, -1)}>
                <span aria-hidden>↑</span>
                <span className="sr-only">Move {countryName(n.countryId)} up</span>
              </button>
              <button
                type="button"
                id={`move-${n.countryId}-down`}
                className={btn}
                aria-disabled={i === nations.length - 1 || disabled || undefined}
                onClick={() => move(i, 1)}
              >
                <span aria-hidden>↓</span>
                <span className="sr-only">Move {countryName(n.countryId)} down</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <AnchoredError anchor="host-reorder" />
    </div>
  );
}
