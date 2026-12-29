/**
 * URL parameters of /dev3d. Every one is optional.
 *
 *   module=units,terrain   only these render modules, plus camera and sky (`bare=1`: nothing added). Default: all
 *   scene=lineup           a showcase scene of the first module named in `module` (ModuleExports.scenes)
 *   map=irn                map id (src/config/maps/catalog.ts)
 *   t=120                  match time in seconds the battle is stepped to before the first frame
 *   tick=2400              the same as an exact tick; wins over `t`
 *   freeze=1               the battle stays on that tick (default: it runs on in real time)
 *   nations=4  seed=7  difficulty=hard  mode=blocs   the roster; AI plays every nation
 *   country=irn            the local nation's country
 *   theatre=gulf  side=1   World Crisis there, seen from the second side (default: the first); `map` and the roster are then its own
 *   staged=1               flights, mines and lost crews on a timetable, laid over that match; staged=8 is a full sky
 *                          with drones=1 and no theatre: three Drone Teams of every nation at the local base, sent again and again
 *   war=1                  the bots of both cabinets fight that match (default: nobody gives an order)
 *   sky=match              weather and start hour from the seed, as in a match (default: a clear day from 9:00)
 *   events=1               supply drops, a satellite, convoys (MatchConfig.mapEvents)
 *   arms=0                 the common weapons of battles before loop 276 (default: every nation's own, MatchConfig.nativeArms)
 *   drones=0               without FPV drones and what stops them (MatchConfig.drones); drones=1 makes room for `staged` teams
 *   cards=1                no battle: the build cards and unit cards of `country` (arms=0: the common ones);
 *                          cards=longest: made-up ones with the longest words a card may carry
 *   fog=0                  see the whole map
 *   view=globe|command|third|first
 *   follow=main_tank       unit type or entity id for third / first person (default: an armed own unit)
 *   yaw=90  pitch=-10      look direction in degrees for third / first person (default: the unit's facing, -8)
 *   x=40 z=52 zoom=1       command view centre tile (default: the local base) and zoom
 *   focus=fight            command view centre: the latest visible fight
 *   eye=60,8,70 look=64,0,60   a fixed camera; heights are above the ground
 *   quality=low|medium|high  motion=reduced
 *   hud=1|0                the stats line (default: on, but off for `npm run shot`)
 */

import { THEATRES, getTheatre, isTheatreId } from '@/config/theatre';
import type { TheatreId } from '@/shared/types';
import { MODULE_NAMES, isQuality, isViewMode, type ModuleName, type Quality, type ViewMode } from '../play/[matchId]/game3d/contract';
import { TICK_RATE_HZ, isAIDifficultyId } from '@/shared/types';
import { PLAYABLE_COUNTRY_IDS, isPlayableCountryId, type PlayableCountryId } from '@/config/countries';
import { isMapId } from '@/config/maps/catalog';
import { isSkirmishMode, type SkirmishMode } from '@/lib/skirmish';
import type { AIDifficulty } from '@/engine';

export type Triple = readonly [number, number, number];

export interface Dev3DParams {
  /** World Crisis in this theatre, seen from side 0 or 1; `staged` = flights on a timetable, that many times over. Without a theatre: Drone Teams. */
  theatre: TheatreId | null;
  side: 0 | 1;
  staged: number;
  war: boolean;
  modules: ReadonlySet<ModuleName>;
  scenes: Partial<Record<ModuleName, string>>;
  mapId: string;
  tick: number;
  freeze: boolean;
  nations: number;
  seed: number;
  difficulty: AIDifficulty;
  mode: SkirmishMode;
  countryId: PlayableCountryId;
  matchSky: boolean;
  fog: boolean;
  events: boolean;
  arms: boolean;
  drones: boolean;
  cards: boolean;
  longestCards: boolean;
  view: ViewMode;
  follow: string | null;
  yaw: number | null;
  pitch: number;
  x: number | null;
  z: number | null;
  zoom: number;
  focusFight: boolean;
  fixedCamera: { eye: Triple; look: Triple } | null;
  quality: Quality;
  reducedMotion: boolean;
  hud: boolean | null;
}

