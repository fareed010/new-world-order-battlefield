/** Tanks and fighting vehicles of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import { track } from './draw';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'tracks'> = {};

const china: NationArms<'tracks'> = {};

const united_kingdom: NationArms<'tracks'> = {};

const russia: NationArms<'tracks'> = {
  light_tank: {
    shot: { ...rounds.TANK_GUN, length: 1.1, vapour: 0.12 },
    // Its 30 mm beside the big gun.
    at: { none: { like: 'small_arms', report: 'weapon_vehicle_mg', shot: rounds.MACHINE_GUN } },
    running: voiced(RUNNING.tank, 1.14),
    icon: (
      <>
        <path fillRule="evenodd" d={track(7, 54, 6.4, 6)} opacity="0.6" />
        <path d="M3.4 15h42.4l15 4.2-4.4 2.8H6Z" />
        <path d="M19.4 14.2 21 9.6h13.6l5 2.2.4 2.4Z" />
        <path d="M38 10.8h19.6v1.9H38ZM36 8.4h17v.9H36Z" />
        <path d="M24.6 6.4h5v2.4h-5ZM20 2.6h.8v7H20ZM5 12.4h7v1.8H5Z" opacity="0.75" />
      </>
    ),
  },
  heavy_tank: {
    running: voiced(RUNNING.tank, 1.06),
    icon: (
      <>
        <path fillRule="evenodd" d={track(5, 57, 6.6, 6)} opacity="0.6" />
        <path d="M3 15.6h46.6l10 2.8-1.6 3.2H4.4Z" />
        <path d="m11.6 14.8 1.8-4.4 6.4-2.2h14.6l8 4-1.4 2.6Z" />
        <path d="M41 10.6h7.4v-.7h5v.7H63v1.7h-9.6v.7h-5v-.7H41Z" />
        <path d="M12 2.2h25v1.4H12ZM14 3.6h1v5.6h-1ZM24 3.6h1v4.6h-1ZM34 3.6h1v4.6h-1ZM1 11.8h7v3H1Z" opacity="0.75" />
      </>
    ),
  },
};

const iran: NationArms<'tracks'> = {
  light_tank: {
    report: 'weapon_vehicle_mg',
    // A 30 mm cannon: few rounds, heavier than a machine gun's.
    shot: { ...rounds.MACHINE_GUN, count: 3, gap: 0.1, flash: 0.34, length: 1.4, width: 0.02, hit: 1.8 },
    running: voiced(RUNNING.tank, 1.22),
    icon: (
      <>
        <path fillRule="evenodd" d={track(6, 57, 5.6, 7)} opacity="0.6" />
        <path d="M2 13.4h51l10.4 1.4-7.6 7.8H5.4L2 20Z" />
        <path d="M27 12.6l1.2-3.4h8l2.6 3.4Z" />
        <path d="M36.8 9.8h18.2V11H37.6Z" />
        <path d="M29.6 6.8H33v1.8h-3.4ZM6 11h11v1.6H6ZM22 3.4h.8v9.2H22Z" opacity="0.75" />
      </>
    ),
  },
  heavy_tank: {
    shot: { ...rounds.TANK_GUN, flash: 0.66, vapour: 0.12 },
    running: voiced(RUNNING.tank, 0.93),
    icon: (
      <>
        <path fillRule="evenodd" d={track(5, 57, 5.4, 6)} opacity="0.6" />
        <path fillRule="evenodd" d="M2.6 15h47.8l10.4 3.4-2.6 3H52v3H8.6v-3H4ZM17.4 18v6h.9v-6ZM28.4 18v6h.9v-6ZM39.4 18v6h.9v-6Z" />
        <path d="M9 14.2V8.4h9.6L22 6h13.4l12.2 6.2-6.4 2Z" />
        <path d="M41.6 9.4h9v-.7h4.8v.7H63.4v1.7h-8v.7h-4.8v-.7h-5.4Z" />
        <path d="M24.4 2.4h5.4V3h7.4v1h-7.4v1.2h-5.4ZM4.4 8.8h3.6v4.6H4.4Z" opacity="0.75" />
      </>
    ),
  },
};

export const TRACKS: ArmsTable<'tracks'> = { usa, china, united_kingdom, russia, iran };
