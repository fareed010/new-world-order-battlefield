'use client';

import { use, useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { describePassive, getCountry, isCountryId, playedTree } from '@/config/countries';
import type { CountryId } from '@/shared/types';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { MAP_CATALOG, WORLD_MAP_ID, getMapCatalogEntry, type MapId } from '@/config/maps/catalog';
import { MAP_CLIMATE, homelandOf } from '@/config/maps/battlefields';
import WarEarth from '@/app/earth/WarEarth';
import { warmBattle } from '@/app/earth/warm';
import type { AIDifficulty } from '@/engine';
import { BLOCS } from '@/config/blocs';
import {
  SKIRMISH_MODES,
  SKIRMISH_PARTNER_IDS,
  effectiveSkirmishMode,
  fitSkirmishRoster,
  parseSkirmishQuery,
  planSkirmish,
  skirmishModeBlockedReason,
  skirmishSetupQuery,
  type SkirmishMode,
  type SkirmishOpponent,
  type SkirmishPlanNation,
} from '@/lib/skirmish';
import { DAY_TIMES } from '@/config/conditions';
import { TIME_LABEL, WEATHER_LABEL, weathersOn, type Conditions } from '@/lib/battleConditions';
import { loadProfile, saveProfile } from '@/lib/profile';
import { selectedNation } from '@/lib/nationChoice';
import { defaultSkirmishDifficulty, loadHistory } from '@/lib/history';
import { startSkirmish } from '@/lib/quickPlay';
import MenuMusic from '@/app/audio/MenuMusic';
import { BigButton } from '@/app/menu/Panel';
import { leaveFor } from '@/app/menu/stage';
import Screen from '@/app/shell/Screen';
import MapThumb from '@/app/components/MapThumb';
import NationRadios from '@/app/components/NationRadios';
import { Choice, Fold, Order, Toggle } from '@/app/menu/controls';
import { AI_ALLY_BRIEF, AI_ALLY_HINT, AI_DIFFICULTY_BRIEF, AI_DIFFICULTY_HINT, AI_DIFFICULTY_LABEL, difficultyLevels } from '@/config/aiLabels';

const DIFFICULTIES: { id: AIDifficulty; label: string; hint: string }[] = (['easy', 'medium', 'normal', 'hard'] as const).map((id) => ({
  id,
  label: AI_DIFFICULTY_LABEL[id],
  hint: AI_DIFFICULTY_BRIEF[id],
}));

/** The level's help for an AI that starts on the player's side. */
const ALLY_HINTS: Readonly<Record<AIDifficulty, string>> = AI_ALLY_BRIEF;

interface BattleConditions extends Conditions {
  mapEvents: boolean;
  drones: boolean;
}
const AS_EVER = { value: null, label: 'As it comes' } as const;
const AS_IT_COMES: BattleConditions = { mapEvents: true, drones: true };
/** Without the fields that are undefined, so they never overwrite others. */
const given = <T extends object>(o: T): { [K in keyof T]?: NonNullable<T[K]> } => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: NonNullable<T[K]> };

/**
 * A setup with a /skirmish query applied: a nation alone also moves to its theatre map (unless the
 * query names a map); an AI roster without partners is the whole roster (no partners).
 */
function withQuery<T extends { countryId: string; mapId: string; opponents: SkirmishOpponent[]; mode: SkirmishMode; partners: SkirmishOpponent[]; conditions: BattleConditions }>(
  base: T,
  q: ReturnType<typeof parseSkirmishQuery>,
): T {
  return {
    ...base,
    countryId: q.countryId ?? base.countryId,
    mapId: q.mapId ?? (q.countryId ? homelandOf(q.countryId) : null) ?? base.mapId,
    opponents: q.opponents ?? base.opponents,
    mode: q.mode ?? base.mode,
    partners: q.partners ?? (q.opponents ? [] : base.partners),
    // A roster is a whole setup: what it does not say is as it comes.
    conditions: { ...(q.opponents ? AS_IT_COMES : base.conditions), ...given({ mapEvents: q.mapEvents, drones: q.drones, weather: q.weather, time: q.time }) },
  };
}

