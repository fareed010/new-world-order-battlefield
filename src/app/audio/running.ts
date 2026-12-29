/** What a unit sounds like while it runs, and how much of the world its rider still hears. Data only. */

import type { UnitCategory } from '@/config/units';
import type { FieldId } from './catalog';
import type { MadeLoopId } from './recipes';

/** One loop of a running unit. Level and pitch go from standing to working hard. */
export interface Layer {
  /** The recording, and what stands in for it until it has arrived; null = made in code only. */
  sound: FieldId | null;
  made: MadeLoopId;
  level: readonly [idle: number, full: number];
  pitch: readonly [idle: number, full: number];
}

export interface Running {
  layers: readonly Layer[];
  /** Tiles at which it is half as loud. */
  reach: number;
  /** Seen from its own seat: 0 = in the open, 1 = shut in steel. */
  enclosed: number;
}

/** How each kind of machine sounds. A nation's own weapon may name one of these, or bring one of its own (src/app/arsenal). */
export const RUNNING = {
  tank: {
    layers: [
      { sound: 'run_tank', made: 'diesel', level: [0.42, 0.85], pitch: [0.72, 1.35] },
      { sound: 'run_tracks', made: 'tracks', level: [0, 0.6], pitch: [0.4, 1.15] },
    ],
    reach: 3.6,
    enclosed: 1,
  },
  truck: {
    layers: [
      { sound: 'run_truck', made: 'truck', level: [0.34, 0.7], pitch: [0.7, 1.4] },
      { sound: null, made: 'tyres', level: [0, 0.5], pitch: [0.6, 1.15] },
    ],
    reach: 2.8,
    enclosed: 0.7,
  },
  buggy: {
    layers: [
      { sound: null, made: 'petrol', level: [0.26, 0.7], pitch: [0.55, 1.5] },
      { sound: null, made: 'tyres', level: [0, 0.55], pitch: [0.7, 1.4] },
    ],
    reach: 2.8,
    enclosed: 0.2,
  },
  walker: {
    layers: [{ sound: null, made: 'servo', level: [0.35, 0.8], pitch: [0.7, 1.3] }],
    reach: 3,
    enclosed: 0.9,
  },
  helicopter: {
    layers: [{ sound: 'run_rotor', made: 'rotor', level: [0.75, 0.95], pitch: [0.96, 1.08] }],
    reach: 6,
    enclosed: 0.65,
  },
  jet: {
    layers: [{ sound: 'run_jet', made: 'jet', level: [0.6, 1], pitch: [0.75, 1.2] }],
    reach: 6.5,
    enclosed: 0.85,
  },
  fpv: {
    layers: [{ sound: null, made: 'scream', level: [0.6, 1], pitch: [0.8, 1.15] }],
    reach: 6.5,
    enclosed: 0,
  },
  ship: {
    layers: [
      { sound: 'run_ship', made: 'ship', level: [0.4, 0.75], pitch: [0.8, 1.2] },
      { sound: 'run_wash', made: 'wash', level: [0.12, 0.7], pitch: [0.8, 1.1] },
    ],
    reach: 4,
    enclosed: 0.55,
  },
  boat: {
    layers: [
      { sound: 'run_truck', made: 'truck', level: [0.3, 0.7], pitch: [0.6, 1.3] },
      { sound: 'run_wash', made: 'wash', level: [0.1, 0.7], pitch: [0.9, 1.25] },
    ],
    reach: 3,
    enclosed: 0.35,
  },
  hovercraft: {
    layers: [
      { sound: null, made: 'fan', level: [0.5, 0.9], pitch: [0.8, 1.25] },
      { sound: 'run_wash', made: 'wash', level: [0.15, 0.5], pitch: [1, 1.3] },
    ],
    reach: 4.5,
    enclosed: 0.5,
  },
} as const satisfies Record<string, Running>;

/** The same kind of machine in another voice: higher or deeper (1 = as it is). */
export const voiced = (machine: Running, pitch: number): Running => ({
  ...machine,
  layers: machine.layers.map((l) => ({ ...l, pitch: [l.pitch[0] * pitch, l.pitch[1] * pitch] as const })),
});

/** Unit types that do not sound like the rest of their kind. */
const BY_TYPE: Readonly<Record<string, keyof typeof RUNNING>> = {
  recon_buggy: 'buggy',
  dingo_raider: 'buggy',
  raijin_walker: 'walker',
  talon_vtol: 'jet',
  fpv_drone: 'fpv',
  gunboat: 'boat',
  hover_transport: 'hovercraft',
};

/** What the sound of a unit's own movement depends on. */
export interface Mover {
  readonly id: string;
  readonly category: UnitCategory;
  readonly armorClass: string;
}

/** What every nation shares: the game asks runningOf in src/app/arsenal. Null = it goes on its own feet. */
export function commonRunning(def: Mover): Running | null {
  const own = BY_TYPE[def.id];
  if (own) return RUNNING[own];
  switch (def.category) {
    case 'infantry':
      return null;
    case 'aircraft':
      return RUNNING.helicopter;
    case 'naval':
      return RUNNING.ship;
    case 'vehicle':
      return def.armorClass === 'heavy' ? RUNNING.tank : RUNNING.truck;
  }
}

/** Feet: tiles between two footfalls, the sound of one, and how far it carries. Null = no feet. */
export function footfallOf(def: Mover): { stride: number; sound: 'step' | 'stomp'; reach: number; level: number } | null {
  if (def.id === 'raijin_walker') return { stride: 0.44, sound: 'stomp', reach: 3.5, level: 0.8 };
  if (def.category !== 'infantry') return null;
  return { stride: 0.27, sound: 'step', reach: 1.6, level: def.armorClass === 'none' ? 0.4 : 0.6 };
}
