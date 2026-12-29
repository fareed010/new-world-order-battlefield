'use client';

import Link from 'next/link';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { AI_DIFFICULTY_BRIEF, AI_DIFFICULTY_LABEL } from '@/config/aiLabels';
import { getCountry, isPlayableCountryId, playedTree } from '@/config/countries';
import { FACTS_SOURCES, HOME_NATION_ORDER, formatGdp, getCountryFacts } from '@/config/countryFacts';
import { nationWords } from '@/config/leadUnits';
import { MAP_CLIMATE } from '@/config/maps/battlefields';
import { getMapCatalogEntry } from '@/config/maps/catalog';
import { QUICK_BATTLE } from '@/config/playNames';
import BattlefieldRadios from '@/app/earth/BattlefieldRadios';
import Glyph from '@/app/components/icons/Glyph';
import { iconOf } from '@/app/arsenal';
import HardwareIcon from '@/app/components/icons/HardwareIcon';
import NationEmblem from '@/app/components/NationEmblem';
import NationRadios from '@/app/components/NationRadios';
import { campaignWins } from '@/app/home/operations';
import { useBattlePlan } from '@/app/home/useBattlePlan';
import { useHistory } from '@/app/identity/useProfile';
import { AS_YOU_WIN, levelChoice, levelFor, type LevelChoice } from '@/lib/battlefieldChoice';
import { playVsAiUrl } from '@/lib/quickPlay';
import { partnerSkirmishHref } from '@/lib/skirmish';
import { AI_DIFFICULTY_IDS } from '@/shared/types';
import { Nations } from './CampaignPanel';
import { Choice } from './controls';
import type { Launch } from './launch';
import Panel, { BigButton, Fact } from './Panel';
import { openPanel } from './panels';

const LEVELS: readonly { value: LevelChoice; label: string }[] = [{ value: AS_YOU_WIN, label: 'As you win' }, ...AI_DIFFICULTY_IDS.map((value) => ({ value, label: AI_DIFFICULTY_LABEL[value] }))];
const PARTNERS = HOME_NATION_ORDER.filter((id) => !isPlayableCountryId(id));

function Tabs({ open }: { open: 'nation' | 'battlefield' }) {
  return (
    <div className="menu-tabs">
      {(['nation', 'battlefield'] as const).map((id) => (
        <button key={id} type="button" aria-pressed={open === id} onClick={() => openPanel(id)}>
          {id}
        </button>
      ))}
    </div>
  );
}

function Strength({ mark, title, children }: { mark: ReactNode; title: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span aria-hidden className="flex h-5 w-9 shrink-0 items-center justify-center text-[var(--cta)]">
        {mark}
      </span>
      <span className="min-w-0 text-[14px] leading-snug text-[var(--text-muted)]">
        <span className="font-semibold text-[var(--text-strong)]">{title}.</span> {children}
      </span>
    </li>
  );
}

