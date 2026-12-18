'use client';

import { use, useEffect, useRef, useState, type ReactNode } from 'react';
import { browser } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import { describePassive, getCountry, getCountryTechTree, isCountryId, isPlayableCountryId } from '@/config/countries';
import type { CountryId } from '@/shared/types';
import { PLAYABLE_NATION_ORDER, getCountryFacts } from '@/config/countryFacts';
import { MAP_CATALOG, RANDOM_MAP_ID, getMapCatalogEntry } from '@/config/maps/catalog';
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
import { loadProfile } from '@/lib/profile';
import { defaultSkirmishDifficulty, loadHistory } from '@/lib/history';
import { startSkirmish } from '@/lib/quickPlay';
import MenuMusic from '@/app/audio/MenuMusic';
import MapThumb from '@/app/components/MapThumb';
import { useRovingRadio } from '@/app/lobby/ui/useRovingRadio';
import { AI_ALLY_HINT, AI_DIFFICULTY_HINT, AI_DIFFICULTY_LABEL, difficultyLevels } from '@/config/aiLabels';

const DIFFICULTIES: { id: AIDifficulty; label: string; hint: string }[] = (['easy', 'medium', 'normal', 'hard'] as const).map((id) => ({
  id,
  label: AI_DIFFICULTY_LABEL[id],
  hint: AI_DIFFICULTY_HINT[id],
}));

/** The level's help for an AI that starts on the player's side. */
const ALLY_HINTS: Readonly<Record<AIDifficulty, string>> = AI_ALLY_HINT;

/**
 * The nation's own theatre map, if one exists. A homepage nation pick (?country=) opens setup on it
 * (playtest 8: China opened on Procedural Theatre and the player had to find the China map).
 */
function nationTheatre(countryId: string): string | null {
  const id = getCountryFacts(countryId)?.iso3.toLowerCase();
  return id && MAP_CATALOG.some((m) => m.id === id) ? id : null;
}

/**
 * A setup with a /skirmish query applied: a nation alone also moves to its theatre map (unless the
 * query names a map); an AI roster without partners is the whole roster (no partners).
 */
function withQuery<T extends { countryId: string; mapId: string; opponents: SkirmishOpponent[]; mode: SkirmishMode; partners: SkirmishOpponent[] }>(
  base: T,
  q: ReturnType<typeof parseSkirmishQuery>,
): T {
  return {
    ...base,
    countryId: q.countryId ?? base.countryId,
    mapId: q.mapId ?? (q.countryId ? nationTheatre(q.countryId) : null) ?? base.mapId,
    opponents: q.opponents ?? base.opponents,
    mode: q.mode ?? base.mode,
    partners: q.partners ?? (q.opponents ? [] : base.partners),
  };
}

/** Profile defaults (docs/player-flows.md 7.5): the last skirmish, else the favourite / last-played nation. */
function defaults() {
  const p = loadProfile();
  const last = p.lastSkirmish;
  return {
    // Only playable nations (backlog M4.1); a stored pick of a country that is no longer playable falls through.
    countryId: [last?.countryId, p.favouriteNation, loadHistory()[0]?.countryId].find(isPlayableCountryId) ?? PLAYABLE_NATION_ORDER[0],
    mapId: last?.mapId ?? 'random',
    // A first-ever skirmish (no service record yet) starts against Easy, a newcomer's against Medium.
    opponents: (last?.ai.length ? last.ai : [{ countryId: 'random', difficulty: defaultSkirmishDifficulty(loadHistory()) }]) as SkirmishOpponent[],
    // Newcomers start in the plain free-for-all (backlog M4.5); a returning player keeps their mode.
    mode: (last?.mode ?? 'ffa') as SkirmishMode,
    partners: (last?.partners ?? []) as SkirmishOpponent[],
    newcomer: loadHistory().length === 0,
  };
}

const blocName = (id: string | null) => BLOCS.find((b) => b.id === id)?.name ?? 'Unaligned';