/** Profile defaults (docs/player-flows.md 7.5): the nation selected on Home, the rest from the last skirmish. */
function defaults() {
  const p = loadProfile();
  const last = p.lastSkirmish;
  return {
    countryId: selectedNation(p, loadHistory()),
    mapId: last?.mapId ?? 'random',
    // A first-ever skirmish (no service record yet) starts against Easy, a newcomer's against Medium.
    opponents: (last?.ai.length ? last.ai : [{ countryId: 'random', difficulty: defaultSkirmishDifficulty(loadHistory()) }]) as SkirmishOpponent[],
    // Newcomers start in the plain free-for-all (backlog M4.5); a returning player keeps their mode.
    mode: (last?.mode ?? 'ffa') as SkirmishMode,
    partners: (last?.partners ?? []) as SkirmishOpponent[],
    conditions: { mapEvents: last?.mapEvents ?? true, drones: last?.drones ?? true, weather: last?.weather, time: last?.time } as BattleConditions,
  };
}

/** What the defaults were read from: the page re-seeds when it changed while the route was hidden. */
const seedKey = () => JSON.stringify([loadProfile().lastSkirmish ?? null, selectedNation(loadProfile(), loadHistory())]);

/** A setup the simple controls cannot show whole: Advanced opens with it. */
const needsAdvanced = (s: { opponents: readonly unknown[]; partners: readonly unknown[]; mode: SkirmishMode }) => s.mode !== 'ffa' || s.opponents.length > 1 || s.partners.length > 0;

const blocName = (id: string | null) => BLOCS.find((b) => b.id === id)?.name ?? 'Unaligned';

/** How an AI nation starts relative to the player (the plan preview), as a small badge. */
function StartBadge({ n, mode, mySide }: { n: SkirmishPlanNation; mode: SkirmishMode; mySide: string | null }) {
  if (mode === 'ffa') return null;
  let label: string;
  let tone: string;
  if (n.start === 'ally') {
    label = 'Ally';
    tone = 'border-[var(--info)] bg-[var(--info-bg)] text-[var(--info)]';
  } else if (mode === 'open' && n.side !== null && n.side === mySide) {
    label = 'Bloc mate';
    tone = 'border-[var(--line-strong)] text-[var(--info)]';
  } else if (n.start === 'solo') {
    label = 'Starts alone';
    tone = 'border-[var(--line-strong)] text-[var(--text-muted)]';
  } else {
    label = 'Enemy';
    tone = 'border-[var(--err-line)] bg-[var(--err-bg)] text-[var(--err)]';
  }
  return (
    <span
      title={`${blocName(n.side)}${n.start === 'solo' ? ' (starts unaligned to keep sides even)' : ''}`}
      className={`border px-2 py-0.5 text-[13px] font-semibold ${tone}`}
    >
      {label}
    </span>
  );
}

interface AIRowProps {
  label: string;
  value: SkirmishOpponent;
  choices: readonly string[];
  randomLabel: string;
  onChange: (patch: Partial<SkirmishOpponent>) => void;
  onRemove?: () => void;
  badge: ReactNode;
  note?: string;
  /** Starts allied with the player: the level's help describes ally behaviour. */
  ally?: boolean;
}

/**
 * What a level does, for an enemy or an ally. Every hint is stacked in one cell and only the chosen one shows (polish loop 69), so
 * picking a level never moves the rows below.
 */
function LevelHint({ level, ally = false }: { level: AIDifficulty | null; ally?: boolean }) {
  return (
    <span className="grid" data-hint-stack>
      {[false, true].flatMap((asAlly) =>
        DIFFICULTIES.map((d) => {
          const shown = asAlly === ally && d.id === level;
          return (
            <span key={`${asAlly ? 'ally' : 'enemy'}-${d.id}`} title={(asAlly ? AI_ALLY_HINT : AI_DIFFICULTY_HINT)[d.id]} aria-hidden={!shown || undefined} className={`col-start-1 row-start-1${shown ? '' : ' invisible'}`}>
              {asAlly ? ALLY_HINTS[d.id] : d.hint}
            </span>
          );
        }),
      )}
      {level === null && <span className="col-start-1 row-start-1">Each AI nation has a level of its own, below.</span>}
    </span>
  );
}

