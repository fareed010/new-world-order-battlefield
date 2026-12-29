/**
 * Client audio engine (Web Audio). Framework-free TypeScript; never imported by src/engine or the
 * relay. Purely cosmetic: it only reads what callers tell it and never feeds anything back into
 * the simulation (Math.random here is fine: pitch variation only).
 *
 * Graph: source -> [filter] -> [panner] -> bus gain (music via duck gain) -> master gain -> guard -> limiter -> destination.
 * With an ear in the 3D world (setEar), sounds of the battlefield are placed around it (space.ts) and pass the
 * `world` filter, which shuts them out when the listener sits inside a hull or has just been stunned (stun()).
 * - Sounds of the field are banks of recorded takes (recorded.json): each start takes the next of a shuffled pack, so none
 *   comes twice in a row. A bank has takes from near and from far; distance blends one into the other.
 * - Loud reports also go to the echoes: slopes around the listener (setEchoes) and the walls of a base.
 * - The guard (guard.ts) turns everything down when it stays loud for long, at whatever volume the player chose.
 * - Buffers are fetched and decoded on first need; preload() warms a set (e.g. the in-match set).
 * - The AudioContext is created on the first user gesture (unlock()); before that nothing plays.
 * - If a file fails to load or decode, a few key cues fall back to the synthesized sounds.
 * - SFX: per-sound concurrency caps, throttles, small random pitch variation, optional pan/attenuation.
 * - Voice: one line at a time from a priority queue; stale low-priority lines are dropped, repeats
 *   are throttled, and while a line plays music, effects and most of all the battlefield step back.
 * Levels are set by measurement: `npm run test:sound` renders a battle through this file and reads the mix.
 * - Music: scenes ('menu' loop, 'battle' alternating tracks) with crossfades, plus one-shot stings. In battle it
 *   opens up with the fighting (setBattleHeat).
 */

import { isGenerated, AUDIO_ASSETS, takesOf, oneRoundOf, type AudioAsset, type AudioId, type FieldId, type MusicId, type Range, type SfxId, type VoiceId } from './catalog';
import { EchoField } from './echoField';
import { LoudnessGuard } from './guard';
import { getAudioSettings, getPlayInBackground, subscribeAudioSettings, busGain, type BusId } from './settings';
import { RECIPES, type MadeCueId, type MadeId } from './recipes';
import { PlacedLoops, type LoopSound } from './worldLoop';
import { OPEN_HZ, hear, stunOf, type Ear, type Echo, type Heard } from './space';
import { playSynth, type SynthKind } from './synth';

// ---------------------------------------------------------------------------
// Tuning tables
// ---------------------------------------------------------------------------

interface SfxRule {
  /** Max simultaneous voices of this sound. */
  cap: number;
  /** Min ms between two starts. */
  throttleMs: number;
  /** +- random playback-rate variation (0.05 = 5 %). */
  pitch: number;
  /** Base gain multiplier. */
  gain: number;
}

/** A sound that is played once, at once. */
const ONCE: readonly number[] = [0];
/** How far (share) one round of a burst strays from the pitch of the first. */
const ROUND_PITCH = 0.025;
/** The land goes on answering a dry report for so many times its length. */
const FAR_CUT = 3;
/** Share of a take cut short (PlayOpts.cutS) over which it dies away. */
const CUT_FADE = 0.6;

/** What counts as the same sound for caps and pauses: a chain gun made of a tank gun's takes silences no tank. */
const keyOf = (id: CueId, { range, rounds }: PlayOpts): string => `${id}${range === 'far' ? '~far' : ''}${rounds ? '~burst' : ''}`;

const DEFAULT_SFX_RULE: SfxRule = { cap: 4, throttleMs: 60, pitch: 0.04, gain: 1 };

export type CueId = SfxId | MadeCueId;
const isMade = (id: string): id is MadeId => Object.hasOwn(RECIPES, id);
/** Sounds made in code only add detail: the first to go when much is playing. */
const MADE_PRIORITY = 5;
/** But the report of a gun matters as much as a recorded one. */
const MADE_REPORTS: ReadonlySet<CueId> = new Set<MadeCueId>(['muffled', 'cough', 'thunk', 'dart']);
const REPORT_PRIORITY = AUDIO_ASSETS.weapon_rifle.priority;

const SFX_RULES: Partial<Record<CueId, Partial<SfxRule>>> = {
  weapon_rifle: { cap: 6, throttleMs: 45, pitch: 0.05, gain: 0.6 },
  weapon_rocket: { cap: 5, throttleMs: 80, pitch: 0.05, gain: 0.75 },
  weapon_vehicle_mg: { cap: 5, throttleMs: 60, pitch: 0.04, gain: 0.62 },
  weapon_tank_cannon: { cap: 6, throttleMs: 60, pitch: 0.05, gain: 0.95 },
  weapon_artillery: { cap: 5, throttleMs: 90, pitch: 0.05, gain: 1 },
  weapon_heli_gun: { cap: 4, throttleMs: 70, pitch: 0.04, gain: 0.65 },
  weapon_naval_gun: { cap: 4, throttleMs: 90, pitch: 0.05, gain: 0.95 },
  explosion_small: { cap: 7, throttleMs: 45, pitch: 0.08, gain: 0.85 },
  explosion_large: { cap: 6, throttleMs: 120, pitch: 0.06, gain: 1.05 },
  debris: { cap: 3, throttleMs: 140, pitch: 0.12, gain: 0.5 },
  building_collapse: { cap: 2, throttleMs: 400, pitch: 0.04 },
  launch_ballistic: { cap: 4, throttleMs: 180, pitch: 0.03, gain: 1 },
  launch_cruise: { cap: 4, throttleMs: 150, pitch: 0.04, gain: 0.9 },
  launch_drone: { cap: 3, throttleMs: 150, pitch: 0.05, gain: 0.7 },
  missile_incoming: { cap: 3, throttleMs: 200, pitch: 0.04, gain: 0.9 },
  jet_pass: { cap: 3, throttleMs: 500, pitch: 0.05, gain: 0.9 },
  jet_boom: { cap: 2, throttleMs: 700, pitch: 0.04, gain: 1.05 },
  interceptor_launch: { cap: 5, throttleMs: 90, pitch: 0.05, gain: 0.85 },
  intercept_burst: { cap: 5, throttleMs: 80, pitch: 0.07, gain: 0.8 },
  impact_heavy: { cap: 6, throttleMs: 120, pitch: 0.05, gain: 1.15 },
  barrage_far: { cap: 3, throttleMs: 500, pitch: 0.08, gain: 0.8 },
  mine_burst: { cap: 2, throttleMs: 250, pitch: 0.05, gain: 1 },
  ship_horn: { cap: 1, throttleMs: 4000, pitch: 0.02, gain: 0.8 },
  radio_chatter: { cap: 1, throttleMs: 2500, pitch: 0.03, gain: 0.5 },
  construction_place: { cap: 2, throttleMs: 150, pitch: 0.03 },
  construction_complete: { cap: 1, throttleMs: 600, pitch: 0, gain: 1.5 },
  sell: { cap: 2, throttleMs: 200, pitch: 0.03 },
  harvester_unload: { cap: 2, throttleMs: 1500, pitch: 0.04, gain: 0.6 },
  ui_click: { cap: 3, throttleMs: 40, pitch: 0.03 },
  ui_hover: { cap: 2, throttleMs: 70, pitch: 0.04, gain: 0.35 },
  ui_confirm: { cap: 2, throttleMs: 120, pitch: 0.02, gain: 1.4 },
  ui_error: { cap: 1, throttleMs: 250, pitch: 0, gain: 2 },
  ui_notify: { cap: 1, throttleMs: 400, pitch: 0, gain: 2.7 },
  ui_deploy: { cap: 1, throttleMs: 2000, pitch: 0 },
  ui_power_ready: { cap: 1, throttleMs: 1000, pitch: 0, gain: 1.8 },
  ui_unready: { cap: 1, throttleMs: 400, pitch: 0 },
  ui_talk: { cap: 2, throttleMs: 90, pitch: 0.02 },
  ui_request: { cap: 1, throttleMs: 350, pitch: 0, gain: 1.6 },
  ui_alliance_broken: { cap: 1, throttleMs: 1000, pitch: 0 },
  money_tick: { cap: 1, throttleMs: 450, pitch: 0.05, gain: 0.35 },
  radar_online: { cap: 1, throttleMs: 2000, pitch: 0 },
  power_down: { cap: 1, throttleMs: 4000, pitch: 0 },
  alarm: { cap: 1, throttleMs: 12000, pitch: 0, gain: 0.7 },
  superweapon_launch: { cap: 1, throttleMs: 3000, pitch: 0 },
  unit_ack: { cap: 2, throttleMs: 140, pitch: 0.05, gain: 0.7 },
  muffled: { cap: 5, throttleMs: 45, pitch: 0.04, gain: 0.5 },
  cough: { cap: 4, throttleMs: 80, pitch: 0.05, gain: 0.7 },
  thunk: { cap: 4, throttleMs: 60, pitch: 0.06, gain: 0.7 },
  dart: { cap: 4, throttleMs: 80, pitch: 0.04, gain: 0.85 },
  hiss: { cap: 3, throttleMs: 120, pitch: 0.05, gain: 0.45 },
  whirr: { cap: 3, throttleMs: 120, pitch: 0.05, gain: 0.35 },
  loader: { cap: 2, throttleMs: 200, pitch: 0.04, gain: 0.45 },
  step: { cap: 6, throttleMs: 35, pitch: 0.14 },
  stomp: { cap: 3, throttleMs: 60, pitch: 0.06 },
  ricochet: { cap: 2, throttleMs: 160, pitch: 0.22, gain: 0.5 },
  crack: { cap: 3, throttleMs: 60, pitch: 0.15, gain: 0.7 },
  stopped: { cap: 3, throttleMs: 90, pitch: 0.05, gain: 1.1 },
  whistle: { cap: 2, throttleMs: 200, pitch: 0.05, gain: 0.6 },
  hull: { cap: 2, throttleMs: 120, pitch: 0.16, gain: 0.8 },
  reload: { cap: 1, throttleMs: 300, pitch: 0.03, gain: 0.6 },
  breech: { cap: 1, throttleMs: 500, pitch: 0.03, gain: 0.8 },
  casing: { cap: 2, throttleMs: 90, pitch: 0.12, gain: 0.3 },
  hitmark: { cap: 3, throttleMs: 45, pitch: 0.03, gain: 0.55 },
  killmark: { cap: 2, throttleMs: 80, pitch: 0, gain: 0.7 },
  hullwarn: { cap: 1, throttleMs: 2500, pitch: 0, gain: 0.4 },
  ring: { cap: 1, throttleMs: 1500, pitch: 0.06, gain: 1 },
};

