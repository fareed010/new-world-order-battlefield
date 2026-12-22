'use client';

import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import NationRadios from '@/app/components/NationRadios';
import { useHistory } from '@/app/identity/useProfile';
import { campaignWins } from './operations';
import { useNationChoice } from './useNationChoice';

/** The five nations as one row of emblems: the globe's choice for touch, keyboards and screen readers. */
export default function NationRow({ className = '' }: { className?: string }) {
  const [nation, choose] = useNationChoice();
  const won = campaignWins(useHistory());
  return (
    <div className={`flex flex-col gap-2 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="nation-row-title" className="text-[13px] font-semibold text-[var(--text-muted)]">
          Choose your nation
        </h2>
        {/* The Campaign of five: a win with each nation. Said only once there is one to count. */}
        {won.length > 0 && (
          <p className="text-[13px] text-[var(--text-muted)]">
            Campaign of five: <span className="font-mono text-[var(--text-strong)]">{won.length}/{PLAYABLE_NATION_ORDER.length}</span> won
          </p>
        )}
      </div>
      <NationRadios value={nation} onChange={choose} labelledBy="nation-row-title" won={won} />
    </div>
  );
}
