/**
 * Client audio engine (Web Audio). Framework-free TypeScript; never imported by src/engine or the
 * relay. Purely cosmetic: it only reads what callers tell it and never feeds anything back into
 * the simulation (Math.random here is fine: pitch variation only).
 *
 * Graph: source -> [filter] -> [panner] -> bus gain (music via duck gain) -> master gain -> destination.
 * With an ear in the 3D world (setEar), sounds of the battlefield are placed around it (space.ts) and pass the
 * `world` filter, which shuts them out when the listener sits inside a hull.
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

import { AUDIO_ASSETS, type AudioId, type MusicId, type SfxId, type VoiceId } from './catalog';
import { getAudioSettings, getPlayInBackground, subscribeAudioSettings, busGain, type BusId } from './settings';
import { RECIPES, type MadeCueId, type MadeId } from './recipes';
import { OPEN_HZ, hear, type Ear, type Heard } from './space';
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

const DEFAULT_SFX_RULE: SfxRule = { cap: 4, throttleMs: 60, pitch: 0.04, gain: 1 };

type CueId = SfxId | MadeCueId;
const isMade = (id: string): id is MadeId => Object.hasOwn(RECIPES, id);
/** Sounds made in code only add detail: the first to go when much is playing. */
const MADE_PRIORITY = 5;

const SFX_RULES: Partial<Record<CueId, Partial<SfxRule>>> = {
  weapon_rifle: { cap: 6, throttleMs: 45, pitch: 0.08, gain: 0.55 },
  weapon_rocket: { cap: 4, throttleMs: 90, pitch: 0.06, gain: 0.7 },
  weapon_vehicle_mg: { cap: 4, throttleMs: 70, pitch: 0.06, gain: 0.55 },
  weapon_tank_cannon: { cap: 4, throttleMs: 90, pitch: 0.05, gain: 0.8 },
  weapon_artillery: { cap: 3, throttleMs: 150, pitch: 0.05, gain: 0.85 },
  weapon_heli_gun: { cap: 3, throttleMs: 80, pitch: 0.05, gain: 0.6 },
  weapon_naval_gun: { cap: 3, throttleMs: 120, pitch: 0.05, gain: 0.8 },
  explosion_small: { cap: 5, throttleMs: 60, pitch: 0.1, gain: 0.8 },
  explosion_large: { cap: 3, throttleMs: 200, pitch: 0.06 },
  building_collapse: { cap: 2, throttleMs: 400, pitch: 0.04 },
  construction_place: { cap: 2, throttleMs: 150, pitch: 0.03 },
  construction_complete: { cap: 1, throttleMs: 600, pitch: 0, gain: 1.25 },
  sell: { cap: 2, throttleMs: 200, pitch: 0.03 },
  harvester_unload: { cap: 2, throttleMs: 1500, pitch: 0.04, gain: 0.6 },
  ui_click: { cap: 3, throttleMs: 40, pitch: 0.03 },
  ui_hover: { cap: 2, throttleMs: 70, pitch: 0.04, gain: 0.35 },
  ui_confirm: { cap: 2, throttleMs: 120, pitch: 0.02, gain: 1.4 },
  ui_error: { cap: 1, throttleMs: 250, pitch: 0, gain: 1.6 },
  ui_notify: { cap: 1, throttleMs: 400, pitch: 0, gain: 2 },
  ui_deploy: { cap: 1, throttleMs: 2000, pitch: 0 },
  ui_power_ready: { cap: 1, throttleMs: 1000, pitch: 0, gain: 1.8 },
  ui_unready: { cap: 1, throttleMs: 400, pitch: 0 },
  ui_alliance_broken: { cap: 1, throttleMs: 1000, pitch: 0 },
  money_tick: { cap: 1, throttleMs: 450, pitch: 0.05, gain: 0.35 },
  radar_online: { cap: 1, throttleMs: 2000, pitch: 0 },
  power_down: { cap: 1, throttleMs: 4000, pitch: 0 },
  alarm: { cap: 1, throttleMs: 12000, pitch: 0, gain: 0.7 },
  aircraft_flyby: { cap: 2, throttleMs: 800, pitch: 0.04 },
  superweapon_launch: { cap: 1, throttleMs: 3000, pitch: 0 },
  unit_ack: { cap: 2, throttleMs: 140, pitch: 0.05, gain: 0.7 },
  step: { cap: 6, throttleMs: 35, pitch: 0.14 },
  stomp: { cap: 3, throttleMs: 60, pitch: 0.06 },
  ricochet: { cap: 2, throttleMs: 160, pitch: 0.22, gain: 0.5 },
  crack: { cap: 3, throttleMs: 60, pitch: 0.15, gain: 0.7 },
  whistle: { cap: 2, throttleMs: 200, pitch: 0.05, gain: 0.6 },
  hull: { cap: 2, throttleMs: 120, pitch: 0.16, gain: 0.8 },
  reload: { cap: 1, throttleMs: 300, pitch: 0.03, gain: 0.6 },
  breech: { cap: 1, throttleMs: 500, pitch: 0.03, gain: 0.8 },
  casing: { cap: 2, throttleMs: 90, pitch: 0.12, gain: 0.3 },
  hitmark: { cap: 3, throttleMs: 45, pitch: 0.03, gain: 0.55 },
  killmark: { cap: 2, throttleMs: 80, pitch: 0, gain: 0.7 },
  hullwarn: { cap: 1, throttleMs: 2500, pitch: 0, gain: 0.4 },
};

