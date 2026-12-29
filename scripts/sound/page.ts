/**
 * Runs in the browser page of soundCheck.ts: renders a scripted battle through the game's own audio code (AudioEngine,
 * MatchAudio, Soundstage) on an OfflineAudioContext, and measures it. The page's clock and timers follow the rendered time.
 */
import { PerspectiveCamera } from 'three';
import { CRISIS_PRELOAD, MATCH_PRELOAD, getAudio, type AudioEngine } from '@/app/audio/engine';
import { AUDIO_ASSETS, takesOf, type AudioId, type FieldId, type Range, type SfxId, type VoiceId } from '@/app/audio/catalog';
import { BUS_IDS, busGain, getAudioSettings, updateBus } from '@/app/audio/settings';
import { DevBattle } from '@/app/dev3d/battle';
import { parseParams } from '@/app/dev3d/params';
import type { ModuleTypes, UnitPose, ViewState } from '@/app/play/[matchId]/game3d/contract';
import { FrameBuilder } from '@/app/play/[matchId]/game3d/frame';
import { Soundstage } from '@/app/play/[matchId]/game3d/soundstage';
import { Mulberry32, SUBTILES_PER_TILE, type Entity } from '@/engine';
import { BANDS, HOP_S, db, integrated, intelligibility, levelsOf, loudest, lufs, standsOut, truePeak, type Levels } from './loudness';

export const RATE = 48_000;
/** Rendered between two frames of the game: 32 ms. */
export const STEP = 128 * 12;
export const STEMS = ['out', 'music', 'sfx', 'alert', 'voice', 'ui', 'field', 'siren'] as const;
type Stem = (typeof STEMS)[number];

/** What is on, and from when (s). */
const SCENES = [
  { name: 'command', at: 0 },
  { name: 'first person', at: 24 },
  { name: 'third person', at: 40 },
  { name: 'barrage', at: 54 },
  { name: 'missile strike', at: 76 },
  { name: 'near hits', at: 100 },
] as const;
const END_S = 112;
/** The missile strike: what is heard at which second of it, and where (tiles off the middle of the view, tiles up). */
const STRIKE: readonly (readonly [at: number, id: FieldId, x: number, z: number, up: number])[] = [
  [0.5, 'launch_ballistic', 6, -3, 0.4], [1.6, 'launch_ballistic', 9, 4, 0.4], [3, 'launch_cruise', -8, 2, 0.4], [4, 'launch_drone', -3, 6, 0.4], [5, 'barrage_far', 40, 20, 0], [6.5, 'interceptor_launch', 4, 4, 0.4],
  [6.9, 'interceptor_launch', 5, 3, 0.4], [7.4, 'interceptor_launch', 4, 5, 0.4], [8.6, 'intercept_burst', 8, -6, 9], [9.1, 'intercept_burst', -4, -8, 9], [9.8, 'missile_incoming', 2, 1, 2], [11.7, 'impact_heavy', 2, 1, 0.3],
  [12.4, 'missile_incoming', -5, 3, 2], [14.3, 'impact_heavy', -5, 3, 0.3], [15.5, 'jet_pass', 3, -4, 4], [17, 'jet_boom', 10, -10, 10], [18.5, 'mine_burst', 14, 10, 0], [20, 'ship_horn', 12, 9, 1], [21.5, 'radio_chatter', 0, 0, 0],
];
const SIREN_FROM = 5;
const SIREN_TO = 17;
/** Blasts beside the rider: seconds into the scene. */
const NEAR_HITS = [2, 7] as const;
/** Lines and cues the script asks for on top of what the battle brings, one at a time. */
const LINES: readonly VoiceId[] = ['base_under_attack', 'unit_ready', 'low_power', 'superweapon_ready', 'structure_lost', 'enemy_superweapon_detected', 'harvester_under_attack', 'reinforcements', 'insufficient_funds', 'alliance_proposal'];
const CUES: readonly SfxId[] = ['alarm', 'ui_power_ready', 'ui_notify', 'ui_error', 'construction_complete', 'ui_confirm', 'power_down', 'unit_ack', 'radar_online'];
const LINE_EVERY_S = 4;
const CUE_EVERY_S = 2.6;
const GUNS: readonly SfxId[] = ['weapon_rifle', 'weapon_tank_cannon', 'weapon_vehicle_mg', 'weapon_rocket', 'weapon_artillery', 'weapon_heli_gun', 'weapon_rifle', 'explosion_small'];
const GUNS_PER_S = 22;

