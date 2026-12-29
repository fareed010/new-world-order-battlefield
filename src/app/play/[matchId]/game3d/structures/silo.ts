/**
 * What stands in the silo of each superweapon and how it is fired, matched with what the player sees land
 * (fx/powers.ts). One entry per superweapon in src/config/countries.ts; a new one does not compile until it has
 * its own. Models are in modelsSilo.ts, fire and smoke in launches.ts.
 */

import type { COUNTRIES } from '@/config/countries';
import type { PaintName } from './props';

export type SuperweaponId = (typeof COUNTRIES)[keyof typeof COUNTRIES]['superweapon']['id'];
export type Drill = 'rocket' | 'battery' | 'cells' | 'rack' | 'uplink' | 'coil' | 'fan' | 'flares' | 'canisters' | 'signal' | 'pairs' | 'drones';

/** One rocket, barrel, flare or canister: where it stands from the middle of the silo, and when it goes. */
export interface Shot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Seconds after the order. */
  readonly at: number;
}

export interface Mechanism {
  readonly drill: Drill;
  /** Leaves of the door, the direction the first one slides (radians) and its paint. */
  readonly leaves: 2 | 3 | 4;
  readonly turn: number;
  readonly paint: PaintName;
  /** Light from inside the open silo. */
  readonly light: readonly [number, number, number];
  /** Seconds it fires for, until the doors shut, and until the last smoke has gone. */
  readonly fires: number;
  readonly vent: number;
  readonly lasts: number;
  readonly shots: readonly Shot[];
}

// ---------------------------------------------------------------------------
// Ways to leave; the vertex shader does the same (material.ts)
// ---------------------------------------------------------------------------

/** Climb of a rocket, in tiles per second squared, and how long it is in sight. */
export const THRUST = 5.5;
export const FLIGHT_S = 4.4;
/** Below everything: where a rocket is that has left. */
export const AWAY = -60;
/** How far the works are lifted out of the silo, in tiles. */
export const RISE = 1.05;

/** Where on the works' floor things are held: tails of rockets, barrels, mouths of tubes; tiles from the middle. */
export const SEAT = {
  rack: { x: -0.23, y: 0.27 },
  cells: { y: 0.24, half: 0.36 },
  battery: { x: -0.12, y: 0.2, length: 1.08, every: 0.8 },
  uplink: { y: 1.2 },
  coil: { y: 1.2 },
  fan: { y: 1.2 },
  flares: { y: 0.68, r: 0.27 },
  canisters: { y: 0.7, r: 0.27 },
  pairs: { y: 0.08, r: 0.27 },
  drones: { x: -0.23, y: 0.1, apart: 0.115 },
} as const;

/** Elevation of rockets in a rack and of the barrels of a battery, in radians. */
export const RACK_UP = 0.95;
export const BARREL_UP = 1.12;
/** The same of drones on their rack. */
export const DRONES_UP = 0.6;
export const KICK = 0.17;

/** A missile thrown out of its cell: how high, how fast, when its motor lights, and its thrust along and up. */
export const HOP = { high: 2.2, quick: 3, light: 0.55, along: 9, up: 2.6, lean: 1.2 } as const;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface Way {
  /** Along its heading, up, and how far its nose is down from the vertical, in radians. */
  along: number;
  up: number;
  lean: number;
}

/** Where something that left `s` seconds ago is, from where it stood. */
export function fly(drill: Drill, s: number, out: Way): Way {
  out.along = out.up = out.lean = 0;
  if (s <= 0) return out;
  if (drill === 'cells') {
    const lit = Math.max(0, s - HOP.light);
    out.along = 0.5 * HOP.along * lit * lit;
    out.up = HOP.high * (1 - Math.exp(-HOP.quick * s)) + 0.5 * HOP.up * lit * lit;
    out.lean = HOP.lean * smooth(0.35, 1, s);
    return out;
  }
  const way = 0.5 * THRUST * s * s;
  out.lean = drill === 'rack' ? Math.PI / 2 - RACK_UP : drill === 'drones' ? Math.PI / 2 - DRONES_UP : 0;
  out.along = way * Math.sin(out.lean);
  out.up = way * Math.cos(out.lean);
  return out;
}

const shots = (places: readonly (readonly [x: number, y: number, z: number])[], first: number, every: number): Shot[] => places.map(([x, y, z], i) => ({ x, y, z, at: first + i * every }));
const ring = (n: number, r: number, turn = 0) => Array.from({ length: n }, (_, i) => [Math.cos(turn + (i / n) * Math.PI * 2) * r, 0, Math.sin(turn + (i / n) * Math.PI * 2) * r] as const);

/** Two rows of four, the upper one behind, going from the ends inwards. */
const across = 0.1;
const RACK = [-0.23, 0.23, -0.077, 0.077].flatMap((z) => [1, -1].map((s) => [-Math.sin(RACK_UP) * across * s, Math.cos(RACK_UP) * across * s, z] as const));
const CELLS = [-0.11, 0.11].flatMap((x) => [-0.3, -0.1, 0.1, 0.3].map((z) => [x, 0, z] as const));
/** Out of order, so that neighbours do not follow each other. */
const SHUFFLED = [0, 6, 3, 5, 1, 7, 2, 4].map((i) => CELLS[i]);

