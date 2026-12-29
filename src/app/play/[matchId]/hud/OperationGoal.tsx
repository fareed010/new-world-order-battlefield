'use client';

import { CAMPAIGN } from '@/config/campaign';
import { BASE_STRUCTURES } from '@/config/structures';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { GameController } from '../game/controller';
import { goalProgress, goalShare, nextGoalSite, starLeft } from '../game/operationGoal';
import { HudButton, HudFact, HudLabel, Meter, STRIP, edge } from './ui';

/** The operation's name, its goal and how far it is, for as long as the battle lasts. */
export default function OperationGoal({ campaignId, ctrl, riding = false, onDone }: { campaignId: string; ctrl: GameController; riding?: boolean; onDone?: () => void }) {
  const op = CAMPAIGN.find((o) => o.id === campaignId);
  if (!op) return null;
  const status = ctrl.sim.objectiveStatus;
  const share = status && goalShare(status);
  const starText = starLeft(op, ctrl.sim.tick);
  const star = starText && (
    <span className="text-[var(--text)]">
      <span aria-hidden className="text-[var(--cta)]">
        ★{' '}
      </span>
      <span className="sr-only">Star: </span>
      {starText}
    </span>
  );
  if (riding) {
    return (
      <p data-hud="operation" data-keep style={edge('var(--cta)')} className={`${STRIP} pointer-events-none w-fit max-w-[19rem] py-1.5 pl-6 pr-5 text-[13px] leading-snug`}>
        <span className="block font-semibold text-[var(--text-strong)]">{op.objective}</span>
        <span className="flex flex-wrap items-baseline gap-x-3">
          {status && <HudFact className="text-[17px]">{goalProgress(status)}</HudFact>}
          {star}
        </span>
      </p>
    );
  }
  const site = nextGoalSite(ctrl.sim, ctrl.localNationId);
  return (
    <section
      aria-label="Operation"
      data-hud="operation"
      data-keep
      style={edge('var(--cta)')}
      className={`${STRIP} w-[19rem] max-w-[calc(100vw-1rem)] py-2 pl-7 pr-5 text-[13px] leading-snug`}
    >
      <h2>
        <HudLabel tone="main">Operation {op.codename}</HudLabel>
      </h2>
      <p className="text-[var(--text-strong)]">{op.objective}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-3">
        {status && <HudFact className="text-[17px]">{goalProgress(status)}</HudFact>}
        {star}
      </p>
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
