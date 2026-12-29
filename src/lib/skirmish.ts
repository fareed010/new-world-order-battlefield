/**
 * Single-player skirmish sessions: a MatchConfig plus the AI seats, kept in sessionStorage so
 * /play/[matchId] can start the match locally (no relay server involved).
 *
 * Skirmish modes (backlog M4.5, design (g) "Skirmish"): 'ffa' is today's free-for-all (no diplomacy,
 * no blocIds: the config is exactly the legacy one). The other modes copy the starting blocs from
 * src/config/blocs.ts into MatchConfig.players[].blocId and set MatchConfig.diplomacy:
 * - 'open': everyone starts solo; alliances may form (AIs propose to bloc mates from think 3);
 * - 'balanced': starting blocs, sides levelled by dropping the excess bloc members (highest slot
 *   first, never the player) to solo;
 * - 'blocs': starting blocs as they are (the sim's alliance cap applies); 'locked': the same, and
 *   alliances never change. Both are greyed out when the roster has more nations than the map has
 *   spawns (5 nations on a 4-spawn map): dropping a nation to fit would silently change the sides.
 * 'random' AI countries are drawn from the side with fewer nations (ties: the side facing the player),
 * so random rosters make two sides; partner AI nations (the non-playable partner countries, played as
 * whole AI nations) join whichever side has fewer nations (ties: the player's side, an AI ally).
 */

import type { AIDifficulty, SkirmishBot } from '@/engine';
import { NEW_BATTLE, PLAYABLE_COUNTRY_IDS, getCountry, isCountryId, isPlayableCountryId } from '@/config/countries';
import { AI_NAVAL_MAPS } from '@/config/ai';
import { difficultyLevels } from '@/config/aiLabels';
import { BLOCS, NONALIGNED_PARTNERS, blocOf } from '@/config/blocs';
import { fairSeed } from '@/app/play/[matchId]/game3d/sky/weather';
import { clearDiary } from './battleDiary';
import { isDayTime, isWeather, seedFor, type Conditions } from './battleConditions';
import { CAMPAIGN } from '@/config/campaign';
import { campaignClosing, campaignProgress, followingBattle, isFinale, levelOfBattle, matchObjective, withWin, type FollowingBattle } from './campaign';
import { MAP_CATALOG, RANDOM_MAP_ID, WORLD_MAP_ID, getMapCatalogEntry, isBattlefieldId, type MapId } from '@/config/maps/catalog';
import { aiDisplayName } from '@/shared/aiNames';
import { TICK_RATE_HZ, isAIDifficultyId, type BlocId, type CountryId, type DiplomacyMode, type MatchConfig, type PlayerId } from '@/shared/types';

export const SKIRMISH_PREFIX = 'skirmish-';
const STORAGE_PREFIX = 'rts:skirmish:';
/** Local play has no network latency to hide. */
export const SKIRMISH_INPUT_DELAY_TICKS = 1;
export const HUMAN_PLAYER_ID: PlayerId = 'human';

export interface SkirmishOpponent {
  /** 'random' picks a country at start. */
  countryId: CountryId | 'random';
  difficulty: AIDifficulty;
}

export const SKIRMISH_MODE_IDS = ['ffa', 'open', 'balanced', 'blocs', 'locked'] as const;
export type SkirmishMode = (typeof SKIRMISH_MODE_IDS)[number];
export function isSkirmishMode(v: unknown): v is SkirmishMode {
  return (SKIRMISH_MODE_IDS as readonly unknown[]).includes(v);
}

/** Mode cards (setup screen), in display order. 'ffa' is the newcomer default. */
export const SKIRMISH_MODES: ReadonlyArray<{ id: SkirmishMode; label: string; hint: string; diplomacy: DiplomacyMode | null }> = [
  { id: 'ffa', label: 'Free-for-all', hint: 'Every nation for itself. No alliances.', diplomacy: null },
  { id: 'open', label: 'Open diplomacy', hint: 'Everyone starts alone. Propose alliances in the battle; AIs court their bloc mates.', diplomacy: 'open' },
  { id: 'balanced', label: 'Balanced blocs', hint: 'Start in your bloc with even sides; extra bloc members start alone.', diplomacy: 'blocs' },
  { id: 'blocs', label: 'Starting blocs', hint: 'Start allied with your real-world bloc, even if the sides are uneven. Alliances can change.', diplomacy: 'blocs' },
  { id: 'locked', label: 'Locked blocs', hint: 'Start in your bloc; alliances can never change.', diplomacy: 'locked' },
];

