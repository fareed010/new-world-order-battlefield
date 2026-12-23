'use client';

import type { ReactNode } from 'react';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import type { HudSnapshot } from '../game/controller';
import { conditionText } from '../game/hudText';
import { useArmedConfirm } from '../useArmedConfirm';
import { useArmyKey } from '../useArmyKey';
import { HudButton, PANEL } from './ui';

export const CONDITION_TONE = { healthy: 'text-[var(--ok)]', building: 'text-[var(--accent)]', damaged: 'text-[var(--warn)]', critical: 'text-[var(--err)]' } as const;
const SELL_CONFIRM_S = 4;

export interface SelectionActions {
  onMove: () => void;
  onAttackMove: () => void;
  onStop: () => void;
  onDeploy: () => void;
  onUnload: () => void;
  onRepair: () => void;
  onSell: () => void;
  onTool: (mode: 'repair' | 'sell') => void;
  onExplain: (text: string) => void;
}

export interface CommandActions extends SelectionActions {
  onGroup: (n: number) => void;
  onArmy: () => void;
  onBase: () => void;
  onWatchFront: () => void;
}

/** What the selection can do; with nothing selected, the repair and sell tools. */
export function SelectionButtons({ hud, actions: a }: { hud: HudSnapshot; actions: SelectionActions }) {
  const sel = hud.selection;
  const b = sel.building;
  const sellConfirm = useArmedConfirm(SELL_CONFIRM_S, !!b && !b.sell.heldBy);
  const held = (label: string, icon: string, why: string) => <HudButton icon={icon} label={label} off title={why} onClick={() => a.onExplain(why)} />;
  return (
    <>
      {b ? (
        <>
          {b.repair.heldBy ? held('Repair', 'cmd_repair', b.repair.heldBy) : <HudButton icon="cmd_repair" label={b.repair.active ? 'Stop repair' : b.repair.label} on={b.repair.active} off={!b.repair.enabled} onClick={() => (b.repair.enabled ? a.onRepair() : a.onExplain(b.repair.label))} title="Repairs cost credits" />}
          {b.sell.heldBy ? (
            held('Sell', 'cmd_sell', b.sell.heldBy)
          ) : (
            <HudButton
              icon="cmd_sell"
              label={sellConfirm.armed ? 'Sure? Sell' : b.sell.label.split(' · ')[0]}
              tone={sellConfirm.armed ? 'danger' : 'plain'}
              title={b.sell.label}
              onClick={() => {
                if (!sellConfirm.armed) return sellConfirm.arm();
                sellConfirm.disarm();
                a.onSell();
              }}
            />
          )}
        </>
      ) : sel.ownUnits > 0 ? (
        <>
          <HudButton icon="cmd_move" label="Move" on={hud.moveArmed} onClick={a.onMove} title="Go there without stopping to fight: click a spot next" />
          <HudButton icon="cmd_attack" label="Attack" k="G" on={hud.attackMoveArmed} off={!sel.canAttackMove} onClick={a.onAttackMove} title="Go there and fight whatever is on the way: click a spot next (G)" />
          <HudButton icon="cmd_stop" label="Stop" k="X" onClick={a.onStop} title="Hold position (X)" />
          {sel.canDeploy && <HudButton icon="cmd_deploy" label="Deploy" k="F" tone="main" onClick={a.onDeploy} title="Unpack into a Construction Yard (F)" />}
          {sel.canUnload && <HudButton icon="cmd_unload" label="Unload" k="U" tone="main" onClick={a.onUnload} title="Put passengers ashore within 2 tiles (U)" />}
        </>
      ) : (
        <>
          {hud.tools.repair ? held('Repair', 'cmd_repair', hud.tools.repair) : <HudButton icon="cmd_repair" label="Repair" k="R" on={hud.cursorMode === 'repair'} onClick={() => a.onTool('repair')} title="Click damaged buildings to repair them (R)" />}
          {hud.tools.sell ? held('Sell', 'cmd_sell', hud.tools.sell) : <HudButton icon="cmd_sell" label="Sell" k="N" on={hud.cursorMode === 'sell'} onClick={() => a.onTool('sell')} title="Click buildings to sell them (N)" />}
        </>
      )}
      {!sel.canDeploy && sel.deployHeldBy && held('Deploy', 'cmd_deploy', sel.deployHeldBy)}
      {!sel.canUnload && sel.unloadHeldBy && held('Unload', 'cmd_unload', sel.unloadHeldBy)}
    </>
  );
}

