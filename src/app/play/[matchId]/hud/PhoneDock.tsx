'use client';

import type { ReactNode } from 'react';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import type { HudSnapshot } from '../game/controller';
import { conditionText, showTouchRallyHint } from '../game/hudText';
import { SelectionButtons, CONDITION_TONE, type CommandActions } from './CommandBar';
import PowerRail from './PowerRail';
import { SHEET_ID } from './BuildSheet';
import { HudButton, PANEL } from './ui';

export interface PhoneDockActions extends Omit<CommandActions, 'onGroup'> {
  onClear: () => void;
  onPower: (id: string) => void;
  onMap: () => void;
  onBuild: () => void;
  /** Skirmish only. */
  onPause?: () => void;
  /** Online only. */
  onChat?: () => void;
  onPing?: () => void;
}

/**
 * The phone's bottom rows. The last row (Army, Base, Map and Build) never changes, so nothing moves
 * under a thumb; the selection's own buttons come and go in the row above it. While a power is being
 * aimed only that power stays.
 */
export default function PhoneDock({
  hud,
  aiming,
  mapOpen,
  map,
  actions: a,
}: {
  hud: HudSnapshot;
  aiming: boolean;
  mapOpen: boolean;
  map: ReactNode;
  actions: PhoneDockActions;
}) {
  const sel = hud.selection;
  /** No army or base of their own to command: defeated, or a seat with no role left. */
  const observing = hud.localDefeated || hud.seat.spectator;
  const key = `${PANEL} h-12 max-w-16 flex-1 flex-col gap-0.5 px-0.5 pointer-coarse:h-12`;
  const note = sel.lockedUnits > 0 && sel.lockedHeldBy ? sel.lockedHeldBy : showTouchRallyHint(hud) ? 'Tap open ground to set a rally point' : (sel.hint ?? (sel.rankName ? `${sel.rankName}, ${sel.kills} kills` : null));
  return (
    <div className="flex w-full flex-col gap-1.5">
      {!aiming && mapOpen && <div className={hud.deck.open ? 'self-end short:self-start' : 'self-end'}>{map}</div>}
      {!aiming && !observing && sel.count > 0 && (
        <section aria-label="Selection" className={`${PANEL} w-full max-w-[30rem] short:flex short:w-fit ${hud.deck.open ? 'short:max-w-[calc(50%-4px)]' : 'short:max-w-full'}`}>
          <div role="status" className="flex h-11 min-w-0 items-center gap-2 pl-2 short:h-auto short:min-h-[52px]">
            {sel.iconId && <HardwareIcon id={sel.iconId} className="h-6 w-11 short:hidden text-[var(--text-strong)]" />}
            <span className="min-w-0 flex-1 leading-[15px]">
              <span className={`text-[13px] font-semibold text-[var(--text-strong)] ${note ? 'block truncate' : 'line-clamp-2'}`}>{sel.label || `${sel.count} selected`}</span>
              {note && <span className="block truncate text-[12px] text-[var(--text-muted)]">{note}</span>}
            </span>
            {sel.condition && <span className={`shrink-0 text-[12px] first-letter:uppercase ${CONDITION_TONE[sel.condition]}`}>{conditionText(sel)}</span>}
            <button type="button" onClick={a.onClear} aria-label="Clear selection" className="flex h-11 w-11 shrink-0 items-center justify-center border-l short:h-full border-[var(--line)] text-[var(--text-muted)]">
              <span aria-hidden>✕</span>
            </button>
          </div>
          {(sel.building || sel.ownUnits > 0) && (
            <div role="toolbar" aria-label="Commands for the selection" className="flex gap-1 border-t border-[var(--line)] p-1 short:shrink-0 short:border-l short:border-t-0 [&>button]:flex-1 short:[&>button]:flex-none">
              <SelectionButtons hud={hud} actions={a} />
            </div>
          )}
        </section>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5 short:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_auto]">
        {!observing && hud.powers.length > 0 && (
          <div className="col-span-2 short:order-2 short:col-span-1 short:self-end">
            <PowerRail powers={hud.powers} targeting={hud.powerTargeting} onSelect={a.onPower} onExplain={a.onExplain} compact />
          </div>
        )}
        {!aiming && (
          <div role="toolbar" aria-label="Battlefield" className="flex min-w-0 gap-1 short:order-1">
            {hud.localDefeated ? (
              <HudButton label="Go to the fighting" tone="main" onClick={a.onWatchFront} className={`${PANEL} h-12 pointer-coarse:h-12`} />
            ) : observing ? null : (
              <HudButton icon="cmd_army" label="Army" aria-label="Army: select all combat units" onClick={a.onArmy} className={key} />
            )}
            <HudButton icon="cmd_base" label="Base" aria-label="Base: look at your base" onClick={a.onBase} className={key} />
            <HudButton icon="map" label="Map" on={mapOpen} aria-pressed={mapOpen} onClick={a.onMap} className={key} />
            {a.onPause && hud.canPause && <HudButton icon={hud.paused ? 'play' : 'pause'} label={hud.paused ? 'Play' : 'Pause'} on={hud.paused} onClick={a.onPause} className={key} />}
            {a.onChat && <HudButton icon="chat" label="Chat" onClick={a.onChat} className={key} />}
            {a.onPing && <HudButton icon="ping" label="Ping" on={hud.pingArmed} aria-pressed={hud.pingArmed} aria-label={hud.pingArmed ? 'Cancel the map ping' : 'Ping a spot on the map'} onClick={a.onPing} className={key} />}
          </div>
        )}
        {!aiming && !observing && (
          <button
            type="button"
            onClick={a.onBuild}
            aria-expanded={hud.deck.open}
            aria-controls={SHEET_ID}
            className="pointer-events-auto h-12 w-[92px] bg-[var(--cta)] text-[16px] font-semibold text-[var(--on-cta)] short:order-3"
          >
            Build
          </button>
        )}
      </div>
    </div>
  );
}