interface Heard {
  id: string;
  stem: Stem | null;
  from: number;
  to: number;
}
export interface CueReport {
  id: string;
  at: number;
  scene: string;
  /** Loudest 400 ms against everything else in it (LU). */
  over: number;
  /** Speech: 0..1. Other cues: dB in their best band. */
  clear: number;
}
/** The takes of one bank from one distance. */
export interface TakesReport {
  takes: number;
  /** Middle of the spectrum (Hz), and how far the peak stands over the loudest 0.4 s (dB). */
  centre: number;
  crest: number;
  /** The two takes most alike: how far their spectra lie apart (dB, over octaves and time). */
  apart: number;
  loudness: number;
}
export interface BankReport {
  id: string;
  loop: boolean;
  near: TakesReport;
  far: TakesReport | null;
}
export interface Report {
  shots: number;
  loudness: number;
  loudestSecond: number;
  truePeakDb: number;
  clipped: number;
  /** Peak that went into the limiter, and the most it took off over 50 ms (dB). */
  limiterInDb: number;
  limiterTook: number;
  scenes: { name: string; out: number; /** The battlefield while nobody speaks. */ field: number; stems: Partial<Record<Stem, number>> }[];
  lines: CueReport[];
  cues: CueReport[];
  /** Loudest three seconds: what the guard holds down. */
  loudestThree: number;
  /** The siren over the guns: dB in its best band, for each second it wails. */
  siren: number[];
  /** The recorded banks as they come out of the decoder. */
  banks: BankReport[];
  /** Every sound that played: how often, and its loudness as played at the listener's ear. */
  played: { id: string; times: number }[];
}

/** The parts of the engine that are private to it. */
interface Internals {
  buses: Record<'music' | 'sfx' | 'voice' | 'ui', GainNode>;
  duck: GainNode;
  sfxDuck: GainNode;
  decoded: Map<AudioId, AudioBuffer>;
  made: Map<string, AudioBuffer>;
  /** The battlefield before it is ducked, and the lasting sounds in it. */
  worldIn: GainNode;
  field: GainNode;
  placedLoops: { out: AudioNode };
  startBuffer(id: string, buf: AudioBuffer, dest: AudioNode, ...rest: unknown[]): void;
}

const real = { setTimeout: window.setTimeout.bind(window) };
export const breathe = () => new Promise<void>((r) => real.setTimeout(r));

/** performance.now, setTimeout and Math.random as the rendered time wants them. */
export class Clock {
  now = performance.now();
  private readonly start = this.now;
  private readonly timers = new Map<number, { at: number; fn: () => void }>();
  private next = 1;

