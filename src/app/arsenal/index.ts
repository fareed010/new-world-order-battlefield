/**
 * How every weapon looks and sounds, by unit and nation. Whoever draws or plays one asks here with the unit's definition from
 * its owner's tree, which says whether the nation has a weapon of its own (ResolvedUnit.native). Without a row: what all share.
 */

import type { SfxId } from '@/app/audio/catalog';
import { commonRunning, type Running } from '@/app/audio/running';
import { commonReport } from '@/app/play/[matchId]/game/gunSounds';
import type { ResolvedUnit } from '@/config/countries';
import type { DamageClass, WarheadId, WeaponDefinition } from '@/config/units';
import type { RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import { AIR } from './air';
import type { Arms } from './arms';
import { FOOT } from './foot';
import { GUARDS } from './guards';
import { ROLES } from './roles';
import { SEA } from './sea';
import { TRACKS } from './tracks';
import { WHEELS } from './wheels';

type Unit = Pick<ResolvedUnit, 'id' | 'category' | 'armorClass' | 'native'>;

/** By nation, then by the unit's shared id: the rows of all files. */
export const ARMS: Readonly<Record<string, Readonly<Record<string, Arms>>>> = (() => {
  const all: Record<string, Record<string, Arms>> = {};
  for (const file of [FOOT, TRACKS, WHEELS, GUARDS, AIR, SEA]) for (const [nation, rows] of Object.entries(file)) Object.assign((all[nation] ??= {}), rows);
  return all;
})();

/** What is special about this nation's weapon, or undefined. */
export const armsOf = (def: Pick<Unit, 'id' | 'native'> | undefined): Arms | undefined => def?.native && ARMS[def.native.nation]?.[def.id];

/** Null = it goes on its own feet. */
export const runningOf = (def: Unit): Running | null => armsOf(def)?.running ?? commonRunning(def);

/** One shot as it is seen and heard. */
export interface Fired {
  warhead: WarheadId;
  report: SfxId;
  /** Null = the look every nation shares (lookOf). */
  shot: RoundLook | null;
}

/** `at`: the armour class of what it fires at, or null for the open ground. */
export function firedAt(def: Unit, weapon: WeaponDefinition, at: DamageClass | null): Fired {
  const arms = armsOf(def);
  const second = at === null ? undefined : arms?.at?.[at];
  const own = second ?? arms;
  const warhead = second?.like ?? weapon.warhead;
  return { warhead, report: own?.report ?? commonReport(def.category, { ...weapon, warhead }), shot: own?.shot ?? null };
}

/** The name of a unit's silhouette for HardwareIcon: `heavy_tank@russia` where the nation has a weapon of its own. */
export const iconOf = ({ id, native }: Pick<Unit, 'id' | 'native'>): string => (native ? `${id}@${native.nation}` : id);

/** What stands on the card of a nation's own weapon beside its name. */
export interface OwnCard {
  role: string;
  trait: string;
}
export function ownCard({ id, native }: Pick<Unit, 'id' | 'native'>): OwnCard | null {
  const role = (ROLES as Readonly<Record<string, string | undefined>>)[id];
  return native && role ? { role, trait: native.trait } : null;
}