/**
 * Home's AI partner card link (polish loop 68: the cards were dead ends): a skirmish with that partner
 * beside you. A bloc partner opens Starting blocs as the bloc's first superpower; a non-aligned one
 * (no bloc) opens Open diplomacy with your current nation. Partners are dropped in free-for-all, so
 * the mode is always in the link. Built from BLOCS, never from country names.
 */
export function partnerSkirmishHref(partnerId: CountryId): string {
  const bloc = BLOCS.find((b) => b.partners.includes(partnerId));
  const q = new URLSearchParams();
  q.set('partners', `${partnerId}:normal`);
  q.set('mode', bloc ? 'blocs' : 'open');
  if (bloc?.superpowers[0]) q.set('country', bloc.superpowers[0]);
  return `/skirmish?${q.toString().replace(/%3A/g, ':')}`;
}

/** The fields of a stored last skirmish (lib/profile LastSkirmish) that its summary reads. */
export interface SkirmishSummarySource {
  countryId: CountryId;
  mapId: string;
  ai: ReadonlyArray<{ difficulty: string }>;
  mode?: SkirmishMode;
  partners?: ReadonlyArray<{ difficulty: string }>;
}

/**
 * One line for a stored skirmish: 'Iran vs 2 AI + 2 partner AI · Recruit · Balanced blocs · Procedural
 * theatre'. Partners count only outside free-for-all (they are dropped there). Shared by Home's Continue
 * card and the Play hub's Quick skirmish (polish loop 68: the hub left out partners and the mode, so
 * 'One click' started an alliance match the copy never mentioned). `levels` adds the AI levels.
 */
