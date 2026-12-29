/**
 * What the 3D camera hears. World3D runs it after every frame: it puts the listener where the camera is, keeps
 * the engines, rotors and wind around it running, and plays footsteps, impacts, ricochets, shells coming down and
 * the reload of the gun in the player's hands. Reports of guns and explosions of the dead come from
 * game/matchAudio.ts. It reads only what Frame lets the local nation see, so nothing hidden is heard.
 */

import { Vector3 } from 'three';
import { getAudio, type AudioEngine } from '@/app/audio/engine';
import { runningOf } from '@/app/arsenal';
import { footfallOf, type Running } from '@/app/audio/running';
import { SOUND_SPEED, doppler, echoesOf, hear, type Ear, type Heard } from '@/app/audio/space';
import { RunningVoice, WorldLoop, loopSounds, recordingsReady } from '@/app/audio/worldLoop';
import { drivenWeapon } from '@/config/driving';
import { SUBTILES_PER_TILE, wasStopped, type Entity } from '@/engine';
import { TICK_RATE_HZ, type EntityId } from '@/shared/types';
import type { Frame, ModuleTypes, ShotFx, UnitPose } from './contract';
import { CrisisSound } from './crisisSound';
import { bodyAt, tilesUp } from './drawnAt';
import { flightS, passing, type Pass } from './shotPath';

/** Engines heard at once: the loudest ones. */
const VOICES = 9;
/** Loops follow the world this often. */
const EVERY_MS = 33;
/** A battle whose clock stands still this long is paused or over: it falls silent. */
const STILL_MS = 400;
/** Near field of a rider (tiles), and the share of the camera's distance that is near field for a general. */
const RIDER_NEAR = 0.8;
const GENERAL_NEAR = { shots: 1, engines: 0.72 } as const;
/** How fast an engine picks up and dies down (per second). */
const REV_UP = 4;
const REV_DOWN = 1.6;
/** Engines under the announcer and the guns: one's own machine, others heard by a rider, and the hum a general gets. */
const ENGINE_LEVEL = { own: 0.42, near: 0.5, general: 0.26 } as const;
/** Tiles from the ear within which feet are followed. */
const FEET_WITHIN = 9;
/** The camera's distance (tiles) at which a general is among the guns, and at which they are far below him. */
const ALOFT = { from: 14, to: 80 } as const;
/** What throws echoes back is looked up this often; so many buildings within so many tiles are a street. */
const AROUND = { everyMs: 600, walls: 6, within: 8 } as const;
/** Bullets outrun their own report: the crack of one is there first, then the thump of the gun. */
const BULLET_MACH = 2.3;
/** The radio of one's own machine: silence between two calls (s), shorter in a fight. */
const RADIO = { calm: [22, 48], fight: [7, 18], gain: 0.55 } as const;
/** Tiles off its path at which a passing bullet cracks. */
const CRACK_WITHIN = 1.6;
const RICOCHET_CHANCE = 0.3;
/** Pauses between shots from this long (ticks) are a reload one hears, so long (ticks) before the gun is ready. */
const RELOAD_FROM = { reload: 28, breech: 18 } as const;
const RELOAD_LEAD = { reload: 15, breech: 17 } as const;
/**
 * A battle too far off for its single shots to be heard rolls like thunder: from this far beyond the near field (tiles),
 * once the guns there have done `least` (a tank round is about 0.6, forgotten in `forget` seconds), and no closer than `every` seconds.
 */
const THUNDER = { from: 16, least: 1.1, forget: 2.5, every: [1.6, 3.6], gain: 0.7, veryFar: 42 } as const;
/** A quicker hand weapon gets a fresh magazine once in so many bursts. */
const MAGAZINE = 8;

/** What is left of the war's noise over the map of a theatre: it is run from there, so it is never silent. */
const OVER_THEATRE = 0.14;
/** Up there the thunder of the whole theatre is one roll as if so many tiles off, and rare (s). */
const ORBIT_THUNDER = { away: 60, every: [5, 11] } as const;

/** Tiles over the ground at which a rider hears all of the wind. */
const WINDY_UP = 3.2;

const WIND = [{ sound: 'wind_open', made: 'wind' }] as const;

interface Voice {
  id: EntityId;
  running: Running;
  sound: RunningVoice;
  work: number;
  distance: number;
  yaw: number | null;
  /** Still among the loudest. */
  kept: boolean;
}
interface Feet {
  x: number;
  z: number;
  walked: number;
  seen: number;
}
interface Candidate {
  e: Entity;
  running: Running;
  gain: number;
}

