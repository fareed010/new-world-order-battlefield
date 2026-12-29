/** The shape of the table in this folder: how one nation's own weapon looks and sounds where it differs from everybody's. */

import type { ReactNode } from 'react';
import type { CueId } from '@/app/audio/engine';
import type { Running } from '@/app/audio/running';
import type { RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import type { PlayableCountryId } from '@/config/countries';
import type { DamageClass, WarheadId } from '@/config/units';

/** What is heard when a weapon fires. A sound alone: as it was recorded, once a shot. */
export interface Report {
  sound: CueId;
  /** Times as fast, and so as high (1 = as it is). */
  rate?: number;
  gain?: number;
  /** Nothing above this many Hz is left of it. */
  cutoffHz?: number;
  /** Only so many seconds of it: a dry report. */
  cutS?: number;
  /** Once for every round of the shot that is seen, in the same rhythm (rhythmOf in game3d/fx/rounds.ts). */
  each?: true;
  /** What the crew or the missile adds: a loader's clank, a motor that starts late, a wire that runs out. */
  then?: { sound: CueId; after: number; gain?: number; rate?: number };
}

/** One shot for the ear. */
export interface Heard {
  report: Report;
  /** When each of its rounds goes, in seconds after the first. */
  rhythm: readonly number[];
}

/** A second weapon of the same unit, for the eye and the ear: the simulation knows one. */
export interface SecondGun {
  /** It flies, is drawn and is heard as a weapon with this warhead, but for what follows. */
  like: WarheadId;
  report?: CueId | Report;
  shot?: RoundLook;
  /** Only one shot in so many is this weapon's, the others are the first one's. */
  every?: number;
}

/** Whatever is left out stays as every nation has it. */
export interface Arms {
  /** The report of its weapon. */
  report?: CueId | Report;
  /** The shot in the 3D view: one of game3d/fx/rounds.ts, or one of its own. */
  shot?: RoundLook;
  /** What it fires at these targets instead: a Bradley's missile at heavy armour, a warship's at aircraft. */
  at?: Readonly<Partial<Record<DamageClass, SecondGun>>>;
  /** The machine while it runs: one of RUNNING in audio/running.ts, or one of its own. */
  running?: Running;
  /** Silhouette for the build card: a 64x32 box, facing right, the ground at y 29, currentColor only (components/icons/units.tsx). */
  icon?: ReactNode;
}

/** The slots of each file. A file holds one group, because that is how models are built: two builders never share one. */
export const SLOTS = {
  foot: ['rifleman', 'rocket_trooper', 'jade_guard', 'highland_ranger'],
  tracks: ['light_tank', 'heavy_tank'],
  wheels: ['recon_buggy', 'artillery', 'volna_battery', 'zagros_battery'],
  guards: ['air_guard'],
  air: ['attack_helicopter', 'talon_vtol'],
  sea: ['gunboat', 'destroyer'],
  drones: ['drone_team', 'fpv_drone'],
} as const;
export type SlotGroup = keyof typeof SLOTS;
export type SlotId = (typeof SLOTS)[SlotGroup][number];

/** One nation's rows in one file, by the unit's shared id. */
export type NationArms<G extends SlotGroup> = Readonly<Partial<Record<(typeof SLOTS)[G][number], Arms>>>;

/** One file: every nation that builds its own weapons has its rows there, even if they are still empty. */
export type ArmsTable<G extends SlotGroup> = Readonly<Partial<Record<PlayableCountryId, NationArms<G>>>>;