  install(seed: number): void {
    const rng = new Mulberry32(seed);
    Math.random = () => rng.nextU32() / 2 ** 32;
    performance.now = () => this.now;
    window.setTimeout = ((fn: () => void, ms = 0) => {
      this.timers.set(this.next, { at: this.now + ms, fn });
      return this.next++;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => void this.timers.delete(id ?? 0)) as typeof window.clearTimeout;
  }

  async to(seconds: number): Promise<void> {
    const until = this.start + seconds * 1000;
    for (;;) {
      let due: [number, { at: number; fn: () => void }] | null = null;
      for (const t of this.timers) if (t[1].at <= until && (!due || t[1].at < due[1].at)) due = t;
      if (!due) break;
      this.timers.delete(due[0]);
      this.now = Math.max(this.now, due[1].at);
      due[1].fn();
      await breathe();
    }
    this.now = until;
  }
}

/** The page counts as in front and touched, and new AudioContext() gives the offline one. */
export function offline(seconds = END_S): OfflineAudioContext {
  const ctx = new OfflineAudioContext(STEMS.length * 2, seconds * RATE, RATE);
  ctx.destination.channelInterpretation = 'discrete';
  Object.defineProperty(ctx, 'state', { get: () => 'running' });
  Object.defineProperty(navigator, 'userActivation', { value: { isActive: true } });
  document.hasFocus = () => true;
  (window as unknown as { AudioContext: unknown }).AudioContext = function () {
    return ctx;
  };
  return ctx;
}

/** Send every bus to channels of its own as well, after its volume and ducking. Returns what plays when. */
export function tap(ctx: OfflineAudioContext, audio: AudioEngine): Heard[] {
  const inner = audio as unknown as Internals;
  const merger = ctx.createChannelMerger(STEMS.length * 2);
  merger.connect(ctx.destination);
  const send = (node: AudioNode, stem: Stem) => {
    const both = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
    const split = ctx.createChannelSplitter(2);
    node.connect(both).connect(split);
    const at = STEMS.indexOf(stem) * 2;
    split.connect(merger, 0, at);
    split.connect(merger, 1, at + 1);
  };
  send(inner.duck, 'music');
  send(inner.sfxDuck, 'sfx');
  send(inner.buses.voice, 'voice');
  send(inner.buses.ui, 'ui');
  send(inner.worldIn, 'field');
  const held = ctx.createGain();
  held.connect(inner.field);
  inner.placedLoops.out = held;
  send(held, 'siren');
  // Cues of the sfx bus that are not out in the battlefield, on a twin of that bus.
  const alerts = ctx.createGain();
  const twin = new GainNode(ctx, { gain: inner.buses.sfx.gain.value });
  const twinDuck = ctx.createGain();
  alerts.connect(inner.buses.sfx);
  send(alerts.connect(twin).connect(twinDuck), 'alert');
  const duckGain = inner.sfxDuck.gain;
  const plain = duckGain.setTargetAtTime.bind(duckGain);
  duckGain.setTargetAtTime = (...a) => {
    twinDuck.gain.setTargetAtTime(...a);
    return plain(...a);
  };

  const heard: Heard[] = [];
  let stem: Stem | null = null;
  const start = inner.startBuffer.bind(audio);
  inner.startBuffer = (id, buf, dest, ...rest) => {
    stem = dest === inner.buses.ui ? 'ui' : dest === inner.buses.sfx ? 'alert' : 'sfx';
    start(id, buf, stem === 'alert' ? alerts : dest, ...rest);
    stem = null;
  };
  const nameOf = (b: AudioBuffer | null) => [...inner.decoded, ...inner.made].find(([, v]) => v === b)?.[0] ?? '?';
  const create = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const src = create();
    const go = src.start.bind(src);
    src.start = (when?: number, offset?: number, length?: number) => {
      const from = Math.max(ctx.currentTime, when ?? 0);
      const id = nameOf(src.buffer);
      const spoken = Object.hasOwn(AUDIO_ASSETS, id) && AUDIO_ASSETS[id as AudioId].kind === 'voice';
      if (!src.loop) heard.push({ id, stem: stem ?? (spoken ? 'voice' : null), from, to: from + (length ?? src.buffer?.duration ?? 0) / src.playbackRate.value });
      go(when, offset, length);
    };
    return src;
  };
  return heard;
}

/** Middle of the spectrum, from the energy of the slope against that of the signal. */
export function centreOf(x: Float32Array, rate: number): number {
  let [all, slope] = [1e-12, 0];
  for (let i = 1; i < x.length; i++) {
    all += x[i] ** 2;
    slope += (x[i] - x[i - 1]) ** 2;
  }
  return (Math.sqrt(slope / all) * rate) / (2 * Math.PI);
}

function takesReport(buffer: AudioBuffer, id: FieldId, range: Range): TakesReport | null {
  const where = takesOf(id, range);
  if (!where) return null;
  const rate = buffer.sampleRate;
  const parts = where.map(([at, length]) => buffer.getChannelData(0).slice(Math.round(at * rate), Math.round((at + length) * rate)));
  const levels = parts.map((p) => levelsOf([p], rate));
  const mean = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length;
  let apart = Infinity;
  for (let a = 0; a < parts.length; a++)
    for (let b = 0; b < a; b++) {
      const hops = Math.min(levels[a].k.length, levels[b].k.length, 20);
      let sum = 0;
      for (let i = 0; i < BANDS.length; i++) for (let h = 0; h < hops; h++) sum += (Math.max(-70, db(levels[a].bands[i][h])) - Math.max(-70, db(levels[b].bands[i][h]))) ** 2;
      apart = Math.min(apart, Math.sqrt(sum / (BANDS.length * hops)));
    }
  const block = Math.round(rate * 0.4);
  const crest = (p: Float32Array) => {
    let [peak, run, most] = [0, 0, 0];
    for (let i = 0; i < p.length; i++) {
      peak = Math.max(peak, Math.abs(p[i]));
      run += p[i] ** 2 - (i >= block ? p[i - block] ** 2 : 0);
      most = Math.max(most, run);
    }
    return db(peak ** 2) - db(most / Math.min(block, p.length));
  };
  return { takes: parts.length, centre: mean(parts.map((p) => centreOf(p, rate))), crest: mean(parts.map(crest)), apart, loudness: mean(levels.map((l) => loudest(l.k, 8))) };
}

