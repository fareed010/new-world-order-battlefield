/**
 * How every weapon looks and sounds, by unit and nation. Whoever draws or plays one asks here with the unit's definition from
 * its owner's tree, which says whether the nation has a weapon of its own (ResolvedUnit.native). Without a row: what all share.
 */

import { commonRunning, type Running } from '@/app/audio/running';
import { commonReport } from '@/app/play/[matchId]/game/gunSounds';
import { playedTree, type ResolvedUnit } from '@/config/countries';
import type { DamageClass, WarheadId, WeaponDefinition } from '@/config/units';
import { rhythmOf, type RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import { AIR } from './air';
import type { CueId, PlayOpts } from '@/app/audio/engine';
import type { Arms, Heard } from './arms';
import { DRONES } from './drones';
import { FOOT } from './foot';
import { GUARDS } from './guards';
import { CRISIS_ROLES, ROLES } from './roles';
import { SEA } from './sea';
import { TRACKS } from './tracks';
import { WHEELS } from './wheels';

type Unit = Pick<ResolvedUnit, 'id' | 'category' | 'armorClass' | 'native'>;

/** By nation, then by the unit's shared id: the rows of all files. */
export const ARMS: Readonly<Record<string, Readonly<Record<string, Arms>>>> = (() => {
  const all: Record<string, Record<string, Arms>> = {};
  for (const file of [FOOT, TRACKS, WHEELS, GUARDS, AIR, SEA, DRONES]) for (const [nation, rows] of Object.entries(file)) Object.assign((all[nation] ??= {}), rows);
  return all;
})();

/** What is special about this nation's weapon, or undefined. */
export const armsOf = (def: Pick<Unit, 'id' | 'native'> | undefined): Arms | undefined => def?.native && ARMS[def.native.nation]?.[def.native.as ?? def.id];

/** The same for what it fires: World Crisis gives a side the nation's machine with the common gun, and a jeep whose bullets hit is not seen to fire missiles. */
function gunOf(def: Unit, weapon: WeaponDefinition): Arms | undefined {
  if (!def.native) return undefined;
  const usual = playedTree(def.native.nation).units[def.native.as ?? def.id]?.weapon?.warhead;
  return usual === undefined || usual === weapon.warhead ? armsOf(def) : undefined;
}

/** Null = it goes on its own feet. */
export const runningOf = (def: Unit): Running | null => armsOf(def)?.running ?? commonRunning(def);

const AT_ONCE: readonly number[] = [0];

/** One shot as it is seen and heard. */
export interface Fired extends Heard {
  warhead: WarheadId;
  /** Null = the look every nation shares (lookOf). */
  shot: RoundLook | null;
}

/** `at`: the armour class of what it fires at, or null for the open ground. `turn`: which of its shots it is, for a second weapon that has only one in so many. */
export function firedAt(def: Unit, weapon: WeaponDefinition, at: DamageClass | null, turn = 0): Fired {
  const arms = gunOf(def, weapon);
  const other = at === null ? undefined : arms?.at?.[at];
  const second = other && turn % (other.every ?? 1) === 0 ? other : undefined;
  const own = second ?? arms;
  const warhead = second?.like ?? weapon.warhead;
  const report = own?.report ?? commonReport(def.category, { ...weapon, warhead });
  const shot = own?.shot ?? null;
  return { warhead, report: typeof report === 'string' ? { sound: report } : report, rhythm: shot ? rhythmOf(shot) : AT_ONCE, shot };
}

/** What the audio engine is asked for when a weapon fires: every sound, and how. */
export function soundsOf({ report, rhythm }: Heard): readonly (readonly [CueId, PlayOpts])[] {
  const { sound, each, then, ...how } = report;
  const own = [sound, each ? { ...how, rounds: rhythm } : how] as const;
  return then ? [own, [then.sound, { gain: then.gain, rate: then.rate, delayS: then.after }]] : [own];
}

/** What a shot that flies with this `warhead` looks like: `at` has two weapons where one of them has only some of the shots. */
export function lookAt(def: Unit, weapon: WeaponDefinition, at: DamageClass | null, warhead: WarheadId): RoundLook | null {
  const own = firedAt(def, weapon, at);
  return (own.warhead === warhead ? own : firedAt(def, weapon, at, 1)).shot;
}

/** The name of a unit's silhouette for HardwareIcon and CrisisIcon: `heavy_tank@russia` where the nation has a weapon of its own. */
export const iconOf = ({ id, native }: Pick<Unit, 'id' | 'native'>): string => (native ? `${native.as ?? id}@${native.nation}` : id);

/** What stands on the card of a nation's own weapon beside its name. */
export interface OwnCard {
  role: string;
  /** What only this one does; left out where it does what everybody's does. */
  trait?: string;
}
export function ownCard({ id, native }: Pick<Unit, 'id' | 'native'>): OwnCard | null {
  const role = ({ ...ROLES, ...CRISIS_ROLES } as Readonly<Record<string, string | undefined>>)[id];
  return native && role ? { role, ...(native.trait && { trait: native.trait }) } : null;
}