/** Tiles beyond the near field at which a battlefield sound is half as loud. */
const REACH: Partial<Record<CueId, number>> = {
  weapon_rifle: 7,
  weapon_vehicle_mg: 8,
  weapon_heli_gun: 9,
  weapon_rocket: 9,
  weapon_tank_cannon: 14,
  weapon_naval_gun: 16,
  weapon_artillery: 20,
  explosion_small: 12,
  explosion_large: 30,
  building_collapse: 18,
  aircraft_flyby: 16,
  harvester_unload: 4,
  construction_place: 6,
  step: 1.6,
  stomp: 3.5,
  ricochet: 4,
  crack: 2,
  whistle: 5,
  hull: 3,
};
const DEFAULT_REACH = 6;

/** Through armour: what is left of the treble (Hz) and of the level. */
const SHUT_HZ = 520;
const SHUT_LEVEL = 0.6;
/** Battle music with nothing going on: held back and dull; it opens up as the fighting does. */
const CALM_MUSIC_HZ = 750;
const CALM_MUSIC_LEVEL = 0.5;
/** Battle music has guns to stand beside; the menu loop has silence. */
const BATTLE_MUSIC_GAIN = 1.8;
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
/** Music level while a voice line plays. */
const DUCK_LEVEL = 0.28;
/** Effects level while a voice line plays, and what is left of the battlefield on top of that: guns and speech share the same treble. */
const SFX_DUCK_LEVEL = 0.52;
const WORLD_DUCK_LEVEL = 0.48;
/** The world steps back before the first word (s). */
const VOICE_LEAD_S = 0.09;
/** Consonants, which gunfire covers first, are lifted. */
const VOICE_PRESENCE = { hz: 3000, q: 0.6, db: 4 } as const;
/** Lines recorded quieter than the rest (which are at -17.5 LUFS), or with weak consonants, brought up to them. */
const VOICE_GAIN: Partial<Record<VoiceId, number>> = { base_under_attack: 1.3, structure_captured: 1.4, structure_lost: 1.36, insufficient_funds: 1.13, unit_lost: 1.4 };
/** Hard ceiling on simultaneous one-shot effects across all sounds (large battles). */
const SFX_TOTAL_CAP = 24;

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

/** Synth fallbacks when the file for a cue cannot be loaded. */
const SYNTH_FALLBACK: Partial<Record<AudioId, SynthKind>> = {
  unit_ack: 'ack',
  ui_click: 'click',
  ui_confirm: 'confirm',
  ui_error: 'error',
  ui_deploy: 'confirm',
  ui_power_ready: 'confirm',
  ui_unready: 'error',
  ui_alliance_broken: 'error',
  construction_complete: 'construction_complete',
  structure_online: 'construction_complete',
  power_down: 'low_power',
  low_power: 'low_power',
  alarm: 'under_attack',
  base_under_attack: 'under_attack',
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
}