export interface SoundstageWorld {
  readonly modules: Readonly<Partial<ModuleTypes>>;
  groundAt(x: number, z: number): number;
  readonly wind: { readonly windX: number; readonly windZ: number };
}

export class Soundstage {
  private readonly audio: AudioEngine = getAudio();
  private readonly ear: Ear = { x: 0, y: 0, z: 0, rightX: 1, rightZ: 0, lookX: 0, lookY: 0, lookZ: 1, near: 1, back: 0, aloft: 0, orbit: 0 };
  /** Where the ear is, with a near field for engines. */
  private readonly engineEar: Ear = { ...this.ear };
  private readonly look = new Vector3();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly heard: Heard = { gain: 0, pan: 0, cutoffHz: 0, delayS: 0, far: 0 };
  private readonly voices: Voice[] = [];
  private readonly candidates: Candidate[] = [];
  private readonly feet = new Map<EntityId, Feet>();
  private wind: WorldLoop | null = null;
  private lastMs = 0;
  private tick = -1;
  private tickMs = 0;
  private shotMs = -Infinity;
  private camX = 0;
  private camZ = 0;
  private rush = 0;
  private feetSweep = 0;
  /** The followed unit's last shot whose reload has not been heard yet. */
  private toReload = -1;
  private lastOwnShot = -1;
  private bursts = 0;
  private ownId: EntityId | null = null;
  private aroundMs = -Infinity;
  private radioMs = 0;

  /** Guns at work far off: how much, and where on the whole. */
  private readonly thunder = { power: 0, x: 0, z: 0, ms: 0, nextMs: 0 };

  private readonly crisis = new CrisisSound(this.audio, (x, z, size) => {
    this.hotMs = performance.now();
    this.far(x, z, size);
  });

  constructor(private readonly world: SoundstageWorld) {}