/**
 * What is selected and what it can do, as words with their keys. The last two buttons (Army, Base)
 * never move. `orders` is the next-step line above them.
 */
export default function CommandBar({ hud, orders, actions: a }: { hud: HudSnapshot; orders?: ReactNode; actions: CommandActions }) {
  const armyKey = useArmyKey();
  const sel = hud.selection;
  if (hud.localDefeated || hud.phase === 'finished') {
    return (
      <section aria-label="Observing" className={`${PANEL} flex items-center gap-3 p-3 text-[13px] leading-[18px]`}>
        <p className="min-w-0 flex-1">{hud.phase === 'finished' ? 'Battle over. Click the minimap to look over the battlefield.' : 'Your nation has fallen. Click the minimap to watch the rest of the battle.'}</p>
        {hud.phase !== 'finished' && <HudButton label="Go to the fighting" tone="main" onClick={a.onWatchFront} />}
      </section>
    );
  }
  const info = sel.lockedUnits > 0 && sel.lockedHeldBy ? `For info only. ${sel.lockedHeldBy}` : (sel.hint ?? null);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {hud.groups.length > 0 && (
        <div role="group" aria-label="Control groups" className="flex flex-wrap gap-1">
          {hud.groups.map((g) => (
            <button
              key={g.n}
              type="button"
              onClick={() => a.onGroup(g.n)}
              aria-pressed={g.selected}
              title={`Group ${g.n}: ${g.count}, mostly ${g.name}. Press ${g.n} to select, twice to look.`}
              className={`${PANEL} flex h-7 items-center gap-1.5 px-1.5 text-[12px] pointer-coarse:h-11 ${g.selected ? 'border-[var(--accent)] text-[var(--text-strong)]' : 'border-[var(--line-strong)] hover:bg-[var(--panel-raised)]'}`}
            >
              <span className="font-mono font-semibold text-[var(--accent)]">{g.n}</span>
              {g.iconId && <HardwareIcon id={g.iconId} className="h-3.5 w-7" />}
              <span className="font-mono tabular-nums">{g.count}</span>
            </button>
          ))}
        </div>
      )}
      {/* The orders and their buttons stand on the bottom edge: what is selected opens above them and never moves them. */}
      <section aria-label="Commands" className={`${PANEL} relative`}>
        <div className={`${sel.count || info ? 'flex' : 'hidden'} h-[50px] items-center gap-3 overflow-hidden border-b border-[var(--line)] px-2.5`}>
          {sel.iconId && <HardwareIcon id={sel.iconId} className="h-7 w-14 text-[var(--text-strong)]" />}
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className={`truncate text-[14px] font-semibold ${sel.count ? 'text-[var(--text-strong)]' : 'text-[var(--text-muted)]'}`} title={sel.label || undefined}>
                {sel.label || 'Nothing selected'}
              </span>
              {sel.condition && <span className={`shrink-0 text-[12px] first-letter:uppercase ${CONDITION_TONE[sel.condition]}`}>{conditionText(sel)}</span>}
              {sel.rankName && (
                <span className="shrink-0 text-[12px] text-[var(--text-muted)]">
                  {sel.rankName}, {sel.kills} {sel.kills === 1 ? 'kill' : 'kills'}
                </span>
              )}
            </div>
            {info && (
              <div className="truncate text-[12px] leading-[16px] text-[var(--text-muted)]" title={info}>
                {info}
              </div>
            )}
          </div>
        </div>
        {orders && <div>{orders}</div>}
        <div role="toolbar" aria-label="Commands for the selection" className="flex gap-1 border-t border-[var(--line)] p-1.5 [&>button]:h-[46px] [&>button]:flex-1 [&>button]:flex-col [&>button]:gap-0.5 [&>button]:px-1">
          <SelectionButtons hud={hud} actions={a} />
          <HudButton icon="cmd_army" label="Army" k={armyKey} onClick={a.onArmy} title={`Select every combat unit (${armyKey})`} />
          <HudButton icon="cmd_base" label="Base" k="H" onClick={a.onBase} title="Look at your base (H)" />
        </div>
      </section>
    </div>
  );
}
