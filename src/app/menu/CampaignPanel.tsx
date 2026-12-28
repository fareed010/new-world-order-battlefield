'use client';

import type { ReactNode } from 'react';
import { AI_DIFFICULTY_BRIEF, AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { CAMPAIGN, CAMPAIGN_LEVELS } from '@/config/campaign';
import { getCountry } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import NationEmblem from '@/app/components/NationEmblem';
import CampaignRadios from '@/app/home/CampaignRadios';
import { lookAtOperation, useCampaign, chooseLevel } from '@/app/home/useCampaign';
import { useProfile } from '@/app/identity/useProfile';
import { TIME_LABEL, WEATHER_LABEL } from '@/lib/battleConditions';
import { CAMPAIGN_WON, campaignClosing, campaignSetup, hasStar, isOpen, isWon, nextOperation, starTask, wonCount } from '@/lib/campaign';
import { startSkirmish } from '@/lib/quickPlay';
import type { CountryId } from '@/shared/types';
import { Choice } from './controls';
import type { Launch } from './launch';
import Panel, { BigButton, Fact } from './Panel';

const LEVELS = CAMPAIGN_LEVELS.map((value) => ({ value, label: AI_DIFFICULTY_LABEL[value] }));
const NATIONS = PLAYABLE_NATION_ORDER.map((value) => ({ value, label: getCountry(value).name }));
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function Nations({ ids, children }: { ids: readonly CountryId[]; children?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {ids.map((id) => (
        <span key={id} className="inline-flex items-center gap-1.5">
          <NationEmblem nation={id} size={16} />
          {getCountry(id).name}
        </span>
      ))}
      {children}
    </span>
  );
}

/** Eight operations around the Earth: the one looked at, and the way into it. */
export default function CampaignPanel({ launch, to }: Launch) {
  const { callSign } = useProfile();
  const { progress, chosen: op, level, nation, chooseNation, rivals, allies } = useCampaign();
  const number = CAMPAIGN.indexOf(op) + 1;
  const won = isWon(op, progress);
  const next = nextOperation(progress);
  const start = () =>
    launch(() => {
      const url = startSkirmish(campaignSetup(op, nation, callSign, level));
      // Back here, the campaign stands at the next operation.
      lookAtOperation(null);
      return url;
    });
  return (
    <Panel
      title="Campaign"
      foot={
        isOpen(op, progress) || !next ? (
          <BigButton label={won ? 'Fight again' : 'Launch'} note={`${op.codename} against ${AI_DIFFICULTY_LABEL[level]} AI, ${wonCount(progress)} of ${CAMPAIGN.length} won`} disabled={to !== null} onClick={start} />
        ) : (
          <BigButton plain label={`Go to ${next.codename}`} note={`Locked: win operation ${number - 1} first`} onClick={() => lookAtOperation(next.id)} />
        )
      }
    >
      {!next && (
        <p className="text-[15px] leading-snug text-[var(--text)]">
          <b className="menu-entry-name block text-[var(--ok)]">{CAMPAIGN_WON}</b>
          {campaignClosing(progress)}
        </p>
      )}
      <p id="campaign-pick" className="sr-only">
        Operation
      </p>
      <CampaignRadios labelledBy="campaign-pick" />
      <div className="flex flex-col gap-2">
        <h3 className="menu-name">
          <span className="text-[var(--cta)]">{number}</span> {op.codename}
          {won && (
            <span className="ml-3 text-[20px] text-[var(--ok)]">
              {hasStar(op, progress) ? '★' : '✓'} {clock(progress[op.id].seconds)} <span className="text-[var(--text)]">{AI_DIFFICULTY_LABEL[progress[op.id].level]}</span>
            </span>
          )}
        </h3>
        <p className="text-[15px] leading-snug text-[var(--text)]">{op.opening}</p>
        <p className="menu-order">{op.objective}</p>
      </div>
      <div className="menu-options">
        <Choice<CountryId> label="You lead" value={nation} onChange={chooseNation} options={NATIONS} />
        <Choice label="Level" note={AI_DIFFICULTY_BRIEF[level]} value={level} onChange={chooseLevel} options={LEVELS} />
      </div>
      <dl className="menu-facts">
        <Fact term="Battlefield">{getMapCatalogEntry(op.mapId).name}</Fact>
        <Fact term="Conditions">
          {WEATHER_LABEL[op.weather]}, {TIME_LABEL[op.time].toLowerCase()}
        </Fact>
        {allies.length > 0 && (
          <Fact term="Ally">
            <Nations ids={allies} />
          </Fact>
        )}
        <Fact term={rivals.length > 1 ? 'Rivals' : 'Rival'}>
          <Nations ids={rivals}>
            <span className="text-[var(--text-muted)]">{AI_DIFFICULTY_LABEL[level]} AI</span>
          </Nations>
        </Fact>
        <Fact term="Star">{starTask(op)}</Fact>
      </dl>
    </Panel>
  );
}
