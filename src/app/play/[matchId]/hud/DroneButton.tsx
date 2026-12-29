'use client';

import type { HudDrones } from '../game/droneDesk';
import { HudButton, HudFact } from './ui';

/** How many Drone Teams can launch, one press to aim one at an enemy whatever is selected, and one to go on at the last target. */
export default function DroneButton({ drones, onAim, onAgain }: { drones: HudDrones; onAim: () => void; onAgain: () => void }) {
  const { ready, all, aiming, status, why, again } = drones;
  const usable = aiming || !why;
  return (
    <div role="group" aria-label="Drones" data-keep className="flex gap-0.5">
      {again && !aiming && <HudButton label={again.text} tone="main" onClick={onAgain} aria-label={`${again.text} Send more drones at the same target`} />}
      <HudButton
        icon="fpv_drone"
        label={`Drones ${ready}/${all}`}
        k="I"
        on={aiming}
        off={!usable}
        onClick={onAim}
        data-drones
        aria-label={`Drones: ${ready} of ${all} teams ready. ${status}`}
        title={why ?? 'Press I or click, then click an enemy: the nearest team sends a drone. Right-click or Esc cancels.'}
      >
        {(aiming || !usable) && <HudFact className="text-inherit normal-case">{status}</HudFact>}
      </HudButton>
    </div>
  );
}