function banksOf(audio: AudioEngine): BankReport[] {
  const { decoded } = audio as unknown as Internals;
  const out: BankReport[] = [];
  for (const [id, buffer] of decoded) {
    const near = takesReport(buffer, id as FieldId, 'near');
    if (near) out.push({ id, loop: /^(run_|wind_|siren|drone_engine)/.test(id), near, far: takesReport(buffer, id as FieldId, 'far') });
  }
  return out;
}

export function wav(channels: readonly Float32Array[]): string {
  const n = channels[0].length;
  const pcm = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) for (let c = 0; c < 2; c++) pcm[i * 2 + c] = Math.max(-32768, Math.min(32767, Math.round(channels[c][i] * 32767)));
  const bytes = new Uint8Array(pcm.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function sum(...parts: Levels[]): Levels {
  const add = (of: (l: Levels) => Float64Array) => of(parts[0]).map((_, i) => parts.reduce((s, p) => s + of(p)[i], 0));
  return { k: add((l) => l.k), bands: parts[0].bands.map((_, b) => add((l) => l.bands[b])) };
}

function measure(buffer: AudioBuffer, heard: readonly Heard[], shots: number, banks: BankReport[]): Report {
  const channels = (s: Stem) => [0, 1].map((c) => buffer.getChannelData(STEMS.indexOf(s) * 2 + c));
  const out = channels('out');
  const stems = Object.fromEntries(STEMS.map((s) => [s, levelsOf(channels(s), RATE)])) as Record<Stem, Levels>;
  const hop = (s: number) => Math.min(stems.out.k.length, Math.floor(s / HOP_S));
  const sceneAt = (s: number) => SCENES.findLast((c) => c.at <= s)!.name;
  // The world is the sfx bus without its alerts.
  const world = sum(stems.sfx);
  const less = (a: Float64Array, b: Float64Array) => a.forEach((v, i) => (a[i] = Math.max(0, v - b[i])));
  less(world.k, stems.alert.k);
  world.bands.forEach((p, b) => less(p, stems.alert.bands[b]));

  const guns = sum(stems.field);
  less(guns.k, stems.siren.k);
  guns.bands.forEach((p, b) => less(p, stems.siren.bands[b]));

  const report = (stem: 'voice' | 'alert' | 'ui', rest: Levels, clear: typeof intelligibility): CueReport[] =>
    heard
      .filter((h) => h.stem === stem && h.to < END_S)
      .map((h) => {
        const [a, b] = [hop(h.from), Math.max(hop(h.from) + 3, hop(h.to) + 1)];
        let over = -Infinity;
        const n = Math.min(8, b - a);
        let most = 0;
        for (let i = a; i + n <= b; i++) {
          const of = (p: Float64Array) => p.subarray(i, i + n).reduce((x, y) => x + y, 0) / n;
          if (of(stems[stem].k) <= most) continue;
          most = of(stems[stem].k);
          over = lufs(most) - lufs(of(rest.k));
        }
        return { id: h.id, at: h.from, scene: sceneAt(h.from), over, clear: clear(stems[stem], rest, a, b) };
      });

  let limiterIn = 0;
  const [m, f, v, u] = (['music', 'sfx', 'voice', 'ui'] as const).map(channels);
  let clipped = 0;
  for (let c = 0; c < 2; c++)
    for (let i = 0; i < out[c].length; i++) {
      limiterIn = Math.max(limiterIn, Math.abs(m[c][i] + f[c][i] + v[c][i] + u[c][i]));
      if (Math.abs(out[c][i]) >= 1) clipped++;
    }
  limiterIn *= busGain(getAudioSettings(), 'master');
  const into = sum(stems.music, stems.sfx, stems.voice, stems.ui);
  let least = Infinity;
  let most = -Infinity;
  for (let i = 0; i < into.k.length; i++) {
    if (lufs(into.k[i]) < -40) continue;
    const g = db(stems.out.k[i]) - db(into.k[i]);
    least = Math.min(least, g);
    most = Math.max(most, g);
  }
  const times = new Map<string, number>();
  for (const h of heard) times.set(h.id, (times.get(h.id) ?? 0) + 1);
  return {
    shots,
    loudness: integrated(stems.out.k),
    loudestSecond: loudest(stems.out.k, 20),
    loudestThree: loudest(stems.out.k, 60),
    banks,
    siren: Array.from({ length: SIREN_TO - SIREN_FROM - 2 }, (_, i) => 76 + SIREN_FROM + 1 + i).map((t) => standsOut(stems.siren, guns, hop(t), hop(t + 1))),
    truePeakDb: 20 * Math.log10(truePeak(out)),
    clipped,
    limiterInDb: 20 * Math.log10(limiterIn),
    limiterTook: most - least,
    scenes: SCENES.map((s, i) => {
      const [a, b] = [hop(s.at), hop(SCENES[i + 1]?.at ?? END_S)];
      const at = (l: Levels) => integrated(l.k, a, b);
      const quiet = Float64Array.from({ length: b - a }, (_, n) => n + a).filter((n) => stems.voice.k.subarray(Math.max(0, n - 6), n + 3).every((v) => v < 1e-7));
      return { name: s.name, out: at(stems.out), field: lufs(quiet.reduce((n, h) => n + world.k[h], 0) / Math.max(1, quiet.length)), stems: { music: at(stems.music), sfx: at(world), alert: at(stems.alert), voice: at(stems.voice), ui: at(stems.ui) } };
    }),
    lines: report('voice', sum(stems.music, stems.sfx, stems.ui), intelligibility),
    cues: [...report('alert', sum(stems.music, world, stems.voice, stems.ui), standsOut), ...report('ui', sum(stems.music, stems.sfx, stems.voice), standsOut)],
    played: [...times].map(([id, n]) => ({ id, times: n })).sort((a, b) => b.times - a.times),
  };
}

/** Render, and stop every STEP for one frame of the game. */
export async function drive(ctx: OfflineAudioContext, seconds: number, step: (t: number) => Promise<void>): Promise<AudioBuffer> {
  let failed: unknown = null;
  const plan = (n: number) => {
    if (n * STEP >= seconds * RATE) return;
    void ctx.suspend((n * STEP) / RATE).then(async () => {
      try {
        await step((n * STEP) / RATE);
        plan(n + 1);
      } catch (e) {
        failed = e;
      }
      void OfflineAudioContext.prototype.resume.call(ctx);
    });
  };
  plan(0);
  const buffer = await ctx.startRendering();
  if (failed) throw failed;
  return buffer;
}

async function render(search: string, loud: boolean): Promise<{ report: Report; pcm: string }> {
  const params = parseParams(search);
  const battle = new DevBattle(params);
  await battle.runTo(params.tick, () => undefined, () => false);

  const clock = new Clock();
  const ctx = offline();
  updateBus('master', { muted: false });
  if (loud) for (const id of BUS_IDS) updateBus(id, { volume: 1 });
  const audio = getAudio();
  audio.unlock();
  await Promise.all([...MATCH_PRELOAD, ...CRISIS_PRELOAD, 'battle_b' as const].map((id) => audio.load(id)));
  const banks = banksOf(audio);
  const heard = tap(ctx, audio);
  clock.install(params.seed);
  audio.setMusicScene('battle');

  const camera = new PerspectiveCamera(50, 16 / 9, 0.1, 500);
  const view: ViewState = { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 20, globeBlend: 0 };
  const frame = new FrameBuilder(camera, view, 'high');
  let alpha = 1;
  const at = (e: Entity) => ({ x: (e.prevX + (e.x - e.prevX) * alpha) / SUBTILES_PER_TILE, z: (e.prevY + (e.y - e.prevY) * alpha) / SUBTILES_PER_TILE });
  const pose = (id: number, out: UnitPose) => {
    const e = battle.sim.getEntity(id);
    if (!e || e.hp <= 0) return false;
    Object.assign(out, at(e), { y: 0, yaw: (e.facing * Math.PI) / 4 });
    return true;
  };
  /** Flat, but for the ridges on both sides of the missile strike. */
  let hills = false;
  const groundAt = (x: number) => (hills && Math.abs(x - view.focusX) > 12 ? 3 : 0);
  const stage = new Soundstage({ modules: { units: { pose } } as unknown as Partial<ModuleTypes>, groundAt, wind: { windX: 0.8, windZ: 0.4 } });

  let aimedAt = -Infinity;
  let shots = 0;
  let lastShotMs = -Infinity;
  const aim = (t: number, scene: string) => {
    const riding = scene === 'first person' || scene === 'third person' || scene === 'near hits';
    view.mode = scene === 'first person' ? 'first' : riding ? 'third' : 'command';
    const unit = riding ? ((view.followId !== null && battle.sim.getEntity(view.followId)) || battle.followed()) : null;
    view.followId = unit?.id ?? null;
    if (unit) {
      const p = at(unit);
      const yaw = (unit.facing * Math.PI) / 4;
      const [back, up] = scene === 'first person' ? [0, 0.35] : [2.6, 1.3];
      camera.position.set(p.x - Math.cos(yaw) * back, up, p.z - Math.sin(yaw) * back);
      camera.lookAt(p.x + Math.cos(yaw) * 5, 0.3, p.z + Math.sin(yaw) * 5);
      view.focusX = p.x;
      view.focusZ = p.z;
      view.altitude = up;
    } else {
      if (t - aimedAt >= 6) {
        aimedAt = t;
        const last = battle.sim.state.entities.filter((e) => e.lastFireTick >= 0 && frame.sim && frame.sees(e)).sort((a, b) => b.lastFireTick - a.lastFireTick)[0];
        const spawn = battle.sim.findPlayer(battle.localId)!.spawn;
        [view.focusX, view.focusZ] = last ? [at(last).x, at(last).z] : [spawn.x, spawn.y];
      }
      view.altitude = 16;
      camera.position.set(view.focusX, view.altitude, view.focusZ + 14);
      camera.lookAt(view.focusX, 0, view.focusZ);
    }
    camera.updateMatrixWorld();
  };

  let nextLine = 2;
  let nextCue = 3.3;
  let nextGun = 0;
  let line = 0;
  let cue = 0;
  const due = (at: number, t: number) => t >= at && t < at + STEP / RATE;
  const strike = (t: number) => {
    for (const [at, id, x, z, up] of STRIKE) {
      if (!due(76 + at, t)) continue;
      if (id === 'impact_heavy') audio.blastInWorld(id, view.focusX + x, view.focusZ + z, up, 1);
      else audio.playInWorld(id, view.focusX + x, view.focusZ + z, up);
    }
    if (t > 76 + SIREN_FROM && t < 76 + SIREN_TO) audio.holdInWorld('town', 'siren', view.focusX - 4, view.focusZ - 5, 1, { level: 1.4 });
    if (t > 80) audio.holdInWorld('drone', 'drone_engine', view.focusX + (t - 86) * 1.5, view.focusZ + 2, 2);
  };
  const script = (t: number, scene: string) => {
    if (t >= nextLine) {
      nextLine += LINE_EVERY_S;
      audio.say(LINES[line++ % LINES.length]);
    }
    if (t >= nextCue) {
      nextCue += CUE_EVERY_S;
      const id = CUES[cue++ % CUES.length];
      if (id.startsWith('ui_')) audio.playUi(id as 'ui_notify');
      else audio.playSfx(id);
    }
    if (scene === 'missile strike') strike(t);
    if (scene === 'near hits') for (const at of NEAR_HITS) if (due(100 + at, t)) audio.blastInWorld('impact_heavy', view.focusX + 0.8, view.focusZ + 0.6, 0.3, 1);
    if (scene !== 'barrage') return;
    audio.setBattleHeat(1);
    for (nextGun = Math.max(nextGun, t - 0.1); nextGun <= t; nextGun += 1 / GUNS_PER_S) {
      const near = () => (Math.random() - 0.5) * 18;
      audio.playInWorld(GUNS[Math.floor(Math.random() * GUNS.length)], view.focusX + near(), view.focusZ + near(), 0.3);
      if (Math.random() < 0.03) audio.playInWorld('explosion_large', view.focusX + near(), view.focusZ + near(), 0.3);
      if (Math.random() < 0.02) audio.playInWorld('building_collapse', view.focusX + near(), view.focusZ + near(), 0.3);
    }
    if (t >= 64 && t < 64 + STEP / RATE) audio.playSfx('superweapon_launch');
  };

  const step = async (t: number) => {
    await clock.to(t);
    const scene = SCENES.findLast((s) => s.at <= t)!.name;
    const input = battle.frame(performance.now());
    alpha = input.alpha;
    frame.fill(input, 1600, 900, 1, null);
    for (const s of input.shotFx ?? []) if (s.bornMs > lastShotMs) shots++;
    lastShotMs = performance.now();
    hills = scene === 'missile strike';
    aim(t, scene);
    stage.update(frame, false);
    script(t, scene);
    await breathe();
  };
  const buffer = await drive(ctx, END_S, step);
  return { report: measure(buffer, heard, shots, banks), pcm: wav([buffer.getChannelData(0), buffer.getChannelData(1)]) };
}

(window as unknown as { renderBattle: typeof render }).renderBattle = render;
