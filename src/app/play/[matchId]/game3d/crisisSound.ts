/**
 * What World Crisis sounds like: launches, the last seconds of a missile and its blow, air defence, drones and jets overhead,
 * sirens over a base that is about to be hit, mines and ships. It hears what CrisisFrame shows the local side and nothing else.
 */

import type { AudioEngine } from '@/app/audio/engine';
import type { FlightKind } from '@/config/theatre';
import { SUBTILES_PER_TILE } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame } from './contract';
import type { CrisisFlight } from './crisis';
import { arcs, flightAt, lastLeg, newPoint, spent, struck } from './flightPath';

/** A clock that jumped this far was caught up on: nobody heard it. */
const JUMP_TICKS = 30;
/** The howl of a missile lasts this long, and ends in its blow. */
const HOWL_TICKS = Math.round(1.9 * TICK_RATE_HZ);
/**
 * A siren announces a raid so long before it arrives, wails for `wails` and runs down in the last `down` of it. There is one in the whole
 * theatre, near the ear (tiles) or where something `heavy` comes down, and then none for `rests`, unless something heavier is on its
 * way after `least` of silence, or the last one was too far off to be heard.
 */
const SIREN = { before: 14 * TICK_RATE_HZ, wails: 7 * TICK_RATE_HZ, down: 2 * TICK_RATE_HZ, rests: 30 * TICK_RATE_HZ, least: 8 * TICK_RATE_HZ, near: 45, heavy: 3, level: 0.75 } as const;
/** An own strike that is watched: the field steps back so long before it falls (ticks), for so long (s); its place is within so many tiles of the view. */
const WATCHED = { before: Math.round(1.1 * TICK_RATE_HZ), forS: 1.25, within: 3 } as const;
/** How heavy a raid is; what is not here has no siren. */
const WEIGHT: Readonly<Partial<Record<FlightKind, number>>> = { drone: 1, raid_helo: 1, cruise: 2, strike_jet: 2, ballistic: 3, hypersonic: 4 };
/** Missiles heard coming down on one place in one salvo, and the pause between two of them (s). */
const HOWLS = { most: 3, apart: 0.15, more: 0.25, salvoTicks: 3 * TICK_RATE_HZ } as const;
/**
 * Blows heard one by one at one place in one wave, however many flights brought them: the pause between any two (s), each a little
 * fainter than the one before, and none later than `late` seconds after it fell. What is left of the wave is one low rumble after them.
 */
const BLOWS = { most: 6, apart: 0.16, more: 0.24, fades: 0.88, waveTicks: 3 * TICK_RATE_HZ, late: 2.4, rumble: 0.35 } as const;
/** Drones heard at once. */
const DRONES = 4;
/** Tiles from the ear at which a jet is overhead, and the pause before the same one is heard again. */
const OVERHEAD = { within: 14, everyMs: 7000 } as const;
/** Reports of one kind in one tick; the rest would only be louder. */
const SALVO = 4;
/** An interceptor climbs this long before it bursts (s). */
const CLIMB_S = 0.9;

const BLOW: Readonly<Partial<Record<FlightKind, { sound: 'impact_heavy' | 'explosion_large'; size: number; gain: number }>>> = {
  hypersonic: { sound: 'impact_heavy', size: 1, gain: 1.15 },
  ballistic: { sound: 'impact_heavy', size: 1, gain: 1 },
  cruise: { sound: 'impact_heavy', size: 0.75, gain: 0.8 },
  strike_jet: { sound: 'explosion_large', size: 0.7, gain: 1 },
  drone: { sound: 'explosion_large', size: 0.4, gain: 0.7 },
};

interface Heard {
  flight: CrisisFlight;
  seenTick: number;
  howled: boolean;
  warned: boolean;
  passMs: number;
  hushed: boolean;
}
interface Alarm {
  key: string;
  far: boolean;
  x: number;
  z: number;
  weight: number;
  untilTick: number;
}
interface Howls {
  n: number;
  /** When the last of them is heard, on the clock of the frames. */
  lastMs: number;
  untilTick: number;
}
interface Wave {
  /** Blows heard one by one so far. */
  n: number;
  rumbled: boolean;
  untilTick: number;
}
/** One place on the ground, for what is heard there once however many are on their way. */
const placeOf = (x: number, z: number): string => `${Math.floor(x / 8)}/${Math.floor(z / 8)}`;

