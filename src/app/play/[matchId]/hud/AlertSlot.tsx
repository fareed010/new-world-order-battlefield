'use client';

import type { PointerEvent } from 'react';
import type { HudSnapshot } from '../game/controller';
import type { BreakNotice } from '../game/diplomacy';
import { Bar, BarButton } from './Message';
import { Figure, HudLabel, KeyCap, clock } from './ui';

const TONE = { danger: 'err', warn: 'warn', info: 'dim', good: 'main' } as const;

/**
 * Attack warnings, top centre and always in the same place: the most urgent is large with its own
 * "Go there", unless the view is there already; anything else waits in one line under it. An alliance breaking up holds the
 * top line for as long as its notice runs.
 */
export default function AlertSlot({
  alerts,
  breaks,
  spaceId,
  onGo,
  onPointerUp,
  compact = false,
  more = 0,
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
  /** Others that are not shown: a number on the first. */
  more?: number;
  /** The key that goes to an alert, and the alert it goes to (default: Space, spaceId). */
  goKey?: string;
  goId?: number;
}) {
  const others = (i: number) =>
    i === 0 && more > 0 ? (
      <Figure size="s" className="shrink-0">
        +{more}
        <span className="sr-only"> more</span>
      </Figure>
    ) : null;
  return (
    <div role="status" aria-live="polite" className={`flex w-full max-w-[420px] flex-col gap-1 ${compact ? 'items-start short:max-w-[calc(50vw-0.75rem)]' : 'items-center'}`} onPointerUp={onPointerUp}>
      {breaks.map((b) => (
        <Bar key={b.id} tone="warn" lead className="hud-enter w-full">
          <span className="min-w-0 flex-1">
            <span className="block">{b.title}</span>
            <span className="block font-sans text-[13px] font-normal normal-case leading-snug tracking-normal">{b.detail}</span>
          </span>
          {/* Hidden from the live region: it would be read out every second. */}
          <Figure size="l" tone="warn" aria-hidden>
            {clock(b.secondsLeft)}
          </Figure>
        </Bar>
      ))}
      {alerts.map((a, i) => {
        const tone = TONE[a.tone];
        const lead = i === 0 && !(compact && (a.tone === 'info' || a.tone === 'good'));
        const wide = lead ? 'w-full' : '';
        const key = a.id === goId ? goKey : undefined;
        return (
          // Around both forms of it, so that it comes in once and not again when the view gets to its place.
          <div key={a.key} className={`hud-enter ${lead ? 'w-full' : 'max-w-full'}`}>
            {!a.placed || a.here || a.tone === 'info' ? (
              <Bar tone={tone} lead={lead} className={wide}>
                {a.text}
                {others(i)}
              </Bar>
            ) : (
              <BarButton tone={tone} lead={lead} className={`${wide} ${compact ? 'hud-bar-tight' : ''}`} onClick={() => onGo(a.id)} aria-keyshortcuts={key}>
                <span className={`min-w-0 ${compact ? 'grow basis-[9.5rem]' : 'flex-1'}`}>{a.text}</span>
                {others(i)}
                <HudLabel className="flex shrink-0 items-center gap-1.5">
                  Go there
                  {key && <KeyCap k={key} />}
                </HudLabel>
              </BarButton>
            )}
          </div>
        );
      })}
    </div>
  );
}
