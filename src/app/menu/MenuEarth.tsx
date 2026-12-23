'use client';

import { useRef } from 'react';
import WarEarth from '@/app/earth/WarEarth';
import { useFeed } from '@/app/home/HomeLive';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { useCampaign } from '@/app/home/useCampaign';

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
