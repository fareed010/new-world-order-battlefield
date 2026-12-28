'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { leftHanded } from '@/lib/leftHanded';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import type { HudSnapshot } from '../game/controller';
import { conditionText, showTouchRallyHint } from '../game/hudText';
import { SelectionButtons, CONDITION_TONE, type CommandActions } from './CommandBar';
import PowerRail from './PowerRail';
import SelectionTiles from './SelectionTiles';
import { SHEET_ID } from './BuildSheet';
import { CHAIR_COLUMN_W } from './hudLayout';
import { HudButton, HudFact, HudLabel, PANEL } from './ui';

export interface PhoneDockActions extends Omit<CommandActions, 'onGroup'> {
  onClear: () => void;
  onPower: (id: string) => void;
  onMap: () => void;
  onBuild: () => void;
  /** World Crisis: the talk board stands in the place of Build, the chair's cards are always up. */
  onTalk?: () => void;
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
  step,
  mapOpen,
  map,
  actions: a,
}: {
  hud: HudSnapshot;
  aiming: boolean;
  /** World Crisis on a phone on its side: the cards stand at the left (CHAIR_COLUMN_W), and this in the middle of the row, whose place is kept when there is none. */
  step?: ReactNode;
  mapOpen: boolean;
  map: ReactNode;
  actions: PhoneDockActions;
}) {
  const sel = hud.selection;
  const left = useSyncExternalStore(leftHanded.subscribe, leftHanded.get, () => leftHanded.initial);
  /** No army or base of their own to command: defeated, or a seat with no role left. */
  const observing = hud.localDefeated || hud.seat.spectator;
  const key = 'h-12 max-w-[72px] flex-1 px-0.5 pointer-coarse:h-12';
  const note = sel.lockedUnits > 0 && sel.lockedHeldBy ? sel.lockedHeldBy : showTouchRallyHint(hud) ? 'Tap open ground to set a rally point' : (sel.hint ?? null);
  return (
    <div data-keep className="relative flex w-full flex-col gap-1.5">
      {/* Held sideways it stands beside the notices, so that one more of them does not push the buttons off the screen. */}
      {!aiming && mapOpen && <div className={hud.deck.open ? 'self-end short:self-start' : 'self-end short:absolute short:bottom-full short:right-0 short:mb-1.5'}>{map}</div>}
      {!aiming && !observing && sel.count > 0 && (
        // Held sideways the build cards take half the screen, and what was selected before them waits.
        <section aria-label="Selection" style={step !== undefined ? { position: 'absolute', bottom: '100%', left: CHAIR_COLUMN_W + 6, marginBottom: 6 } : undefined} className={`${PANEL} w-full max-w-[30rem] short:flex short:w-fit short:max-w-full ${hud.deck.open ? 'short:hidden' : ''}`}>
          <div role="status" className="flex h-12 min-w-0 items-center gap-2 pl-2 short:h-auto short:min-h-[52px] short:min-w-[150px]">
            {sel.types.length > 0 && <SelectionTiles sel={sel} onKeep={a.onKeep} narrow />}
            {sel.types.length === 0 && sel.iconId && <HardwareIcon id={sel.iconId} className="h-6 w-11 short:hidden text-[var(--text-strong)]" />}
            {(sel.types.length === 0 || (note && sel.types.length === 1)) && (
              <span className={`min-w-0 flex-1 ${sel.types.length ? 'max-w-[45%] short:hidden' : ''}`}>
                {sel.types.length === 0 && <HudLabel className={note ? 'block truncate' : 'line-clamp-2 leading-[17px]'}>{sel.label || `${sel.count} selected`}</HudLabel>}
                {note && <HudFact className={sel.types.length ? 'line-clamp-2' : 'block truncate'}>{note}</HudFact>}
              </span>
            )}
            {sel.types.length === 0 && sel.condition && <span className={`hud-fact shrink-0 first-letter:uppercase ${CONDITION_TONE[sel.condition]}`}>{conditionText(sel)}</span>}
            <button type="button" onClick={a.onClear} aria-label="Clear selection" className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--text-muted)] active:text-[var(--cta)] short:h-full">
              <span aria-hidden>✕</span>
            </button>
          </div>
          {(sel.building || sel.ownUnits > 0) && (
            <div role="toolbar" aria-label="Commands for the selection" className="flex gap-0.5 p-1 pt-0 short:shrink-0 short:pt-1 [&>button]:flex-1 short:[&>button]:min-w-16 short:[&>button]:flex-none">
              <SelectionButtons hud={hud} actions={a} />
            </div>
          )}
        </section>
      )}
      <div className={`grid gap-1.5 ${left ? 'grid-cols-[auto_minmax(0,1fr)] short:grid-cols-[auto_minmax(0,1fr)_minmax(0,19rem)] short:max-[760px]:grid-cols-[auto_minmax(0,1fr)_minmax(0,15rem)]' : 'grid-cols-[minmax(0,1fr)_auto] short:grid-cols-[minmax(0,19rem)_minmax(0,1fr)_auto] short:max-[760px]:grid-cols-[minmax(0,15rem)_minmax(0,1fr)_auto]'}`}>
        {!observing && !a.onTalk && hud.powers.length > 0 && (
          <div className="col-span-2 short:order-2 short:col-span-1 short:self-end">
            <PowerRail powers={hud.powers} targeting={hud.powerTargeting} onSelect={a.onPower} onExplain={a.onExplain} compact />
          </div>
        )}
        {step !== undefined && <div className="min-w-0 short:order-2">{step}</div>}
        {!aiming && (
          <div role="toolbar" aria-label="Battlefield" className={`flex min-w-0 gap-0.5 ${left ? 'order-3' : 'short:order-1'}`}>
            {hud.localDefeated ? (
              <HudButton label="Go to the fighting" tone="main" onClick={a.onWatchFront} className="h-12 pointer-coarse:h-12" />
            ) : observing ? null : (
              <HudButton stack icon="cmd_army" label="Army" aria-label="Army: select all combat units" onClick={a.onArmy} className={key} />
            )}
            <HudButton stack icon="cmd_base" label="Base" aria-label="Base: look at your base" onClick={a.onBase} className={key} />
            <HudButton stack icon="map" label="Map" on={mapOpen} aria-pressed={mapOpen} onClick={a.onMap} className={key} />
            {a.onPause && hud.canPause && <HudButton stack icon={hud.paused ? 'play' : 'pause'} label={hud.paused ? 'Play' : 'Pause'} on={hud.paused} onClick={a.onPause} className={key} />}
            {a.onChat && <HudButton stack icon="chat" label="Chat" onClick={a.onChat} className={key} />}
            {a.onPing && <HudButton stack icon="ping" label="Ping" on={hud.pingArmed} aria-pressed={hud.pingArmed} aria-label={hud.pingArmed ? 'Cancel the map ping' : 'Ping a spot on the map'} onClick={a.onPing} className={key} />}
          </div>
        )}
        {!aiming && !observing && (
          <HudButton label={a.onTalk ? 'Talk' : 'Build'} tone="main" onClick={a.onTalk ?? a.onBuild} aria-expanded={a.onTalk ? hud.talkOpen : hud.deck.open} aria-controls={a.onTalk ? undefined : SHEET_ID} className={`h-12 w-[96px] text-[24px] pointer-coarse:h-12 ${left ? 'order-2 short:order-1' : 'short:order-3'}`} />
        )}
      </div>
    </div>
  );
}
