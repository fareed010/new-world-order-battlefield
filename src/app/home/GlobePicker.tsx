'use client';

import { useRef, useSyncExternalStore } from 'react';
import WarEarth from '@/app/earth/WarEarth';
import { turnSoundOn } from '@/app/audio/settings';
import { showToast } from '@/app/toasts/toastStore';
import { useAudioSettings } from '@/app/audio/useAudioSettings';
import Glyph from '@/app/components/icons/Glyph';
import { useFeed } from './HomeLive';
import { useBattlePlan, useEarthMode } from './useBattlePlan';
import { useCampaign } from './useCampaign';

const noop = () => () => {};

/**
 * The Earth behind the whole first screen, its globe in this part of the layout: click a nation, or the battlefield
 * while that is being chosen. Live figures sit in its corner only while there are any.
 */
export default function GlobePicker({ className = '' }: { className?: string }) {
  const { battles, stats, status } = useFeed();
  const plan = useBattlePlan();
  const mode = useEarthMode();
  const campaign = useCampaign();
  const touring = mode === 'campaign';
  const box = useRef<HTMLDivElement>(null);
  const master = useAudioSettings().master;
  // The saved setting is known only in the browser: the served page does not guess 'off'.
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  const silent = hydrated && (master.muted || master.volume === 0);
  const fighting = stats?.battlesInProgress ?? 0;
  const online = stats?.commandersOnline ?? 0;
  const figures = status !== 'live' ? [] : [fighting > 0 && `${fighting} ${fighting === 1 ? 'battle' : 'battles'} live`, online > 0 && `${online} online`].filter(Boolean);
  return (
    <div className={className}>
      <WarEarth
        className="absolute inset-x-0 top-0 -z-10 h-[300px] beside:h-full short:beside:h-[240px]"
        box={box}
        mode={touring ? 'battlefield' : mode}
        nation={plan.nation}
        battlefield={touring ? campaign.chosen.mapId : plan.battlefield}
        rivals={touring ? campaign.rivals : plan.rivals}
        allies={touring ? campaign.allies : undefined}
        stops={touring ? campaign.stops : undefined}
        onNation={plan.chooseNation}
        onBattlefield={touring ? campaign.chooseMap : plan.chooseField}
        battles={battles}
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-[180px] -z-10 h-[121px] bg-gradient-to-b from-transparent to-[var(--bg)] beside:bottom-0 beside:top-auto beside:h-40 short:beside:bottom-auto short:beside:top-[120px] short:beside:h-[121px]" />
      {/* Text beside the globe reads on a calm sky. */}
      <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 -z-10 hidden w-1/2 bg-gradient-to-r from-[var(--bg)] from-60% to-transparent beside:block" />
      <div className="pointer-events-none relative h-full">
      <div ref={box} className="absolute inset-0" />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3">
        <p className="text-[13px] text-[var(--text-muted)]">{figures.join(', ')}</p>
        {/* Sound starts off (a release rule). Laid over the globe's corner: nothing moves when it goes. */}
        {silent && (
          <button
            type="button"
            onClick={() => {
              turnSoundOn();
              showToast({ title: 'Sound on', body: 'The speaker button at the top has volume and mute.', tone: 'info', key: 'sound-toggle', durationMs: 2500 });
            }}
            className="pointer-events-auto flex min-h-11 shrink-0 items-center gap-2 rounded-sm border border-[var(--line-strong)] bg-[var(--panel)] px-3 text-[13px] font-semibold text-[var(--text)] hover:border-[var(--accent)] hover:text-[var(--text-strong)]"
          >
            <Glyph id="sound" className="h-4 w-4" />
            <span className="short:beside:sr-only">Turn on sound</span>
          </button>
        )}
      </div>
      </div>
    </div>
  );
}