export class CrisisSound {
  private readonly tracks = new Map<number, Heard>();
  /** The siren that wails, or the last one that did. */
  private alarm: Alarm | null = null;
  /** Middle of the place an own strike is watched at. */
  private watched: { readonly x: number; readonly z: number } | null = null;
  private readonly howls = new Map<string, Howls>();
  private readonly waves = new Map<string, Wave>();
  /** What came down in this tick, and when the last blow is heard, wherever it falls: two at one moment are one to the ear. */
  private readonly fallen: CrisisFlight[] = [];
  private lastBlowMs = -Infinity;
  private readonly point = newPoint();
  private tick = -1;
  /** Reports of a salvo that are still to come. */
  private readonly later: { atMs: number; play: () => void }[] = [];
  private nowMs = 0;

  /** `blown`: a heavy blow somewhere, for the thunder of a battle far off. */
  constructor(
    private readonly audio: AudioEngine,
    private readonly blown: (x: number, z: number, size: number) => void,
  ) {}

  /** After every frame; `audible` false keeps the books without a sound. */
  update(frame: Frame, audible: boolean, live: boolean, earX: number, earZ: number): void {
    const { theatre, nowMs } = frame;
    if (!theatre) return;
    this.nowMs = nowMs;
    this.watched = frame.view.orbit ?? null;
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (nowMs < this.later[i].atMs) continue;
      if (audible) this.later[i].play();
      this.later.splice(i, 1);
    }
    const { tick } = frame.state;
    const quiet = !audible || this.tick < 0 || tick < this.tick || tick - this.tick > JUMP_TICKS;
    if (tick !== this.tick) {
      this.follow(theatre.flights, theatre.side, tick, quiet, earX, earZ);
      this.strike(tick, earX, earZ);
      if (!quiet) {
        this.defend(frame, this.tick);
        this.news(frame, this.tick);
      }
      this.tick = tick;
    }
    if (audible && live) this.hold(tick, nowMs, earX, earZ);
  }

  /** Somebody looks at this place, waiting for his strike. */
  private isWatched(x: number, z: number): boolean {
    return this.watched !== null && Math.hypot(this.watched.x - x, this.watched.z - z) < WATCHED.within;
  }

  private follow(flights: readonly CrisisFlight[], side: number, tick: number, quiet: boolean, earX: number, earZ: number): void {
    for (const f of flights) {
      const t = this.tracks.get(f.id);
      const was = t?.flight;
      const left = was ? was.phase === 'ready' && f.phase !== 'ready' : f.phase === 'out' && arcs(f.kind);
      if (left && !quiet) this.leaves(f);
      if (was?.phase === 'out' && f.phase === 'back' && f.kind === 'strike_jet' && !quiet) this.fallen.push(was);
      const now = t ?? { flight: f, seenTick: tick, howled: false, warned: false, passMs: -Infinity, hushed: false };
      now.flight = f;
      now.seenTick = tick;
      if (!t) this.tracks.set(f.id, now);
      if (f.phase !== 'out' || !lastLeg(f)) continue;
      const [x, z] = [f.target.x + 0.5, f.target.y + 0.5];
      if (!now.howled && spent(f.kind) && f.kind !== 'drone' && f.legEnd - tick <= HOWL_TICKS) {
        now.howled = true;
        if (!quiet) this.howl(f, x, z, tick);
      }
      if (f.side === side && !now.hushed && BLOW[f.kind] && f.legEnd - tick <= WATCHED.before && this.isWatched(x, z)) {
        // One breath for all that falls in it.
        for (const t of this.tracks.values()) if (t.flight.target.x === f.target.x && t.flight.target.y === f.target.y) t.hushed = true;
        if (!quiet) this.audio.stepBack(WATCHED.forS);
      }
      if (f.side !== side && !now.warned && f.legEnd - tick <= SIREN.before) {
        now.warned = true;
        this.warn(f, x, z, tick, Math.hypot(x - earX, z - earZ) > SIREN.near);
      }
    }
    for (const [id, t] of this.tracks) {
      if (t.seenTick === tick) continue;
      if (!quiet && struck(t.flight, tick)) this.fallen.push(t.flight);
      this.tracks.delete(id);
    }
    for (const [key, h] of this.howls) if (tick > h.untilTick) this.howls.delete(key);
    for (const [key, w] of this.waves) if (tick > w.untilTick) this.waves.delete(key);
  }

  private warn(f: CrisisFlight, x: number, z: number, tick: number, far: boolean): void {
    const weight = WEIGHT[f.kind];
    if (!weight || (far && weight < SIREN.heavy)) return;
    const key = placeOf(x, z);
    const last = this.alarm;
    const missed = last?.far && !far;
    if (last && !missed && tick < last.untilTick + SIREN.rests && (weight <= last.weight || tick < last.untilTick + SIREN.least)) return;
    this.alarm = { key, x, z, weight, far, untilTick: tick + SIREN.wails };
  }

  /** Each of a salvo comes down on its own: a little later, somewhere beside the others, and with a pitch of its own. */
  private howl(f: CrisisFlight, x: number, z: number, tick: number): void {
    const key = placeOf(x, z);
    const h = this.howls.get(key) ?? { n: 0, lastMs: -Infinity, untilTick: tick + HOWLS.salvoTicks };
    this.howls.set(key, h);
    for (let i = 0; i < f.count && h.n < HOWLS.most; i++) {
      const first = h.n++ === 0;
      h.lastMs = first ? this.nowMs : Math.max(this.nowMs, h.lastMs + (HOWLS.apart + Math.random() * HOWLS.more) * 1000);
      const [px, pz] = first ? [x, z] : [x + Math.random() * 4 - 2, z + Math.random() * 4 - 2];
      const front = this.isWatched(x, z);
      const opts = first ? { front } : { front, gain: 0.8, rate: 0.9 + Math.random() * 0.22 };
      this.after((h.lastMs - this.nowMs) / 1000, () => this.audio.playInWorld('missile_incoming', px, pz, 2, opts));
    }
  }

  /** One after the other: at one moment the same report twice is only a louder one. */
  private after(s: number, play: () => void): void {
    if (s <= 0) play();
    else this.later.push({ atMs: this.nowMs + s * 1000, play });
  }

  private leaves(f: CrisisFlight): void {
    const [x, z] = [f.x0 / SUBTILES_PER_TILE, f.y0 / SUBTILES_PER_TILE];
    if (f.kind === 'raid_helo' || f.kind === 'recon_drone') return;
    if (!spent(f.kind)) {
      this.audio.playInWorld('jet_pass', x, z, 2);
      return;
    }
    const sound = arcs(f.kind) ? 'launch_ballistic' : f.kind === 'cruise' ? 'launch_cruise' : 'launch_drone';
    for (let i = 0; i < Math.min(f.count, SALVO); i++) this.after(i * 0.34, () => this.audio.playInWorld(sound, x, z, 1, { gain: i ? 0.75 : 1, rate: 0.95 + Math.random() * 0.1 }));
  }

  /** All that came down in this tick, the nearest first. */
  private strike(tick: number, earX: number, earZ: number): void {
    const { fallen } = this;
    if (!fallen.length) return;
    const off = (f: CrisisFlight) => Math.hypot(f.target.x - earX, f.target.y - earZ);
    fallen.sort((a, b) => off(a) - off(b));
    for (const f of fallen) this.lands(f, tick);
    fallen.length = 0;
  }

  private lands(f: CrisisFlight, tick: number): void {
    const blow = BLOW[f.kind];
    if (!blow) return;
    const [x, z] = [f.target.x + 0.5, f.target.y + 0.5];
    const key = placeOf(x, z);
    const wave = this.waves.get(key) ?? { n: 0, rumbled: false, untilTick: tick + BLOWS.waveTicks };
    this.waves.set(key, wave);
    const count = Math.max(1, f.count);
    const front = this.isWatched(x, z);
    for (let i = 0; i < count; i++) {
      const at = Math.max(this.nowMs, this.lastBlowMs + (BLOWS.apart + Math.random() * BLOWS.more) * 1000);
      if (wave.n >= BLOWS.most || at > this.nowMs + BLOWS.late * 1000) {
        this.rumble(wave, x, z);
        break;
      }
      const gain = blow.gain * BLOWS.fades ** wave.n++;
      this.lastBlowMs = at;
      this.after((at - this.nowMs) / 1000, () => this.audio.blastInWorld(blow.sound, x + Math.random() * 2 - 1, z + Math.random() * 2 - 1, 0.3, blow.size, { front, gain, rate: 0.9 + Math.random() * 0.18 }));
    }
    this.blown(x, z, blow.size * (1 + Math.min(count, SALVO) / 2));
  }

  private rumble(wave: Wave, x: number, z: number): void {
    if (wave.rumbled) return;
    wave.rumbled = true;
    this.after(Math.max(0, this.lastBlowMs - this.nowMs) / 1000 + BLOWS.rumble, () => this.audio.playInWorld('barrage_far', x, z, 1, { gain: 0.9, rate: 0.85 }));
  }

  private defend(frame: Frame, since: number): void {
    let n = 0;
    for (const i of frame.theatre!.intercepts) {
      if (i.tick <= since || n >= SALVO) continue;
      const wait = n++ * 0.12;
      const [x, z] = [i.x / SUBTILES_PER_TILE, i.y / SUBTILES_PER_TILE];
      const battery = frame.sim.getEntity(i.batteryId);
      const seen = battery && frame.sees(battery);
      const [fromX, fromZ] = seen ? [battery.x / SUBTILES_PER_TILE, battery.y / SUBTILES_PER_TILE] : [x, z];
      this.after(wait, () => this.audio.playInWorld('interceptor_launch', fromX, fromZ, 1));
      this.after(wait + CLIMB_S, () => this.audio.playInWorld('intercept_burst', x, z, 9, { gain: i.hit ? 1 : 0.45, rate: i.hit ? 1 : 1.2 }));
    }
  }

  private news(frame: Frame, since: number): void {
    for (const n of frame.theatre!.news) {
      if (n.tick <= since) continue;
      if (n.kind === 'mine_hit' && n.x !== undefined && n.y !== undefined) this.audio.blastInWorld('mine_burst', n.x + 0.5, n.y + 0.5, 0.2, 0.7);
      if (n.kind !== 'lane_closed' && n.kind !== 'lane_open') continue;
      const lane = frame.theatre!.def.lanes.find((l) => l.id === n.id);
      if (lane) this.audio.playInWorld('ship_horn', lane.x + 0.5, lane.y + 0.5, 1);
    }
  }

  private hold(tick: number, nowMs: number, earX: number, earZ: number): void {
    const { audio, point } = this;
    const near = (x: number, z: number) => Math.hypot(x - earX, z - earZ);
    const a = this.alarm;
    if (a && tick < a.untilTick) {
      // It runs down: lower and fainter, as the motor of a siren does.
      const left = Math.min(1, (a.untilTick - tick) / SIREN.down);
      audio.holdInWorld(`raid/${a.key}`, 'siren', a.x, a.z, 1.2, { level: SIREN.level * left, rate: 0.72 + 0.28 * left });
    }
    const drones: { id: number; x: number; z: number; high: number; d: number }[] = [];
    for (const [id, t] of this.tracks) {
      const f = t.flight;
      if (f.phase === 'ready') continue;
      flightAt(f, tick, Infinity, point);
      const d = near(point.x, point.z);
      if (f.kind === 'drone' || f.kind === 'recon_drone') drones.push({ id, x: point.x, z: point.z, high: point.high, d });
      else if (!spent(f.kind) && f.kind !== 'raid_helo' && d < OVERHEAD.within && nowMs - t.passMs > OVERHEAD.everyMs) {
        t.passMs = nowMs;
        audio.playInWorld(f.phase === 'out' && f.kind === 'strike_jet' ? 'jet_boom' : 'jet_pass', point.x, point.z, point.high);
      }
    }
    drones.sort((a, b) => a.d - b.d);
    for (const d of drones.slice(0, DRONES)) audio.holdInWorld(`drone/${d.id}`, 'drone_engine', d.x, d.z, d.high);
  }
}
