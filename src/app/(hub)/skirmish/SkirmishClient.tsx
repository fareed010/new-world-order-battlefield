'use client';

import { use, useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { describePassive, getCountry, getCountryTechTree, isCountryId } from '@/config/countries';
import type { CountryId } from '@/shared/types';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { MAP_CATALOG, RANDOM_MAP_ID, WORLD_MAP_ID, getMapCatalogEntry, type MapId } from '@/config/maps/catalog';
import { MAP_CLIMATE, homelandOf } from '@/config/maps/battlefields';
import WarEarth, { type EarthMode } from '@/app/earth/WarEarth';
import { fallInto } from '@/app/earth/stage';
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
import { DAY_TIMES, TIME_LABEL, WEATHER_LABEL, weathersOn, type Conditions } from '@/lib/battleConditions';
import { loadProfile, saveProfile } from '@/lib/profile';
import { selectedNation } from '@/lib/nationChoice';
import { defaultSkirmishDifficulty, loadHistory } from '@/lib/history';
import { startSkirmish } from '@/lib/quickPlay';
import MenuMusic from '@/app/audio/MenuMusic';
import MapThumb from '@/app/components/MapThumb';
import NationRadios from '@/app/components/NationRadios';
import Switch from '@/app/lobby/ui/Switch';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';
import { AI_ALLY_HINT, AI_DIFFICULTY_HINT, AI_DIFFICULTY_LABEL, difficultyLevels } from '@/config/aiLabels';

const DIFFICULTIES: { id: AIDifficulty; label: string; hint: string }[] = (['easy', 'medium', 'normal', 'hard'] as const).map((id) => ({
  id,
  label: AI_DIFFICULTY_LABEL[id],
  hint: AI_DIFFICULTY_HINT[id],
}));

/** The level's help for an AI that starts on the player's side. */
const ALLY_HINTS: Readonly<Record<AIDifficulty, string>> = AI_ALLY_HINT;

interface BattleConditions extends Conditions {
  mapEvents: boolean;
}
const AS_IT_COMES: BattleConditions = { mapEvents: true };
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
    conditions: { ...(q.opponents ? AS_IT_COMES : base.conditions), ...given({ mapEvents: q.mapEvents, weather: q.weather, time: q.time }) },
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
    conditions: { mapEvents: last?.mapEvents ?? true, weather: last?.weather, time: last?.time } as BattleConditions,
  };
}

/** What the defaults were read from: the page re-seeds when it changed while the route was hidden. */
const seedKey = () => JSON.stringify([loadProfile().lastSkirmish ?? null, selectedNation(loadProfile(), loadHistory())]);

/** A setup the simple controls cannot show whole: Advanced opens with it. */
const needsAdvanced = (s: { opponents: readonly unknown[]; partners: readonly unknown[]; mode: SkirmishMode }) => s.mode !== 'ffa' || s.opponents.length > 1 || s.partners.length > 0;

const blocName = (id: string | null) => BLOCS.find((b) => b.id === id)?.name ?? 'Unaligned';

/** A selectable tile: teal while chosen. */
const tile = (on: boolean) =>
  `rounded-sm border transition-colors duration-150 ${on ? 'border-[var(--accent)] bg-[rgba(45,212,191,0.10)] text-[var(--text-strong)]' : 'border-[var(--line-strong)] bg-[var(--panel-raised)] text-[var(--text)] enabled:hover:border-[var(--accent)]'}`;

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
      className={`rounded-sm border px-1.5 py-0.5 text-[12px] font-semibold ${tone}`}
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

