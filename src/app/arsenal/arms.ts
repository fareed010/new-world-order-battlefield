/** The shape of the table in this folder: how one nation's own weapon looks and sounds where it differs from everybody's. */

import type { ReactNode } from 'react';
import type { SfxId } from '@/app/audio/catalog';
import type { Running } from '@/app/audio/running';
import type { RoundLook } from '@/app/play/[matchId]/game3d/fx/rounds';
import type { PlayableCountryId } from '@/config/countries';

/** Whatever is left out stays as every nation has it. */
export interface Arms {
  /** The report of its weapon. */
  report?: SfxId;
  /** The shot in the 3D view: one of game3d/fx/rounds.ts, or one of its own. */
  shot?: RoundLook;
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
  air: ['attack_helicopter', 'talon_vtol'],
  sea: ['gunboat', 'destroyer'],
} as const;
export type SlotGroup = keyof typeof SLOTS;
export type SlotId = (typeof SLOTS)[SlotGroup][number];

/** The rows of one file: by the unit's shared id, then by nation. */
export type ArmsTable<G extends SlotGroup> = Readonly<Partial<Record<(typeof SLOTS)[G][number], Readonly<Partial<Record<PlayableCountryId, Arms>>>>>>;
