/**
 * How the special weapon and the calls for support of a nation look and sound where its own weapons are switched on
 * (`nativeArms`), by the id of the power. What is not here is as for everybody. Picture and sound only: the damage of a
 * strike falls on the tick of its order, whatever is still in the air then.
 */

import type { CueId } from '@/app/audio/engine';
import type { Craft } from '@/app/play/[matchId]/game3d/fx/craft';
import { STRIKE_WARNING_S } from '@/app/play/[matchId]/game3d/shotPath';
import { rhythmOf, type RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import type { CountryTechTree, PlayableCountryId } from '@/config/countries';
import type { Heard, Report } from './arms';

/** When what comes down hits, for the eye and the ear. */
export interface Blows {
  count: number;
  /** Seconds from the order to the first one, and from each to the next. */
  first: number;
  gap: number;
  /** So many at the same moment. */
  together?: number;
  /** How big each is (fx/blasts.ts, explode). */
  size: number;
}
export interface CallSound {
  sound: CueId;
  after?: number;
  rate?: number;
  gain?: number;
}
export type CallLook =
  /** One aircraft crosses high and leaves a row of bombs. */
  | { kind: 'stick'; craft: Craft; size: number; up: number; seconds: number; blows: Blows }
  /** Missiles from one side: `slant` is how steeply they come, `speed` in tiles a second. */
  | { kind: 'missiles'; craft: Craft; size: number; slant: number; speed: number; trail: 'rocket' | 'contrail' | null; blows: Blows }
  /** Aircraft side by side. `standOff`: they turn away before the target and their bombs glide in. */
  | { kind: 'pair'; craft: Craft; bomb: Craft | 'bomb'; size: number; standOff?: true; blows: Blows }
  /** Transports one behind the other over a drop of parachutes. */
  | { kind: 'drop'; craft: Craft; size: number; planes: number; chutes: number }
  /** Slow drones that fall one after another for as long as the zone does damage. */
  | { kind: 'wave'; craft: Craft; size: number; everyTicks: number; firstTicks: number; blow: number };
export interface Call {
  look: CallLook;
  /** What is heard of its coming; the blows are heard as they are seen. */
  sounds: readonly CallSound[];
}

export const CALLS: Readonly<Partial<Record<PlayableCountryId, Readonly<Record<string, Call>>>>> = {
  usa: {
    // B-2: nearly unheard until its bombs walk through.
    orbital_lance: {
      look: { kind: 'stick', craft: 'flyingWing', size: 1.7, up: 6.5, seconds: 4.2, blows: { count: 12, first: STRIKE_WARNING_S, gap: 0.075, size: 1.05 } },
      sounds: [{ sound: 'jet_pass', after: 0.5, rate: 0.62, gain: 0.55 }],
    },
    // Two F-35, two bombs each at the same moment.
    airstrike: {
      look: { kind: 'pair', craft: 'stealthJet', bomb: 'bomb', size: 1.1, blows: { count: 4, first: 0.34, gap: 0.14, together: 2, size: 1.05 } },
      sounds: [{ sound: 'jet_pass', rate: 1.05 }],
    },
  },
  china: {
    // Y-20s in line, jets instead of propellers.
    rally_call: {
      look: { kind: 'drop', craft: 'heavyLift', size: 1.75, planes: 3, chutes: 12 },
      sounds: [{ sound: 'jet_pass', rate: 0.72, gain: 0.9 }, { sound: 'jet_pass', after: 1.1, rate: 0.66, gain: 0.8 }],
    },
    paratrooper_drop: { look: { kind: 'drop', craft: 'heavyLift', size: 1.75, planes: 1, chutes: 5 }, sounds: [{ sound: 'jet_pass', rate: 0.7, gain: 0.85 }] },
  },
  united_kingdom: {
    // Storm Shadow: low over the ground, all from one side.
    tempest_salvo: {
      look: { kind: 'missiles', craft: 'lowMissile', size: 2.6, slant: 0.1, speed: 17, trail: null, blows: { count: 8, first: STRIKE_WARNING_S, gap: 0.19, size: 1 } },
      sounds: [{ sound: 'launch_cruise', rate: 1.2, gain: 0.8 }],
    },
    // Two Typhoons in a hurry, four bombs one by one.
    airstrike: {
      look: { kind: 'pair', craft: 'deltaJet', bomb: 'bomb', size: 1.05, blows: { count: 4, first: 0.34, gap: 0.17, size: 1 } },
      sounds: [{ sound: 'jet_pass', rate: 1.22 }],
    },
  },
  russia: {
    // Iskander: steep, far faster than sound, two by two.
    tsar_bombardment: {
      look: { kind: 'missiles', craft: 'steepMissile', size: 2.3, slant: 3.2, speed: 46, trail: 'contrail', blows: { count: 6, first: STRIKE_WARNING_S, gap: 0.62, together: 2, size: 1.7 } },
      sounds: [{ sound: 'missile_incoming', rate: 1.5, gain: 0.9 }, { sound: 'jet_boom', after: 0.75, rate: 0.9, gain: 0.8 }],
    },
    // Two Su-34 let go from afar and turn away: the bombs come alone.
    airstrike: {
      look: { kind: 'pair', craft: 'longJet', bomb: 'glideBomb', size: 1.15, standOff: true, blows: { count: 4, first: 0.34, gap: 0.24, size: 1.15 } },
      sounds: [{ sound: 'jet_pass', rate: 0.84, gain: 0.6 }],
    },
    paratrooper_drop: { look: { kind: 'drop', craft: 'heavyLift', size: 1.4, planes: 1, chutes: 5 }, sounds: [{ sound: 'jet_pass', rate: 0.8 }] },
  },
  iran: {
    // Shahed: slow and loud, one falls after another.
    plateau_dust_front: { look: { kind: 'wave', craft: 'wedge', size: 2.3, firstTicks: 8, everyTicks: 13, blow: 0.95 }, sounds: [] },
    // Fateh-110: three missiles and no aeroplane.
    airstrike: {
      look: { kind: 'missiles', craft: 'steepMissile', size: 1.6, slant: 1.5, speed: 26, trail: 'rocket', blows: { count: 3, first: 0.34, gap: 0.36, size: 1.2 } },
      sounds: [{ sound: 'missile_incoming', rate: 1.1, gain: 0.8 }],
    },
  },
};

/** What the missile battery of a base fires: Patriot, HQ-9, Sky Sabre, S-400, 3rd Khordad. */
export const BATTERIES: Readonly<Partial<Record<PlayableCountryId, { report: Report; shot: RoundLook }>>> = {
  // Out of its box with the motor already burning.
  usa: { report: { sound: 'weapon_rocket', rate: 0.88, gain: 1.1 }, shot: { kind: 'missile', size: 1.15 } },
  // Thrown up cold, then lit: the bigger the missile, the longer the wait.
  china: { report: { sound: 'cough', rate: 0.7, then: { sound: 'weapon_rocket', after: 0.42, rate: 0.84 } }, shot: { kind: 'missile', size: 1.3, climb: 0.25 } },
  united_kingdom: { report: { sound: 'cough', rate: 1.15, gain: 0.9, then: { sound: 'weapon_rocket', after: 0.2, rate: 1.3, gain: 0.8 } }, shot: { kind: 'missile', size: 0.85, climb: 0.2 } },
  russia: { report: { sound: 'cough', rate: 0.86, gain: 1.1, then: { sound: 'weapon_rocket', after: 0.3, rate: 0.7, gain: 1.1 } }, shot: { kind: 'missile', size: 1.45, climb: 0.3 } },
  iran: { report: { sound: 'weapon_rocket', rate: 1.12 }, shot: { kind: 'missile', size: 0.95 } },
};
/** The nation whose own weapons are in this tree (`nativeArms`), if any. */
export const nationOf = (tree: Pick<CountryTechTree, 'units'> | undefined): PlayableCountryId | undefined => tree && Object.values(tree.units).find((u) => u.native)?.native?.nation;
/** How the base battery of a nation sounds and fires, or null: as everybody's. */
export function batteryOf(tree: CountryTechTree | undefined, structureId: string): (Heard & { shot: RoundLook }) | null {
  const nation = structureId === 'missile_emplacement' ? nationOf(tree) : undefined;
  const own = nation && BATTERIES[nation];
  return own ? { ...own, rhythm: rhythmOf(own.shot) } : null;
}

/** How a power of a nation looks and sounds, or null: as for everybody. */
export function callOf(tree: CountryTechTree | undefined, powerId: string | undefined): Call | null {
  const nation = nationOf(tree);
  const calls = nation && CALLS[nation];
  return calls && powerId !== undefined && Object.hasOwn(calls, powerId) ? calls[powerId] : null;
}

/** When each of the blows falls, in seconds after the order. */
export const fallsOf = ({ count, first, gap, together = 1 }: Blows): number[] => Array.from({ length: count }, (_, i) => first + Math.floor(i / together) * gap);

/** Ticks after the start of a zone at which the drones of a wave come down, up to its end. */
export function waveFalls({ firstTicks, everyTicks }: Extract<CallLook, { kind: 'wave' }>, lastsTicks: number): number[] {
  return Array.from({ length: Math.floor((lastsTicks - firstTicks) / everyTicks) + 1 }, (_, i) => firstTicks + i * everyTicks);
}
/** Where the drone of that number falls, off the middle, in shares of the radius: the same for the eye and the ear. */
export const waveSpot = (i: number): readonly [number, number] => {
  const r = 0.92 * Math.sqrt(((i * 0.618034) % 1) * 0.97 + 0.03);
  return [Math.cos(i * 2.4) * r, Math.sin(i * 2.4) * r];
};