const LEVELS = DIFFICULTIES.map((d) => ({ value: d.id, label: d.label }));

/** One AI nation: which, how strong, how it starts, remove. */
function AIRow({ label, value, choices, randomLabel, onChange, onRemove, badge, note, ally }: AIRowProps) {
  return (
    <li className="flex flex-col gap-[5px]">
      <div className="menu-army-head">
        <h3 className="menu-label">{label}</h3>
        {badge}
        {note && <span className="text-[13px] text-[var(--text-muted)]">{note}</span>}
        {onRemove && (
          <button type="button" onClick={onRemove} className="menu-act menu-act-plain menu-act-small ml-auto">
            Remove<span className="sr-only"> {label}</span>
          </button>
        )}
      </div>
      <Choice<string> label="Nation" value={value.countryId} options={[{ value: 'random', label: randomLabel }, ...choices.map((id) => ({ value: id, label: getCountry(id).name }))]} onChange={(countryId) => onChange({ countryId })} />
      <Choice<AIDifficulty> label="Level" note={<LevelHint level={value.difficulty} ally={ally} />} value={value.difficulty} options={LEVELS} onChange={(difficulty) => onChange({ difficulty })} />
    </li>
  );
}

/** Single-player setup: country, map and up to (map seats - 1) AI opponents. Runs fully offline. */
export default function SkirmishClient() {
  // Defaults come from localStorage: render only in the browser.
  use(browser('The battle setup reads the local profile.'));
  const router = useRouter();
  // ?country=<id> (the homepage nation cards) preselects a playable nation; a one-off's link (Daily
  // operation Customise, Change setup after one) also carries map, ai, partners and mode (polish loop 63).
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const [initial] = useState(() => withQuery(defaults(), parseSkirmishQuery((k) => searchParams.get(k))));
  const [countryId, setCountryId] = useState<string>(initial.countryId);
  const [mapId, setMapId] = useState<string>(initial.mapId);
  const [opponents, setOpponents] = useState<SkirmishOpponent[]>(initial.opponents);
  const [mode, setMode] = useState<SkirmishMode>(initial.mode);
  const [partners, setPartners] = useState<SkirmishOpponent[]>(initial.partners);
  const [conditions, setConditions] = useState<BattleConditions>(initial.conditions);
  const [advanced, setAdvanced] = useState(() => needsAdvanced(initial));
  const [strengths, setStrengths] = useState(false);
  // Playtest 13: the URL kept the old daily-op setup while the page changed, so a refresh or a shared
  // link brought it back. The query follows what is on screen (replaceState, below).
  const stateQuery = skirmishSetupQuery({ countryId: countryId as CountryId, mapId, opponents, mode, partners, ...conditions });
  // The route may be kept alive (Cache Components): follow a later query too (only what it carries).
  // A query this page wrote itself already matches the state.
  const [seenQuery, setSeenQuery] = useState(query);
  if (query !== seenQuery) setSeenQuery(query);
  if (query !== seenQuery && query !== stateQuery) {
    const q = parseSkirmishQuery((k) => searchParams.get(k));
    const next = withQuery({ countryId, mapId, opponents, mode, partners, conditions }, q);
    setCountryId(next.countryId);
    setMapId(next.mapId);
    setOpponents(next.opponents);
    setMode(next.mode);
    setPartners(next.partners);
    setConditions(next.conditions);
    setAdvanced((v) => v || needsAdvanced(next));
  }
  // The saved setup this state was seeded from. Next challenge / Rematch easier / Quick skirmish save
  // a new lastSkirmish while the route is hidden (polish loop 21: Change setup then showed, and Start
  // overwrote, the old one): effects re-run when the route is shown again, so re-seed from it then.
  const seededFrom = useRef(seedKey());
  useEffect(() => {
    // A re-seed is due (below): it must read the URL the player came with, not this page's old setup.
    if (seedKey() !== seededFrom.current) return;
    if (window.location.pathname !== '/skirmish' || window.location.search.slice(1) === stateQuery) return;
    window.history.replaceState(null, '', `/skirmish?${stateQuery}`);
  }, [stateQuery]);
  const [starting, setStarting] = useState(false);
  // Cache Components keeps this route's state alive (hidden) after Start navigates away, so CHANGE SETUP
  // would come back to a stuck "Deploying…" button. Hiding the route runs effect cleanups: reset there.
  useEffect(() => () => setStarting(false), []);
  useEffect(() => {
    const now = seedKey();
    if (now === seededFrom.current) return;
    seededFrom.current = now;
    const d = defaults();
    // The URL's query (a homepage nation pick, a one-off's setup) still wins over the saved setup
    // (polish loop 23: the re-seed overwrote the nation the render had just taken from the query).
    const params = new URLSearchParams(window.location.search);
    const next = withQuery(d, parseSkirmishQuery((k) => params.get(k)));
    setSeenQuery(params.toString());
    setCountryId(next.countryId);
    setMapId(next.mapId);
    setOpponents(next.opponents);
    setMode(next.mode);
    setPartners(next.partners);
    setConditions(next.conditions);
    setAdvanced((v) => v || needsAdvanced(next));
  }, []);

  // The battle comes while its setup is read.
  useEffect(() => warmBattle(mapId as MapId), [mapId]);

  const map = getMapCatalogEntry(mapId);
  const skies = weathersOn(mapId);
  const maxOpponents = Math.max(1, map.maxPlayers - 1);
  // Partner nations play only in the alliance modes and share the AI spawns (opponents first).
  const { opponents: shown, partners: shownPartners } = fitSkirmishRoster(mapId, opponents, partners, mode === 'ffa');
  const aiCount = shown.length + shownPartners.length;
  // Blocs / Locked and the preview judge the rows on screen (what will actually be played): rows a
  // smaller map hides must not grey a mode out (the lists are trimmed on a map change too).
  const roster = { mapId, opponents: shown, partners: shownPartners };
  const playedMode = effectiveSkirmishMode({ ...roster, mode });
  const plan = planSkirmish({ playerName: '', countryId, ...roster, mode });
  const mySide = plan.nations[0].side;
  const aiNation = (kind: 'ai' | 'partner', row: number) => plan.nations.find((n) => n.kind === kind && n.row === row);
  const allies = plan.nations.filter((n) => n.start === 'ally').length;
  // Balanced blocs levels the sides as far as the roster allows; say so when it cannot (2 vs 1).
  const foes = plan.nations.filter((n) => n.start === 'enemy').length;
  const unevenSides = playedMode === 'balanced' && foes > 0 && 1 + allies !== foes ? `${1 + allies} vs ${foes}` : null;
  // Outnumbering the enemy is a fine (easier) fight, not a problem (playtest 6: + Partner nation
  // read as an error); only being outnumbered gets the amber warning.
  const sideEdge = 1 + allies > foes;
  // Every spawn taken: the advice must not ask for an Add the disabled buttons block (polish loop 43).
  const seatsFull = aiCount >= maxOpponents;
  // Playtest 13: a second '+ Partner nation' in Balanced blocs joined the other side ('PARTNER 2'
  // tagged ENEMY). A partner that would not start on the player's side is not offered.
  const partnerFits =
    playedMode === 'open' ||
    planSkirmish({ playerName: '', countryId, ...roster, partners: [...shownPartners, { countryId: 'random', difficulty: 'normal' }], mode }).nations.find(
      (n) => n.kind === 'partner' && n.row === shownPartners.length,
    )?.start === 'ally';
  const fullTitle = seatsFull ? `This map has ${map.maxPlayers} spawns: all taken` : undefined;
  const modeLabel = SKIRMISH_MODES.find((m) => m.id === playedMode)!.label;
  // Polish loop 62: the default level steps up with wins, so the start bar names the levels it will play.
  const levels = difficultyLevels([...shown, ...shownPartners].map((o) => o.difficulty));

  const updateOpponent = (i: number, patch: Partial<SkirmishOpponent>) =>
    setOpponents((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  /** One strength for every AI nation, partners too, or null when Advanced gave them different ones. */
  const everyAi = [...shown, ...shownPartners];
  const strength = everyAi.every((o) => o.difficulty === everyAi[0].difficulty) ? everyAi[0].difficulty : null;
  const setStrength = (difficulty: AIDifficulty) => {
    const all = (list: SkirmishOpponent[]) => list.map((o) => ({ ...o, difficulty }));
    setOpponents(all);
    setPartners(all);
  };
  /** Who stands against you and beside you, counted as the battle will start. */
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const enemies = playedMode === 'ffa' ? aiCount : foes;
  const against =
    playedMode === 'open'
      ? `${count(aiCount, 'AI nation', 'AI nations')}, nobody allied yet`
      : `${count(enemies, 'enemy', 'enemies')}${enemies === 1 && shown.length === 1 ? (shown[0].countryId === 'random' ? ', drawn at random' : `: ${getCountry(shown[0].countryId).name}`) : ''}${allies > 0 ? `, ${count(allies, 'ally', 'allies')}` : ''}`;
  /** Rivals already known: random ones are drawn at the start. */
  const rivalNations = plan.nations.flatMap((n) => (n.start !== 'self' && n.start !== 'ally' && n.countryId !== 'random' && n.countryId !== countryId ? [n.countryId] : []));
  const updatePartner = (i: number, patch: Partial<SkirmishOpponent>) =>
    setPartners((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const start = () => {
    setStarting(true);
    const url = startSkirmish({ playerName: loadProfile().callSign, countryId, mapId, opponents: shown, mode: playedMode, partners: playedMode === 'ffa' ? [] : shownPartners, ...conditions });
    // The nation you start with is your nation on Home too.
    saveProfile({ favouriteNation: countryId as CountryId });
    // This page saved it: what is on screen already matches.
    seededFrom.current = seedKey();
    router.push(leaveFor(url));
  };

  const selectMap = (id: string) => {
    setMapId(id);
    // Weather the new climate has not is not asked for.
    setConditions((c) => (c.weather && !weathersOn(id).includes(c.weather) ? { ...c, weather: undefined } : c));
    // Drop the rows the new map has no spawn for, so none stay hidden behind it.
    // A World War is fought by every nation: one lone random rival becomes all of them.
    const lone = opponents.length === 1 && opponents[0].countryId === 'random' && partners.length === 0 ? opponents[0] : null;
    if (id === WORLD_MAP_ID && lone) return setOpponents(PLAYABLE_NATION_ORDER.filter((c) => c !== countryId).map((c) => ({ ...lone, countryId: c })));
    const fit = fitSkirmishRoster(id, opponents, partners);
    setOpponents(fit.opponents);
    setPartners(fit.partners);
  };
  const globe = useRef<HTMLDivElement>(null);
  const earth = (
    <div className="menu-earth">
      <WarEarth
        className="absolute inset-0"
        box={globe}
        mode="battlefield"
        nation={countryId as CountryId}
        battlefield={mapId as MapId}
        rivals={rivalNations}
        onNation={setCountryId}
        onBattlefield={selectMap}
      />
      <div ref={globe} className="menu-earth-box" />
    </div>
  );
  const foot = (
    <BigButton
      label={starting ? 'Deploying…' : 'Start battle'}
      disabled={starting}
      onClick={start}
      note={
        <>
          {isCountryId(countryId) ? getCountry(countryId).name : 'Random'} · {aiCount} AI{levels ? ` (${levels})` : ''} · {modeLabel} · {map.name}
        </>
      }
    />
  );

  return (
    <Screen title="Custom battle" earth={earth} foot={foot}>
      <MenuMusic scene={starting ? 'off' : 'menu'} />
      <section aria-labelledby="skirmish-nation-title" className="flex flex-col gap-2">
        <h2 id="skirmish-nation-title" className="menu-label menu-label-roomy">
          Your nation
        </h2>
        <NationRadios value={countryId} onChange={setCountryId} labelledBy="skirmish-nation-title" />
        <Fold id="skirmish-nation" label="Strengths" note={isCountryId(countryId) ? getCountry(countryId).tagline : undefined} open={strengths} onOpen={setStrengths} phone>
          <NationSummary countryId={countryId as CountryId} />
        </Fold>
      </section>
      <section aria-label="Battlefield" className="menu-options">
        <div className="menu-ground" data-random={map.id === 'random' || undefined}>
          <MapThumb mapId={map.id} nations={plan.nations.length} compact />
          <p>
            <b className="menu-entry-name block">{map.name}</b>
            {map.blurb} {MAP_CLIMATE[map.id]}. Up to {map.maxPlayers} nations.
          </p>
        </div>
        <Choice<string> label="Battlefield" note="Or pick it on the globe" value={mapId} options={MAP_CATALOG.map((m) => ({ value: m.id, label: m.id === 'random' ? 'Random' : m.name }))} onChange={selectMap} />
      </section>
      <section aria-label="Battle" className="menu-options">
        <Choice<AIDifficulty | null>
          label="Enemy"
          note={<LevelHint level={strength} />}
          value={strength}
          options={strength === null ? [{ value: null, label: 'Mixed' }, ...LEVELS] : LEVELS}
          onChange={(id) => id && setStrength(id)}
        />
        <Choice<Conditions['weather'] | null>
          label="Weather"
          value={skies.find((w) => w === conditions.weather) ?? null}
          options={[AS_EVER, ...skies.map((value) => ({ value, label: WEATHER_LABEL[value] }))]}
          onChange={(weather) => setConditions((c) => ({ ...c, weather: weather ?? undefined }))}
        />
        <Choice<Conditions['time'] | null>
          label="Time of day"
          value={conditions.time ?? null}
          options={[AS_EVER, ...DAY_TIMES.map((value) => ({ value, label: TIME_LABEL[value] }))]}
          onChange={(time) => setConditions((c) => ({ ...c, time: time ?? undefined }))}
        />
        <Toggle
          id="skirmish-events"
          label="Map events"
          note="Supply drops, satellites and convoys: first there, first paid"
          value={conditions.mapEvents}
          onChange={(mapEvents) => setConditions((c) => ({ ...c, mapEvents }))}
        />
        <Toggle
          id="skirmish-drones"
          label="FPV drones"
          note="Teams that fly a bomb into a target; you can steer it yourself"
          value={conditions.drones}
          onChange={(drones) => setConditions((c) => ({ ...c, drones }))}
        />
      </section>
      <Fold id="skirmish-advanced" label="Enemies and allies" note={advanced ? against : `${against}. Add more, or an ally`} open={advanced} onOpen={setAdvanced}>
        <div className="menu-armies">
          <div className="menu-options">
            <Choice<SkirmishMode> label="Alliances" note={SKIRMISH_MODES.find((m) => m.id === mode)!.hint} value={mode} options={SKIRMISH_MODES.filter((m) => m.id === mode || !skirmishModeBlockedReason(m.id, roster)).map((m) => ({ value: m.id, label: m.label }))} onChange={setMode} />
          </div>
          {playedMode !== mode && (
            <p className="text-[13px] text-[var(--warn)]">
              {SKIRMISH_MODES.find((m) => m.id === mode)!.label} needs a spawn for every nation on this map: playing Balanced blocs instead.
            </p>
          )}
          {playedMode !== 'ffa' && (
            <p className="text-[14px] text-[var(--text)]">
              <b className="text-[var(--text-strong)]">You start in {blocName(mySide)}</b>
              {playedMode === 'open' ? '. Everyone starts alone; propose alliances in battle (B).' : ` with ${allies === 0 ? 'no ally' : `${allies} AI ${allies === 1 ? 'ally' : 'allies'}`}.`}
              {playedMode === 'locked' ? ' Alliances stay as they are.' : ''} <span className="text-[var(--text-muted)]">Loosely after present-day agreements; not a judgement.</span>
            </p>
          )}
          <ul className="flex flex-col gap-3">
            {shown.map((o, i) => {
              const n = aiNation('ai', i);
              return (
                <AIRow
                  key={`ai-${i}`}
                  label={`AI ${i + 1}`}
                  value={o}
                  choices={PLAYABLE_NATION_ORDER}
                  randomLabel={playedMode === 'ffa' || !n?.side ? 'Random' : `Random (${blocName(n.side)})`}
                  onChange={(patch) => updateOpponent(i, patch)}
                  onRemove={shown.length > 1 ? () => setOpponents((l) => l.filter((_, j) => j !== i)) : undefined}
                  badge={n ? <StartBadge n={n} mode={playedMode} mySide={mySide} /> : null}
                  ally={n?.start === 'ally'}
                />
              );
            })}
            {shownPartners.map((o, i) => {
              const n = aiNation('partner', i);
              return (
                <AIRow
                  key={`partner-${i}`}
                  label={`Partner ${i + 1}`}
                  value={o}
                  choices={SKIRMISH_PARTNER_IDS}
                  randomLabel="Random"
                  onChange={(patch) => updatePartner(i, patch)}
                  onRemove={() => setPartners((l) => l.filter((_, j) => j !== i))}
                  badge={n ? <StartBadge n={n} mode={playedMode} mySide={mySide} /> : null}
                  ally={n?.start === 'ally'}
                  note={n ? `Joins ${blocName(n.side)}` : undefined}
                />
              );
            })}
          </ul>
          {/* Below the rows (playtest 13): above them, this line coming and going moved the rows under the pointer. */}
          {unevenSides && (
            <p className={`text-[14px] ${sideEdge ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}`}>
              {sideEdge
                ? `Sides are ${unevenSides}: your side has the numbers. ${seatsFull ? 'Remove a partner nation for even sides.' : 'Add an AI nation for even sides.'}`
                : `Sides are ${unevenSides}: you are outnumbered. ${seatsFull ? 'Remove an AI for even sides.' : 'Add a partner nation or remove an AI for even sides.'}`}
            </p>
          )}
          <div className="menu-options">
            <Order
              label="Add an AI nation"
              note={fullTitle ?? `${aiCount} of ${maxOpponents} on this battlefield`}
              disabled={seatsFull}
              onClick={() =>
                // A new row copies the last row's difficulty (a newcomer on Easy stays on Easy).
                setOpponents((l) => [...l.slice(0, maxOpponents), { countryId: 'random', difficulty: l.slice(0, maxOpponents).at(-1)?.difficulty ?? 'normal' }])
              }
            />
            {playedMode !== 'ffa' && (
              <Order
                label="Add a partner nation"
                note={fullTitle ?? (partnerFits ? 'It fights on the side with fewer nations' : 'Your side is full: another partner would join the enemy')}
                disabled={seatsFull || !partnerFits}
                onClick={() => setPartners((l) => [...l.slice(0, shownPartners.length), { countryId: 'random', difficulty: shown.at(-1)?.difficulty ?? 'normal' }])}
              />
            )}
          </div>
        </div>
      </Fold>
    </Screen>
  );
}

/**
 * What the chosen nation brings (polish loop 28): its passives with their effects, exclusive units
 * and superweapon. The tiles only fit the passive names, so solo players never saw what a nation does.
 */
function NationSummary({ countryId }: { countryId: CountryId }) {
  if (!isCountryId(countryId)) return null;
  const country = getCountry(countryId);
  const tree = playedTree(countryId);
  const exclusives = tree.unitIds.map((u) => tree.units[u]).filter((u) => u.exclusive);
  return (
    <div className="grid gap-x-4 gap-y-1 text-[13px] leading-snug text-[var(--text-muted)] sm:grid-cols-2">
      {country.passives.map((p) => (
        <p key={p.name}>
          <span className="font-semibold text-[var(--text-strong)]">{p.name}:</span> {describePassive(p, tree).join(' · ') || p.description}
        </p>
      ))}
      {exclusives.length > 0 && (
        <p>
          <span className="font-semibold text-[var(--text-strong)]">Exclusive units:</span> {exclusives.map((u) => u.name).join(', ')}
        </p>
      )}
      <p>
        <span className="font-semibold text-[var(--text-strong)]">Superweapon:</span> {tree.superweapon.name}
      </p>
    </div>
  );
}