/** How far (share) the pitch of a sound strays from one play to the next. */
export const pitchSpread = (id: CueId): number => SFX_RULES[id]?.pitch ?? DEFAULT_SFX_RULE.pitch;

/** Tiles beyond the near field at which a battlefield sound is half as loud. */
const REACH: Partial<Record<CueId, number>> = {
  weapon_rifle: 7,
  weapon_vehicle_mg: 9,
  weapon_heli_gun: 10,
  weapon_rocket: 10,
  weapon_tank_cannon: 15,
  weapon_naval_gun: 20,
  weapon_artillery: 22,
  explosion_small: 13,
  explosion_large: 32,
  muffled: 4,
  cough: 8,
  thunk: 8,
  dart: 14,
  hiss: 7,
  whirr: 4,
  loader: 3,
  debris: 4,
  building_collapse: 18,
  launch_ballistic: 34,
  launch_cruise: 24,
  launch_drone: 9,
  missile_incoming: 14,
  jet_pass: 18,
  jet_boom: 40,
  interceptor_launch: 24,
  intercept_burst: 26,
  impact_heavy: 44,
  barrage_far: 60,
  mine_burst: 24,
  ship_horn: 26,
  radio_chatter: 2,
  harvester_unload: 4,
  construction_place: 6,
  step: 1.6,
  stomp: 3.5,
  ricochet: 4,
  crack: 2,
  stopped: 20,
  whistle: 5,
  hull: 3,
};
/**
 * Guns, bursts and interceptors far off or below the map of a theatre: the pause between two of a kind (ms), give or take a third, so
 * that a war at twenty places is no steady patter. What is left out goes into the thunder of soundstage.ts. `gain`: from here on it is far.
 */
const DISTANT = { gain: 0.55, orbit: 2.4 } as const;
const DISTANT_REST_MS: Partial<Record<CueId, number>> = {
  weapon_rifle: 500,
  weapon_vehicle_mg: 700,
  weapon_rocket: 800,
  weapon_tank_cannon: 800,
  weapon_artillery: 1000,
  weapon_naval_gun: 1100,
  muffled: 500,
  cough: 800,
  thunk: 800,
  dart: 800,
  explosion_small: 900,
  debris: 900,
  whistle: 1500,
  launch_drone: 1800,
  launch_cruise: 1200,
  interceptor_launch: 1900,
  intercept_burst: 1500,
};
const DEFAULT_REACH = 6;
const LOOP_REACH: Partial<Record<FieldId, number>> = { siren: 26, drone_engine: 11, wind_open: 16 };

/** Loud enough to come back from a slope or a wall, and how much of it is sent there. */
const ECHOED: Partial<Record<CueId, number>> = {
  weapon_rifle: 0.5,
  weapon_vehicle_mg: 0.5,
  weapon_heli_gun: 0.45,
  weapon_rocket: 0.6,
  weapon_tank_cannon: 0.9,
  weapon_naval_gun: 0.9,
  weapon_artillery: 1,
  muffled: 0.2,
  cough: 0.45,
  thunk: 0.4,
  dart: 0.7,
  explosion_small: 0.8,
  explosion_large: 1,
  launch_ballistic: 0.7,
  launch_cruise: 0.6,
  interceptor_launch: 0.6,
  intercept_burst: 0.9,
  jet_boom: 1,
  impact_heavy: 1,
  mine_burst: 0.6,
};
/** A share of the near or the far takes below this is not worth a voice of its own. */
const FAINT_SHARE = 0.16;

/** Through armour: what is left of the treble (Hz) and of the level. */
const SHUT_HZ = 520;
const SHUT_LEVEL = 0.6;
/** Steel hums along with the blast outside: what the hull adds below 120 Hz (dB). */
const HULL_BODY_DB = 5;
/** After a near hit: how dull and how faint the world is at worst, and how long hearing takes to come back by half (s). */
const STUN = { hz: 420, level: 0.32, halfS: 0.55, ring: 0.05 } as const;
/** After a fierce fight music stays away for a while. */
const HUSH = { from: 0.5, under: 0.14, forS: 14, level: 0.22 } as const;
/** Battle music with nothing going on: held back and dull; it opens up as the fighting does. */
const CALM_MUSIC_HZ = 750;
const CALM_MUSIC_LEVEL = 0.5;
/** Battle music has guns to stand beside; the menu loop has silence. */
const BATTLE_MUSIC_GAIN = 2;
/** Heat from which the tense track takes over at once instead of at the end of the calm one, at most this often. */
const TENSE_AT = 0.6;
const TENSE_OFF = 0.25;
const SWITCH_EVERY_S = 25;

export type UiSfxId = Extract<SfxId, `ui_${string}`>;
/** Cues that name one event. ui_notify stays quiet for NOTIFY_HOLD_MS after one: its toast is about the same event. */
const NAMED_CUES: ReadonlySet<UiSfxId> = new Set<UiSfxId>(['ui_deploy', 'ui_power_ready', 'ui_unready', 'ui_alliance_broken']);
const NOTIFY_HOLD_MS = 300;

/** 'warning': the first word of a line that opens with it, for a danger that has no line of its own. */
export type SpokenId = VoiceId | 'warning';
/** `endS`: in the pause after the word. */
const WARNING_WORD = { from: 'enemy_superweapon_detected', endS: 0.74 } as const satisfies { from: VoiceId; endS: number };
/** The recorded line that a spoken one is taken from. */
const recordingOf = (id: SpokenId): VoiceId => (id === 'warning' ? WARNING_WORD.from : id);

