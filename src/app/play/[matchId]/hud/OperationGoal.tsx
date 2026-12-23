'use client';

import { CAMPAIGN } from '@/config/campaign';
import { BASE_STRUCTURES } from '@/config/structures';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { GameController } from '../game/controller';
import { goalProgress, goalShare } from '../game/operationGoal';

/** The building to take next: the one nearest the player's start that no friend holds. */
function nextSite({ sim, localNationId }: GameController, typeId: string) {
  const me = sim.findPlayer(localNationId);
  if (!me) return null;
  const away = (e: { x: number; y: number }) => Math.hypot(e.x / SUBTILES_PER_TILE - me.spawn.x, e.y / SUBTILES_PER_TILE - me.spawn.y);
  return sim.state.entities.filter((e) => e.typeId === typeId && e.hp > 0 && !sim.isAllied(e.ownerId, me.id)).sort((a, b) => away(a) - away(b))[0] ?? null;
}

/** The operation's name, its goal and how far it is, for as long as the battle lasts. */
export default function OperationGoal({ campaignId, ctrl, riding = false, onDone }: { campaignId: string; ctrl: GameController; riding?: boolean; onDone?: () => void }) {
  const op = CAMPAIGN.find((o) => o.id === campaignId);
  if (!op) return null;
  const status = ctrl.sim.objectiveStatus;
  const share = status && goalShare(status);
  if (riding) {
    return (
      <p data-hud="operation" className="pointer-events-none w-fit max-w-[17rem] border-l-2 border-l-[#ff5238] bg-black/70 px-2.5 py-1 text-[12px] leading-snug text-[var(--text)]">
        <span className="font-semibold text-[var(--text-strong)]">{op.objective}</span>
        {status && <span className="block tabular-nums">{goalProgress(status)}</span>}
      </p>
    );
  }
  const held = status?.goal.kind === 'hold' ? status.goal.structureId : null;
  const site = held ? nextSite(ctrl, held) : null;
  return (
    <section
      aria-label="Operation"
      data-hud="operation"
      className="pointer-events-auto w-[17rem] max-w-[calc(100vw-1rem)] border border-[var(--line)] border-l-2 border-l-[#ff5238] bg-[var(--panel)] px-2.5 py-1.5 text-[13px] leading-snug"
    >
      <h2 className="font-semibold text-[var(--text-strong)]">Operation {op.codename}</h2>
      <p className="text-[var(--text)]">{op.objective}</p>
      {status && (
        <p className="mt-0.5 flex flex-wrap items-center justify-between gap-x-2 tabular-nums text-[var(--text-muted)]">
          <span className="whitespace-nowrap">{goalProgress(status)}</span>
          {site && (
            <span className="ml-auto flex shrink-0 gap-2">
              <button
                type="button"
                className="min-h-6 px-1 font-semibold text-[var(--accent)] underline-offset-4 hover:underline pointer-coarse:min-h-11"
                onClick={() => {
                  ctrl.takeGoalSite(site);
                  onDone?.();
                }}
              >
                Send army
              </button>
              <button
                type="button"
                className="min-h-6 shrink-0 px-1 text-[var(--accent)] underline-offset-4 hover:underline pointer-coarse:min-h-11"
                onClick={() => {
                  ctrl.showGoalSite({ x: Math.floor(site.x / SUBTILES_PER_TILE), y: Math.floor(site.y / SUBTILES_PER_TILE) }, BASE_STRUCTURES[site.typeId as keyof typeof BASE_STRUCTURES].name);
                  onDone?.();
                }}
              >
                Show me
              </button>
            </span>
          )}
        </p>
      )}
      {share !== null && (
        <div aria-hidden className="mt-1 h-1 bg-white/15">
          <div className="h-full bg-[#ff5238]" style={{ width: `${share * 100}%` }} />
        </div>
      )}
    </section>
  );
}