/** One AI nation row: country, difficulty, start badge, remove. */
function AIRow({ label, value, choices, randomLabel, onChange, onRemove, badge, note, ally }: AIRowProps) {
  const difficultyRadio = useRovingRadio(
    DIFFICULTIES.map((d) => d.id),
    value.difficulty,
    (difficulty) => onChange({ difficulty }),
  );
  return (
    <li className="relative flex flex-wrap items-center gap-2 rounded-sm border border-[var(--line)] bg-[var(--panel-solid)] px-3 py-2">
      <span className="w-16 text-[13px] text-[var(--text-muted)]">{label}</span>
      <select
        aria-label={`${label} country`}
        value={value.countryId}
        onChange={(ev) => onChange({ countryId: ev.target.value })}
        className="min-h-9 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-2 text-[13px] text-[var(--text-strong)] pointer-coarse:min-h-11"
      >
        <option value="random">{randomLabel}</option>
        {choices.map((id) => (
          <option key={id} value={id}>
            {getCountry(id).name}
          </option>
        ))}
      </select>
      <div className="flex gap-1" role="radiogroup" aria-label={`${label} difficulty`}>
        {DIFFICULTIES.map((d, i) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            {...difficultyRadio(i)}
            aria-checked={value.difficulty === d.id}
            title={d.hint}
            onClick={() => onChange({ difficulty: d.id })}
            className={`min-h-9 px-2.5 text-[13px] pointer-coarse:min-h-11 ${tile(value.difficulty === d.id)}`}
          >
            {d.label}
          </button>
        ))}
      </div>
      {badge}
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
          className="ml-auto max-sm:absolute max-sm:right-1 max-sm:top-2 min-h-9 min-w-9 text-[14px] text-[var(--text-muted)] hover:text-[var(--err)] pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        >
          ✕
        </button>
      )}
      {/* The selected level's help, inline (a title tooltip never shows on touch). Polish loop 69: every
          hint (enemy and ally) is stacked in one grid cell and only the chosen one is visible, so the row
          keeps the tallest hint's height and picking a level never moves the rows below. */}
      <span className="grid w-full pl-[4.5rem] text-[13px] text-[var(--text-muted)]" data-hint-stack>
        {[false, true].flatMap((asAlly) =>
          DIFFICULTIES.map((d) => {
            const shown = asAlly === !!ally && d.id === value.difficulty;
            return (
              <span key={`${asAlly ? 'ally' : 'enemy'}-${d.id}`} aria-hidden={!shown || undefined} className={`col-start-1 row-start-1${shown ? '' : ' invisible'}`}>
                {asAlly ? ALLY_HINTS[d.id] : d.hint}
              </span>
            );
          }),
        )}
      </span>
      {note && <span className="w-full pl-[4.5rem] text-[13px] text-[var(--text-muted)]">{note}</span>}
    </li>
  );
}