/** Min ms between two plays of the same voice line. */
const VOICE_REPEAT_MS: Partial<Record<SpokenId, number>> = {
  base_under_attack: 25_000,
  harvester_under_attack: 25_000,
  low_power: 20_000,
  insufficient_funds: 6_000,
  unit_lost: 10_000,
  structure_lost: 8_000,
  unit_ready: 4_000,
  structure_online: 3_000,
  building: 3_000,
  select_target: 3_000,
  reinforcements: 6_000,
};
const DEFAULT_VOICE_REPEAT_MS = 8_000;
/** A queued line older than this (by priority 1..5) is dropped instead of played late. */
const VOICE_STALE_MS = [0, 12_000, 7_000, 4_000, 3_000, 2_500];
const VOICE_QUEUE_MAX = 4;
/** Sounds fetched at the same time when a set is warmed up. */
const WARM_LANES = 4;
/** Music level while a voice line plays. */
const DUCK_LEVEL = 0.28;
/** Effects level while a voice line plays, and what is left of the battlefield on top of that: guns and speech share the same treble. */
const SFX_DUCK_LEVEL = 0.52;
const WORLD_DUCK_LEVEL = 0.42;
/** The battlefield while nobody speaks: a fight is the loudest thing there is. */
const WORLD_LEVEL = 1.25;
/** While one of these is heard the battlefield steps back a little: they tell of something. */
const WARNS: ReadonlySet<string> = new Set<SfxId>(['alarm', 'superweapon_launch', 'power_down', 'radar_online', 'construction_complete', 'ui_error', 'ui_notify', 'ui_request', 'ui_power_ready', 'ui_alliance_broken']);
const WORLD_WARN_LEVEL = 0.45;
/** It gives way most where consonants are, so that its weight stays while somebody speaks. */
const WORLD_GAP = { hz: 2400, q: 0.45, db: -10 } as const;
/** The world steps back before the first word (s). */
const VOICE_LEAD_S = 0.09;
/** A line waits at most this long for a tone that has just begun: spoken over, a short one is not heard at all. */
const TONE_FIRST_S = 0.3;
/** When a line begins that is asked for now, in the audio clock's seconds. */
export const lineStartS = (nowS: number, toneEndsS: number): number => Math.max(nowS + VOICE_LEAD_S, Math.min(toneEndsS, nowS + TONE_FIRST_S));
/** Consonants, which gunfire covers first, are lifted. */
const VOICE_PRESENCE = { hz: 3000, q: 0.6, db: 4 } as const;
/** Lines recorded quieter than the rest (which are at -17.5 LUFS), or with weak consonants, brought up to them. */
const VOICE_GAIN: Partial<Record<VoiceId, number>> = { base_under_attack: 1.3, structure_captured: 1.4, structure_lost: 1.5, insufficient_funds: 1.13, unit_lost: 1.4 };
/** Hard ceiling on simultaneous one-shot effects across all sounds (large battles). */
const SFX_TOTAL_CAP = 34;
/** Rounds of bursts and ripples (PlayOpts.rounds) at once, over all voices: what comes on top is left out. */
const ROUNDS_CAP = 72;
/** The field before a blow somebody watches: how much of it is left, how fast it goes and how slowly it comes back (s). */
const STEP_BACK = { level: 0.2, inS: 0.14, outS: 0.6 } as const;
/** Sounds that did not arrive because the connection or the server failed are asked for again after this long (ms), then twice as long. */
const RETRY = { firstMs: 4_000, mostMs: 60_000 } as const;
/** The server's answers that mean 'not now' (as does every one from 500 on): anything else is final. */
const NOT_NOW: ReadonlySet<number> = new Set([408, 425, 429]);
/** A voice that has to make room fades this fast (s). */
const CUT_S = 0.05;

/** Untouched below the knee, never over the top. */
const CEILING = { knee: 0.74, top: 0.82 } as const;
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const { knee, top } = CEILING;
  const half = 2048;
  return Float32Array.from({ length: half * 2 + 1 }, (_, i) => {
    const v = (i - half) / half;
    const a = Math.abs(v);
    return a <= knee ? v : Math.sign(v) * (knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  });
}

/** Made with ElevenLabs and not in a public copy of the repository, while next.config.ts did not find the files. */
const isMissing = (id: AudioId) => process.env.NEXT_PUBLIC_GENERATED_AUDIO === '0' && isGenerated(id);

/** Synth fallbacks when the file for a cue cannot be loaded. None for the announcer: a cue is played beside each of his lines that needs one. */
const SYNTH_FALLBACK: Partial<Record<SfxId, SynthKind>> = {
  unit_ack: 'ack',
  ui_click: 'click',
  ui_confirm: 'confirm',
  ui_error: 'error',
  ui_deploy: 'confirm',
  ui_power_ready: 'confirm',
  ui_unready: 'error',
  ui_alliance_broken: 'error',
  construction_complete: 'construction_complete',
  power_down: 'low_power',
  alarm: 'under_attack',
};

/** Seconds of crossfade at loop seams / track changes. */
const LOOP_XFADE_S: Partial<Record<AudioId, number>> = {
  repair: 0.25,
  dust_storm: 1.2,
  menu_lobby_loop: 3,
  battle_a: 4,
  battle_b: 4,
};

export type MusicScene = 'off' | 'menu' | 'battle';

export interface PlayOpts {
  /** -1 (left) .. 1 (right). */
  pan?: number;
  /** Extra linear gain (attenuation). */
  gain?: number;
  /** Playback-rate multiplier (pitch and speed; e.g. the higher selection blip). Default 1. */
  rate?: number;
  /** Seconds until it starts. */
  delayS?: number;
  /** Low-pass corner. */
  cutoffHz?: number;
  /** It stays while the rest of the battlefield steps back (stepBack). */
  front?: boolean;
  /** Which takes of a bank: as it sounds close by (default), or from far off. */
  range?: Range;
  /** A take for each round of a burst or ripple, so many seconds after its start (rising, from 0). All of them are one voice. */
  rounds?: readonly number[];
  /** Only so much of each take (s): a dry report. */
  cutS?: number;
}

/** One sounding effect. */
interface Sounding {
  key: string;
  priority: number;
  level: number;
  startedMs: number;
  stop(): void;
}

type OutBus = 'sfx' | 'ui' | 'voice' | 'world';

/** Screen-space position of a sound relative to the visible view. */
export interface ScreenPos {
  x: number;
  y: number;
  viewW: number;
  viewH: number;
}

// ---------------------------------------------------------------------------
// Crossfading looper (SFX loops and music)
// ---------------------------------------------------------------------------

interface Voice {
  src: AudioBufferSourceNode;
  g: GainNode;
}

class Looper {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private live = new Set<Voice>();
  private stopped = false;

  constructor(
    private readonly engine: AudioEngine,
    private readonly dest: AudioNode,
    /** Null: that was the last one. */
    private readonly nextId: () => AudioId | null,
    private readonly level: number,
    /** If false, the first track starts at full level (no fade-in). */
    private readonly fadeIn: boolean,
  ) {}

  start(delayS = 0): void {
    void this.scheduleNext((this.engine.context?.currentTime ?? 0) + delayS, true);
  }

  private async scheduleNext(when: number, first: boolean): Promise<void> {
    const id = this.nextId();
    if (!id) return;
    const buf = await this.engine.load(id);
    const ctx = this.engine.context;
    if (this.stopped || !ctx) return;
    if (!buf) {
      // Music goes on once the connection is back.
      if (!this.engine.isLost(id)) this.wake(0, RETRY.firstMs, first);
      return;
    }
    const xf = Math.min(LOOP_XFADE_S[id] ?? 0.5, buf.duration / 3);
    const t = Math.max(ctx.currentTime + 0.03, when);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    const end = t + buf.duration;
    const fadeIn = first ? (this.fadeIn ? Math.min(1.5, xf) : 0.01) : xf;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(this.level, t + fadeIn);
    g.gain.setValueAtTime(this.level, end - xf);
    g.gain.linearRampToValueAtTime(0, end);
    src.connect(g);
    g.connect(this.dest);
    src.start(t);
    src.stop(end + 0.05);
    const v: Voice = { src, g };
    this.live.add(v);
    src.onended = () => {
      this.live.delete(v);
      src.disconnect();
      g.disconnect();
    };
    const nextAt = end - xf;
    // Wake up a little early to load/decode the next buffer and schedule it sample-accurately.
    const wakeMs = Math.max(0, (nextAt - ctx.currentTime - 1.5) * 1000);
    this.wake(nextAt, wakeMs, false);
  }

