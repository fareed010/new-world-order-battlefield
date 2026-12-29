/**
 * The local player identity (docs/player-flows.md section 5, D2/D3/D4): call sign, insignia choices,
 * favourite nation, last skirmish setup and gameplay preferences. localStorage only (`rts.profile.v1`);
 * only the call sign is ever sent anywhere (to the relay, as the seat name, exactly as before).
 */
import { isDayTime, isWeather, type Conditions } from './battleConditions';
import { isPlayableCountryId, PLAYABLE_COUNTRY_IDS } from '@/config/countries';
import { isMapId } from '@/config/maps/catalog';
import { isBaseUnitId } from '@/config/units';
import { isAIDifficultyId, type AIDifficultyId, type CountryId } from '@/shared/types';
import { generateCallSign, sanitizeCallSign } from './callSign';
import { SKIRMISH_PARTNER_IDS, isSkirmishMode, type SkirmishMode } from './skirmish';
import { isObject, localStore, validTime } from './localStore';

export { generateCallSign, sanitizeCallSign } from './callSign';

export const PROFILE_KEY = 'rts.profile.v1';
/** The pre-profile name key; still written for one release so older lobby code keeps working. */
export const LEGACY_NAME_KEY = 'rts.commanderName';

export const EMBLEM_FRAMES = ['diamond', 'shield', 'roundel', 'plate'] as const;
export const EMBLEM_DEVICES = ['chevron1', 'chevron2', 'chevron3', 'star', 'wings', 'rifles'] as const;
export type EmblemFrame = (typeof EMBLEM_FRAMES)[number];
export type EmblemDevice = (typeof EMBLEM_DEVICES)[number];

export interface EmblemOverride {
  /** Regenerate bumps this; the generated parts come from {callSign, seed}. */
  seed: number;
  frame?: EmblemFrame;
  device?: EmblemDevice;
  tone?: number;
  sprite?: string | null;
}

export interface LastSkirmish extends Conditions {
  countryId: CountryId;
  mapId: string;
  ai: Array<{ countryId: CountryId | 'random'; difficulty: AIDifficultyId }>;
  /** Alliance mode (backlog M4.5); absent = 'ffa'. */
  mode?: SkirmishMode;
  /** AI partner nations (backlog M4.5); absent = none. */
  partners?: Array<{ countryId: CountryId | 'random'; difficulty: AIDifficultyId }>;
  /** Events on the map; absent = on. */
  mapEvents?: false;
  /** FPV drones; absent = on. */
  drones?: false;
}

export interface ProfilePrefs {
  autoReadyQuickPlay: boolean;
  autoDeployAlone: boolean;
  reducedMotion: 'system' | 'on' | 'off';
  /** Last single-player skirmish game speed, percent of real time (75 / 100 / 150 / 200). */
  skirmishSpeedPct: number;
  /**
   * Single-key shortcuts outside a match (P = Play on Home, M = sound). WCAG 2.1.4: a way to turn
   * character-key shortcuts off. Default on (the existing behaviour).
   */
  letterShortcuts: boolean;
}

export interface Profile {
  v: 1;
  callSign: string;
  emblem: EmblemOverride;
  favouriteNation: CountryId | null;
  lastSkirmish: LastSkirmish | null;
  prefs: ProfilePrefs;
  createdAt: number;
}

const DEFAULT_PREFS: ProfilePrefs = { autoReadyQuickPlay: true, autoDeployAlone: true, reducedMotion: 'system', skirmishSpeedPct: 100, letterShortcuts: true };
const SPEEDS_PCT: readonly number[] = [75, 100, 150, 200];

function legacyName(): string {
  try {
    return sanitizeCallSign(window.localStorage.getItem(LEGACY_NAME_KEY) ?? '');
  } catch {
    return '';
  }
}

/** A brand-new profile: the old saved name if there is one (migration), else a generated call sign. */
function freshProfile(): Profile {
  const migrated = typeof window === 'undefined' ? '' : legacyName();
  return {
    v: 1,
    callSign: migrated || (typeof window === 'undefined' ? 'COMMANDER' : generateCallSign()),
    emblem: { seed: 0 },
    favouriteNation: null,
    lastSkirmish: null,
    prefs: { ...DEFAULT_PREFS },
    createdAt: typeof window === 'undefined' ? 0 : Date.now(),
  };
}

const nation = (v: unknown): CountryId | null => (typeof v === 'string' && isPlayableCountryId(v) ? v : null);

function validEmblem(raw: unknown): EmblemOverride {
  if (!isObject(raw)) return { seed: 0 };
  const out: EmblemOverride = { seed: Number.isSafeInteger(raw.seed) ? (raw.seed as number) : 0 };
  if ((EMBLEM_FRAMES as readonly unknown[]).includes(raw.frame)) out.frame = raw.frame as EmblemFrame;
  if ((EMBLEM_DEVICES as readonly unknown[]).includes(raw.device)) out.device = raw.device as EmblemDevice;
  if (Number.isInteger(raw.tone) && (raw.tone as number) >= 0 && (raw.tone as number) < 16) out.tone = raw.tone as number;
  if (raw.sprite === null || (typeof raw.sprite === 'string' && isBaseUnitId(raw.sprite))) out.sprite = raw.sprite as string | null;
  return out;
}