/** Single-player setup: country, map and up to (map seats - 1) AI opponents. Runs fully offline. */
export default function SkirmishClient() {
  // Defaults come from localStorage: render only in the browser.
  use(browser('The skirmish setup reads the local profile.'));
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
  /** What a click on the globe picks. */
  const [picking, setPicking] = useState<EarthMode>('battlefield');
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
  const rivals = shown.length === 1 ? (shown[0].countryId === 'random' ? '1 AI nation, drawn at random' : `1 AI nation: ${getCountry(shown[0].countryId).name}`) : `${shown.length} AI nations`;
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
    router.push(fallInto(url));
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
  // Arrow keys move and select within each tile group; each group is one Tab stop (like Segmented).
  const modeRadio = useRovingRadio(
    SKIRMISH_MODES.map((m) => m.id),
    mode,
    setMode,
    (id) => !!skirmishModeBlockedReason(id, roster),
  );
  const strengthRadio = useRovingRadio<AIDifficulty | null>(
    DIFFICULTIES.map((d) => d.id),
    strength,
    (id) => id && setStrength(id),
  );
  const mapRadio = useRovingRadio(
    MAP_CATALOG.map((m) => m.id),
    mapId,
    selectMap,
  );

  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-4 px-4 py-5 md:px-8">
      <h1 className="text-[26px] font-bold leading-tight tracking-tight text-[var(--text-strong)]">Custom skirmish</h1>
      <MenuMusic scene={starting ? 'off' : 'menu'} />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <section className="rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
            <h2 id="skirmish-nation" className="mb-3 text-[15px] font-semibold text-[var(--text-strong)]">
              Your nation
            </h2>
            <NationRadios value={countryId} onChange={setCountryId} labelledBy="skirmish-nation" />
            <NationSummary countryId={countryId as CountryId} />
          </section>
          <section className="rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 id="skirmish-strength" className="text-[15px] font-semibold text-[var(--text-strong)]">
                Opponent strength
              </h2>
              <p className="text-[13px] text-[var(--text-muted)]">{rivals}</p>
            </div>
            <div role="radiogroup" aria-labelledby="skirmish-strength" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {DIFFICULTIES.map((d, i) => (
                <button key={d.id} type="button" role="radio" {...strengthRadio(i)} aria-checked={strength === d.id} onClick={() => setStrength(d.id)} className={`min-h-11 text-[14px] font-semibold ${tile(strength === d.id)}`}>
                  {d.label}
                </button>
              ))}
            </div>
            {/* All stacked in one cell, so a pick never moves what is below. */}
            <div className="mt-2 grid text-[13px] leading-snug text-[var(--text-muted)]">
              {DIFFICULTIES.map((d) => (
                <p key={d.id} aria-hidden={strength !== d.id || undefined} className={`col-start-1 row-start-1 ${strength === d.id ? '' : 'invisible'}`}>
                  {d.hint}
                </p>
              ))}
              {strength === null && <p className="col-start-1 row-start-1">Mixed levels, set one by one under Advanced. Pick one here to give all of them the same.</p>}
            </div>
          </section>
          <section aria-labelledby="skirmish-conditions" className="rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
            <h2 id="skirmish-conditions" className="mb-3 text-[15px] font-semibold text-[var(--text-strong)]">
              Conditions
            </h2>
            <div className="flex flex-col gap-4">
              <Choice label="Weather" value={skies.find((w) => w === conditions.weather) ?? null} options={skies.map((id) => ({ id, label: WEATHER_LABEL[id] }))} onChange={(weather) => setConditions((c) => ({ ...c, weather: weather ?? undefined }))} />
              <Choice label="Time of day" value={conditions.time ?? null} options={DAY_TIMES.map((id) => ({ id, label: TIME_LABEL[id] }))} onChange={(time) => setConditions((c) => ({ ...c, time: time ?? undefined }))} />
              <div>
                <h3 className="text-[13px] text-[var(--text-muted)]">Map events</h3>
                <Switch id="skirmish-events" label="Supply drops, satellites and convoys" checked={conditions.mapEvents} describedBy="skirmish-events-help" onChange={(mapEvents) => setConditions((c) => ({ ...c, mapEvents }))} />
                <p id="skirmish-events-help" className="text-[13px] leading-snug text-[var(--text-muted)]">
                  Prizes appear between the nations. Whoever gets there first is paid.
                </p>
              </div>
            </div>
            <p className="mt-3 text-[13px] text-[var(--text-muted)]">The battle opens like this. A long one sees the weather turn and the sun move on.</p>
          </section>
        </div>

        <section className="rounded-sm border border-[var(--line)] bg-[var(--panel)] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-[var(--text-strong)]">Battlefield</h2>
            <div className="flex gap-1">
              {(['battlefield', 'nation'] as const).map((m) => (
                <button key={m} type="button" aria-pressed={picking === m} onClick={() => setPicking(m)} className={`min-h-9 px-3 text-[13px] pointer-coarse:min-h-11 ${tile(picking === m)}`}>
                  {m === 'nation' ? 'Click your nation' : 'Click a battlefield'}
                </button>
              ))}
            </div>
          </div>
          <WarEarth
            className="relative mb-3 h-[260px] rounded-sm border border-[var(--line)] sm:h-[340px]"
            mode={picking}
            nation={countryId as CountryId}
            battlefield={mapId as MapId}
            rivals={rivalNations}
            onNation={setCountryId}
            onBattlefield={selectMap}
          />
          <p className="mb-3 text-[13px] leading-snug text-[var(--text)]">
            <span className="font-semibold text-[var(--text-strong)]">{map.name}.</span> {map.blurb} {MAP_CLIMATE[map.id]}. <span className="whitespace-nowrap tabular-nums text-[var(--text-muted)]">{map.maxPlayers} spawns.</span>
          </p>
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Map">
            {MAP_CATALOG.map((m, i) => (
              <button
                key={m.id}
                type="button"
                role="radio"
                {...mapRadio(i)}
                aria-checked={m.id === mapId}
                onClick={() => selectMap(m.id)}
                title={m.blurb}
                className={`flex min-w-0 items-center gap-2.5 p-1.5 text-left ${tile(m.id === mapId)}`}
              >
                <MapThumb mapId={m.id} compact className="h-11 w-11 shrink-0 rounded-sm border border-[var(--line)]" />
                <span className="flex min-w-0 flex-1 flex-col items-start">
                  {/* Small labels stay at 4.5:1 or better on the card (playtest 6). */}
                  <span className="text-[12px] text-[var(--text-muted)]">
                    {m.id === RANDOM_MAP_ID ? 'Field' : 'Theatre'}
                  </span>
                  {/* Wraps onto a second line on narrow phones rather than spilling past the tile (playtest 5). */}
                  <span className="max-w-full text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{m.name}</span>
                  <span className="font-mono text-[12px] text-[var(--text-muted)]">
                    {m.width}×{m.height} · {m.maxPlayers}p
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      </div>

      <section className="rounded-sm border border-[var(--line)] bg-[var(--panel)]">
        <h2>
          <button
            type="button"
            aria-expanded={advanced}
            aria-controls="skirmish-advanced"
            onClick={() => setAdvanced((v) => !v)}
            className="flex min-h-[52px] w-full flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2 text-left text-[15px] font-semibold text-[var(--text-strong)]"
          >
            <span aria-hidden className={`text-[var(--accent)] transition-transform duration-150 motion-reduce:transition-none ${advanced ? 'rotate-90' : ''}`}>
              ▸
            </span>
            Advanced
            <span className="text-[13px] font-normal text-[var(--text-muted)]">Alliances, more AI nations, partner nations</span>
          </button>
        </h2>
        <div id="skirmish-advanced" hidden={!advanced} className="border-t border-[var(--line)] p-4">
          <h3 className="mb-3 text-[15px] font-semibold text-[var(--text-strong)]">Alliances</h3>
        <div className="grid grid-cols-2 gap-2 sm:auto-cols-fr sm:grid-flow-col" role="radiogroup" aria-label="Alliance mode">
          {SKIRMISH_MODES.map((m, i) => {
            const blocked = skirmishModeBlockedReason(m.id, roster);
            const active = m.id === mode;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                {...modeRadio(i)}
                aria-checked={active}
                disabled={!!blocked}
                title={blocked ?? m.hint}
                onClick={() => setMode(m.id)}
                className={`px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-45 ${tile(active && !blocked)}`}
              >
                <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-[var(--text-strong)]">
                  {m.label}
                </span>
                <span className="mt-0.5 block text-[13px] leading-snug text-[var(--text-muted)]">{blocked ?? m.hint}</span>
              </button>
            );
          })}
        </div>
        {playedMode !== mode && (
          <p className="mt-2 text-xs text-[var(--warn)]">
            {SKIRMISH_MODES.find((m) => m.id === mode)!.label} needs a spawn for every nation on this map: playing Balanced blocs instead.
          </p>
        )}
        {playedMode !== 'ffa' && (
          <div className="mt-3 space-y-1 text-[13px] text-[var(--text-muted)]">
            <p>
              <span className="font-semibold text-[var(--text-strong)]">You start in: {blocName(mySide)}</span>
              {playedMode === 'open'
                ? ' · everyone starts alone; open Players (B) in the match to propose alliances.'
                : ` · ${allies === 0 ? 'no starting allies' : `${allies} AI ${allies === 1 ? 'ally' : 'allies'}`}, alliance cap ${plan.cap}.`}
            </p>
            <p className="text-[var(--text-muted)]">
              Starting alignment loosely based on present-day agreements; not a judgement.
              {playedMode === 'locked' ? ' Alliances are locked for this match.' : ' Presidents can change alliances in the match.'}
            </p>
          </div>
        )}
          <div className="mt-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-[var(--text-strong)]">
              {playedMode === 'ffa' ? 'Opponents' : 'AI nations'} ({aiCount}/{maxOpponents})
            </h3>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={seatsFull}
                title={fullTitle}
                onClick={() =>
                  // A new row copies the last row's difficulty (a newcomer on Easy stays on Easy).
                  setOpponents((l) => [...l.slice(0, maxOpponents), { countryId: 'random', difficulty: l.slice(0, maxOpponents).at(-1)?.difficulty ?? 'normal' }])
                }
                className="min-h-9 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-3 text-[13px] font-semibold text-[var(--text-strong)] enabled:hover:border-[var(--accent)] disabled:opacity-45 pointer-coarse:min-h-11"
              >
                + Add AI
              </button>
              {playedMode !== 'ffa' && (
                <button
                  type="button"
                  disabled={seatsFull || !partnerFits}
                  title={
                    fullTitle ??
                    (partnerFits
                      ? 'A partner country played as a whole AI nation. It joins the side with fewer nations.'
                      : `Your side is as big as it can start (alliance cap ${plan.cap}): another partner would join the enemy. Use + Add AI for more opponents.`)
                  }
                  onClick={() => setPartners((l) => [...l.slice(0, shownPartners.length), { countryId: 'random', difficulty: shown.at(-1)?.difficulty ?? 'normal' }])}
                  className="min-h-9 rounded-sm border border-[var(--line-strong)] bg-[var(--panel-raised)] px-3 text-[13px] font-semibold text-[var(--text-strong)] enabled:hover:border-[var(--accent)] disabled:opacity-45 pointer-coarse:min-h-11"
                >
                  + Partner nation
                </button>
              )}
            </div>
          </div>
          <ul className="space-y-2">
            {shown.map((o, i) => {
              const n = aiNation('ai', i);
              return (
                <AIRow
                  key={`ai-${i}`}
                  label={`AI ${i + 1}`}
                  value={o}
                  choices={PLAYABLE_NATION_ORDER}
                  randomLabel={playedMode === 'ffa' || !n?.side ? 'Random country' : `Random (${blocName(n.side)})`}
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
                  randomLabel="Random partner"
                  onChange={(patch) => updatePartner(i, patch)}
                  onRemove={() => setPartners((l) => l.filter((_, j) => j !== i))}
                  badge={n ? <StartBadge n={n} mode={playedMode} mySide={mySide} /> : null}
                  ally={n?.start === 'ally'}
                  note={n ? `Joins ${blocName(n.side)} (the side with fewer nations).` : undefined}
                />
              );
            })}
          </ul>
          {/* Below the rows (playtest 13): above them, this line coming and going moved the rows under the pointer. */}
          {unevenSides && (
            <p className={`mt-2 text-[13px] ${sideEdge ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}`}>
              {sideEdge
                ? `Sides are ${unevenSides}: your side has the numbers, an easier fight. ${seatsFull ? 'Remove a partner nation, or pick a map with more spawns, for even sides.' : 'Add an AI nation for even sides.'}`
                : `Sides are ${unevenSides}: you are outnumbered, a harder fight. ${seatsFull ? 'Remove an AI for even sides.' : 'Add a partner nation or remove an AI for even sides.'}`}
            </p>
          )}
          <p className="mt-2 text-[13px] text-[var(--text-muted)]">
            AI commanders play every country from data, issue the same commands as players and know where your base is.
          </p>
          </div>
        </div>
      </section>

      {/* Sticky so the start button is always one tap away (above the phone tab bar, 4rem). */}
      <div className="sticky bottom-[calc(var(--tabbar)+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-[var(--line)] bg-[var(--panel-solid)] px-4 py-3 short:max-md:py-1.5 md:-mx-8 md:bottom-0 md:px-8">
        {/* Phones: nation, AI count and mode, then the map (three short lines), so nothing is cut off. */}
        <p className="flex min-w-0 flex-col text-sm leading-tight text-[var(--text)] sm:block sm:truncate">
          <span className="truncate font-semibold text-[var(--text-strong)]">{isCountryId(countryId) ? getCountry(countryId).name : 'Random'}</span>
          <span className="truncate text-xs sm:text-sm">
            <span className="hidden sm:inline"> · </span>
            {aiCount} AI{levels ? ` (${levels})` : ''} · {modeLabel}
            <span className="hidden sm:inline"> · {map.name}</span>
          </span>
          {/* Playtest 13 (390 px): the map name was cut to 'C…' at the end of the second line: its own line. */}
          <span className="truncate text-xs sm:hidden">{map.name}</span>
        </p>
        <button
          type="button"
          onClick={start}
          data-sfx="deploy"
          disabled={starting}
          className="min-h-[52px] shrink-0 rounded-sm bg-[var(--cta)] px-4 text-[16px] font-bold text-[var(--on-cta)] sm:px-8 hover:bg-[var(--cta-hover)] disabled:opacity-50"
        >
          {starting ? 'Deploying…' : 'Start skirmish'}
        </button>
      </div>
    </div>
  );
}

/** One of a few, or as it comes. */
function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T | null; options: readonly { id: T; label: string }[]; onChange: (id: T | null) => void }) {
  const all: { id: T | null; label: string }[] = [{ id: null, label: 'As it comes' }, ...options];
  const radio = useRovingRadio<T | null>(
    all.map((o) => o.id),
    value,
    onChange,
  );
  return (
    <div>
      <h3 className="mb-2 text-[13px] text-[var(--text-muted)]">{label}</h3>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {all.map((o, i) => (
          <button key={o.id ?? 'any'} type="button" role="radio" {...radio(i)} aria-checked={value === o.id} onClick={() => onChange(o.id)} className={`min-h-11 px-3 text-[14px] ${tile(value === o.id)}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * What the chosen nation brings (polish loop 28): its passives with their effects, exclusive units
 * and superweapon. The tiles only fit the passive names, so solo players never saw what a nation does.
 */
function NationSummary({ countryId }: { countryId: CountryId }) {
  if (!isCountryId(countryId)) return null;
  const country = getCountry(countryId);
  const tree = getCountryTechTree(countryId);
  const exclusives = tree.unitIds.map((u) => tree.units[u]).filter((u) => u.exclusive);
  return (
    <div className="mt-3 grid gap-x-4 gap-y-1.5 text-[13px] leading-snug text-[var(--text-muted)] sm:grid-cols-2">
      {country.passives.map((p) => (
        <p key={p.name}>
          <span className="font-semibold text-[var(--text-strong)]">{p.name}:</span> {describePassive(p).join(' · ') || p.description}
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