  /** Schedule the next track; while the context is suspended (tab hidden) keep waiting. */
  private wake(nextAt: number, ms: number, first: boolean): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.stopped) return;
      const ctx = this.engine.context;
      if (ctx && ctx.state !== 'running') return this.wake(nextAt, 500, first);
      void this.scheduleNext(nextAt, first);
    }, ms);
  }

  stop(fadeS: number): void {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const ctx = this.engine.context;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const v of this.live) {
      try {
        v.g.gain.cancelScheduledValues(now);
        v.g.gain.setValueAtTime(v.g.gain.value, now);
        v.g.gain.linearRampToValueAtTime(0, now + fadeS);
        v.src.stop(now + fadeS + 0.05);
      } catch {
        // already stopped
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

interface QueuedLine {
  id: SpokenId;
  priority: number;
  atMs: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private buses: Partial<Record<Exclude<BusId, 'master'>, GainNode>> = {};
  private duck: GainNode | null = null;
  private sfxDuck: GainNode | null = null;
  /** Battlefield sounds, before the sfx bus: level, then the hull the listener sits in. */
  private worldIn: GainNode | null = null;
  /** All of the battlefield but what is in front (PlayOpts.front). */
  private field: GainNode | null = null;
  /** When one of a kind may be heard from afar again. */
  private readonly distantAt = new Map<CueId, number>();
  private worldFilter: BiquadFilterNode | null = null;
  private worldBody: BiquadFilterNode | null = null;
  private echoes: EchoField | null = null;
  private guard: LoudnessGuard | null = null;
  private placedLoops: PlacedLoops | null = null;
  /** 0..1 at `stunAtS`; falls from there. */
  private stunned = 0;
  private stunAtS = 0;
  private hushUntilS = -Infinity;
  private hot = false;
  private worldDuck: GainNode | null = null;
  private worldGap: BiquadFilterNode | null = null;
  private voiceIn: BiquadFilterNode | null = null;
  private musicTone: BiquadFilterNode | null = null;
  private musicLevel: GainNode | null = null;
  private ear: Ear | null = null;
  private groundAt: (x: number, z: number) => number = () => 0;
  private readonly heard: Heard = { gain: 0, pan: 0, cutoffHz: 0, delayS: 0, far: 0 };
  private made = new Map<MadeId, AudioBuffer>();
  private readonly sounding = new Set<Sounding>();
  /** Rounds under way of all bursts and ripples (ROUNDS_CAP). */
  private roundsLive = 0;
  /** Shuffled takes still to come, by bank and range. */
  private readonly packs = new Map<string, { left: number[]; last: number }>();
  /** True while the engine suspended the context because the page is in the background. */
  private hiddenSuspend = false;

  private bytes = new Map<AudioId, Promise<ArrayBuffer | 'not now' | null>>();
  private decoding = new Map<AudioId, Promise<AudioBuffer | null>>();
  private decoded = new Map<AudioId, AudioBuffer>();
  /** There is no such file, or it cannot be decoded. */
  private failed = new Set<AudioId>();
  /** Could not be fetched this time: asked for again when `retryTimer` runs out or the browser is online again. */
  private readonly away = new Set<AudioId>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs: number = RETRY.firstMs;

  private lastSfx = new Map<string, number>();
  private namedCueAtMs = -Infinity;
  private loops = new Map<string, Looper>();

  private voiceQueue: QueuedLine[] = [];
  private speaking = false;
  /** When the last tone that tells of something is over (audio clock). */
  private toneEndsS = 0;
  /** The line that is heard now. */
  private spoken: AudioBufferSourceNode | null = null;
  private lastVoice = new Map<SpokenId, number>();

  private scene: MusicScene = 'off';
  private sceneLooper: Looper | null = null;
  /** The music of the end of a battle, until something else begins. */
  private sting: Looper | null = null;
  private battleHigh = false;
  private battleHeat = 0;
  private switchedAtS = -Infinity;
  private lastBattle: MusicId = 'battle_b';
  private unlockListeners = new Set<() => void>();
  private stopWaiting: (() => void) | null = null;
  /** preload() requests made while sound was off; fetched once the player turns it on. */
  private mutedPreload = new Set<AudioId>();

  get context(): AudioContext | null {
    return this.ctx;
  }

  /** True once a gesture created/resumed the context. */
  get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  /** Call from a user gesture (pointer / key): creates or resumes the AudioContext. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    // A touchstart / touch pointerdown is not an activating gesture: creating the context there makes
    // Chrome log "The AudioContext was not allowed to start". Wait for the touchend / click that follows.
    const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    if (ua && !ua.isActive && (!this.ctx || this.ctx.state !== 'running')) return;
    // Opening the sound device holds up the page for a fifth of a second: not on the first click of a player
    // who has sound off. Turning it on is a gesture too, and opens it then.
    if (!this.ctx && getAudioSettings().master.muted) {
      this.stopWaiting ??= subscribeAudioSettings(() => this.unlock());
      return;
    }
    this.stopWaiting?.();
    this.stopWaiting = null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;
      // Safety limiter: many overlapping effects in a large battle must not clip the output.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 4;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      // Its attack lets the first milliseconds of a blast through: those are rounded off instead of clipped.
      const ceiling = ctx.createWaveShaper();
      ceiling.curve = ceilingCurve();
      limiter.connect(ceiling);
      ceiling.connect(ctx.destination);
      this.master = ctx.createGain();
      this.guard = new LoudnessGuard(ctx);
      this.master.connect(this.guard.node);
      this.guard.node.connect(limiter);
      this.duck = ctx.createGain();
      this.duck.connect(this.master);
      this.sfxDuck = ctx.createGain();
      this.sfxDuck.connect(this.master);
      for (const id of ['music', 'sfx', 'voice', 'ui'] as const) {
        const g = ctx.createGain();
        g.connect(id === 'music' ? this.duck : id === 'sfx' ? this.sfxDuck : this.master);
        this.buses[id] = g;
      }
      this.worldFilter = ctx.createBiquadFilter();
      this.worldFilter.type = 'lowpass';
      this.worldFilter.frequency.value = OPEN_HZ;
      this.voiceIn = ctx.createBiquadFilter();
      this.voiceIn.type = 'peaking';
      this.voiceIn.frequency.value = VOICE_PRESENCE.hz;
      this.voiceIn.Q.value = VOICE_PRESENCE.q;
      this.voiceIn.gain.value = VOICE_PRESENCE.db;
      this.voiceIn.connect(this.buses.voice!);
      this.worldDuck = ctx.createGain();
      this.worldDuck.gain.value = WORLD_LEVEL;
      this.worldGap = ctx.createBiquadFilter();
      this.worldGap.type = 'peaking';
      this.worldGap.frequency.value = WORLD_GAP.hz;
      this.worldGap.Q.value = WORLD_GAP.q;
      this.worldGap.gain.value = 0;
      this.worldDuck.connect(this.worldGap).connect(this.buses.sfx!);
      this.worldBody = ctx.createBiquadFilter();
      this.worldBody.type = 'lowshelf';
      this.worldBody.frequency.value = 120;
      this.worldBody.gain.value = 0;
      this.worldFilter.connect(this.worldBody).connect(this.worldDuck);
      this.worldIn = ctx.createGain();
      this.worldIn.connect(this.worldFilter);
      this.echoes = new EchoField(ctx, this.worldIn);
      this.field = ctx.createGain();
      this.field.connect(this.worldIn);
      this.placedLoops = new PlacedLoops(this, this.field);
      this.musicLevel = ctx.createGain();
      this.musicLevel.connect(this.buses.music!);
      this.musicTone = ctx.createBiquadFilter();
      this.musicTone.type = 'lowpass';
      this.musicTone.frequency.value = OPEN_HZ;
      this.musicTone.connect(this.musicLevel);
      this.shapeMusic(0.01);
      this.applySettings(true);
      subscribeAudioSettings(() => {
        this.applySettings(false);
        this.onMusicAudibility();
        if (!audible('voice')) this.hushVoice();
      });
      ctx.addEventListener('statechange', () => {
        if (ctx.state === 'running') this.onRunning();
      });
      // Hidden tab or another window in front: suspend (timers are throttled in a hidden tab, so loops
      // would gap; and a player who switched apps should not keep hearing the game). The "Play audio in
      // background" setting keeps a visible but unfocused window audible.
      document.addEventListener('visibilitychange', () => this.onVisibility());
      window.addEventListener('blur', () => this.onVisibility());
      window.addEventListener('focus', () => this.onVisibility());
      subscribeAudioSettings(() => this.onVisibility());
      window.addEventListener('online', () => this.fetchAway());
    }
    if (this.inBackground()) return;
    // 'suspended' (autoplay policy) or Safari's 'interrupted' (calls, other audio): resume in the gesture.
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') {
      void this.ctx.resume().then(() => this.onRunning(), () => undefined);
    } else if (this.ctx.state === 'running') this.onRunning();
  }

  private onVisibility(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    if (this.inBackground()) {
      if (ctx.state === 'running') {
        this.hiddenSuspend = true;
        void ctx.suspend().catch(() => undefined);
      }
    } else if (this.hiddenSuspend) {
      this.hiddenSuspend = false;
      // Allowed without a new gesture once the page has been activated; if a browser refuses, the
      // next click / key unlocks it again.
      void ctx.resume().then(() => this.onRunning(), () => undefined);
    }
  }

  /** The page should be silent: tab hidden, or window unfocused unless background play is on. */
  private inBackground(): boolean {
    if (document.visibilityState === 'hidden') return true;
    return !getPlayInBackground() && !document.hasFocus();
  }

  private onRunning(): void {
    // Start a scene requested before the first gesture (only if it can be heard: sound starts muted,
    // and a muted menu loop would still download ~1.4 MB and hold ~30 MB of decoded PCM).
    if (this.scene !== 'off' && !this.sceneLooper && audible('music')) this.startScene(this.scene);
    for (const l of [...this.unlockListeners]) l();
  }

  /** Music became audible or silent: start the remembered scene, or stop and drop the decoded tracks. */
  private onMusicAudibility(): void {
    if (audible('music')) {
      if (this.scene !== 'off' && !this.sceneLooper && this.running) this.startScene(this.scene);
    } else if (this.sceneLooper) {
      this.sceneLooper.stop(0.3);
      this.sceneLooper = null;
      // Keep the current scene's decoded tracks (playtest 11: every re-unmute fetched and decoded the
      // menu loop again); other scenes' music is still dropped.
      this.evictMusic(this.scene);
    }
  }

  /** Called once the context is running (after the first gesture). Returns unsubscribe. */
  onUnlock(fn: () => void): () => void {
    this.unlockListeners.add(fn);
    return () => this.unlockListeners.delete(fn);
  }

  private applySettings(immediate: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const s = getAudioSettings();
    const set = (g: GainNode, v: number) => {
      if (immediate) g.gain.value = v;
      else g.gain.setTargetAtTime(v, ctx.currentTime, 0.03);
    };
    set(this.master, busGain(s, 'master'));
    for (const id of ['music', 'sfx', 'voice', 'ui'] as const) {
      const g = this.buses[id];
      if (g) set(g, busGain(s, id));
    }
  }

  // -------------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------------

  private fetchBytes(id: AudioId): Promise<ArrayBuffer | 'not now' | null> {
    let p = this.bytes.get(id);
    if (!p) this.bytes.set(id, (p = isMissing(id) ? Promise.resolve(null) : fetchFile(AUDIO_ASSETS[id].file)));
    return p;
  }

  /** Asks again for what the connection swallowed. Music is asked for by whoever plays it. */
  private fetchAway(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const ids = [...this.away].filter((id) => AUDIO_ASSETS[id].kind !== 'music');
    this.away.clear();
    if (ids.length) this.preload(ids);
  }

  private waitFor(id: AudioId): void {
    this.away.add(id);
    if (this.retryTimer !== null) return;
    this.retryTimer = setTimeout(() => this.fetchAway(), this.retryMs);
    this.retryMs = Math.min(RETRY.mostMs, this.retryMs * 2);
  }

  /** Decoded buffer (fetches on first need). Null if it failed, is not to be had now, or there is no context yet. */
  load(id: AudioId): Promise<AudioBuffer | null> {
    const have = this.decoded.get(id);
    if (have) return Promise.resolve(have);
    if (this.failed.has(id) || this.away.has(id)) return Promise.resolve(null);
    const ctx = this.ctx;
    if (!ctx) {
      void this.fetchBytes(id);
      return Promise.resolve(null);
    }
    let p = this.decoding.get(id);
    if (!p) this.decoding.set(id, (p = this.fetchAndDecode(ctx, id)));
    return p;
  }

  private async fetchAndDecode(ctx: AudioContext, id: AudioId): Promise<AudioBuffer | null> {
    const got = await this.fetchBytes(id);
    const buf = got && got !== 'not now' ? await decode(ctx, got).catch(() => null) : null;
    this.bytes.delete(id); // decodeAudioData detaches the bytes
    this.decoding.delete(id);
    if (buf) {
      this.decoded.set(id, buf);
      this.retryMs = RETRY.firstMs;
    } else if (got === 'not now') this.waitFor(id);
    else this.failed.add(id);
    return buf;
  }

  /**
   * Warm a set of sounds: fetch now; decode now if the context exists, else right after unlock.
   * While sound is off (master muted, the default) nothing is fetched until the player turns it on.
   */
  preload(ids: readonly AudioId[]): void {
    if (typeof window === 'undefined') return;
    if (!audible('master')) {
      const first = this.mutedPreload.size === 0;
      for (const id of ids) this.mutedPreload.add(id);
      if (first) {
        const off = subscribeAudioSettings(() => {
          if (!audible('master')) return;
          off();
          const later = [...this.mutedPreload];
          this.mutedPreload.clear();
          this.preload(later);
        });
      }
      return;
    }
    if (this.ctx) {
      this.warm(ids);
      return;
    }
    for (const id of ids) void this.fetchBytes(id);
    const off = this.onUnlock(() => {
      off();
      this.warm(ids);
    });
  }

  /** Fetches and decodes in this order, a few at a time: the first ones are not held up by the rest. */
  private warm(ids: readonly AudioId[]): void {
    const queue = [...ids];
    const next = async (): Promise<void> => {
      for (let id = queue.shift(); id !== undefined; id = queue.shift()) await this.load(id);
    };
    for (let lane = 0; lane < WARM_LANES; lane++) void next();
  }

  // -------------------------------------------------------------------------
  // SFX
  // -------------------------------------------------------------------------

  private fallback(id: SfxId, bus: Exclude<BusId, 'master'>): void {
    const kind = SYNTH_FALLBACK[id];
    const ctx = this.ctx;
    const dest = this.buses[bus];
    if (kind && ctx && dest) playSynth(ctx, dest, kind);
  }

  /** One-shot sound effect on the sfx (or ui) bus. Returns false if throttled / capped / not ready. */
  playSfx(id: CueId, opts: PlayOpts & { bus?: OutBus } = {}): boolean {
    const ctx = this.ctx;
    const out = opts.bus ?? 'sfx';
    const bus = out === 'world' ? 'sfx' : out;
    const dest = out === 'world' ? this.worldIn : this.buses[bus];
    if (!ctx || !dest || ctx.state !== 'running') return false;
    // Silent bus: skip it (no fetch / decode for a sound nobody can hear).
    if (!audible(bus)) return false;
    const rule = { ...DEFAULT_SFX_RULE, ...SFX_RULES[id] };
    const key = keyOf(id, opts);
    const nowMs = performance.now();
    const last = this.lastSfx.get(key);
    if (last !== undefined && nowMs - last < rule.throttleMs) return false;
    if (!this.makeRoom(key, id, rule, opts.gain ?? 1, out)) return false;
    this.lastSfx.set(key, nowMs);
    if (isMade(id)) {
      const made = this.madeBuffer(id);
      if (made) this.startBuffer(id, made, dest, rule, opts);
      return made !== null;
    }
    const buf = this.decoded.get(id);
    if (buf) {
      this.startBuffer(id, buf, dest, rule, opts);
      return true;
    }
    if (this.failed.has(id)) {
      this.fallback(id, bus);
      return true;
    }
    // Not decoded yet: play it if it arrives promptly, otherwise the moment has passed.
    void this.load(id).then((b) => {
      if (!b) return this.fallback(id, bus);
      if (performance.now() - nowMs < 150) this.startBuffer(id, b, dest, rule, opts);
    });
    return true;
  }

  /**
   * A voice for one more sound. Out in the field the oldest of too many makes way, so that a barrage goes on instead of
   * falling silent; when everything is full, whatever matters least and is faintest goes.
   */
  private makeRoom(key: string, id: CueId, rule: SfxRule, gain: number, out: OutBus): boolean {
    let same = 0;
    let oldest: Sounding | null = null;
    for (const v of this.sounding) {
      if (v.key !== key) continue;
      same++;
      if (!oldest || v.startedMs < oldest.startedMs) oldest = v;
    }
    if (same >= rule.cap) {
      if (out !== 'world' || !oldest) return false;
      oldest.stop();
    }
    if (this.sounding.size < SFX_TOTAL_CAP) return true;
    const priority = priorityOf(id);
    const level = gain * rule.gain;
    let least: Sounding | null = null;
    for (const v of this.sounding) if (!least || v.priority > least.priority || (v.priority === least.priority && v.level < least.level)) least = v;
    if (!least || least.priority < priority || (least.priority === priority && least.level > level)) return priority <= 2;
    least.stop();
    return true;
  }

  /** The next take of a bank: all of them come round in a new order before one is heard again. */
  private take(id: CueId, range: Range): readonly [from: number, length: number] | null {
    const takes = isMade(id) ? null : takesOf(id, range);
    if (!takes) return null;
    const key = `${id}~${range}`;
    let pack = this.packs.get(key);
    if (!pack) this.packs.set(key, (pack = { left: [], last: -1 }));
    if (!pack.left.length) {
      for (let i = 0; i < takes.length; i++) pack.left.splice(Math.floor(Math.random() * (i + 1)), 0, i);
      // Not the one just heard.
      if (takes.length > 1 && pack.left[takes.length - 1] === pack.last) pack.left.unshift(pack.left.pop()!);
    }
    pack.last = pack.left.pop()!;
    return takes[pack.last];
  }

  private startBuffer(id: CueId, buf: AudioBuffer, dest: AudioNode, rule: SfxRule, opts: PlayOpts): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const range = opts.range ?? 'near';
    const g = ctx.createGain();
    const level = rule.gain * (opts.gain ?? 1);
    g.gain.value = level;
    let tail: AudioNode = g;
    const chain: AudioNode[] = [g];
    if (opts.cutoffHz !== undefined && opts.cutoffHz < OPEN_HZ * 0.9) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.cutoffHz;
      tail.connect(f);
      chain.push(f);
      tail = f;
    }
    const echoed = dest === this.worldIn ? ECHOED[id] : undefined;
    if (echoed !== undefined && this.echoes?.heard) {
      const send = ctx.createGain();
      send.gain.value = echoed;
      tail.connect(send).connect(this.echoes.input);
      chain.push(send);
    }
    if (opts.pan !== undefined && opts.pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      tail.connect(p);
      chain.push(p);
      tail = p;
    }
    tail.connect(dest === this.worldIn && !opts.front ? (this.field ?? dest) : dest);
    const from = Math.max(ctx.currentTime, opts.delayS ? ctx.currentTime + opts.delayS : 0);
    const rate = (opts.rate ?? 1) * (rule.pitch > 0 ? 1 + (Math.random() * 2 - 1) * rule.pitch : 1);
    const rounds = opts.rounds ? opts.rounds.slice(0, Math.max(1, ROUNDS_CAP - this.roundsLive)) : ONCE;
    const single = opts.rounds && !isMade(id) ? oneRoundOf(id, range) : null;
    const sources = rounds.map((after, i) => {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      // No two rounds of a burst are quite alike.
      src.playbackRate.value = rate * (i > 0 ? 1 + (Math.random() * 2 - 1) * ROUND_PITCH : 1);
      const [at, length] = single ?? this.take(id, range) ?? [0, buf.duration];
      if (opts.cutS === undefined || opts.cutS * rate >= length) {
        src.connect(g);
        src.start(from + after, at, length);
        return src;
      }
      // Cut short, it dies away instead of ending in a click.
      const fade = ctx.createGain();
      const end = from + after + opts.cutS;
      fade.gain.setValueAtTime(1, end - opts.cutS * CUT_FADE);
      fade.gain.linearRampToValueAtTime(0, end);
      src.connect(fade).connect(g);
      chain.push(fade);
      src.start(from + after, at, opts.cutS * rate);
      return src;
    });
    const live = opts.rounds ? sources.length : 0;
    this.roundsLive += live;
    const voice: Sounding = {
      key: keyOf(id, opts),
      priority: priorityOf(id),
      level,
      startedMs: performance.now(),
      stop: () => {
        this.sounding.delete(voice);
        g.gain.setTargetAtTime(0, ctx.currentTime, CUT_S / 3);
        for (const s of sources) s.stop(ctx.currentTime + CUT_S);
      },
    };
    this.sounding.add(voice);
    let left = sources.length;
    for (const src of sources)
      src.onended = () => {
        src.disconnect();
        if (--left > 0) return;
        this.roundsLive -= live;
        this.sounding.delete(voice);
        for (const n of chain) n.disconnect();
      };
    if (dest !== this.worldIn && WARNS.has(id)) {
      this.toneEndsS = (this.ctx?.currentTime ?? 0) + buf.duration;
      this.makeWay(Math.min(1.6, buf.duration));
    }
  }

  // -------------------------------------------------------------------------
  // The 3D world around the listener
  // -------------------------------------------------------------------------

  /** Listen from a point in the world (the caller keeps the object up to date), or from nowhere (null: the 2D view). */
  setEar(ear: Ear | null, groundAt: (x: number, z: number) => number = () => 0): void {
    this.ear = ear;
    this.groundAt = groundAt;
    if (!ear) {
      this.setSurroundings(0, 1);
      this.setEchoes([], 0);
      this.placedLoops?.stop();
    }
  }

  get placed(): boolean {
    return this.ear !== null;
  }

  /** Battlefield sounds can be heard now. */
  get worldAudible(): boolean {
    return this.running && audible('sfx');
  }

  /** `enclosed`: 0 in the open, 1 shut in steel. `level`: 0 high above the Earth, 1 over the battle. Called all the time in the 3D view. */
  setSurroundings(enclosed: number, level: number): void {
    const { ctx, worldIn, worldFilter, worldBody } = this;
    if (!ctx || !worldIn || !worldFilter || !worldBody) return;
    const now = ctx.currentTime;
    const stun = now < this.stunAtS ? 0 : this.stunned * 0.5 ** ((now - this.stunAtS) / STUN.halfS);
    const open = OPEN_HZ * (SHUT_HZ / OPEN_HZ) ** enclosed;
    // At once into the stun, slowly out of it.
    const glide = stun > 0.6 * this.stunned && stun > 0.05 ? 0.012 : 0.12;
    worldFilter.frequency.setTargetAtTime(open * (Math.min(1, STUN.hz / open)) ** stun, now, glide);
    worldBody.gain.setTargetAtTime(HULL_BODY_DB * enclosed, now, 0.12);
    worldIn.gain.setTargetAtTime(level * (1 - (1 - SHUT_LEVEL) * enclosed) * (1 - (1 - STUN.level) * stun), now, glide);
    this.placedLoops?.sweep(performance.now());
  }

  /** A blast right beside the listener takes his hearing for a moment, and leaves a faint ringing. `strength` 0..1 (stunOf). */
  stun(strength: number, delayS = 0): void {
    const { ctx } = this;
    if (!ctx || strength < 0.08) return;
    const at = ctx.currentTime + delayS;
    const left = this.stunned * 0.5 ** (Math.max(0, at - this.stunAtS) / STUN.halfS);
    if (strength <= left) return;
    this.stunned = Math.min(1, strength);
    this.stunAtS = at;
    // Kept faint: it tells of a near miss, it must not hurt.
    if (strength > 0.25) this.playSfx('ring', { gain: STUN.ring * this.stunned, delayS: delayS + 0.12 });
  }

  /** What answers a report here: slopes (space.ts, echoesOf), and 0..1 how built up it is. */
  setEchoes(slopes: readonly Echo[], walls: number): void {
    this.echoes?.set(slopes, walls);
  }

  /**
   * A lasting sound at a place: a siren, the engine of a drone. Call it again and again while it lasts, also to move it; it
   * fades by itself once it is no longer asked for. Without an ear it is not played.
   */
  holdInWorld(key: string, id: FieldId, x: number, z: number, up: number, opts: { level?: number; rate?: number } = {}): void {
    const { ear, heard } = this;
    if (!ear || !this.placedLoops || !this.worldAudible) return;
    const audible = hear(ear, x, this.groundAt(x, z) + up, z, LOOP_REACH[id] ?? DEFAULT_REACH, heard);
    this.placedLoops.hold(key, id, heard, audible ? (opts.level ?? 1) : 0, opts.rate ?? 1, performance.now());
  }

  /** It is not to be had: no such file, or it cannot be decoded. */
  isLost(id: AudioId): boolean {
    return this.failed.has(id);
  }

  /** A recorded loop, near or far, or null while it is still on its way (it is fetched when first asked for). */
  recordedLoop(id: FieldId, range: Range = 'near'): LoopSound | null {
    const buffer = this.decoded.get(id);
    const take = takesOf(id, range);
    if (!buffer) {
      if (!this.failed.has(id)) void this.load(id);
      return null;
    }
    return take ? { buffer, from: take[0][0], to: take[0][0] + take[0][1] } : null;
  }

  /** Where a loop of the world goes: out in the battlefield, or in here with the listener. */
  worldOutput(inside: boolean): AudioNode | null {
    return (inside ? this.buses.sfx : this.field) ?? null;
  }

  /** A sound made in code (recipes.ts), made when first asked for. */
  madeBuffer(id: MadeId): AudioBuffer | null {
    const have = this.made.get(id);
    if (have || !this.ctx) return have ?? null;
    const { rate, make } = RECIPES[id];
    const samples = make(rate);
    const buf = this.ctx.createBuffer(1, samples.length, rate);
    buf.copyToChannel(samples, 0);
    this.made.set(id, buf);
    return buf;
  }

  /**
   * One-shot at a point in the world, `up` tiles over the ground there. Without an ear it is not played. A bank with far takes
   * goes over to them with distance: first the crack of the thing itself, further off only what the land has made of it.
   */
  playInWorld(id: CueId, x: number, z: number, up: number, opts: PlayOpts = {}): boolean {
    const { ear, heard } = this;
    if (!ear || !hear(ear, x, this.groundAt(x, z) + up, z, REACH[id] ?? DEFAULT_REACH, heard)) return false;
    const { gain, pan, far } = heard;
    const cutoffHz = Math.min(heard.cutoffHz, opts.cutoffHz ?? Infinity);
    if (!opts.front && !this.takesTurn(id, gain, ear.orbit)) return false;
    const delayS = heard.delayS + (opts.delayS ?? 0);
    const level = gain * (opts.gain ?? 1);
    const both = !isMade(id) && takesOf(id, 'far') !== null;
    const [close, distant] = both ? [Math.cos((far * Math.PI) / 2), Math.sin((far * Math.PI) / 2)] : [1, 0];
    let played = false;
    if (close > FAINT_SHARE) played = this.playSfx(id, { bus: 'world', gain: level * close, pan, cutoffHz, rate: opts.rate, delayS, front: opts.front, rounds: opts.rounds, cutS: opts.cutS });
    // The far takes have lost their treble already: distance dulls them less, and spreads them out.
    if (distant > FAINT_SHARE) played = this.playSfx(id, { bus: 'world', range: 'far', gain: level * distant, pan: pan * 0.7, cutoffHz: Math.max(900, cutoffHz * 2.5), rate: opts.rate, delayS, front: opts.front, rounds: opts.rounds, cutS: opts.cutS && opts.cutS * FAR_CUT }) || played;
    return played;
  }

  /** Whether one more of a kind may be heard now: always close by, and only now and then from afar. */
  private takesTurn(id: CueId, gain: number, orbit: number): boolean {
    const rest = DISTANT_REST_MS[id];
    if (rest === undefined || (gain >= DISTANT.gain && orbit < 0.5)) return true;
    const now = performance.now();
    if (now < (this.distantAt.get(id) ?? 0)) return false;
    this.distantAt.set(id, now + rest * (1 + (DISTANT.orbit - 1) * orbit) * (0.67 + Math.random() * 0.66));
    return true;
  }

  /** The battlefield holds its breath for so long (s), all but what is played in front: something is about to fall. */
  stepBack(forS: number): void {
    const { ctx, field } = this;
    if (!ctx || !field) return;
    const now = ctx.currentTime;
    field.gain.cancelScheduledValues(now);
    field.gain.setTargetAtTime(STEP_BACK.level, now, STEP_BACK.inS);
    field.gain.setTargetAtTime(1, now + forS, STEP_BACK.outS);
  }

  /** Whether something at a place is so near to the listener, beyond his near field, in tiles. Without an ear everything is. */
  isNear(x: number, z: number, tiles: number): boolean {
    const { ear } = this;
    return !ear || (ear.orbit < 0.5 && Math.hypot(x - ear.x, this.groundAt(x, z) - ear.y, z - ear.z) - ear.near < tiles);
  }

  /** An explosion in the world with what belongs to it: rubble that comes down close by, and the listener's ears. `size` 0..1 (a missile = 1). */
  blastInWorld(id: CueId, x: number, z: number, up: number, size: number, opts: PlayOpts = {}): boolean {
    const played = this.playInWorld(id, x, z, up, opts);
    const { ear } = this;
    if (!played || !ear) return played;
    const delayS = opts.delayS ?? 0;
    // What went up comes down: later and longer the bigger it was.
    if (up < 1) this.playInWorld('debris', x, z, 0, { front: opts.front, delayS: delayS + 0.25 + 0.7 * size, gain: 0.45 + 0.75 * size, rate: 1.15 - 0.3 * size });
    if (ear.back > 0) this.stun(stunOf(Math.hypot(x - ear.x, this.groundAt(x, z) + up - ear.y, z - ear.z), size), delayS);
    return played;
  }

  /**
   * Positional one-shot: pan by horizontal screen position, attenuate with distance outside the
   * view. Far off-screen sounds are skipped.
   */
  playSfxAt(id: CueId, pos: ScreenPos, opts: PlayOpts = {}): boolean {
    const hw = Math.max(1, pos.viewW / 2);
    const hh = Math.max(1, pos.viewH / 2);
    const nx = (pos.x - hw) / hw;
    const ny = (pos.y - hh) / hh;
    const d = Math.hypot(nx, ny * 0.9);
    // Full level on screen (d <= ~1.2), fading out over roughly one more screen.
    const att = d <= 1.2 ? 1 - d * 0.15 : Math.max(0, 0.82 - (d - 1.2) * 0.7);
    if (att < 0.06) return false;
    return this.playSfx(id, { bus: 'world', pan: Math.max(-1, Math.min(1, nx)) * 0.75, gain: att * (opts.gain ?? 1), rate: opts.rate, delayS: opts.delayS, cutoffHz: opts.cutoffHz, rounds: opts.rounds, cutS: opts.cutS });
  }

  /** UI-bus sound (clicks, hovers, confirms). */
  playUi(id: UiSfxId): void {
    const nowMs = performance.now();
    if (id === 'ui_notify' && nowMs - this.namedCueAtMs < NOTIFY_HOLD_MS) return;
    if (this.playSfx(id, { bus: 'ui' }) && NAMED_CUES.has(id)) this.namedCueAtMs = nowMs;
  }

  /** How loud a bus is now, for whoever has just set it. Music is heard anyway; what is silent answers with the click of a switch. */
  playSample(bus: BusId): void {
    if (bus === 'music') return;
    if (bus === 'sfx' && this.playSfx('weapon_tank_cannon', { bus: 'world', gain: 0.7 })) return;
    if (bus === 'voice' && audible('voice')) {
      // Without its recording, as in a copy made from the public code, a short tone on the same bus.
      return void this.load('unit_ready').then((line) => {
        if (!line) return this.playSfx('ui_talk', { bus: 'voice' });
        this.lastVoice.delete('unit_ready');
        this.say('unit_ready');
      });
    }
    this.playUi('ui_confirm');
  }

  /** Start (or keep) a looping SFX under a key; idempotent. */
  startLoop(key: string, id: SfxId, level = 0.8): void {
    if (this.loops.has(key) || !this.running) return;
    const dest = this.field;
    if (!dest) return;
    const l = new Looper(this, dest, () => id, level, true);
    this.loops.set(key, l);
    l.start();
  }

  stopLoop(key: string, fadeS = 0.4): void {
    const l = this.loops.get(key);
    if (!l) return;
    this.loops.delete(key);
    l.stop(fadeS);
  }

  // -------------------------------------------------------------------------
  // Voice
  // -------------------------------------------------------------------------

  /** Queue an announcer line. Throttled per line; stale low-priority lines are dropped. */
  say(id: SpokenId): void {
    // Everything steps back for a line: not for one that nobody hears.
    if (!this.running || !audible('voice')) return;
    const nowMs = performance.now();
    const last = this.lastVoice.get(id);
    if (last !== undefined && nowMs - last < (VOICE_REPEAT_MS[id] ?? DEFAULT_VOICE_REPEAT_MS)) return;
    if (this.voiceQueue.some((q) => q.id === id)) return;
    this.lastVoice.set(id, nowMs);
    this.voiceQueue.push({ id, priority: AUDIO_ASSETS[recordingOf(id)].priority, atMs: nowMs });
    this.voiceQueue.sort((a, b) => a.priority - b.priority || a.atMs - b.atMs);
    if (this.voiceQueue.length > VOICE_QUEUE_MAX) this.voiceQueue.length = VOICE_QUEUE_MAX;
    this.pumpVoice();
  }

  /** Drop queued lines (e.g. at match end, before the victory/defeat line). */
  clearVoiceQueue(): void {
    this.voiceQueue = [];
  }

  /** The announcer was muted: the line is over, and what stepped back for it comes back. */
  private hushVoice(): void {
    this.clearVoiceQueue();
    if (!this.spoken) return;
    this.spoken.stop((this.ctx?.currentTime ?? 0) + CUT_S * 2);
    this.spoken = null;
    this.setDuck(false);
  }

  private pumpVoice(): void {
    if (this.speaking) return;
    const nowMs = performance.now();
    this.voiceQueue = this.voiceQueue.filter((q) => nowMs - q.atMs <= (VOICE_STALE_MS[q.priority] ?? 3000));
    const next = this.voiceQueue.shift();
    if (!next) {
      this.setDuck(false);
      return;
    }
    this.speaking = true;
    const recording = recordingOf(next.id);
    void this.load(recording).then((buf) => {
      const ctx = this.ctx;
      const dest = this.voiceIn;
      const stale = performance.now() - next.atMs > (VOICE_STALE_MS[next.priority] ?? 3000) + 1500;
      if (!ctx || !dest || !buf || stale || !audible('voice')) {
        this.speaking = false;
        this.pumpVoice();
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = VOICE_GAIN[recording] ?? 1;
      src.connect(g).connect(dest);
      this.setDuck(true);
      this.spoken = src;
      src.onended = () => {
        if (this.spoken === src) this.spoken = null;
        src.disconnect();
        g.disconnect();
        setTimeout(() => {
          this.speaking = false;
          this.pumpVoice();
        }, 180);
      };
      src.start(lineStartS(ctx.currentTime, this.toneEndsS), 0, next.id === 'warning' ? WARNING_WORD.endS : undefined);
    });
  }

  /** The battlefield steps back for a cue of this length, unless somebody speaks: then it has already. */
  private makeWay(seconds: number): void {
    const { ctx, worldDuck } = this;
    if (!ctx || !worldDuck || this.speaking) return;
    const now = ctx.currentTime;
    worldDuck.gain.cancelScheduledValues(now);
    worldDuck.gain.setTargetAtTime(WORLD_WARN_LEVEL, now, 0.025);
    worldDuck.gain.setTargetAtTime(WORLD_LEVEL, now + seconds, 0.3);
  }

  private setDuck(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.duck || !this.sfxDuck || !this.worldDuck || !this.worldGap) return;
    this.duck.gain.setTargetAtTime(on ? DUCK_LEVEL : 1, ctx.currentTime, on ? 0.06 : 0.35);
    this.sfxDuck.gain.setTargetAtTime(on ? SFX_DUCK_LEVEL : 1, ctx.currentTime, on ? 0.04 : 0.3);
    this.worldDuck.gain.cancelScheduledValues(ctx.currentTime);
    this.worldDuck.gain.setTargetAtTime(on ? WORLD_DUCK_LEVEL : WORLD_LEVEL, ctx.currentTime, on ? 0.04 : 0.3);
    this.worldGap.gain.setTargetAtTime(on ? WORLD_GAP.db : 0, ctx.currentTime, on ? 0.04 : 0.3);
  }

  // -------------------------------------------------------------------------
  // Music
  // -------------------------------------------------------------------------

  get musicScene(): MusicScene {
    return this.scene;
  }

  /** Switch the music scene with a crossfade. Before the first gesture it is only remembered. */
  setMusicScene(scene: MusicScene): void {
    if (scene === this.scene && (scene === 'off' || this.sceneLooper || !this.running)) return;
    this.scene = scene;
    this.endSting();
    if (scene === 'battle') {
      this.battleHeat = 0;
      this.battleHigh = false;
      this.hot = false;
      this.hushUntilS = -Infinity;
      this.switchedAtS = -Infinity;
    }
    this.sceneLooper?.stop(2.5);
    this.sceneLooper = null;
    this.evictMusic(scene);
    if (scene !== 'off' && this.running) this.startScene(scene);
  }

  /**
   * Decoded music is large (~25-30 MB of PCM per track): keep only what the scene needs. Playing
   * sources hold their own reference, so a fading track is unaffected; it is re-fetched (HTTP cache)
   * when needed again.
   */
  private evictMusic(scene: MusicScene): void {
    const keep: readonly MusicId[] = scene === 'menu' ? ['menu_lobby_loop'] : scene === 'battle' ? ['battle_a', 'battle_b'] : [];
    for (const id of Object.keys(AUDIO_ASSETS) as AudioId[]) {
      if (AUDIO_ASSETS[id].kind === 'music' && !keep.includes(id as MusicId)) this.decoded.delete(id);
    }
  }

  /** How hard the fighting is, 0..1: battle music opens up with it, and the tense track takes over when it is fierce. */
  setBattleHeat(heat: number): void {
    const h = Math.max(0, Math.min(1, heat));
    if (Math.abs(h - this.battleHeat) >= 0.01) {
      this.battleHeat = h;
      this.shapeMusic(h > 0.5 ? 0.8 : 2);
    }
    const nowS = this.ctx?.currentTime ?? 0;
    if (h > HUSH.from) this.hot = true;
    else if (this.hot && h < HUSH.under) {
      this.hot = false;
      this.hushUntilS = nowS + HUSH.forS;
      this.shapeMusic(1.2);
    } else if (this.hushUntilS > 0 && nowS > this.hushUntilS) {
      this.hushUntilS = -Infinity;
      this.shapeMusic(4);
    }
    this.battleHigh = this.battleHigh ? h > TENSE_OFF : h >= TENSE_AT;
    const now = this.ctx?.currentTime ?? 0;
    if (!this.battleHigh || this.scene !== 'battle' || !this.sceneLooper || this.lastBattle === 'battle_b' || now - this.switchedAtS < SWITCH_EVERY_S) return;
    this.switchedAtS = now;
    this.sceneLooper.stop(3);
    this.startScene('battle');
  }

  private shapeMusic(slowness: number): void {
    const { ctx, musicTone, musicLevel } = this;
    if (!ctx || !musicTone || !musicLevel) return;
    const h = this.scene === 'battle' ? Math.sqrt(this.battleHeat) : 1;
    musicTone.frequency.setTargetAtTime(OPEN_HZ * (CALM_MUSIC_HZ / OPEN_HZ) ** (1 - h), ctx.currentTime, slowness);
    const full = this.scene === 'battle' ? BATTLE_MUSIC_GAIN : 1;
    const hush = this.scene === 'battle' && ctx.currentTime < this.hushUntilS && this.battleHeat < HUSH.from ? HUSH.level : 1;
    musicLevel.gain.setTargetAtTime(full * hush * (CALM_MUSIC_LEVEL + (1 - CALM_MUSIC_LEVEL) * h), ctx.currentTime, slowness);
  }

  private startScene(scene: MusicScene): void {
    const dest = this.musicTone;
    if (!dest || scene === 'off' || !audible('music')) return;
    this.shapeMusic(0.5);
    const next =
      scene === 'menu'
        ? (): AudioId => 'menu_lobby_loop'
        : (): AudioId => {
            const id: MusicId = this.battleHigh ? 'battle_b' : this.lastBattle === 'battle_a' ? 'battle_b' : 'battle_a';
            this.lastBattle = id;
            return id;
          };
    this.sceneLooper = new Looper(this, dest, next, 1, true);
    this.sceneLooper.start();
  }

  /** End-of-match sting: fades the scene out and plays the sting once. */
  playSting(id: 'victory_sting' | 'defeat_sting'): void {
    this.scene = 'off';
    this.sceneLooper?.stop(1.2);
    this.sceneLooper = null;
    this.endSting();
    this.evictMusic('off');
    const dest = this.buses.music;
    if (!dest || !this.running || !audible('music')) return;
    const once: AudioId[] = [id];
    this.sting = new Looper(this, dest, () => once.pop() ?? null, 1, false);
    this.sting.start(0.6);
  }

  private endSting(): void {
    this.sting?.stop(1);
    this.sting = null;
  }

  /** Stop every loop and the music of the end (match teardown). Music scene is left to the next screen. */
  stopAllLoops(): void {
    this.endSting();
    this.placedLoops?.stop();
    for (const key of [...this.loops.keys()]) this.stopLoop(key, 0.3);
  }
}

