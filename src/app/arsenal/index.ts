/**
 * How every weapon looks and sounds, by unit and nation. Whoever draws or plays one asks here with the unit's definition from
 * its owner's tree, which says whether the nation has a weapon of its own (ResolvedUnit.native). Without a row: what all share.
 */

import type { SfxId } from '@/app/audio/catalog';
import { commonRunning, type Running } from '@/app/audio/running';
import { commonReport } from '@/app/play/[matchId]/game/gunSounds';
import type { ResolvedUnit } from '@/config/countries';
import type { WeaponDefinition } from '@/config/units';
import { AIR } from './air';
import type { Arms } from './arms';
import { FOOT } from './foot';
import { ROLES } from './roles';
import { SEA } from './sea';
import { TRACKS } from './tracks';
import { WHEELS } from './wheels';

type Unit = Pick<ResolvedUnit, 'id' | 'category' | 'armorClass' | 'native'>;
type Rows = Readonly<Record<string, Readonly<Partial<Record<string, Arms>>> | undefined>>;

export const ARMS: Rows = { ...FOOT, ...TRACKS, ...WHEELS, ...AIR, ...SEA };

/** What is special about this nation's weapon, or undefined. */
export const armsOf = (def: Pick<Unit, 'id' | 'native'> | undefined): Arms | undefined => def?.native && ARMS[def.id]?.[def.native.nation];

/** Null = it goes on its own feet. */
export const runningOf = (def: Unit): Running | null => armsOf(def)?.running ?? commonRunning(def);

export const reportOf = (def: Unit, weapon: WeaponDefinition): SfxId => armsOf(def)?.report ?? commonReport(def.category, weapon);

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