/** How an AI nation starts relative to the player (the plan preview), as a small badge. */
function StartBadge({ n, mode, mySide }: { n: SkirmishPlanNation; mode: SkirmishMode; mySide: string | null }) {
  if (mode === 'ffa') return null;
  let label: string;
  let tone: string;
  if (n.start === 'ally') {
    label = 'Ally';
    tone = 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200';
  } else if (mode === 'open' && n.side !== null && n.side === mySide) {
    label = 'Bloc mate';
    tone = 'border-sky-400/60 bg-sky-500/10 text-sky-200';
  } else if (n.start === 'solo') {
    label = 'Starts alone';
    tone = 'border-slate-500/60 bg-slate-700/30 text-slate-300';
  } else {
    label = 'Enemy';
    tone = 'border-rose-400/60 bg-rose-500/10 text-rose-200';
  }
  return (
    <span
      title={`${blocName(n.side)}${n.start === 'solo' ? ' (starts unaligned to keep sides even)' : ''}`}
      className={`rounded-sm border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${tone}`}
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
    <li className="flex flex-wrap items-center gap-2 rounded-sm border border-slate-800 bg-slate-900/50 px-2 py-1.5">
      <span className="w-16 font-mono text-[11px] uppercase text-slate-400">{label}</span>
      <select
        aria-label={`${label} country`}
        value={value.countryId}
        onChange={(ev) => onChange({ countryId: ev.target.value })}
        className="rounded-sm border border-slate-700 bg-slate-950 px-1.5 py-0.5 pointer-coarse:min-h-10 text-xs text-slate-200"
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
            className={`rounded-sm border px-1.5 py-0.5 pointer-coarse:min-h-10 pointer-coarse:min-w-12 pointer-coarse:px-2.5 font-mono text-[10px] uppercase tracking-wider ${
              value.difficulty === d.id ? 'border-amber-400 bg-amber-500/15 text-amber-200' : 'border-slate-700 text-slate-400 hover:border-amber-400/60'
            }`}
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
          className="ml-auto font-mono text-xs text-rose-300/80 hover:text-rose-200 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
        >
          ✕
        </button>
      )}
      {/* The selected level's help, inline (a title tooltip never shows on touch). Polish loop 69: every
          hint (enemy and ally) is stacked in one grid cell and only the chosen one is visible, so the row
          keeps the tallest hint's height and picking a level never moves the rows below. */}
      <span className="grid w-full pl-[4.5rem] text-[11px] text-slate-400" data-hint-stack>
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
      {note && <span className="w-full pl-[4.5rem] text-[11px] text-slate-400">{note}</span>}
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
  // Playtest 13: the URL kept the old daily-op setup while the page changed, so a refresh or a shared
  // link brought it back. The query follows what is on screen (replaceState, below).
  const stateQuery = skirmishSetupQuery({ countryId: countryId as CountryId, mapId, opponents, mode, partners });
  // The route may be kept alive (Cache Components): follow a later query too (only what it carries).
  // A query this page wrote itself already matches the state.
  const [seenQuery, setSeenQuery] = useState(query);
  if (query !== seenQuery) setSeenQuery(query);
  if (query !== seenQuery && query !== stateQuery) {
    const q = parseSkirmishQuery((k) => searchParams.get(k));
    const next = withQuery({ countryId, mapId, opponents, mode, partners }, q);
    setCountryId(next.countryId);
    setMapId(next.mapId);
    setOpponents(next.opponents);
    setMode(next.mode);
    setPartners(next.partners);
  }
  useEffect(() => {
    if (window.location.pathname !== '/skirmish' || window.location.search.slice(1) === stateQuery) return;
    window.history.replaceState(null, '', `/skirmish?${stateQuery}`);
  }, [stateQuery]);
  const [starting, setStarting] = useState(false);
  // Cache Components keeps this route's state alive (hidden) after Start navigates away, so CHANGE SETUP
  // would come back to a stuck "Deploying…" button. Hiding the route runs effect cleanups: reset there.
  useEffect(() => () => setStarting(false), []);
  // The saved setup this state was seeded from. Next challenge / Rematch easier / Quick skirmish save
  // a new lastSkirmish while the route is hidden (polish loop 21: Change setup then showed, and Start
  // overwrote, the old one): effects re-run when the route is shown again, so re-seed from it then.
  const seededFrom = useRef(JSON.stringify(loadProfile().lastSkirmish ?? null));
  useEffect(() => {
    const now = JSON.stringify(loadProfile().lastSkirmish ?? null);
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
  }, []);

  const map = getMapCatalogEntry(mapId);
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
  const updatePartner = (i: number, patch: Partial<SkirmishOpponent>) =>
    setPartners((list) => list.map((o, j) => (j === i ? { ...o, ...patch } : o)));

  const start = () => {
    setStarting(true);
    const url = startSkirmish({ playerName: loadProfile().callSign, countryId, mapId, opponents: shown, mode: playedMode, partners: playedMode === 'ffa' ? [] : shownPartners });
    // This page saved it: what is on screen already matches.
    seededFrom.current = JSON.stringify(loadProfile().lastSkirmish ?? null);
    router.push(url);
  };

  const selectMap = (id: string) => {
    setMapId(id);
    // Drop the rows the new map has no spawn for, so none stay hidden behind it.
    const fit = fitSkirmishRoster(id, opponents, partners);
    setOpponents(fit.opponents);
    setPartners(fit.partners);
  };
  // Arrow keys move and select within each tile group; each group is one Tab stop (like Segmented).
  const countryRadio = useRovingRadio<string>(PLAYABLE_NATION_ORDER, countryId, setCountryId);
  const modeRadio = useRovingRadio(
    SKIRMISH_MODES.map((m) => m.id),
    mode,
    setMode,
    (id) => !!skirmishModeBlockedReason(id, roster),
  );
  const mapRadio = useRovingRadio(
    MAP_CATALOG.map((m) => m.id),
    mapId,
    selectMap,
  );

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-5 px-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-teal-500/20 pb-4">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.4em] text-teal-400/70">Single Player</p>
          <h1 className="text-3xl font-black uppercase tracking-tight text-slate-100">Skirmish vs AI</h1>
        </div>
      </header>
      <MenuMusic scene={starting ? 'off' : 'menu'} />

      <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Your country</h2>
        {/* The playable list (backlog M4.1): one row on wider screens however many nations are playable. */}
        <div className="grid grid-cols-2 gap-2 sm:auto-cols-fr sm:grid-flow-col" role="radiogroup" aria-label="Country">
          {PLAYABLE_NATION_ORDER.map((id, i) => {
            const c = getCountry(id);
            const active = id === countryId;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                {...countryRadio(i)}
                aria-checked={active}
                onClick={() => setCountryId(id)}
                className={`rounded-sm border px-3 py-2 text-left transition ${
                  active ? 'border-teal-400 bg-teal-500/15' : 'border-slate-700 bg-slate-900/60 hover:border-teal-500/60'
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <span className="h-2.5 w-2.5 rotate-45" style={{ background: c.color }} />
                  {c.name}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-slate-400 line-clamp-2">{c.passiveName}</span>
              </button>
            );
          })}
        </div>
        <NationSummary countryId={countryId} />
      </section>

      <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
        <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Alliances</h2>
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
                className={`rounded-sm border px-3 py-2 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  active && !blocked ? 'border-teal-400 bg-teal-500/15' : 'border-slate-700 bg-slate-900/60 enabled:hover:border-teal-500/60'
                }`}
              >
                <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-slate-100">
                  {m.label}
                  {m.id === 'ffa' && initial.newcomer && (
                    <span className="rounded-sm bg-amber-500/20 px-1 font-mono text-[10px] uppercase tracking-wider text-amber-200">New? Start here</span>
                  )}
                </span>
                <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">{blocked ?? m.hint}</span>
              </button>
            );
          })}
        </div>
        {playedMode !== mode && (
          <p className="mt-2 text-xs text-amber-300/90">
            {SKIRMISH_MODES.find((m) => m.id === mode)!.label} needs a spawn for every nation on this map: playing Balanced blocs instead.
          </p>
        )}
        {playedMode !== 'ffa' && (
          <div className="mt-3 space-y-1 text-[11px] text-slate-400">
            <p>
              <span className="font-semibold text-slate-200">You start in: {blocName(mySide)}</span>
              {playedMode === 'open'
                ? ' · everyone starts alone; open the Diplomacy panel in the match to propose alliances.'
                : ` · ${allies === 0 ? 'no starting allies' : `${allies} AI ${allies === 1 ? 'ally' : 'allies'}`}, alliance cap ${plan.cap}.`}
            </p>
            <p className="text-slate-400">
              Starting alignment loosely based on present-day agreements; not a judgement.
              {playedMode === 'locked' ? ' Alliances are locked for this match.' : ' Presidents can change alliances in the match.'}
            </p>
          </div>
        )}
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
          <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">Battlefield</h2>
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
                className={`flex min-w-0 items-center gap-2 rounded-sm border p-1.5 text-left transition ${
                  m.id === mapId
                    ? 'border-teal-400 bg-teal-500/20 text-teal-100'
                    : 'border-slate-700 bg-slate-900/60 text-slate-300 hover:border-teal-500/60'
                }`}
              >
                <MapThumb mapId={m.id} compact className="h-11 w-11 shrink-0 rounded-sm border border-slate-800" />
                <span className="flex min-w-0 flex-1 flex-col items-start">
                  {/* Small labels: slate-400 and 10px keep them at 4.5:1 or better on the card (playtest 6). */}
                  <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-slate-400">
                    {m.id === RANDOM_MAP_ID ? 'Field' : 'Theatre'}
                  </span>
                  {/* Wraps onto a second line on narrow phones rather than spilling past the tile (playtest 5). */}
                  <span className="max-w-full text-sm font-semibold leading-tight [overflow-wrap:anywhere]">{m.name}</span>
                  <span className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                    {m.size}×{m.size} · {m.maxPlayers}p
                  </span>
                </span>
              </button>
            ))}
          </div>
          <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.2em] text-teal-300/80">
            {map.id === RANDOM_MAP_ID ? `Field: ${map.name}` : `Theatre: ${map.name}`}
          </p>
          <MapThumb mapId={mapId} className="mt-1.5 h-36 rounded-sm border border-slate-800" />
          <p className="mt-2 text-xs text-slate-400">
            {map.blurb} <span className="whitespace-nowrap tabular-nums">{map.maxPlayers} spawns.</span>
          </p>
        </section>

        <section className="rounded-sm border border-slate-700/80 bg-slate-950/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-mono text-[11px] uppercase tracking-[0.3em] text-teal-300/80">
              {playedMode === 'ffa' ? 'Opponents' : 'AI nations'} ({aiCount}/{maxOpponents})
            </h2>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={seatsFull}
                title={fullTitle}
                onClick={() =>
                  // A new row copies the last row's difficulty (a newcomer on Easy stays on Easy).
                  setOpponents((l) => [...l.slice(0, maxOpponents), { countryId: 'random', difficulty: l.slice(0, maxOpponents).at(-1)?.difficulty ?? 'normal' }])
                }
                className="rounded-sm border border-teal-500/50 px-2 py-0.5 pointer-coarse:min-h-10 pointer-coarse:px-3 font-mono text-[10px] uppercase tracking-widest text-teal-200 enabled:hover:bg-teal-500/15 disabled:opacity-40"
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
                  className="rounded-sm border border-emerald-500/50 px-2 py-0.5 pointer-coarse:min-h-10 pointer-coarse:px-3 font-mono text-[10px] uppercase tracking-widest text-emerald-200 enabled:hover:bg-emerald-500/15 disabled:opacity-40"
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
            <p className={`mt-2 text-[11px] ${sideEdge ? 'text-teal-200/90' : 'text-amber-300/90'}`}>
              {sideEdge
                ? `Sides are ${unevenSides}: your side has the numbers, an easier fight. ${seatsFull ? 'Remove a partner nation, or pick a map with more spawns, for even sides.' : 'Add an AI nation for even sides.'}`
                : `Sides are ${unevenSides}: you are outnumbered, a harder fight. ${seatsFull ? 'Remove an AI for even sides.' : 'Add a partner nation or remove an AI for even sides.'}`}
            </p>
          )}
          <p className="mt-2 text-[11px] text-slate-400">
            AI commanders play every country from data, issue the same commands as players and know where your base is.
          </p>
        </section>
      </div>

      {/* Sticky so the start button is always one tap away (above the phone tab bar, 4rem). */}
      <div className="sticky bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 -mx-4 flex items-center justify-between gap-3 border-t border-slate-700/80 bg-[#070b10]/95 px-4 py-3 backdrop-blur md:bottom-0">
        {/* Phones: nation, AI count and mode, then the map (three short lines), so nothing is cut off. */}
        <p className="flex min-w-0 flex-col text-sm leading-tight text-slate-300 sm:block sm:truncate">
          <span className="truncate font-semibold text-slate-100">{isCountryId(countryId) ? getCountry(countryId).name : 'Random'}</span>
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
          data-sfx="confirm"
          disabled={starting}
          className="min-h-[52px] shrink-0 rounded-sm bg-[var(--cta)] px-4 font-mono text-sm font-bold uppercase tracking-[0.16em] text-[var(--on-cta)] sm:px-6 sm:tracking-[0.24em] hover:bg-[var(--cta-hover)] disabled:opacity-50"
        >
          {starting ? 'Deploying…' : 'Start skirmish'}
        </button>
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
    <div className="mt-3 grid gap-x-4 gap-y-1.5 border-t border-slate-800 pt-3 text-[12px] leading-snug text-slate-300 sm:grid-cols-2">
      {country.passives.map((p) => (
        <p key={p.name}>
          <span className="font-semibold text-slate-100">{p.name}:</span> {describePassive(p).join(' · ') || p.description}
        </p>
      ))}
      {exclusives.length > 0 && (
        <p>
          <span className="font-semibold text-slate-100">Exclusive units:</span> {exclusives.map((u) => u.name).join(', ')}
        </p>
      )}
      <p>
        <span className="font-semibold text-slate-100">Superweapon:</span> {tree.superweapon.name}
      </p>
    </div>
  );
}
