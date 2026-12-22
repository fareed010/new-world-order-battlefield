/**
 * Runs in the browser page of soundCheck.ts: renders a scripted battle through the game's own audio code (AudioEngine,
 * MatchAudio, Soundstage) on an OfflineAudioContext, and measures it. The page's clock and timers follow the rendered time.
 */
import { PerspectiveCamera } from 'three';
import { MATCH_PRELOAD, getAudio, type AudioEngine } from '@/app/audio/engine';
import { AUDIO_ASSETS, type AudioId, type SfxId, type VoiceId } from '@/app/audio/catalog';
import { BUS_IDS, busGain, getAudioSettings, updateBus } from '@/app/audio/settings';
import { DevBattle } from '@/app/dev3d/battle';
import { parseParams } from '@/app/dev3d/params';
import type { ModuleTypes, UnitPose, ViewState } from '@/app/play/[matchId]/game3d/contract';
import { FrameBuilder } from '@/app/play/[matchId]/game3d/frame';
import { Soundstage } from '@/app/play/[matchId]/game3d/soundstage';
import { Mulberry32, SUBTILES_PER_TILE, type Entity } from '@/engine';
import { HOP_S, db, integrated, intelligibility, levelsOf, loudest, lufs, standsOut, truePeak, type Levels } from './loudness';

const RATE = 48_000;
/** Rendered between two frames of the game: 32 ms. */
const STEP = 128 * 12;
const STEMS = ['out', 'music', 'sfx', 'alert', 'voice', 'ui'] as const;
type Stem = (typeof STEMS)[number];

/** What is on, and from when (s). */
const SCENES = [
  { name: 'command', at: 0 },
  { name: 'first person', at: 24 },
  { name: 'third person', at: 40 },
  { name: 'barrage', at: 54 },
] as const;
const END_S = 76;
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
export interface Report {
  shots: number;
  loudness: number;
  loudestSecond: number;
  truePeakDb: number;
  clipped: number;
  /** Peak that went into the limiter, and the most it took off over 50 ms (dB). */
  limiterInDb: number;
  limiterTook: number;
  scenes: { name: string; out: number; stems: Partial<Record<Stem, number>> }[];
  lines: CueReport[];
  cues: CueReport[];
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
  startBuffer(id: string, buf: AudioBuffer, dest: AudioNode, ...rest: unknown[]): void;
}

const real = { setTimeout: window.setTimeout.bind(window) };
const breathe = () => new Promise<void>((r) => real.setTimeout(r));

/** performance.now, setTimeout and Math.random as the rendered time wants them. */
class Clock {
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
function offline(): OfflineAudioContext {
  const ctx = new OfflineAudioContext(STEMS.length * 2, END_S * RATE, RATE);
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
function tap(ctx: OfflineAudioContext, audio: AudioEngine): Heard[] {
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
    src.start = (when?: number, offset?: number) => {
      const from = Math.max(ctx.currentTime, when ?? 0);
      const id = nameOf(src.buffer);
      const spoken = Object.hasOwn(AUDIO_ASSETS, id) && AUDIO_ASSETS[id as AudioId].kind === 'voice';
      if (!src.loop) heard.push({ id, stem: stem ?? (spoken ? 'voice' : null), from, to: from + (src.buffer?.duration ?? 0) / src.playbackRate.value });
      go(when, offset);
    };
    return src;
  };
  return heard;
}

function wav(channels: readonly Float32Array[]): string {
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

function measure(buffer: AudioBuffer, heard: readonly Heard[], shots: number): Report {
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
    truePeakDb: 20 * Math.log10(truePeak(out)),
    clipped,
    limiterInDb: 20 * Math.log10(limiterIn),
    limiterTook: most - least,
    scenes: SCENES.map((s, i) => {
      const [a, b] = [hop(s.at), hop(SCENES[i + 1]?.at ?? END_S)];
      const at = (l: Levels) => integrated(l.k, a, b);
      return { name: s.name, out: at(stems.out), stems: { music: at(stems.music), sfx: at(world), alert: at(stems.alert), voice: at(stems.voice), ui: at(stems.ui) } };
    }),
    lines: report('voice', sum(stems.music, stems.sfx, stems.ui), intelligibility),
    cues: [...report('alert', sum(stems.music, world, stems.voice, stems.ui), standsOut), ...report('ui', sum(stems.music, stems.sfx, stems.voice), standsOut)],
    played: [...times].map(([id, n]) => ({ id, times: n })).sort((a, b) => b.times - a.times),
  };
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
  await Promise.all([...MATCH_PRELOAD, 'battle_b' as const].map((id) => audio.load(id)));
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
  const stage = new Soundstage({ modules: { units: { pose } } as unknown as Partial<ModuleTypes>, groundAt: () => 0, wind: { windX: 0.8, windZ: 0.4 } });

  let aimedAt = -Infinity;
  let shots = 0;
  let lastShotMs = -Infinity;
  const aim = (t: number, scene: string) => {
    const riding = scene === 'first person' || scene === 'third person';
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
    aim(t, scene);
    stage.update(frame, false);
    script(t, scene);
    await breathe();
  };
  let failed: unknown = null;
  const plan = (n: number) => {
    if (n * STEP >= END_S * RATE) return;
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
  return { report: measure(buffer, heard, shots), pcm: wav([buffer.getChannelData(0), buffer.getChannelData(1)]) };
}

(window as unknown as { renderBattle: typeof render }).renderBattle = render;
