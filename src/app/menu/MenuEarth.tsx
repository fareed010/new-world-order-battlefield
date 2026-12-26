'use client';

import { useRef, useSyncExternalStore } from 'react';
import WarEarth from '@/app/earth/WarEarth';
import { useFeed } from '@/app/home/HomeLive';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { useCampaign } from '@/app/home/useCampaign';
import { battlefieldAt } from '@/config/maps/battlefields';
import { crisisChoice, crisisCountry, crisisOf } from '@/lib/crisis';

const nothing = () => undefined;

/** The real Earth behind the battlefield and campaign panels: a click on it picks what the panel lists. */
export default function MenuEarth({ campaign: touring }: { campaign: boolean }) {
  const { battles } = useFeed();
  const plan = useBattlePlan();
  const campaign = useCampaign();
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="menu-earth">
      <WarEarth
        className="absolute inset-0"
        box={box}
        mode="battlefield"
        nation={plan.nation}
        battlefield={touring ? campaign.chosen.mapId : plan.battlefield}
        rivals={touring ? campaign.rivals : plan.rivals}
        allies={touring ? campaign.allies : undefined}
        stops={touring ? campaign.stops : undefined}
        onNation={plan.chooseNation}
        onBattlefield={touring ? campaign.chooseMap : plan.chooseField}
        battles={battles}
      />
      <div ref={box} className="menu-earth-box" />
    </div>
  );
}

/** The same Earth behind World Crisis: the two sides, and the sea between them. A click on a country takes its side. */
export function CrisisEarth() {
  const choice = useSyncExternalStore(crisisChoice.subscribe, crisisChoice.get, () => crisisChoice.initial);
  const def = crisisOf(choice);
  const box = useRef<HTMLDivElement>(null);
  return (
    <div className="menu-earth">
      <WarEarth
        className="absolute inset-0"
        box={box}
        mode="nation"
        nation={crisisCountry(choice)}
        battlefield={def.mapId}
        facing={battlefieldAt(def.mapId)}
        closed
        rivals={[def.sides[choice.side === 0 ? 1 : 0].countryId]}
        onNation={(id) => {
          const side = def.sides.findIndex((q) => q.countryId === id);
          if (side === 0 || side === 1) crisisChoice.update((c) => ({ ...c, side }));
        }}
        onBattlefield={nothing}
      />
      <div ref={box} className="menu-earth-box" />
    </div>
  );
}