  update(frame: Frame, flying: boolean): void {
    const { audio } = this;
    const { view, nowMs } = frame;
    const riding = view.mode === 'third' || view.mode === 'first';
    this.listen(frame, riding);
    if (frame.state.tick !== this.tick) {
      this.tick = frame.state.tick;
      this.tickMs = nowMs;
    }
    const live = nowMs - this.tickMs < STILL_MS && frame.state.phase === 'running';
    this.crisis.update(frame, audio.worldAudible, live, riding ? this.ear.x : view.focusX, riding ? this.ear.z : view.focusZ);
    if (!audio.worldAudible) {
      this.thunder.power = 0;
      this.silence();
      this.shotMs = nowMs;
      return;
    }
    const own = riding && view.followId !== null ? (frame.sim.getEntity(view.followId) ?? null) : null;
    this.shots(frame, own, riding);
    this.roll(nowMs);
    this.reload(frame, own);
    if (live) this.footsteps(frame, own);
    this.around(frame, riding);
    if (live) this.radio(frame, own);
    if (nowMs - this.lastMs < EVERY_MS) return;
    const dt = Math.min(0.1, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    const inside = this.enclosure(frame, own, flying);
    audio.setSurroundings(inside, 1 - view.globeBlend * (frame.theatre ? 1 - OVER_THEATRE : 1));
    this.engines(frame, own, inside, live, riding, dt);
    this.blow(frame, own, live, riding, dt);
  }

  private listen(frame: Frame, riding: boolean): void {
    const { ear, engineEar, look } = this;
    const { camera, view } = frame;
    const m = camera.matrixWorld.elements;
    camera.getWorldDirection(look);
    const level = Math.hypot(m[0], m[2]) || 1;
    ear.x = m[12];
    ear.y = m[13];
    ear.z = m[14];
    ear.rightX = m[0] / level;
    ear.rightZ = m[2] / level;
    ear.lookX = look.x;
    ear.lookY = look.y;
    ear.lookZ = look.z;
    ear.back = riding ? 1 : 0;
    const off = Math.hypot(ear.x - view.focusX, ear.y - this.world.groundAt(view.focusX, view.focusZ), ear.z - view.focusZ);
    ear.aloft = riding ? 0 : Math.max(0, Math.min(1, (off - ALOFT.from) / (ALOFT.to - ALOFT.from)));
    ear.orbit = view.globeBlend;
    ear.near = riding ? RIDER_NEAR : off * GENERAL_NEAR.shots;
    Object.assign(engineEar, ear);
    if (!riding) engineEar.near = off * GENERAL_NEAR.engines;
    this.audio.setEar(ear, this.groundAt);
  }
  private readonly groundAt = (x: number, z: number): number => this.world.groundAt(x, z);

  /** Slopes and walls round the listener (from above: round what he looks at) answer his guns. */
  private around(frame: Frame, riding: boolean): void {
    if (frame.nowMs - this.aroundMs < AROUND.everyMs) return;
    this.aroundMs = frame.nowMs;
    const { ear } = this;
    const [x, z] = riding ? [ear.x, ear.z] : [frame.view.focusX, frame.view.focusZ];
    let walls = 0;
    for (const s of frame.structures) {
      const [dx, dz] = [s.x / SUBTILES_PER_TILE + s.tileW / 2 - x, s.y / SUBTILES_PER_TILE + s.tileH / 2 - z];
      if (dx * dx + dz * dz < AROUND.within ** 2) walls++;
    }
    this.audio.setEchoes(echoesOf(x, z, ear.rightX, ear.rightZ, this.groundAt), Math.min(1, walls / AROUND.walls));
  }

  /** Now and then a call comes over the radio of the machine one sits in. */
  private radio(frame: Frame, own: Entity | null): void {
    const { nowMs } = frame;
    const def = own && frame.sim.getUnitDef(own);
    const inside = !!own && !!def && frame.view.mode === 'first' && runningOf(def) !== null;
    if (inside && this.radioMs > 0 && nowMs < this.radioMs) return;
    const call = inside && this.radioMs > 0;
    const [least, most] = this.hotMs > nowMs - 6000 ? RADIO.fight : RADIO.calm;
    this.radioMs = inside ? nowMs + (least + Math.random() * (most - least)) * 1000 : 0;
    if (call) this.audio.playSfx('radio_chatter', { gain: RADIO.gain, pan: -0.25 });
  }
  /** Last shot seen to land. */
  private hotMs = -Infinity;

  /** How shut in the listener is: behind the eyes of whoever sits in a machine. */
  private enclosure(frame: Frame, own: Entity | null, flying: boolean): number {
    if (!own || frame.view.mode !== 'first' || flying) return 0;
    const def = frame.sim.getUnitDef(own);
    return (def && runningOf(def)?.enclosed) || 0;
  }

  // -------------------------------------------------------------------------
  // Loops
  // -------------------------------------------------------------------------

  private engines(frame: Frame, own: Entity | null, inside: number, live: boolean, riding: boolean, dt: number): void {
    const { voices, candidates, heard, engineEar } = this;
    candidates.length = 0;
    if (live)
      for (const e of frame.units) {
        if (e.transportId !== null) continue;
        const def = frame.sim.getUnitDef(e);
        const running = def && runningOf(def);
        if (!running) continue;
        const { x, y, z } = this.body(frame, e);
        if (!hear(engineEar, x, y, z, running.reach, heard)) continue;
        // A voice that sounds already is kept unless another is clearly louder.
        // The one that comes for the player is never drowned by his own tanks.
        const hunts = e.flight?.lit && e.ownerId !== frame.localNationId ? 3 : 1;
        const gain = e === own ? 2 : heard.gain * hunts * (voices.some((v) => v.id === e.id) ? 1.6 : 1);
        if (candidates.length === VOICES && gain <= candidates[VOICES - 1].gain) continue;
        let at = candidates.length;
        while (at > 0 && candidates[at - 1].gain < gain) at--;
        candidates.splice(at, 0, { e, running, gain });
        if (candidates.length > VOICES) candidates.pop();
      }
    for (const v of voices) v.kept = false;
    for (const { e, running } of candidates) {
      const within = e === own && inside > 0;
      let v = voices.find((o) => o.id === e.id);
      if (v && v.sound.inside !== within) {
        // In or out of the hatch: the same engine, now on the other side of the armour.
        v.sound.stop();
        const sound = this.start(e, running, within);
        if (!sound) continue;
        v.sound = sound;
      }
      if (v?.sound.standIn && recordingsReady(this.audio, running.layers)) {
        v.sound.stop();
        v.sound = this.start(e, running, within) ?? v.sound;
      }
      if (!v) {
        const sound = this.start(e, running, within);
        if (!sound) continue;
        v = { id: e.id, running, sound, work: 0, distance: -1, yaw: null, kept: true };
        voices.push(v);
      }
      v.kept = true;
      this.run(frame, e, v, e === own, within, inside, riding, dt);
    }
    for (let i = voices.length - 1; i >= 0; i--) {
      if (voices[i].kept) continue;
      voices[i].sound.stop();
      voices.splice(i, 1);
    }
  }

  private start(e: Entity, running: Running, inside: boolean): RunningVoice | null {
    const { audio } = this;
    const out = audio.worldOutput(inside);
    const standIn = !recordingsReady(audio, running.layers);
    const sounds = loopSounds(audio, running.layers);
    return out && sounds && audio.context ? new RunningVoice(audio.context, out, sounds, running, inside, (e.id * 0.618) % 1, standIn) : null;
  }

  private body(frame: Frame, e: Entity): UnitPose {
    return bodyAt(this.world.modules.units, e, frame.alpha, this.groundAt, this.pose);
  }

  /** Tiles over the ground at which it is drawn. */
  private upOf(frame: Frame, e: Entity): number {
    const { x, y, z } = this.body(frame, e);
    return Math.max(0, y - this.world.groundAt(x, z));
  }

  private run(frame: Frame, e: Entity, v: Voice, isOwn: boolean, within: boolean, inside: number, riding: boolean, dt: number): void {
    const { heard, engineEar } = this;
    const pose = this.body(frame, e);
    const top = Math.max(1, frame.sim.getUnitDef(e)?.speed ?? 1);
    const speed = Math.min(1, Math.hypot(e.x - e.prevX, e.y - e.prevY) / top);
    // Turning on the spot works an engine as well.
    const turning = v.yaw === null || dt <= 0 ? 0 : Math.min(0.4, Math.abs(wrap(pose.yaw - v.yaw)) / dt / 3);
    v.yaw = pose.yaw;
    const wanted = Math.max(speed, turning);
    v.work += (wanted - v.work) * Math.min(1, dt * (wanted > v.work ? REV_UP : REV_DOWN));
    hear(engineEar, pose.x, pose.y + 0.2, pose.z, v.running.reach, heard);
    const d = Math.hypot(pose.x - engineEar.x, pose.y - engineEar.y, pose.z - engineEar.z);
    // A drone is heard to come nearer from above as well.
    const bend = (riding || e.flight) && !isOwn && v.distance >= 0 && dt > 0 ? doppler((v.distance - d) / dt) : 1;
    v.distance = d;
    if (within) {
      // Felt through the seat: all of the low end, less of the rest the better it is shut.
      heard.gain = 1;
      heard.pan = 0;
      heard.cutoffHz = 5200 - 3900 * inside;
    }
    v.sound.update(heard, isOwn ? ENGINE_LEVEL.own : riding ? ENGINE_LEVEL.near : ENGINE_LEVEL.general, v.work, speed, bend);
  }

  /** Wind: over open ground, stronger with height and with one's own speed. */
  private blow(frame: Frame, own: Entity | null, live: boolean, riding: boolean, dt: number): void {
    const { audio, ear } = this;
    const run = Math.hypot(ear.x - this.camX, ear.z - this.camZ);
    this.camX = ear.x;
    this.camZ = ear.z;
    const pace = dt > 0 && run < 3 ? run / dt : 0;
    this.rush += (Math.min(1, pace / 5) - this.rush) * Math.min(1, dt * 3);
    if (!this.wind) {
      const out = audio.worldOutput(false);
      const sounds = recordingsReady(audio, WIND) ? loopSounds(audio, WIND) : null;
      if (!out || !sounds || !audio.context) return;
      this.wind = new WorldLoop(audio.context, out, sounds, 0.3);
    }
    const { windX, windZ } = this.world.wind;
    const breeze = Math.min(1, Math.hypot(windX, windZ) / 2);
    const high = own ? Math.min(1, this.upOf(frame, own) / WINDY_UP) : riding ? 0 : Math.min(1, frame.view.altitude / 60);
    const level = live ? 0.05 + 0.1 * breeze + 0.16 * high + (riding ? 0.4 * this.rush : 0) : 0;
    this.wind.set(0, level, 0.85 + 0.35 * high + (riding ? 0.4 * this.rush : 0));
  }

  // -------------------------------------------------------------------------
  // Feet, shots, reloads
  // -------------------------------------------------------------------------

  private footsteps(frame: Frame, own: Entity | null): void {
    const { ear, feet, pose } = this;
    const { nowMs } = frame;
    for (const e of frame.units) {
      const x = e.x / SUBTILES_PER_TILE;
      const z = e.y / SUBTILES_PER_TILE;
      if (e.transportId !== null || Math.abs(x - ear.x) + Math.abs(z - ear.z) > FEET_WITHIN) continue;
      const def = frame.sim.getUnitDef(e);
      const foot = def && footfallOf(def);
      if (!foot || !this.world.modules.units?.pose(e.id, pose)) continue;
      const f = feet.get(e.id);
      if (!f) {
        feet.set(e.id, { x: pose.x, z: pose.z, walked: 0, seen: nowMs });
        continue;
      }
      const run = Math.hypot(pose.x - f.x, pose.z - f.z);
      f.x = pose.x;
      f.z = pose.z;
      f.seen = nowMs;
      if (run > 1) continue;
      f.walked += run;
      if (f.walked < foot.stride) continue;
      f.walked %= foot.stride;
      this.audio.playInWorld(foot.sound, pose.x, pose.z, 0, { gain: foot.level * (e === own ? 0.8 : 1) });
    }
    if (nowMs < this.feetSweep) return;
    this.feetSweep = nowMs + 1000;
    for (const [id, f] of feet) if (nowMs - f.seen > 1000) feet.delete(id);
  }

  private shots(frame: Frame, own: Entity | null, riding: boolean): void {
    let latest = this.shotMs;
    for (const s of frame.fx.shots) {
      if (s.bornMs <= this.shotMs) continue;
      latest = Math.max(latest, s.bornMs);
      const sight = frame.shotSight(s);
      if (sight) this.hotMs = s.bornMs;
      if (sight & 2) this.lands(frame, s, own, riding);
    }
    this.shotMs = latest;
  }

  /** The far end of a shot whose target can be seen. */
  private lands(frame: Frame, s: ShotFx, own: Entity | null, riding: boolean): void {
    const { audio, ear } = this;
    const [ax, az, bx, bz] = [s.fromX / SUBTILES_PER_TILE, s.fromY / SUBTILES_PER_TILE, s.toX / SUBTILES_PER_TILE, s.toY / SUBTILES_PER_TILE];
    const target = frame.sim.getEntity(s.targetId);
    // What a shot destroyed is gone from the simulation; the shot still says how high that was.
    const up = Math.max(0.2, target?.kind === 'unit' ? this.upOf(frame, target) : target || s.at === 'structure' ? 0 : tilesUp(s.toUp));
    const reach = Math.hypot(bx - ax, bz - az);
    const flight = flightS(s.warhead, reach);
    const def = target?.kind === 'unit' ? frame.sim.getUnitDef(target) : undefined;
    if (wasStopped(frame.sim.getEntity(s.shooterId), s.targetId)) {
      audio.playInWorld('stopped', bx, bz, up + 0.3, { delayS: flight });
      return;
    }
    const hard = !target || target.kind === 'structure' || (def !== undefined && def.category !== 'infantry');
    if (s.warhead === 'small_arms') {
      if (hard && Math.random() < RICOCHET_CHANCE) audio.playInWorld('ricochet', bx, bz, up, { delayS: flight + Math.random() * 0.15 });
    } else {
      // A bigger shell, a deeper and louder burst.
      const size = Math.min(1, s.damage / 90);
      this.far(bx, bz, size);
      audio.blastInWorld('explosion_small', bx, bz, up, size * 0.6, { delayS: flight, gain: 0.4 + 0.6 * size, rate: 1.22 - 0.34 * size });
    }
    // The whistle is over just as the shell lands.
    if (s.warhead === 'he_shell') audio.playInWorld('whistle', bx, bz, 1, { rate: Math.max(0.8, 0.8 / flight) });
    if (!riding) return;
    if (own && s.targetId === own.id) {
      if (hard) audio.playInWorld('hull', bx, bz, up, { delayS: flight, rate: 1.35 - 0.6 * Math.min(1, s.damage / 90), gain: 0.5 + 0.5 * Math.min(1, s.damage / 60) });
      return;
    }
    if (own && s.shooterId === own.id) return;
    // Past the ear: how near its path comes, and where.
    const p = passing(ax, az, bx, bz, ear.x, ear.z, this.pass);
    if (p.along > 0.15 && p.miss < CRACK_WITHIN) audio.playInWorld('crack', p.x, p.z, 0.4, { delayS: s.warhead === 'small_arms' ? (reach * p.along) / (SOUND_SPEED * BULLET_MACH) : flight * p.along });
  }
  /** A burst somewhere: if it is far off it adds to the thunder there. */
  private far(x: number, z: number, size: number): void {
    const { ear, thunder } = this;
    if (ear.orbit < 0.5 && Math.hypot(x - ear.x, z - ear.z) - ear.near < THUNDER.from) return;
    thunder.power += size;
    const share = size / thunder.power;
    thunder.x += (x - thunder.x) * share;
    thunder.z += (z - thunder.z) * share;
  }

  /** Low and dull, from where it comes, never two rolls at once. */
  private roll(nowMs: number): void {
    const { thunder, ear, audio } = this;
    thunder.power *= Math.exp(-Math.max(0, nowMs - thunder.ms) / 1000 / THUNDER.forget);
    thunder.ms = nowMs;
    if (thunder.power < THUNDER.least || nowMs < thunder.nextMs) return;
    const [least, most] = ear.orbit < 0.5 ? THUNDER.every : ORBIT_THUNDER.every;
    thunder.nextMs = nowMs + (least + Math.random() * (most - least)) * 1000;
    const [dx, dz] = [thunder.x - ear.x, thunder.z - ear.z];
    const away = ear.orbit < 0.5 ? Math.max(1, Math.hypot(dx, dz) - ear.near) : ORBIT_THUNDER.away;
    audio.playSfx('barrage_far', {
      bus: 'world',
      range: away > THUNDER.veryFar ? 'far' : 'near',
      gain: THUNDER.gain * Math.min(1, 0.45 + thunder.power * 0.12) * Math.min(1, 45 / away),
      pan: Math.max(-1, Math.min(1, ((dx * ear.rightX + dz * ear.rightZ) / Math.max(1, Math.hypot(dx, dz))) * 0.8)),
    });
  }
  private readonly pass: Pass = { x: 0, z: 0, miss: 0, along: 0 };

  /** The gun in the player's hands is loaded again. */
  private reload(frame: Frame, own: Entity | null): void {
    if (own?.id !== this.ownId) {
      this.ownId = own?.id ?? null;
      this.lastOwnShot = own?.lastFireTick ?? -1;
      this.toReload = -1;
    }
    const def = own && frame.sim.getUnitDef(own);
    if (!own || !def?.weapon) return;
    const weapon = frame.drive?.unitId === own.id ? drivenWeapon(def.weapon) : def.weapon;
    const x = own.x / SUBTILES_PER_TILE;
    const z = own.y / SUBTILES_PER_TILE;
    if (own.lastFireTick > this.lastOwnShot) {
      this.lastOwnShot = this.toReload = own.lastFireTick;
      this.bursts++;
      if (weapon.warhead === 'small_arms' && frame.view.mode === 'first') this.audio.playSfx('casing', { delayS: 0.32, pan: 0.35 });
    }
    if (this.toReload < 0) return;
    const sound = weapon.warhead === 'small_arms' || def.category === 'infantry' ? 'reload' : 'breech';
    const heardNow = weapon.cooldownTicks >= RELOAD_FROM[sound] || (def.category === 'infantry' && this.bursts % MAGAZINE === 0);
    if (!heardNow) {
      this.toReload = -1;
      return;
    }
    if (own.cooldown > RELOAD_LEAD[sound]) return;
    this.toReload = -1;
    // Within the hull it is right beside the listener; from behind the unit it is out there.
    if (frame.view.mode === 'first') this.audio.playSfx(sound, { gain: 0.9, rate: rateToFit(sound, own.cooldown) });
    else this.audio.playInWorld(sound, x, z, 0.3 + this.upOf(frame, own), { gain: 0.6, rate: rateToFit(sound, own.cooldown) });
  }

  // -------------------------------------------------------------------------

  private silence(): void {
    for (const v of this.voices) v.sound.stop();
    this.voices.length = 0;
    this.wind?.stop();
    this.wind = null;
  }

  dispose(): void {
    this.silence();
    this.audio.setEar(null);
  }
}

/** Play the reload so that it ends as the gun is ready (`left` ticks from now). */
function rateToFit(sound: keyof typeof RELOAD_LEAD, left: number): number {
  const lasts = sound === 'reload' ? 0.7 : 0.8;
  return Math.max(0.9, Math.min(1.4, lasts / Math.max(0.1, left / TICK_RATE_HZ)));
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
