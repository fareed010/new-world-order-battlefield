'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { CAMPAIGN } from '@/config/campaign';
import { getCountry } from '@/config/countries';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { fallInto } from '@/app/earth/stage';
import LaunchButton from '@/app/components/LaunchButton';
import NationEmblem from '@/app/components/NationEmblem';
import { useProfile } from '@/app/identity/useProfile';
import { TIME_LABEL, WEATHER_LABEL } from '@/lib/battleConditions';
import { campaignSetup, hasStar, isOpen, isWon, nextOperation, wonCount } from '@/lib/campaign';
import { startSkirmish } from '@/lib/quickPlay';
import type { CountryId } from '@/shared/types';
import { setEarthMode, useEarthMode } from './useBattlePlan';
import { lookAtOperation, useCampaign } from './useCampaign';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_minmax(0,1fr)] gap-x-3">
      <dt className="text-[var(--text-muted)]">{term}</dt>
      <dd className="text-[var(--text)]">{children}</dd>
    </div>
  );
}

function Nations({ ids, children }: { ids: readonly CountryId[]; children?: ReactNode }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {ids.map((id) => (
        <span key={id} className="inline-flex items-center gap-1.5">
          <NationEmblem nation={id} size={15} />
          {getCountry(id).name}
        </span>
      ))}
      {children}
    </span>
  );
}

/** While Home shows the campaign, the operation looked at takes the place of `children`, Home's own plan and buttons. */
export default function CampaignBriefing({ children }: { children: ReactNode }) {
  return useEarthMode() === 'campaign' ? <Briefing /> : children;
}

function Briefing() {
  const router = useRouter();
  const { callSign } = useProfile();
  const { progress, chosen: op, nation, rivals, allies } = useCampaign();
  const [starting, setStarting] = useState(false);
  // cacheComponents keeps this route mounted but hidden: the cleanup runs then, so the button is live again on return.
  useEffect(() => () => setStarting(false), []);
  const number = CAMPAIGN.indexOf(op) + 1;
  const map = getMapCatalogEntry(op.mapId);
  const open = isOpen(op, progress);
  const won = isWon(op, progress);
  const next = nextOperation(progress);
  return (
    <>
      <section aria-labelledby="campaign-title" className="flex flex-col gap-3">
        <p className="text-[13px] text-[var(--text-muted)]">
          Campaign, operation {number} of {CAMPAIGN.length}
          {won && (
            <span className="text-[var(--ok)]">
              {' '}
              {hasStar(op, progress) ? '★' : '✓'} Won in {clock(progress[op.id])}
            </span>
          )}
        </p>
        <h2 id="campaign-title" className="text-[30px] font-bold leading-none tracking-tight text-[var(--text-strong)] lg:text-[40px]">
          {op.codename}
        </h2>
        <p className="text-[15px] leading-snug text-[var(--text)] lg:text-[17px]">{op.opening}</p>
        <p className="border-l-2 border-[#ff5238]/80 pl-3 text-[15px] font-semibold leading-snug text-[var(--text-strong)]">{op.objective}</p>
        <dl className="flex flex-col gap-1.5 text-[14px] leading-snug">
          <Row term="Battlefield">{map.name}</Row>
          <Row term="Conditions">
            {WEATHER_LABEL[op.weather]}, {TIME_LABEL[op.time].toLowerCase()}
          </Row>
          <Row term="You lead">
            <span className="flex flex-wrap items-center gap-x-3">
              <Nations ids={[nation]} />
              <button type="button" onClick={() => setEarthMode('nation')} className="min-h-6 text-[13px] text-[var(--accent)] underline-offset-4 hover:underline pointer-coarse:min-h-11">
                Change<span className="sr-only"> nation</span>
              </button>
            </span>
          </Row>
          {allies.length > 0 && (
            <Row term="Ally">
              <Nations ids={allies} />
            </Row>
          )}
          <Row term={rivals.length > 1 ? 'Rivals' : 'Rival'}>
            <Nations ids={rivals}>
              <span className="text-[var(--text-muted)]">{AI_DIFFICULTY_LABEL[op.difficulty]} AI</span>
            </Nations>
          </Row>
          <Row term="Star">Win within {op.starMinutes} minutes</Row>
        </dl>
      </section>
      <div
        data-home-actions
        className="short:beside:-order-1 stacked:fixed stacked:inset-x-0 stacked:bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom))] stacked:z-30 stacked:border-t stacked:border-[var(--line)] stacked:bg-[var(--panel-solid)] stacked:p-2 short:stacked:static short:stacked:border-0 short:stacked:bg-transparent short:stacked:p-0"
      >
        {open || !next ? (
          <LaunchButton
            label={starting ? 'Deploying…' : won ? 'Fight it again' : 'Launch operation'}
            sub={`${wonCount(progress)} of ${CAMPAIGN.length} won`}
            disabled={starting}
            data-sfx="deploy"
            onClick={() => {
              setStarting(true);
              router.push(fallInto(startSkirmish(campaignSetup(op, nation, callSign))));
              // Back on Home, the campaign stands at the next operation.
              lookAtOperation(null);
            }}
          />
        ) : (
          <LaunchButton primary={false} label={`Go to ${next.codename}`} sub={`Win operation ${number - 1} to open this one`} onClick={() => lookAtOperation(next.id)} />
        )}
      </div>
    </>
  );
}