export function lastSkirmishSummary(s: SkirmishSummarySource, opts: { levels?: boolean } = {}): string {
  const allied = s.mode !== undefined && s.mode !== 'ffa';
  const partners = allied ? (s.partners ?? []) : [];
  const mode = allied ? (SKIRMISH_MODES.find((m) => m.id === s.mode)?.label ?? null) : null;
  const map = getMapCatalogEntry(s.mapId).name;
  return [
    `${getCountry(s.countryId).name} vs ${s.ai.length} AI${partners.length ? ` + ${partners.length} partner AI` : ''}`,
    opts.levels ? difficultyLevels([...s.ai, ...partners].map((o) => o.difficulty)) : null,
    mode,
    /theatre$/i.test(map) ? map : `${map} theatre`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Partner countries that can join a skirmish as whole AI nations (defined, not playable, design (e) Role 2). */
export const SKIRMISH_PARTNER_IDS: readonly CountryId[] = [...BLOCS.flatMap((b) => b.partners), ...NONALIGNED_PARTNERS].filter(
  (id, i, all) => all.indexOf(id) === i && isCountryId(id) && !isPlayableCountryId(id),
);

export interface SkirmishSetup extends Conditions {
  playerName: string;
  countryId: CountryId;
  mapId: string;
  opponents: SkirmishOpponent[];
  /** Alliance mode (absent = 'ffa', today's free-for-all). */
  mode?: SkirmishMode;
  /** AI partner nations ('random' = a free partner country); ignored in 'ffa'. */
  partners?: SkirmishOpponent[];
  /** Events on the map: supply drops, a satellite, convoys (absent = on). */
  mapEvents?: boolean;
  /** FPV drones (absent = as in every new battle). */
  drones?: boolean;
  /**
   * A one-off challenge (the homepage Daily Operation, or a Rematch with its drawn nations pinned):
   * never stored as the player's last setup, so it does not become the default for PLAY vs AI, Quick
   * skirmish or the skirmish screen.
   */
  oneOff?: boolean;
  /**
   * The homepage Daily operation this one-off is (polish loop 63): the results card says when it was
   * completed (or failed). A Rematch keeps it; a harder / easier variant is another battle and drops it.
   * Or the operation of the campaign (src/config/campaign.ts), which counts against an easier AI too.
   */
  operation?: { codename: string; day?: number; campaignId?: string };
}

/** The part of a setup a /skirmish link can carry (polish loop 63). */
export type SkirmishQuerySetup = Pick<SkirmishSetup, 'countryId' | 'mapId' | 'opponents' | 'mode' | 'partners' | 'mapEvents' | 'drones' | keyof Conditions>;
/** Most AI rows a /skirmish link may carry (no map has more spawns). */
const MAX_QUERY_ROWS = 8;

/**
 * A /skirmish query string for a whole setup (polish loop 63): the Daily operation's Customise and a
 * one-off's Change setup open the setup screen on the battle itself (nation, map, AI roster, mode),
 * not on the player's last saved setup. `ai` and `partners` are comma-separated `country:difficulty`.
 */
export function skirmishSetupQuery(s: SkirmishQuerySetup): string {
  const rows = (list: readonly SkirmishOpponent[]) => list.map((o) => `${o.countryId}:${o.difficulty}`).join(',');
  const q = new URLSearchParams({ country: s.countryId, map: s.mapId, ai: rows(s.opponents), mode: s.mode ?? 'ffa' });
  if (s.partners?.length) q.set('partners', rows(s.partners));
  if (s.mapEvents === false) q.set('events', 'off');
  if (s.drones === false) q.set('drones', 'off');
  if (s.weather) q.set('weather', s.weather);
  if (s.time) q.set('time', s.time);
  return q.toString();
}

/**
 * The validated fields of a /skirmish query (anything missing or invalid is left out): `country` a
 * playable nation, `map` a catalog map, `ai` / `partners` rows of a known country (or 'random') and
 * difficulty, `mode` a skirmish mode, `events=off`, `drones=off`, `weather` and `time` the conditions.
 */
export function parseSkirmishQuery(get: (key: string) => string | null): Partial<SkirmishQuerySetup> {
  const out: Partial<SkirmishQuerySetup> = {};
  const country = get('country');
  if (isPlayableCountryId(country)) out.countryId = country;
  const map = get('map');
  if (isBattlefieldId(map)) out.mapId = map;
  const rows = (raw: string | null, ok: (id: string) => boolean): SkirmishOpponent[] | undefined => {
    if (raw === null) return undefined;
    const parsed: SkirmishOpponent[] = [];
    for (const part of raw.split(',').slice(0, MAX_QUERY_ROWS)) {
      const [id, difficulty] = part.split(':');
      if (!(id === 'random' || ok(id)) || !isAIDifficultyId(difficulty)) return undefined;
      parsed.push({ countryId: id as CountryId | 'random', difficulty });
    }
    return parsed;
  };
  const ai = rows(get('ai'), isPlayableCountryId);
  if (ai && ai.length > 0) out.opponents = ai;
  const partners = rows(get('partners'), (id) => SKIRMISH_PARTNER_IDS.includes(id));
  if (partners) out.partners = partners;
  const mode = get('mode');
  if (isSkirmishMode(mode)) out.mode = mode;
  const [weather, time] = [get('weather'), get('time')];
  if (get('events') === 'off') out.mapEvents = false;
  if (get('drones') === 'off') out.drones = false;
  if (isWeather(weather)) out.weather = weather;
  if (isDayTime(time)) out.time = time;
  return out;
}

/** One nation of a planned skirmish, in slot order (the player is slot 0). */
export interface SkirmishPlanNation {
  id: PlayerId;
  slot: number;
  /** 'random' only in a preview (planSkirmish without a random source). */
  countryId: CountryId | 'random';
  kind: 'human' | 'ai' | 'partner';
  difficulty: AIDifficulty | null;
  /** Index into setup.opponents / setup.partners (-1 for the player). */
  row: number;
  /** The side (bloc) the nation belongs to, or null (none). Known even for 'random' rows. */
  side: BlocId | null;
  /** MatchConfig blocId: the side, or null in 'ffa' and when levelled to solo ('balanced'). */
  blocId: BlocId | null;
  /**
   * How it starts relative to the player: 'self', 'ally' (same starting group, mirroring
   * Simulation.initAlliances and its cap), 'solo' (has a side but starts unaligned), or 'enemy'.
   */
  start: 'self' | 'ally' | 'solo' | 'enemy';
}

export interface SkirmishPlan {
  /** The mode actually played ('blocs'/'locked' fall back to 'balanced' when unavailable). */
  mode: SkirmishMode;
  diplomacy: DiplomacyMode | null;
  nations: SkirmishPlanNation[];
  /** Alliance size cap, (nations + 1) >> 1, as the sim computes it. */
  cap: number;
}

export interface SkirmishSession {
  config: MatchConfig;
  playerId: PlayerId;
  bots: SkirmishBot[];
  /** The setup this session was built from (for a rematch with the same settings). */
  setup?: SkirmishSetup;
  /** Set when the battle ended (playtest 13): a reload shows the result instead of restarting at 0:00. */
  finished?: { result: 'win' | 'loss' | 'draw'; durationS: number };
}

export function isSkirmishMatchId(matchId: string): boolean {
  return matchId.startsWith(SKIRMISH_PREFIX);
}

export function randomU32(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] >>> 0;
}

/** Spawns available to AI nations on the setup's map (at least 1). */
export function skirmishAiSeats(mapId: string): number {
  return Math.max(1, getMapCatalogEntry(mapId).maxPlayers - 1);
}

/**
 * The AI rows the setup screen shows on `mapId`: opponents first, then partners in the spawns left
 * (none in 'ffa'). The screen trims its lists to this when the map changes and judges Blocs / Locked
 * and the plan preview on it, so rows hidden by a smaller map never grey out a mode.
 */
export function fitSkirmishRoster<T>(mapId: string, opponents: readonly T[], partners: readonly T[], ffa = false): { opponents: T[]; partners: T[] } {
  const seats = skirmishAiSeats(mapId);
  const opp = opponents.slice(0, seats);
  return { opponents: opp, partners: ffa ? [] : partners.slice(0, Math.max(0, seats - opp.length)) };
}

/**
 * Why `mode` cannot be picked for this setup, or null. 'blocs' and 'locked' keep the roster's blocs
 * exactly, so they need a spawn for every listed nation (design (g): blocs with 5 nations is greyed
 * out on 4-spawn maps).
 */
export function skirmishModeBlockedReason(mode: SkirmishMode, setup: Pick<SkirmishSetup, 'mapId' | 'opponents' | 'partners'>): string | null {
  if (mode !== 'blocs' && mode !== 'locked') return null;
  const nations = 1 + setup.opponents.length + (setup.partners?.length ?? 0);
  const spawns = getMapCatalogEntry(setup.mapId).maxPlayers;
  return nations > spawns ? `${nations} nations, ${spawns} spawns on this map: pick a bigger map or remove an AI.` : null;
}

/** The mode a setup plays: unknown → 'ffa'; an unavailable 'blocs'/'locked' → 'balanced'. */
export function effectiveSkirmishMode(setup: Pick<SkirmishSetup, 'mode' | 'mapId' | 'opponents' | 'partners'>): SkirmishMode {
  const mode = isSkirmishMode(setup.mode) ? setup.mode : 'ffa';
  return skirmishModeBlockedReason(mode, setup) ? 'balanced' : mode;
}

/**
 * The Diplomacy panel's mode line for a skirmish, when the sim's diplomacy mode alone would name the
 * wrong one: 'balanced' plays as diplomacy 'blocs' (playtest 5: the panel said "Starting blocs").
 */
export function skirmishDiplomacyLabel(setup: Pick<SkirmishSetup, 'mode' | 'mapId' | 'opponents' | 'partners'>): string | undefined {
  return effectiveSkirmishMode(setup) === 'balanced' ? 'Balanced blocs · alignment may change' : undefined;
}

/** The sides, in BLOCS order: blocs with at least one playable superpower. */
const SIDES: readonly BlocId[] = BLOCS.filter((b) => b.superpowers.some((c) => isPlayableCountryId(c))).map((b) => b.id);

function pickFrom(pool: readonly CountryId[], taken: ReadonlySet<CountryId>, rand: () => number): CountryId {
  const free = pool.filter((c) => !taken.has(c));
  const from = free.length ? free : pool;
  return from[rand() % from.length];
}

/**
 * Plan a skirmish: slots, countries, sides, blocIds and how each nation starts relative to the
 * player. With `rand` (a uint32 source) every 'random' row gets a country; without it 'random' rows
 * stay 'random' (the setup screen's preview: sides never depend on the draws). The roster is clamped
 * to the map's spawns, opponents first; partner nations are ignored in 'ffa'.
 */
export function planSkirmish(setup: SkirmishSetup, rand?: () => number): SkirmishPlan {
  const mode = effectiveSkirmishMode(setup);
  const diplomacy = SKIRMISH_MODES.find((m) => m.id === mode)!.diplomacy;
  const seats = skirmishAiSeats(setup.mapId);
  const opponents = setup.opponents.slice(0, seats);
  const partners = mode === 'ffa' ? [] : (setup.partners ?? []).slice(0, seats - opponents.length);
  const human: SkirmishPlanNation = {
    id: HUMAN_PLAYER_ID,
    slot: 0,
    countryId: setup.countryId,
    kind: 'human',
    difficulty: null,
    row: -1,
    side: blocOf(setup.countryId),
    blocId: null,
    start: 'self',
  };
  const nations: SkirmishPlanNation[] = [human];
  const taken = new Set<CountryId>([setup.countryId]);
  const sideCount = (b: BlocId) => nations.filter((n) => n.side === b).length;
  /** The side with fewest nations; ties prefer the player's side (`toPlayer`) or the other one. */
  const smallerSide = (toPlayer: boolean): BlocId | null => {
    if (SIDES.length === 0) return null;
    const least = Math.min(...SIDES.map(sideCount));
    const tied = SIDES.filter((b) => sideCount(b) === least);
    return (toPlayer ? tied.find((b) => b === human.side) : tied.find((b) => b !== human.side)) ?? tied[0];
  };

  opponents.forEach((o, i) => {
    let countryId: CountryId | 'random' = o.countryId;
    let side: BlocId | null;
    if (mode === 'ffa') {
      // Legacy draw: 'random' never mirrors a nation already in the match while others are free.
      side = null;
      if (countryId === 'random' && rand) countryId = pickFrom(PLAYABLE_COUNTRY_IDS, taken, rand);
    } else if (countryId === 'random') {
      side = smallerSide(false);
      const pool = PLAYABLE_COUNTRY_IDS.filter((c) => blocOf(c) === side);
      if (rand) countryId = pickFrom(pool.length ? pool : PLAYABLE_COUNTRY_IDS, taken, rand);
    } else {
      side = blocOf(countryId);
    }
    if (countryId !== 'random') taken.add(countryId);
    nations.push({ id: skirmishOpponentNationId(i), slot: i + 1, countryId, kind: 'ai', difficulty: o.difficulty, row: i, side, blocId: null, start: 'enemy' });
  });
  partners.forEach((o, i) => {
    const side = smallerSide(true);
    let countryId: CountryId | 'random' = o.countryId;
    if (countryId === 'random' && rand) countryId = pickFrom(SKIRMISH_PARTNER_IDS, taken, rand);
    if (countryId !== 'random') taken.add(countryId);
    const slot = nations.length;
    nations.push({ id: `ai-${slot}`, slot, countryId, kind: 'partner', difficulty: o.difficulty, row: i, side, blocId: null, start: 'enemy' });
  });

  if (mode !== 'ffa') for (const n of nations) n.blocId = n.side;
  if (mode === 'balanced') {
    // Level the sides: drop the highest-slot member (never the player) of the larger side to solo.
    for (;;) {
      const counts = SIDES.map((b) => nations.filter((n) => n.blocId === b).length);
      const hi = counts.indexOf(Math.max(...counts));
      if (counts[hi] - Math.min(...counts) <= 1) break;
      let drop: SkirmishPlanNation | undefined;
      for (const n of nations) if (n.blocId === SIDES[hi] && n.kind !== 'human') drop = n;
      if (!drop) break;
      drop.blocId = null;
    }
  }

  const cap = (nations.length + 1) >> 1;
  const group = startingGroups(nations, diplomacy);
  const blocStart = diplomacy === 'blocs' || diplomacy === 'locked';
  for (let i = 1; i < nations.length; i++) {
    const n = nations[i];
    const founder = n.blocId === null ? -1 : nations.findIndex((q) => q.blocId === n.blocId);
    if (group[i] === group[0]) n.start = 'ally';
    else if (blocStart && n.side !== null && (founder < 0 || group[i] !== group[founder])) n.start = 'solo';
    else n.start = 'enemy';
  }
  return { mode, diplomacy, nations, cap };
}

/**
 * Starting alliance groups exactly as Simulation.initAlliances: in slot order a nation joins its
 * bloc's group while the group is below the cap ('open' and 'ffa': everyone solo). `nations` in
 * slot order; returns each nation's group (the index of its group's first member).
 */
function startingGroups(nations: ReadonlyArray<{ blocId?: BlocId | null }>, diplomacy: DiplomacyMode | null | undefined): number[] {
  const cap = (nations.length + 1) >> 1;
  const group = nations.map((_, i) => i);
  if (diplomacy === 'blocs' || diplomacy === 'locked') {
    nations.forEach((n, i) => {
      if (n.blocId == null) return;
      const first = nations.findIndex((q) => q.blocId === n.blocId);
      if (first === i) return;
      const size = nations.slice(0, i).filter((q, j) => q.blocId === n.blocId && group[j] === group[first]).length;
      if (size < cap) group[i] = group[first];
    });
  }
  return group;
}

/**
 * Nations of a played skirmish that started allied with `selfId` (same starting group), so a
 * difficulty change after the match touches only the opponent rows that were enemies.
 */
export function startingAllies(config: Pick<MatchConfig, 'players' | 'diplomacy'>, selfId: PlayerId): Set<PlayerId> {
  const nations = [...config.players].sort((a, b) => a.slot - b.slot);
  const group = startingGroups(nations, config.diplomacy);
  const me = nations.findIndex((n) => n.id === selfId);
  const out = new Set<PlayerId>();
  if (me < 0) return out;
  nations.forEach((n, i) => {
    if (i !== me && group[i] === group[me]) out.add(n.id);
  });
  return out;
}

/** Skirmish difficulty ladder, easiest first (rematch easier / next challenge step along it). */
export const SKIRMISH_DIFFICULTY_LADDER: readonly AIDifficulty[] = ['easy', 'medium', 'normal', 'hard'];

/** One step up (+1) or down (-1) the ladder, clamped at its ends. */
export function stepDifficulty(d: AIDifficulty, by: 1 | -1): AIDifficulty {
  const i = SKIRMISH_DIFFICULTY_LADDER.indexOf(d);
  const at = i < 0 ? SKIRMISH_DIFFICULTY_LADDER.indexOf('normal') : i;
  return SKIRMISH_DIFFICULTY_LADDER[Math.max(0, Math.min(SKIRMISH_DIFFICULTY_LADDER.length - 1, at + by))];
}

/** Opponent row `row` of a skirmish setup plays as this nation id (see planSkirmish). */
export function skirmishOpponentNationId(row: number): PlayerId {
  return `ai-${row + 1}`;
}

/**
 * The setup with every 'random' row replaced by the country it drew in `config` (Rematch replays
 * the same nations; playtest 6: it rerolled the opponent and the partner). Row ids follow planSkirmish.
 */
export function pinSkirmishCountries(setup: SkirmishSetup, config: Pick<MatchConfig, 'players'>): SkirmishSetup {
  const plan = planSkirmish(setup);
  const pin = (rows: readonly SkirmishOpponent[], kind: 'ai' | 'partner'): SkirmishOpponent[] =>
    rows.map((o, row) => {
      if (o.countryId !== 'random') return o;
      const id = plan.nations.find((n) => n.kind === kind && n.row === row)?.id;
      const drawn = id === undefined ? undefined : config.players.find((pl) => pl.id === id)?.countryId;
      return drawn && isCountryId(drawn) ? { ...o, countryId: drawn } : o;
    });
  return { ...setup, opponents: pin(setup.opponents, 'ai'), ...(setup.partners ? { partners: pin(setup.partners, 'partner') } : {}) };
}

/** The MatchConfig players and bots of a fully drawn plan (every country resolved). */
export function skirmishPlayers(setup: SkirmishSetup, plan: SkirmishPlan): { players: MatchConfig['players']; bots: SkirmishBot[] } {
  const players: MatchConfig['players'] = [];
  const bots: SkirmishBot[] = [];
  for (const n of plan.nations) {
    if (n.countryId === 'random') throw new Error('skirmishPlayers: the plan has undrawn countries');
    const name =
      n.kind === 'human' ? setup.playerName.trim() || 'Commander' : aiDisplayName(n.slot, n.difficulty ?? '', n.kind !== 'ai');
    // 'ffa' keeps the legacy config byte for byte: no blocId key at all.
    players.push(plan.diplomacy ? { id: n.id, name, slot: n.slot, countryId: n.countryId, blocId: n.blocId } : { id: n.id, name, slot: n.slot, countryId: n.countryId });
    if (n.kind !== 'human') bots.push({ playerId: n.id, difficulty: n.difficulty! });
  }
  return { players, bots };
}

/** The next battlefield with room for everyone in this setup: a new challenge is fought somewhere else. */
export function nextBattlefield(setup: SkirmishSetup, dryLand = false): MapId {
  const seats = setup.opponents.length + (setup.partners?.length ?? 0);
  const at = MAP_CATALOG.findIndex((m) => m.id === setup.mapId);
  for (let i = 1; i <= MAP_CATALOG.length; i++) {
    const m = MAP_CATALOG[(at + i) % MAP_CATALOG.length];
    if (m.id !== RANDOM_MAP_ID && m.id !== WORLD_MAP_ID && m.maxPlayers > seats && !(dryLand && AI_NAVAL_MAPS.includes(m.id))) return m.id;
  }
  return MAP_CATALOG[at]?.id ?? RANDOM_MAP_ID;
}

/**
 * After a win: every rival one level up, on another map. The first Regular is not fought where nations meet at sea: a
 * stand-in for a newcomer who had beaten Recruit won 1 of 12 battles there and 34 of 42 on the other maps.
 */
export function nextChallenge(setup: SkirmishSetup, isRival: (row: number) => boolean): SkirmishSetup {
  const opponents = setup.opponents.map((o, i) => (isRival(i) ? { ...o, difficulty: stepDifficulty(o.difficulty, 1) } : o));
  const dryLand = opponents.some((o, i) => isRival(i) && o.difficulty === 'medium');
  return { ...setup, operation: undefined, opponents, mapId: nextBattlefield(setup, dryLand) };
}

/** Build a skirmish session (seats clamped to the map's spawn count) and store it. A player's `first` is fought by day in clear weather, unless they wished for something else. */
export function createSkirmish(setup: SkirmishSetup, first = false): SkirmishSession {
  const plan = planSkirmish(setup, randomU32);
  const matchId = newSkirmishId();
  const { players, bots } = skirmishPlayers(setup, plan);
  const opponents = setup.opponents.slice(0, skirmishAiSeats(setup.mapId));
  const partners = plan.nations.filter((n) => n.kind === 'partner').map((n) => setup.partners![n.row]);
  const goal = CAMPAIGN.find((op) => op.id === setup.operation?.campaignId)?.goal;
  const session: SkirmishSession = {
    playerId: HUMAN_PLAYER_ID,
    bots,
    setup: { ...setup, opponents, mode: plan.mode, partners },
    config: {
      matchId,
      matchSeed: setup.weather || setup.time ? seedFor(setup.mapId, setup, randomU32) : first ? fairSeed(setup.mapId, randomU32) : randomU32(),
      tickRateHz: TICK_RATE_HZ,
      inputDelayTicks: SKIRMISH_INPUT_DELAY_TICKS,
      mapId: setup.mapId,
      players,
      ...(plan.diplomacy ? { diplomacy: plan.diplomacy } : {}),
      ...(setup.mapEvents === false ? {} : { mapEvents: true }),
      ...NEW_BATTLE,
      ...(setup.drones === false ? { drones: false } : {}),
      ...(goal ? { objective: matchObjective(goal, HUMAN_PLAYER_ID) } : {}),
    },
  };
  keepSkirmish(session);
  return session;
}

let upcoming: string | null = null;
/** The id the next battle alone will have, so that its page can be fetched before it is asked for (app/menu/launch.ts). */
export const upcomingSkirmishId = (): string => (upcoming ??= `${SKIRMISH_PREFIX}${randomU32().toString(36)}`);

export function newSkirmishId(): string {
  const id = upcomingSkirmishId();
  upcoming = null;
  return id;
}

/** Stores a session for /play/<its match id>. */
export function keepSkirmish(session: SkirmishSession): void {
  try {
    sessionStorage.setItem(STORAGE_PREFIX + session.config.matchId, JSON.stringify(session));
  } catch {
    /* storage unavailable: the play page will report it */
  }
}

export function loadSkirmish(matchId: string): SkirmishSession | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_PREFIX + matchId);
    if (!raw) return null;
    const s = JSON.parse(raw) as SkirmishSession;
    return s?.config?.matchId === matchId && Array.isArray(s.bots) ? s : null;
  } catch {
    return null;
  }
}

