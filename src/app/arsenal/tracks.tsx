/** Tanks and fighting vehicles of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import { track } from './draw';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'tracks'> = {
  light_tank: {
    // A chain gun, round after round. At heavy armour every fourth shot is its missile: it has two in the box, not one for each burst.
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.95, gain: 0.5, cutS: 0.34 },
    shot: { ...rounds.MACHINE_GUN, count: 4, gap: 0.12, length: 1.5, width: 0.02 },
    at: { heavy: { like: 'ap_rocket', every: 4, report: { sound: 'weapon_rocket', rate: 0.94 }, shot: { kind: 'missile', size: 1.05 } } },
    running: voiced(RUNNING.tank, 1.08),
    icon: (
      <>
        <path fillRule="evenodd" d={track(6, 55, 6.4, 6)} opacity="0.6" />
        <path fillRule="evenodd" d="M4.6 12.2h41l13.6 6.6-3.6 3.2H5.6ZM15 14.4v5.4h.9v-5.4ZM26 14.4v5.4h.9v-5.4ZM37 14.4v5.4h.9v-5.4Z" />
        <path d="M18.6 11.2V7.4h21l4.2 2.2v1.6Z" />
        <path d="M43 8.2h15.6v1.4H43Z" />
        <path d="M19.4 1h17v5.2h-17Z" />
        <path d="M37.2 1.8h1.6v3.6h-1.6ZM11 3h.9v8.2H11Z" opacity="0.75" />
      </>
    ),
  },
  heavy_tank: {
    // A dry crack that is over at once.
    report: { sound: 'weapon_tank_cannon', rate: 1.14, cutS: 1 },
    shot: { ...rounds.TANK_GUN, flash: 0.62, length: 2.4, width: 0.018, tint: [9.5, 7.5, 5], vapour: 0.14 },
    // A gas turbine: a whine above the tracks, no diesel.
    running: { ...RUNNING.tank, layers: [{ sound: null, made: 'turbine', level: [0.4, 0.8], pitch: [0.72, 1.16] }, RUNNING.tank.layers[1]] },
    icon: (
      <>
        <path fillRule="evenodd" d={track(4, 58, 6.6, 7)} opacity="0.6" />
        <path fillRule="evenodd" d="M2.2 15.4h48.6l11 2.8-2.2 3.4H3.6ZM17 17.4v4.2h.9v-4.2ZM33 17.4v4.2h.9v-4.2Z" />
        <path d="M9.4 14.4V7.6h25.4L47 11.4l-3 3Z" />
        <path d="M46 10.6h4.4v-.8h5v.8H63v1.8h-7.6v.8h-5v-.8H46Z" />
        <path d="M3 7.8h5.4v4.6H3Z" opacity="0.75" />
        <path d="M23.6 3.8h6.8v.8h8v1.2h-8v1h-6.8ZM14 4.8h5v2h-5Z" opacity="0.75" />
      </>
    ),
  },
};

const china: NationArms<'tracks'> = {
  light_tank: {
    report: { sound: 'weapon_tank_cannon', rate: 1.3, gain: 0.85 },
    shot: { ...rounds.TANK_GUN, length: 1.3, width: 0.018 },
    running: voiced(RUNNING.tank, 1.22),
    // Low and long: a small wedge of a turret far forward, a thin gun, a rack behind.
    icon: (
      <>
        <path fillRule="evenodd" d={track(7, 53, 5.8, 6)} opacity="0.6" />
        <path d="M4 17.4 7 15.6h40.6l11.4 4-2.6 2.8H5.6Z" />
        <path d="M20.6 14.8v-3.4l5.4-2h9.6l9.4 3.4-2 2Z" />
        <path d="M43.4 11.4h8.4v-.5h3v.5H62v1.3H43.4Z" />
        <path fillRule="evenodd" d="M12.4 9.8h7.4v4.6h-7.4ZM13.8 11v.8h4.6V11ZM13.8 12.6v.8h4.6v-.8Z" opacity="0.75" />
        <path d="M29.6 6h4.6v2.6h-4.6ZM23.4 1.6h.8v7.4h-.8Z" opacity="0.75" />
      </>
    ),
  },
  heavy_tank: {
    // The loader brings the next round up.
    report: { sound: 'weapon_tank_cannon', rate: 1.03, then: { sound: 'loader', after: 0.75, rate: 1.12 } },
    shot: { ...rounds.TANK_GUN, length: 2.1, vapour: 0.12 },
    running: voiced(RUNNING.tank, 0.94),
    // The arrowhead turret, with the gun out of its point.
    icon: (
      <>
        <path fillRule="evenodd" d={track(4, 57, 6.8, 6)} opacity="0.6" />
        <path d="M2.4 16h47.4l10.6 2.2-1.8 3.2H4Z" />
        <path d="M7.6 15V7.4h9.2l3-1.8h12.6L46.6 11l-9 4Z" />
        <path d="M44 9.8h5.4v-.6h5.2v.6h9V12H44Z" />
        <path d="M26 2h7.4v2.8H26ZM10.4 0h.9v6.4h-.9ZM15 4h6v1.4h-6Z" opacity="0.75" />
      </>
    ),
  },
};

const united_kingdom: NationArms<'tracks'> = {
  light_tank: {
    // A 30 mm that fires clips of three, slowly.
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.5, gain: 0.62, cutS: 0.6 },
    shot: { ...rounds.MACHINE_GUN, count: 3, gap: 0.24, flash: 0.36, length: 1.3, width: 0.022, hit: 1.8 },
    running: voiced(RUNNING.tank, 1.08),
    icon: (
      <>
        <path fillRule="evenodd" d={track(6, 55, 6.4, 6)} opacity="0.6" />
        <path fillRule="evenodd" d="M4 10.8h43.6l11 6.2-2 4.8H4ZM8 13v6.4h1.2V13ZM13 13v6.4h1.2V13ZM18 13v6.4h1.2V13ZM23 13v6.4h1.2V13ZM28 13v6.4h1.2V13ZM33 13v6.4h1.2V13ZM38 13v6.4h1.2V13Z" />
        <path d="M22 10V5.2h12.4l4.4 2v2.8Z" />
        <path d="M37.6 6.8H55v1.4H37.6ZM55 6.4h3v2.2h-3Z" />
        <path d="M24.4 2.6h4.4v1.8h-4.4ZM20.4 0h.8v9h-.8Z" opacity="0.75" />
      </>
    ),
  },
  heavy_tank: {
    // Rifled: long and low. At walls a soft round that spreads over them before it goes off.
    report: { sound: 'weapon_tank_cannon', rate: 0.8, gain: 1.1 },
    shot: { ...rounds.TANK_GUN, flash: 0.7, length: 1.7, width: 0.026, vapour: 0.1 },
    at: { structure: { like: 'cannon', report: { sound: 'weapon_tank_cannon', rate: 0.74, gain: 1.1 }, shot: { ...rounds.TANK_GUN, flash: 0.8, length: 0.8, width: 0.036, vapour: 0.04, squash: true } } },
    running: voiced(RUNNING.tank, 0.9),
    icon: (
      <>
        <path fillRule="evenodd" d={track(3, 58, 5.6, 7)} opacity="0.6" />
        <path fillRule="evenodd" d="M2 14.4h48.6l10.8 3.4-1.6 4.8H3.6ZM15 17v5.6h.9V17ZM27 17v5.6h.9V17ZM39 17v5.6h.9V17Z" />
        <path d="M6 13.4V6.4h9l3-1.8h13.4l12.4 5.4-2.8 3.4Z" />
        <path d="M41 8.2h7.4v-.8h5.2v.8H64v2H53.6v.8h-5.2v-.8H41Z" />
        <path d="M20.4 1.4h7v2.2h-7ZM10.6 0h.9v5.6h-.9ZM1.6 7.6h3.4v5H1.6Z" opacity="0.75" />
      </>
    ),
  },
};

const russia: NationArms<'tracks'> = {
  light_tank: {
    // A low thump, its 30 mm rattling along.
    report: { sound: 'weapon_tank_cannon', rate: 0.92, gain: 0.8, cutoffHz: 1500, then: { sound: 'weapon_vehicle_mg', after: 0.3, gain: 0.7, rate: 0.9 } },
    shot: { ...rounds.TANK_GUN, length: 1.1, vapour: 0.12 },
    // Its 30 mm beside the big gun.
    at: { none: { like: 'small_arms', report: { sound: 'weapon_tank_cannon', each: true, rate: 1.72, gain: 0.48, cutS: 0.3 }, shot: { ...rounds.MACHINE_GUN, count: 5, gap: 0.085 } } },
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
    report: { sound: 'weapon_tank_cannon', rate: 0.9, then: { sound: 'loader', after: 0.6, rate: 0.86, gain: 1.1 } },
    shot: { ...rounds.TANK_GUN, flash: 0.6, length: 1.9, tint: [11, 4.2, 1.1], vapour: 0.06 },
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
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.72, gain: 0.48, cutS: 0.3 },
    // A 30 mm cannon: heavier than a machine gun's.
    shot: { ...rounds.MACHINE_GUN, count: 5, gap: 0.082, flash: 0.34, length: 1.4, width: 0.02, hit: 1.8 },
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
    report: { sound: 'weapon_tank_cannon', rate: 0.88, cutoffHz: 2600 },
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
