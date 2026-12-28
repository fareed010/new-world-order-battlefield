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

const iran: NationArms<'tracks'> = {};

export const TRACKS: ArmsTable<'tracks'> = { usa, china, united_kingdom, russia, iran };