function validSkirmish(raw: unknown): LastSkirmish | null {
  if (!isObject(raw)) return null;
  const countryId = nation(raw.countryId);
  if (!countryId || typeof raw.mapId !== 'string' || !isMapId(raw.mapId) || !Array.isArray(raw.ai)) return null;
  const ai = raw.ai
    .filter(isObject)
    .map((o) => ({
      countryId: o.countryId === 'random' ? ('random' as const) : nation(o.countryId),
      difficulty: isAIDifficultyId(o.difficulty) ? o.difficulty : ('normal' as const),
    }))
    .filter((o): o is LastSkirmish['ai'][number] => o.countryId !== null)
    .slice(0, 7);
  if (!ai.length) return null;
  const partners = (Array.isArray(raw.partners) ? raw.partners : [])
    .filter(isObject)
    .map((o) => ({
      countryId: o.countryId === 'random' || SKIRMISH_PARTNER_IDS.includes(o.countryId as string) ? (o.countryId as CountryId) : null,
      difficulty: isAIDifficultyId(o.difficulty) ? o.difficulty : ('normal' as const),
    }))
    .filter((o): o is NonNullable<LastSkirmish['partners']>[number] => o.countryId !== null)
    .slice(0, 7);
  return {
    countryId,
    mapId: raw.mapId,
    ai,
    ...(isSkirmishMode(raw.mode) && raw.mode !== 'ffa' ? { mode: raw.mode } : {}),
    ...(partners.length ? { partners } : {}),
    ...(raw.mapEvents === false ? { mapEvents: false } : {}),
    ...(raw.drones === false ? { drones: false } : {}),
    ...(isWeather(raw.weather) ? { weather: raw.weather } : {}),
    ...(isDayTime(raw.time) ? { time: raw.time } : {}),
  };
}

function validate(raw: unknown): Profile | null {
  if (!isObject(raw) || raw.v !== 1) return null;
  const callSign = sanitizeCallSign(raw.callSign);
  if (!callSign) return null;
  const p = isObject(raw.prefs) ? raw.prefs : {};
  return {
    v: 1,
    callSign,
    emblem: validEmblem(raw.emblem),
    favouriteNation: nation(raw.favouriteNation),
    lastSkirmish: validSkirmish(raw.lastSkirmish),
    prefs: {
      autoReadyQuickPlay: typeof p.autoReadyQuickPlay === 'boolean' ? p.autoReadyQuickPlay : DEFAULT_PREFS.autoReadyQuickPlay,
      autoDeployAlone: typeof p.autoDeployAlone === 'boolean' ? p.autoDeployAlone : DEFAULT_PREFS.autoDeployAlone,
      reducedMotion: p.reducedMotion === 'on' || p.reducedMotion === 'off' ? p.reducedMotion : 'system',
      skirmishSpeedPct: SPEEDS_PCT.includes(p.skirmishSpeedPct as number) ? (p.skirmishSpeedPct as number) : DEFAULT_PREFS.skirmishSpeedPct,
      letterShortcuts: typeof p.letterShortcuts === 'boolean' ? p.letterShortcuts : DEFAULT_PREFS.letterShortcuts,
    },
    createdAt: validTime(raw.createdAt),
  };
}

export const profileStore = localStore<Profile>(PROFILE_KEY, freshProfile, validate);

/** Whether a profile existed before this page load (the invite landing auto-joins only then, D8). */
const existedAtLoad: boolean = (() => {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(PROFILE_KEY) !== null;
  } catch {
    return false;
  }
})();
export function profileExistedAtLoad(): boolean {
  return existedAtLoad;
}

function writeLegacy(name: string) {
  try {
    window.localStorage.setItem(LEGACY_NAME_KEY, name);
  } catch {
    /* ignore */
  }
}

/** The profile (generated and stored on first use). Safe in render: never notifies. */
export function loadProfile(): Profile {
  return profileStore.get();
}

export type ProfilePatch = Partial<Omit<Profile, 'v' | 'prefs' | 'emblem'>> & { prefs?: Partial<ProfilePrefs>; emblem?: Partial<EmblemOverride> };

export function saveProfile(patch: ProfilePatch): Profile {
  const prev = loadProfile();
  const callSign = patch.callSign === undefined ? prev.callSign : sanitizeCallSign(patch.callSign) || prev.callSign;
  const next: Profile = {
    ...prev,
    ...patch,
    v: 1,
    callSign,
    favouriteNation: patch.favouriteNation === undefined ? prev.favouriteNation : nation(patch.favouriteNation),
    prefs: { ...prev.prefs, ...(patch.prefs ?? {}) },
    emblem: patch.emblem ? validEmblem({ ...prev.emblem, ...patch.emblem }) : prev.emblem,
  };
  profileStore.set(next);
  writeLegacy(next.callSign);
  return next;
}

/** Another whole profile, already validated (a restored record). */
export function replaceProfile(next: Profile): void {
  profileStore.set(next);
  writeLegacy(next.callSign);
}

export function resetProfile() {
  try {
    window.localStorage.removeItem(LEGACY_NAME_KEY);
  } catch {
    /* ignore */
  }
  profileStore.reset();
}

export const subscribeProfile = profileStore.subscribe;
export const getProfileSnapshot = (): Profile => profileStore.get();
/** Server render / hydration value: a fixed placeholder (the real profile is device-local). */
const SERVER_PROFILE: Profile = {
  v: 1,
  callSign: 'COMMANDER',
  emblem: { seed: 0 },
  favouriteNation: null,
  lastSkirmish: null,
  prefs: { ...DEFAULT_PREFS },
  createdAt: 0,
};
export const getServerProfile = (): Profile => SERVER_PROFILE;

/** The first playable nation in config order (the D6 fallback). */
export const FIRST_NATION: CountryId = PLAYABLE_COUNTRY_IDS[0];
