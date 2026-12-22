'use client';

import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import BattlefieldRadios from '@/app/earth/BattlefieldRadios';
import NationRadios from '@/app/components/NationRadios';
import { useHistory } from '@/app/identity/useProfile';
import { CAMPAIGN } from '@/config/campaign';
import { wonCount } from '@/lib/campaign';
import CampaignRadios from './CampaignRadios';
import { useCampaign } from './useCampaign';
import { campaignWins } from './operations';
import { setEarthMode, useBattlePlan, useEarthMode } from './useBattlePlan';

const TABS = [
  { mode: 'nation', label: 'Your nation' },
  { mode: 'battlefield', label: 'Battlefield' },
  { mode: 'campaign', label: 'Campaign' },
] as const;

/** The two choices the globe takes, as buttons for touch, keyboards and screen readers. The open one is what a click on the globe picks. */
export default function NationRow({ className = '' }: { className?: string }) {
  const { nation, chooseNation, battlefield, chooseField } = useBattlePlan();
  const mode = useEarthMode();
  const { progress } = useCampaign();
  const won = campaignWins(useHistory());
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex gap-5">
          {TABS.map((t) => (
            <button
              key={t.mode}
              type="button"
              id={`home-pick-${t.mode}`}
              aria-expanded={mode === t.mode}
              aria-controls="home-pick"
              onClick={() => setEarthMode(t.mode)}
              className={`min-h-9 border-b-2 text-[14px] font-semibold pointer-coarse:min-h-11 ${mode === t.mode ? 'border-[var(--accent)] text-[var(--text-strong)]' : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)]'}`}
            >
              {t.label}
              {t.mode === 'campaign' && <span className="ml-1.5 font-mono text-[13px] font-normal text-[var(--text-muted)]">{wonCount(progress)}/{CAMPAIGN.length}</span>}
            </button>
          ))}
        </div>
        {/* The five nations: a win with each nation. Said only once there is one to count. */}
        {won.length > 0 && mode === 'nation' && (
          <p className="text-[13px] text-[var(--text-muted)]">
            Won with <span className="font-mono text-[var(--text-strong)]">{won.length}/{PLAYABLE_NATION_ORDER.length}</span> nations
          </p>
        )}
      </div>
      <div id="home-pick" className="md:min-h-[74px]">
        {mode === 'nation' ? (
          <NationRadios value={nation} onChange={chooseNation} labelledBy="home-pick-nation" won={won} />
        ) : mode === 'campaign' ? (
          <CampaignRadios labelledBy="home-pick-campaign" />
        ) : (
          <BattlefieldRadios value={battlefield} onChange={chooseField} labelledBy="home-pick-battlefield" />
        )}
      </div>
    </div>
  );
}