const priorityOf = (id: CueId): number => (MADE_REPORTS.has(id) ? REPORT_PRIORITY : isMade(id) ? MADE_PRIORITY : AUDIO_ASSETS[id].priority);

/** A bus (and master) is above zero gain: something played on it could be heard. */
function audible(bus: BusId): boolean {
  const s = getAudioSettings();
  return busGain(s, 'master') > 0 && busGain(s, bus) > 0;
}

/** 'not now': the connection or the server failed. Null: there is no such file. */
async function fetchFile(url: string): Promise<ArrayBuffer | 'not now' | null> {
  try {
    const r = await fetch(url);
    if (r.ok) return await r.arrayBuffer();
    return r.status >= 500 || NOT_NOW.has(r.status) ? 'not now' : null;
  } catch {
    return 'not now';
  }
}

/** decodeAudioData as a promise (older Safari's webkitAudioContext only supports callbacks). */
function decode(ctx: AudioContext, ab: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    const p = ctx.decodeAudioData(ab, resolve, reject) as Promise<AudioBuffer> | undefined;
    p?.catch(reject);
  });
}

let engine: AudioEngine | null = null;

/** The app-wide audio engine (one AudioContext per tab). */
export function getAudio(): AudioEngine {
  engine ??= new AudioEngine();
  return engine;
}

