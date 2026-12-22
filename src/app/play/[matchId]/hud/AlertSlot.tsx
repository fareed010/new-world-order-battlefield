'use client';

import type { PointerEvent } from 'react';
import type { HudSnapshot } from '../game/controller';
import type { BreakNotice } from '../game/diplomacy';
import { clock } from './ui';

const TONE = {
  danger: 'border-[var(--err)] bg-[color-mix(in_srgb,var(--err)_22%,var(--panel-solid))] text-[var(--text-strong)]',
  warn: 'border-[var(--warn)] bg-[color-mix(in_srgb,var(--warn)_16%,var(--panel-solid))] text-[var(--text-strong)]',
  info: 'border-[var(--line)] bg-[var(--panel)] text-[var(--text)]',
} as const;

/**
 * Attack warnings, top centre and always in the same place: the most urgent is large with its own
 * "Go there"; anything else waits in one line under it. An alliance breaking up holds the top line for
 * as long as its notice runs.
 */
export default function AlertSlot({
  alerts,
  breaks,
  spaceId,
  onGo,
  onPointerUp,
  compact = false,
  goKey = 'Space',
  goId = spaceId,
}: {
  alerts: HudSnapshot['alerts'];
  breaks: BreakNotice[];
  /** The alert the Space key jumps to. */
  spaceId?: number;
  onGo: (id: number) => void;
  onPointerUp?: (e: PointerEvent) => void;
  /** Phones: on the left, and only a warning is large. */
  compact?: boolean;
  /** The key that goes to an alert, and the alert it goes to (default: Space, spaceId). */
  goKey?: string;
  goId?: number;
}) {
  return (
    <div role="status" aria-live="polite" className={`flex w-full max-w-[420px] flex-col gap-1 ${compact ? 'items-start short:max-w-[calc(50vw-0.75rem)]' : 'items-center'}`} onPointerUp={onPointerUp}>
      {breaks.map((b) => (
        <div key={b.id} className="flex w-full items-center gap-3 border border-[var(--warn)] bg-[color-mix(in_srgb,var(--warn)_18%,var(--panel-solid))] px-3 py-1.5 leading-tight">
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-[var(--text-strong)]">{b.title}</span>
            <span className="block text-[12px] text-[var(--text)]">{b.detail}</span>
          </span>
          {/* Hidden from the live region: it would be read out every second. */}
          <span aria-hidden className="shrink-0 font-mono text-[20px] font-semibold tabular-nums text-[var(--warn)]">
            {clock(b.secondsLeft)}
          </span>
        </div>
      ))}
      {alerts.map((a, i) => {
        const lead = i === 0 && !(compact && a.tone === 'info');
        const size = lead ? 'min-h-10 w-full px-3 text-[15px] font-semibold' : 'min-h-7 px-2.5 text-[12px] pointer-coarse:min-h-10';
        const cls = `flex items-center gap-3 border text-left leading-tight ${size} ${TONE[a.tone === 'danger' || a.tone === 'warn' ? a.tone : 'info']}`;
        if (!a.placed || a.tone === 'info')
          return (
            <div key={a.id} className={cls}>
              {a.text}
            </div>
          );
        return (
          <button key={a.id} type="button" onClick={() => onGo(a.id)} className={`${cls} pointer-events-auto hover:brightness-125`}>
            <span className="min-w-0 flex-1">{a.text}</span>
            <span className="shrink-0 text-[12px] font-medium underline underline-offset-2">Go there{a.id === goId && <span className="pointer-coarse:hidden"> ({goKey})</span>}</span>
          </button>
        );
      })}
    </div>
  );
}