/** Throws with the list of valid values, so a typo in a URL never silently shows something else. */
export function parseParams(search: string): Dev3DParams {
  const q = new URLSearchParams(search);
  const pick = <T extends string>(key: string, valid: (v: unknown) => v is T, fallback: T, list: readonly string[]): T => {
    const v = q.get(key);
    if (v === null) return fallback;
    if (!valid(v)) throw new Error(`${key}=${v}: use one of ${list.join(', ')}`);
    return v;
  };
  const num = <F extends number | null>(key: string, fallback: F): number | F => {
    const v = q.get(key);
    if (v === null) return fallback;
    const n = Number(v);
    if (v === '' || !Number.isFinite(n)) throw new Error(`${key}=${v}: not a number`);
    return n;
  };
  const triple = (key: string): Triple | null => {
    const v = q.get(key);
    if (v === null) return null;
    const p = v.split(',').map(Number);
    if (p.length !== 3 || !p.every(Number.isFinite)) throw new Error(`${key}=${v}: use x,y,z`);
    return [p[0], p[1], p[2]];
  };

  const named = (q.get('module') ?? 'all').split(',');
  const modules = new Set<ModuleName>();
  for (const n of named) {
    if (n === 'all') for (const m of MODULE_NAMES) modules.add(m);
    else if ((MODULE_NAMES as readonly string[]).includes(n)) modules.add(n as ModuleName);
    else throw new Error(`module=${n}: use all or some of ${MODULE_NAMES.join(', ')}`);
  }
  if (q.get('bare') !== '1') modules.add('camera').add('sky');
  const scene = q.get('scene');
  if (scene && named[0] === 'all') throw new Error('scene needs module=<its module>');

  const eye = triple('eye');
  const look = triple('look');
  if (!eye !== !look) throw new Error('eye and look go together');
  const isMap = (v: unknown): v is string => isMapId(v);
  const isDifficulty = (v: unknown): v is AIDifficulty => isAIDifficultyId(v);
  const hud = q.get('hud');
  const theatre = q.has('theatre') ? pick('theatre', isTheatreId, 'gulf', Object.keys(THEATRES)) : null;
  return {
    theatre,
    side: num('side', 0) === 1 ? 1 : 0,
    staged: theatre || q.get('drones') === '1' ? Math.max(0, Math.floor(num('staged', 0))) : 0,
    war: q.get('war') === '1',
    modules,
    scenes: scene ? { [named[0]]: scene } : {},
    mapId: theatre ? getTheatre(theatre).mapId : pick('map', isMap, 'irn', ['a map id from src/config/maps/catalog.ts']),
    tick: Math.max(0, Math.floor(num('tick', num('t', 60) * TICK_RATE_HZ))),
    freeze: q.get('freeze') === '1',
    nations: Math.max(2, Math.floor(num('nations', 4))),
    seed: num('seed', 1) >>> 0,
    difficulty: pick('difficulty', isDifficulty, 'hard', ['an AI difficulty from src/config/ai.ts']),
    mode: pick('mode', isSkirmishMode, 'ffa', ['a skirmish mode from src/lib/skirmish.ts']),
    countryId: pick('country', isPlayableCountryId, PLAYABLE_COUNTRY_IDS[0], PLAYABLE_COUNTRY_IDS),
    matchSky: q.get('sky') === 'match',
    fog: q.get('fog') !== '0',
    events: q.get('events') === '1',
    arms: q.get('arms') !== '0',
    drones: q.get('drones') !== '0',
    cards: q.get('cards') === '1' || q.get('cards') === 'longest',
    longestCards: q.get('cards') === 'longest',
    view: pick('view', isViewMode, 'command', ['globe', 'command', 'third', 'first']),
    follow: q.get('follow'),
    yaw: num('yaw', null),
    pitch: num('pitch', -8),
    x: num('x', null),
    z: num('z', null),
    zoom: Math.max(0.05, num('zoom', 1)),
    focusFight: q.get('focus') === 'fight',
    fixedCamera: eye && look ? { eye, look } : null,
    quality: pick('quality', isQuality, 'high', ['low', 'medium', 'high']),
    reducedMotion: q.get('motion') === 'reduced',
    hud: hud === null ? null : hud !== '0',
  };
}