type OutBus = 'sfx' | 'ui' | 'world';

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
    private readonly nextId: () => AudioId,
    private readonly level: number,
    /** If false, the first track starts at full level (no fade-in). */
    private readonly fadeIn: boolean,
  ) {}

  start(): void {
    void this.scheduleNext(null, true);
  }

  private async scheduleNext(when: number | null, first: boolean): Promise<void> {
    const id = this.nextId();
    const buf = await this.engine.load(id);
    const ctx = this.engine.context;
    if (this.stopped || !ctx || !buf) return;
    const xf = Math.min(LOOP_XFADE_S[id] ?? 0.5, buf.duration / 3);
    const t = Math.max(ctx.currentTime + 0.03, when ?? 0);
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
    this.wake(nextAt, wakeMs);
  }

  /** Schedule the next track; while the context is suspended (tab hidden) keep waiting. */
  private wake(nextAt: number, ms: number): void {
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.stopped) return;
      const ctx = this.engine.context;
      if (ctx && ctx.state !== 'running') return this.wake(nextAt, 500);
      void this.scheduleNext(nextAt, false);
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
  private worldFilter: BiquadFilterNode | null = null;
  private worldDuck: GainNode | null = null;
  private voiceIn: BiquadFilterNode | null = null;
  private musicTone: BiquadFilterNode | null = null;
  private musicLevel: GainNode | null = null;
  private ear: Ear | null = null;
  private groundAt: (x: number, z: number) => number = () => 0;
  private readonly heard: Heard = { gain: 0, pan: 0, cutoffHz: 0, delayS: 0 };
  private made = new Map<MadeId, AudioBuffer>();
  private activeTotal = 0;
  /** True while the engine suspended the context because the page is in the background. */
  private hiddenSuspend = false;

  private bytes = new Map<AudioId, Promise<ArrayBuffer | null>>();
  private decoding = new Map<AudioId, Promise<AudioBuffer | null>>();
  private decoded = new Map<AudioId, AudioBuffer>();
  private failed = new Set<AudioId>();

  private lastSfx = new Map<CueId, number>();
  private activeSfx = new Map<CueId, number>();
  private namedCueAtMs = -Infinity;
  private loops = new Map<string, Looper>();

  private voiceQueue: QueuedLine[] = [];
  private speaking = false;
  private lastVoice = new Map<SpokenId, number>();

  private scene: MusicScene = 'off';
  private sceneLooper: Looper | null = null;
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
      this.master.connect(limiter);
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
      this.worldDuck.connect(this.buses.sfx!);
      this.worldFilter.connect(this.worldDuck);
      this.worldIn = ctx.createGain();
      this.worldIn.connect(this.worldFilter);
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

  private fetchBytes(id: AudioId): Promise<ArrayBuffer | null> {
    let p = this.bytes.get(id);
    if (!p) {
      p = fetch(AUDIO_ASSETS[id].file)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .catch(() => null);
      this.bytes.set(id, p);
    }
    return p;
  }

  /** Decoded buffer (fetches on first need). Null if it failed or there is no context yet. */
  load(id: AudioId): Promise<AudioBuffer | null> {
    const have = this.decoded.get(id);
    if (have) return Promise.resolve(have);
    if (this.failed.has(id)) return Promise.resolve(null);
    const ctx = this.ctx;
    if (!ctx) {
      void this.fetchBytes(id);
      return Promise.resolve(null);
    }
    let p = this.decoding.get(id);
    if (!p) {
      p = this.fetchBytes(id)
        .then((ab) => (ab ? decode(ctx, ab) : null))
        .catch(() => null)
        .then((buf) => {
          this.bytes.delete(id); // decodeAudioData detaches the bytes
          if (buf) this.decoded.set(id, buf);
          else this.failed.add(id);
          this.decoding.delete(id);
          return buf;
        });
      this.decoding.set(id, p);
    }
    return p;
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
      for (const id of ids) void this.load(id);
      return;
    }
    for (const id of ids) void this.fetchBytes(id);
    const off = this.onUnlock(() => {
      off();
      for (const id of ids) void this.load(id);
    });
  }

  // -------------------------------------------------------------------------
  // SFX
  // -------------------------------------------------------------------------

  private fallback(id: AudioId, bus: Exclude<BusId, 'master'>): void {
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
    const nowMs = performance.now();
    const last = this.lastSfx.get(id);
    if (last !== undefined && nowMs - last < rule.throttleMs) return false;
    if ((this.activeSfx.get(id) ?? 0) >= rule.cap) return false;
    // Global budget: under load only important sounds (priority <= 2) may still start.
    if (this.activeTotal >= SFX_TOTAL_CAP && (isMade(id) ? MADE_PRIORITY : AUDIO_ASSETS[id].priority) > 2) return false;
    this.lastSfx.set(id, nowMs);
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

  private startBuffer(id: CueId, buf: AudioBuffer, dest: AudioNode, rule: SfxRule, opts: PlayOpts): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.rate ?? 1) * (rule.pitch > 0 ? 1 + (Math.random() * 2 - 1) * rule.pitch : 1);
    const g = ctx.createGain();
    g.gain.value = rule.gain * (opts.gain ?? 1);
    src.connect(g);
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
    if (opts.pan !== undefined && opts.pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      tail.connect(p);
      chain.push(p);
      tail = p;
    }
    tail.connect(dest);
    this.activeSfx.set(id, (this.activeSfx.get(id) ?? 0) + 1);
    this.activeTotal++;
    src.onended = () => {
      this.activeSfx.set(id, Math.max(0, (this.activeSfx.get(id) ?? 1) - 1));
      this.activeTotal = Math.max(0, this.activeTotal - 1);
      src.disconnect();
      for (const n of chain) n.disconnect();
    };
    src.start(opts.delayS ? ctx.currentTime + opts.delayS : 0);
  }

  // -------------------------------------------------------------------------
  // The 3D world around the listener
  // -------------------------------------------------------------------------

  /** Listen from a point in the world (the caller keeps the object up to date), or from nowhere (null: the 2D view). */
  setEar(ear: Ear | null, groundAt: (x: number, z: number) => number = () => 0): void {
    this.ear = ear;
    this.groundAt = groundAt;
    if (!ear) this.setSurroundings(0, 1);
  }

  get placed(): boolean {
    return this.ear !== null;
  }

  /** Battlefield sounds can be heard now. */
  get worldAudible(): boolean {
    return this.running && audible('sfx');
  }

  /** `enclosed`: 0 in the open, 1 shut in steel. `level`: 0 high above the Earth, 1 over the battle. */
  setSurroundings(enclosed: number, level: number): void {
    const { ctx, worldIn, worldFilter } = this;
    if (!ctx || !worldIn || !worldFilter) return;
    const now = ctx.currentTime;
    worldFilter.frequency.setTargetAtTime(OPEN_HZ * (SHUT_HZ / OPEN_HZ) ** enclosed, now, 0.12);
    worldIn.gain.setTargetAtTime(level * (1 - (1 - SHUT_LEVEL) * enclosed), now, 0.12);
  }

  /** Where a loop of the world goes: out in the battlefield, or in here with the listener. */
  worldOutput(inside: boolean): AudioNode | null {
    return (inside ? this.buses.sfx : this.worldIn) ?? null;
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

  /** One-shot at a point in the world, `up` tiles over the ground there. Without an ear it is not played. */
  playInWorld(id: CueId, x: number, z: number, up: number, opts: PlayOpts = {}): boolean {
    const { ear, heard } = this;
    if (!ear || !hear(ear, x, this.groundAt(x, z) + up, z, REACH[id] ?? DEFAULT_REACH, heard)) return false;
    return this.playSfx(id, {
      bus: 'world',
      gain: heard.gain * (opts.gain ?? 1),
      pan: heard.pan,
      cutoffHz: heard.cutoffHz,
      rate: opts.rate,
      delayS: heard.delayS + (opts.delayS ?? 0),
    });
  }

  /**
   * Positional one-shot: pan by horizontal screen position, attenuate with distance outside the
   * view. Far off-screen sounds are skipped.
   */
  playSfxAt(id: SfxId, pos: ScreenPos, extraGain = 1): boolean {
    const hw = Math.max(1, pos.viewW / 2);
    const hh = Math.max(1, pos.viewH / 2);
    const nx = (pos.x - hw) / hw;
    const ny = (pos.y - hh) / hh;
    const d = Math.hypot(nx, ny * 0.9);
    // Full level on screen (d <= ~1.2), fading out over roughly one more screen.
    const att = d <= 1.2 ? 1 - d * 0.15 : Math.max(0, 0.82 - (d - 1.2) * 0.7);
    if (att < 0.06) return false;
    return this.playSfx(id, { bus: 'world', pan: Math.max(-1, Math.min(1, nx)) * 0.75, gain: att * extraGain });
  }

  /** UI-bus sound (clicks, hovers, confirms). */
  playUi(id: UiSfxId): void {
    const nowMs = performance.now();
    if (id === 'ui_notify' && nowMs - this.namedCueAtMs < NOTIFY_HOLD_MS) return;
    if (this.playSfx(id, { bus: 'ui' }) && NAMED_CUES.has(id)) this.namedCueAtMs = nowMs;
  }

  /** Start (or keep) a looping SFX under a key; idempotent. */
  startLoop(key: string, id: SfxId, level = 0.8): void {
    if (this.loops.has(key) || !this.running) return;
    const dest = this.worldIn;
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
    if (!this.running) return;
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
      if (!ctx || !dest || stale) {
        this.speaking = false;
        this.pumpVoice();
        return;
      }
      if (!buf) {
        this.fallback(recording, 'voice');
        setTimeout(() => {
          this.speaking = false;
          this.pumpVoice();
        }, 600);
        return;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = VOICE_GAIN[recording] ?? 1;
      src.connect(g).connect(dest);
      this.setDuck(true);
      src.onended = () => {
        src.disconnect();
        g.disconnect();
        setTimeout(() => {
          this.speaking = false;
          this.pumpVoice();
        }, 180);
      };
      src.start(ctx.currentTime + VOICE_LEAD_S, 0, next.id === 'warning' ? WARNING_WORD.endS : undefined);
    });
  }

  private setDuck(on: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.duck || !this.sfxDuck || !this.worldDuck) return;
    this.duck.gain.setTargetAtTime(on ? DUCK_LEVEL : 1, ctx.currentTime, on ? 0.06 : 0.35);
    this.sfxDuck.gain.setTargetAtTime(on ? SFX_DUCK_LEVEL : 1, ctx.currentTime, on ? 0.04 : 0.3);
    this.worldDuck.gain.setTargetAtTime(on ? WORLD_DUCK_LEVEL : 1, ctx.currentTime, on ? 0.04 : 0.3);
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
    if (scene === 'battle') {
      this.battleHeat = 0;
      this.battleHigh = false;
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
    musicLevel.gain.setTargetAtTime(full * (CALM_MUSIC_LEVEL + (1 - CALM_MUSIC_LEVEL) * h), ctx.currentTime, slowness);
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
    this.evictMusic('off');
    if (!this.running || !audible('music')) return;
    void this.load(id).then((buf) => {
      const ctx = this.ctx;
      const dest = this.buses.music;
      if (!ctx || !dest || !buf) return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 1;
      src.connect(g);
      g.connect(dest);
      src.onended = () => {
        src.disconnect();
        g.disconnect();
      };
      src.start(ctx.currentTime + 0.6);
    });
  }

  /** Stop every loop (match teardown). Music scene is left to the next screen. */
  stopAllLoops(): void {
    for (const key of [...this.loops.keys()]) this.stopLoop(key, 0.3);
  }
}

/** A bus (and master) is above zero gain: something played on it could be heard. */
function audible(bus: BusId): boolean {
  const s = getAudioSettings();
  return busGain(s, 'master') > 0 && busGain(s, bus) > 0;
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

/** The in-match set, preloaded once a match starts. */
export const MATCH_PRELOAD: readonly AudioId[] = (Object.keys(AUDIO_ASSETS) as AudioId[]).filter((id) => {
  const a = AUDIO_ASSETS[id];
  return (a.kind === 'sfx' && id !== 'dust_storm') || a.kind === 'voice' || id === 'battle_a';
});

/** The menu set (UI sounds; the menu loop itself is fetched on the first gesture). */
export const MENU_PRELOAD: readonly AudioId[] = ['ui_click', 'ui_hover', 'ui_confirm', 'ui_error', 'ui_notify', 'ui_deploy', 'ui_unready'];