/** The in-match set, preloaded once a match starts: what a battle needs in its first seconds first. */
export const MATCH_PRELOAD: readonly AudioId[] = (Object.keys(AUDIO_ASSETS) as AudioId[])
  .filter((id) => {
    const a: AudioAsset = AUDIO_ASSETS[id];
    return (a.kind === 'sfx' && id !== 'dust_storm' && a.only !== 'crisis') || a.kind === 'voice' || id === 'battle_a';
  })
  .sort((a, b) => loadOrder(a) - loadOrder(b));
function loadOrder(id: AudioId): number {
  const { kind } = AUDIO_ASSETS[id];
  return kind === 'music' ? 2 : kind === 'voice' ? 1 : 0;
}

/** What only World Crisis plays: preloaded on top of MATCH_PRELOAD when a match has a theatre. */
export const CRISIS_PRELOAD: readonly AudioId[] = (Object.keys(AUDIO_ASSETS) as AudioId[]).filter((id) => (AUDIO_ASSETS[id] as AudioAsset).only === 'crisis');

/** The menu set (UI sounds; the menu loop itself is fetched on the first gesture). */
export const MENU_PRELOAD: readonly AudioId[] = ['ui_click', 'ui_hover', 'ui_confirm', 'ui_error', 'ui_notify', 'ui_deploy', 'ui_unready'];