/** Record a skirmish's end on its stored session, so a reload of its URL shows the result. */
export function markSkirmishFinished(matchId: string, result: 'win' | 'loss' | 'draw', durationS: number): void {
  const s = loadSkirmish(matchId);
  if (!s || s.finished) return;
  const { setup } = s;
  const campaignId = setup?.operation?.campaignId;
  if (setup && campaignId && result === 'win') campaignProgress.update((p) => withWin(p, campaignId, durationS, levelOfBattle(setup)));
  clearDiary(matchId);
  try {
    sessionStorage.setItem(STORAGE_PREFIX + matchId, JSON.stringify({ ...s, finished: { result, durationS: Math.max(0, Math.floor(durationS)) } }));
  } catch {
    /* storage unavailable */
  }
}

/**
 * Skirmishes whose battlefield is mounted in this page (polish loop 66). The play page shows the stored
 * result card only when a finished session is opened afresh (a reload, Back): the battle that just
 * finished here keeps its after-action report even though its session is now marked finished.
 */
const mountedSkirmishes = new Map<string, number>();

/** Hold a skirmish's battlefield as mounted; call the returned release on unmount. */
export function holdSkirmishMounted(matchId: string): () => void {
  mountedSkirmishes.set(matchId, (mountedSkirmishes.get(matchId) ?? 0) + 1);
  return () => {
    const n = (mountedSkirmishes.get(matchId) ?? 0) - 1;
    if (n > 0) mountedSkirmishes.set(matchId, n);
    else mountedSkirmishes.delete(matchId);
  };
}