/** Who you lead, as it matters in battle: how it wins, its strengths, its own unit and superweapon, who fights beside it. The real country is one press away. */
export function NationPanel({ launch, to }: Launch) {
  const { nation: id, chooseNation, battlefield, against } = useBattlePlan();
  const won = campaignWins(useHistory());
  const c = getCountry(id);
  const f = getCountryFacts(id);
  const { units, superweapon } = playedTree(id);
  const unit = c.exclusiveUnits[0] && units[c.exclusiveUnits[0].id];
  const lead = nationWords(id);
  const [about, setAbout] = useState(false);
  return (
    <Panel title="Nation" tabs={<Tabs open="nation" />} foot={<BigButton label={QUICK_BATTLE} note={`${c.name} vs ${against}, battlefield ${getMapCatalogEntry(battlefield).name}`} disabled={to !== null} onClick={() => launch(playVsAiUrl)} />}>
      <p id="nation-pick" className="sr-only">
        Your nation
      </p>
      <NationRadios value={id} onChange={chooseNation} labelledBy="nation-pick" won={won} />
      <div>
        <div className="flex items-start justify-between gap-3">
          <h3 className="menu-name min-w-0">{c.name}</h3>
          {f && (
            <button type="button" data-sfx="confirm" aria-expanded={about} aria-controls="nation-country" onClick={() => setAbout(!about)} className="menu-link shrink-0 gap-2 px-2">
              <span>
                About<span className="max-sm:sr-only"> this country</span>
              </span>
              <span aria-hidden className={`menu-arrow ${about ? 'rotate-90' : ''}`} />
            </button>
          )}
        </div>
        <p className="text-[15px] text-[var(--text)]">{c.tagline}</p>
        {f && (
          <div id="nation-country" hidden={!about} className="mt-2">
            <dl className="menu-facts menu-facts-two">
              <Fact term="Capital">{f.capital}</Fact>
              <Fact term="Population">{f.population}</Fact>
              <Fact term="GDP">{formatGdp(f.gdp)}</Fact>
              <Fact term="Land">{f.landArea}</Fact>
            </dl>
            <p className="mt-2 text-[13px] leading-snug text-[var(--text-muted)]">
              {f.terrain} Strengths grounded in: {f.groundedIn} Figures: {FACTS_SOURCES}.
            </p>
          </div>
        )}
      </div>
      <ul className="flex flex-col gap-1">
        {lead &&
          ([['Strong at', lead.strong], ['Weak spot', lead.weak], ['Try first', lead.first]] as const).map(([title, words]) => (
            <Strength key={title} mark={<span className="menu-arrow" />} title={title}>
              {words}
            </Strength>
          ))}
        {c.passives.map((p) => (
          <Strength key={p.name} mark={<span className="menu-arrow" />} title={p.name}>
            {p.description}
          </Strength>
        ))}
        {unit && (
          <Strength mark={<HardwareIcon id={iconOf(unit)} className="h-[18px] w-9" />} title={unit.name}>
            {unit.description}
          </Strength>
        )}
        <Strength mark={<Glyph id="superweapon" className="h-5 w-5" />} title={superweapon.name}>
          {superweapon.description}
        </Strength>
      </ul>
      <div>
        <h3 className="menu-label">Fight beside an AI partner</h3>
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {PARTNERS.map((p) => (
            <li key={p}>
              <Link href={partnerSkirmishHref(p)} className="menu-chip">
                <NationEmblem nation={p} size={16} />
                <span className="sr-only">Fight beside </span>
                {getCountry(p).name}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

/** Where PLAY drops you and who waits there. The Earth behind it takes the same choice. */
export function BattlefieldPanel({ launch, to }: Launch) {
  const { nation, battlefield, chooseField, rivals, against } = useBattlePlan();
  const map = getMapCatalogEntry(battlefield);
  const wish = useSyncExternalStore(levelChoice.subscribe, levelChoice.get, () => levelChoice.initial);
  const level = levelFor(wish, useHistory());
  return (
    <Panel title="Battlefield" tabs={<Tabs open="battlefield" />} foot={<BigButton label={QUICK_BATTLE} note={`${getCountry(nation).name} vs ${against}, battlefield ${map.name}`} disabled={to !== null} onClick={() => launch(playVsAiUrl)} />}>
      <p id="field-pick" className="sr-only">
        Battlefield
      </p>
      <BattlefieldRadios value={battlefield} onChange={chooseField} labelledBy="field-pick" />
      <h3 className="menu-name">{map.name}</h3>
      <Choice<LevelChoice> label="Level" note={wish === AS_YOU_WIN ? `Now ${AI_DIFFICULTY_LABEL[level]}. Harder as you win` : AI_DIFFICULTY_BRIEF[wish]} value={wish} onChange={levelChoice.set} options={LEVELS} />
      <dl className="menu-facts">
        <Fact term="Terrain">{map.blurb}</Fact>
        <Fact term="Climate">{MAP_CLIMATE[map.id]}</Fact>
        <Fact term="You lead">
          <Nations ids={[nation]} />
        </Fact>
        <Fact term={rivals.length > 1 ? 'Rivals' : 'Rival'}>
          <Nations ids={rivals}>
            <span className="text-[var(--text-muted)]">{AI_DIFFICULTY_LABEL[level]} AI</span>
          </Nations>
        </Fact>
      </dl>
    </Panel>
  );
}
