'use client';

import { CAMPAIGN } from '@/config/campaign';
import { BASE_STRUCTURES } from '@/config/structures';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { GameController } from '../game/controller';
import { goalProgress, goalShare } from '../game/operationGoal';
import { HudButton, HudFact, HudLabel, Meter, STRIP, edge } from './ui';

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
      <p data-hud="operation" style={edge('var(--cta)')} className={`${STRIP} pointer-events-none w-fit max-w-[19rem] py-1.5 pl-6 pr-5 text-[13px] leading-snug`}>
        <span className="block font-semibold text-[var(--text-strong)]">{op.objective}</span>
        {status && <HudFact className="text-[17px]">{goalProgress(status)}</HudFact>}
      </p>
    );
  }
  const held = status?.goal.kind === 'hold' ? status.goal.structureId : null;
  const site = held ? nextSite(ctrl, held) : null;
  return (
    <section
      aria-label="Operation"
      data-hud="operation"
      style={edge('var(--cta)')}
      className={`${STRIP} w-[19rem] max-w-[calc(100vw-1rem)] py-2 pl-7 pr-5 text-[13px] leading-snug`}
    >
      <h2>
        <HudLabel tone="main">Operation {op.codename}</HudLabel>
      </h2>
      <p className="text-[var(--text-strong)]">{op.objective}</p>
      {status && <HudFact className="mt-1 block text-[17px]">{goalProgress(status)}</HudFact>}
      {share !== null && <Meter share={share} className="mt-1 w-full" />}
      {site && (
        <p className="mt-1.5 flex gap-0.5">
          <HudButton
            label="Send army"
            tone="main"
            className="h-8"
            onClick={() => {
              ctrl.takeGoalSite(site);
              onDone?.();
            }}
          />
          <HudButton
            label="Show me"
            className="h-8"
            onClick={() => {
              ctrl.showGoalSite({ x: Math.floor(site.x / SUBTILES_PER_TILE), y: Math.floor(site.y / SUBTILES_PER_TILE) }, BASE_STRUCTURES[site.typeId as keyof typeof BASE_STRUCTURES].name);
              onDone?.();
            }}
          />
        </p>
      )}
    </section>
  );
}