/**
 * The 'Skirmish over' card for a stored session (or none): what PlayClient shows on a reload and
 * GameCanvas on a cached route shown again (polish loop 67: Forward back to a finished skirmish said
 * 'You left this skirmish' and dropped its result).
 */
export function skirmishEndedCard(s: Pick<SkirmishSession, 'finished' | 'setup' | 'config'> | null): {
  finished?: SkirmishSession['finished'];
  setupHref: string;
  /** A battle of the campaign: it starts again as the same operation, which no link to the setup screen can. */
  campaign?: { again: SkirmishSetup; next: FollowingBattle | null; /** The closing words, after the last operation is won. */ closing: string | null };
} {
  if (s?.config.theatre) return { finished: s.finished, setupHref: '/#crisis' };
  if (!s?.finished) return { setupHref: '/skirmish' };
  const { finished, setup } = s;
  if (!setup) return { finished, setupHref: '/skirmish' };
  if (CAMPAIGN.some((op) => op.id === setup.operation?.campaignId)) {
    const won = finished.result === 'win';
    const progress = campaignProgress.get();
    return {
      finished,
      setupHref: '/#campaign',
      campaign: { again: setup, next: won ? followingBattle(setup, progress) : null, closing: won && isFinale(setup.operation?.campaignId) ? campaignClosing(progress) : null },
    };
  }
  return { finished, setupHref: `/skirmish?${skirmishSetupQuery(pinSkirmishCountries(setup, s.config))}` };
}

/** The play page shows the 'Skirmish over' card instead of the battlefield (playtest 13, polish loop 66). */
export function showsSkirmishResult(s: Pick<SkirmishSession, 'finished' | 'config'>): boolean {
  return !!s.finished && !mountedSkirmishes.has(s.config.matchId);
}

/**
 * Forget a skirmish session (Leave / Back to HQ / Change setup): a reload or browser Back to its URL
 * then shows "Skirmish ended" instead of restarting the battle.
 */
export function clearSkirmish(matchId: string): void {
  clearDiary(matchId);
  try {
    sessionStorage.removeItem(STORAGE_PREFIX + matchId);
  } catch {
    /* storage unavailable */
  }
}