export const MECHANISMS: Readonly<Record<SuperweaponId, Mechanism>> = {
  // A dish that points out the target to a satellite; the beam then comes down over there.
  orbital_lance: { drill: 'uplink', leaves: 4, turn: Math.PI / 4, paint: 'pale', light: [0.2, 0.75, 1], fires: 3, vent: 4.5, lasts: 6, shots: [] },
  // Four heavy barrels that keep firing for as long as the shells come down.
  hammerfall_barrage: { drill: 'battery', leaves: 2, turn: Math.PI / 2, paint: 'grey', light: [1, 0.45, 0.12], fires: 8, vent: 9.5, lasts: 12, shots: shots([[0, 0, -0.225], [0, 0, 0.075], [0, 0, -0.075], [0, 0, 0.225]], 0.5, 0.2) },
  // Flares over the base call the transport planes in.
  rally_call: { drill: 'flares', leaves: 3, turn: Math.PI / 2, paint: 'red', light: [1, 0.55, 0.12], fires: 8, vent: 8.5, lasts: 11, shots: shots(ring(3, SEAT.flares.r, 0.5), 0.15, 0.55) },
  // A ripple of fire rockets from a tilted rack.
  bushfire_front: { drill: 'rack', leaves: 2, turn: 0, paint: 'orange', light: [1, 0.32, 0.05], fires: 6.2, vent: 6.5, lasts: 9.5, shots: shots(RACK, 0.5, 0.17) },
  // Cruise missiles thrown cold out of eight cells; each lights its motor in the air and tips over.
  tempest_salvo: { drill: 'cells', leaves: 2, turn: 0, paint: 'navy', light: [0.9, 0.85, 0.6], fires: 6, vent: 6.4, lasts: 9, shots: shots(SHUFFLED, 0.12, 0.2) },
  // A coil that throws lightning into the clouds it gathers.
  raijin_storm: { drill: 'coil', leaves: 4, turn: 0, paint: 'white', light: [0.4, 0.5, 1], fires: 6, vent: 7.4, lasts: 9.5, shots: [] },
  // Green smoke for cover, thrown out all round.
  jungle_ambush: { drill: 'canisters', leaves: 3, turn: -Math.PI / 2, paint: 'olive', light: [0.3, 1, 0.3], fires: 7, vent: 8, lasts: 11, shots: shots(ring(6, SEAT.canisters.r), 0.1, 0.13) },
  // One very heavy rocket.
  tsar_bombardment: { drill: 'rocket', leaves: 2, turn: 0, paint: 'plate', light: [1, 0.16, 0.05], fires: FLIGHT_S, vent: 5.5, lasts: 8, shots: [{ x: 0, y: 0, z: 0, at: 0 }] },
  // A turbine that blows the dust of the plateau up into the wind.
  plateau_dust_front: { drill: 'fan', leaves: 4, turn: Math.PI / 4, paint: 'sand', light: [1, 0.62, 0.25], fires: 11, vent: 11.5, lasts: 14.5, shots: [] },
};

/** Three pairs side by side, and a stack of eight that goes from the top. */
const PAIRS = [0, 1, 2].flatMap((i) => [0, 1].map((j) => ({ x: Math.cos(((i + j * 3) / 6) * Math.PI * 2) * SEAT.pairs.r, y: SEAT.pairs.y, z: Math.sin(((i + j * 3) / 6) * Math.PI * 2) * SEAT.pairs.r, at: 0.1 + i * 0.62 })));
const STACK = Array.from({ length: 8 }, (_, i): Shot => ({ x: 0, y: SEAT.drones.apart * (7 - i), z: 0, at: 0.3 + i }));

/**
 * The sites of nations whose own weapons are switched on, where what comes down is not what the site above would send
 * (src/app/arsenal/calls.ts). The rest keep theirs: flares call transports, and eight missiles leave their cells.
 */
export const OWN_MECHANISMS = {
  // The bomber is far away: the dish only calls it.
  orbital_lance: { ...MECHANISMS.orbital_lance, drill: 'signal' },
  // Six slim missiles, two by two, as they fall.
  tsar_bombardment: { drill: 'pairs', leaves: 2, turn: 0, paint: 'plate', light: [1, 0.4, 0.1], fires: 5.8, vent: 5.9, lasts: 8.6, shots: PAIRS },
  // One drone a second until the wave is over.
  plateau_dust_front: { drill: 'drones', leaves: 2, turn: Math.PI / 2, paint: 'sand', light: [1, 0.62, 0.25], fires: 11.7, vent: 11.8, lasts: 13.6, shots: STACK },
} as const satisfies Readonly<Partial<Record<SuperweaponId, Mechanism>>>;

/** For a site without an owner. */
export const PLAIN: Mechanism = MECHANISMS.tsar_bombardment;

export function mechanismOf(id: string, own = false): Mechanism {
  const table: Readonly<Partial<Record<string, Mechanism>>> = own ? { ...MECHANISMS, ...OWN_MECHANISMS } : MECHANISMS;
  return table[id] ?? PLAIN;
}

const way: Way = { along: 0, up: 0, lean: 0 };
/** Ways in which something flies off. */
const FLIES: readonly Drill[] = ['rocket', 'cells', 'rack', 'pairs', 'drones'];
/** How far from its silo the furthest thing in the air is `t` seconds after the order, in tiles. */
export function flownFar({ drill, shots, lasts }: Mechanism, t: number): number {
  if (t > lasts || !FLIES.includes(drill)) return 0;
  let far = 0;
  for (const s of shots) {
    if (t - s.at > FLIGHT_S) continue;
    fly(drill, t - s.at, way);
    far = Math.max(far, Math.hypot(way.along, way.up));
  }
  return far;
}
