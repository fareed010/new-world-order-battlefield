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
/** Sirens start so long before the first of them arrives and go on for a while after it. */
const SIREN = { before: 14 * TICK_RATE_HZ, after: 5 * TICK_RATE_HZ, most: 2, level: 0.75 } as const;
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
  passMs: number;
}
interface Alarm {
  x: number;
  z: number;
  fromTick: number;
  untilTick: number;
}

export class CrisisSound {
  private readonly tracks = new Map<number, Heard>();
  private readonly alarms = new Map<string, Alarm>();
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
    for (let i = this.later.length - 1; i >= 0; i--) {
      if (nowMs < this.later[i].atMs) continue;
      if (audible) this.later[i].play();
      this.later.splice(i, 1);
    }
    const { tick } = frame.state;
    const quiet = !audible || this.tick < 0 || tick < this.tick || tick - this.tick > JUMP_TICKS;
    if (tick !== this.tick) {
      this.follow(frame, theatre.flights, theatre.side, tick, quiet);
      if (!quiet) {
        this.defend(frame, this.tick);
        this.news(frame, this.tick);
      }
      this.tick = tick;
    }
    if (audible && live) this.hold(tick, nowMs, earX, earZ);
  }

  private follow(frame: Frame, flights: readonly CrisisFlight[], side: number, tick: number, quiet: boolean): void {
    for (const f of flights) {
      const t = this.tracks.get(f.id);
      const was = t?.flight;
      const left = was ? was.phase === 'ready' && f.phase !== 'ready' : f.phase === 'out' && arcs(f.kind);
      if (left && !quiet) this.leaves(f);
      if (was?.phase === 'out' && f.phase === 'back' && f.kind === 'strike_jet' && !quiet) this.lands(was);
      const now = t ?? { flight: f, seenTick: tick, howled: false, passMs: -Infinity };
      now.flight = f;
      now.seenTick = tick;
      if (!t) this.tracks.set(f.id, now);
      if (f.phase !== 'out' || !lastLeg(f)) continue;
      const [x, z] = [f.target.x + 0.5, f.target.y + 0.5];
      if (!now.howled && spent(f.kind) && f.kind !== 'drone' && f.legEnd - tick <= HOWL_TICKS) {
        now.howled = true;
        if (!quiet) this.audio.playInWorld('missile_incoming', x, z, 2);
      }
      if (f.side !== side && f.kind !== 'recon_drone' && f.kind !== 'fighter') {
        const key = `${Math.floor(x / 8)}/${Math.floor(z / 8)}`;
        const alarm = this.alarms.get(key) ?? { x, z, fromTick: Infinity, untilTick: 0 };
        alarm.fromTick = Math.min(alarm.fromTick, f.legEnd - SIREN.before);
        alarm.untilTick = Math.max(alarm.untilTick, f.legEnd + SIREN.after);
        this.alarms.set(key, alarm);
      }
    }
    for (const [id, t] of this.tracks) {
      if (t.seenTick === tick) continue;
      if (!quiet && struck(t.flight, tick)) this.lands(t.flight);
      this.tracks.delete(id);
    }
    for (const [key, a] of this.alarms) if (tick > a.untilTick) this.alarms.delete(key);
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

  private lands(f: CrisisFlight): void {
    const blow = BLOW[f.kind];
    if (!blow) return;
    const [x, z] = [f.target.x + 0.5, f.target.y + 0.5];
    const many = Math.min(Math.max(1, f.count), SALVO);
    for (let i = 0; i < many; i++)
      this.after(i * (0.2 + Math.random() * 0.2), () => this.audio.blastInWorld(blow.sound, x + Math.random() * 2 - 1, z + Math.random() * 2 - 1, 0.3, blow.size, { gain: blow.gain * (i ? 0.75 : 1), rate: 0.92 + Math.random() * 0.14 }));
    this.blown(x, z, blow.size * (1 + many / 2));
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
    const sounding = [...this.alarms].filter(([, a]) => tick >= a.fromTick).sort(([, a], [, b]) => near(a.x, a.z) - near(b.x, b.z));
    for (const [key, a] of sounding.slice(0, SIREN.most)) audio.holdInWorld(`raid/${key}`, 'siren', a.x, a.z, 1.2, { level: SIREN.level });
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
