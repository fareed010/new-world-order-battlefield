/** The air defence vehicles of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). */

import { RUNNING, voiced } from '@/app/audio/running';
import type { ArmsTable, NationArms } from './arms';
import { track, wheels } from './draw';

const usa: NationArms<'guards'> = {
  air_guard: {
    report: { sound: 'cough', rate: 1.35, gain: 0.8, then: { sound: 'weapon_rocket', after: 0.12, gain: 0.75, rate: 1.22 } },
    shot: { kind: 'missile', size: 0.8 },
    running: voiced(RUNNING.truck, 0.92),
    // Eight wheels under a tall box; a small turret with a square missile box, and a radar plate at each end of the roof.
    icon: (
      <>
        <path d="M2.6 21.6V12.4h43L57 17.2l4 1.8v2.6Z" />
        <path fillRule="evenodd" d={wheels([10.4, 21.6, 38, 49.2], 4.9, 1.8)} />
        <path d="M4 11.6 5.4 5.4h5l1.4 6.2ZM41 11.6l1.4-6.2h4.4l1.4 5Z" opacity="0.6" />
        <path d="M18.6 11.6V7h14v4.6Z" />
        <g transform="rotate(-20 28 4)">
          <path fillRule="evenodd" d="M20 .6h17v6.6H20ZM33.4 1.8v1.6h2.2V1.8ZM33.4 4.4V6h2.2V4.4Z" />
        </g>
      </>
    ),
  },
};

const china: NationArms<'guards'> = {
  air_guard: {
    // Both barrels in turn, without an end: at six ticks a shot three rounds each fill the time.
    report: { sound: 'weapon_tank_cannon', each: true, rate: 1.82, gain: 0.45, cutS: 0.26 },
    shot: { kind: 'bullets', count: 3, gap: 0.1, flash: 0.36, length: 1.9, width: 0.02, tint: [10, 5, 1.4], vapour: 0.03, hit: 1.6 },
    running: voiced(RUNNING.tank, 1.1),
    // Tracks; two very long barrels pointing up, and a wide dish on a post behind them.
    icon: (
      <>
        <path fillRule="evenodd" d={track(3, 57, 8, 6)} opacity="0.6" />
        <path d="M4 20.2V17l5-1.4h38l11 3-1.4 1.6Z" />
        <path d="M13.4 15V8.4l3-1.4h19l5 3.6V15Z" />
        <path d="M34 10.6 60.4 1l.7 1.8-26 10.2ZM34 14l27.4-10 .6 1.7L35.4 16Z" />
        <path d="M18.6 6.4V4.6h-6.4V.8h15.4v3.8h-6.4v1.8Z" opacity="0.75" />
      </>
    ),
  },
};

const united_kingdom: NationArms<'guards'> = {
  air_guard: {
    // Three darts from one missile.
    report: { sound: 'dart' },
    at: { air: { like: 'cannon', report: { sound: 'dart' }, shot: { kind: 'darts', size: 1, apart: 0.16 } } },
    running: voiced(RUNNING.tank, 1.28),
    // A small box on tracks; a rack of darts on its roof, its tubes one above the other.
    icon: (
      <>
        <path fillRule="evenodd" d={track(9, 53, 7.6, 6)} opacity="0.6" />
        <path d="M9.4 20.6V13h29.4l3.4 3.4 10.4 1.8-1 2.4Z" />
        <path d="M20.4 12.4V8.8h6.8v3.6Z" opacity="0.75" />
        <g transform="rotate(-18 25 5)">
          <path fillRule="evenodd" d="M12 .8h27.4v3.4H12ZM12 5.2h27.4v3.4H12ZM35.8 1.8v1.4h2.4V1.8ZM35.8 6.2v1.4h2.4V6.2Z" />
        </g>
      </>
    ),
  },
};

const russia: NationArms<'guards'> = {
  air_guard: {
    report: { sound: 'weapon_rocket', rate: 0.86, gain: 1.1 },
    shot: { kind: 'missile', size: 1.2 },
    running: voiced(RUNNING.truck, 0.78),
    // A long lorry with its cab in front; a stack of fat tubes over twin guns, and a flat radar over all.
    icon: (
      <>
        <path fillRule="evenodd" d={wheels([8, 18, 38, 50.4], 4.5, 1.7)} />
        <path d="M2 20h41v2.8H2ZM30.6 12.6h8.6v7h-8.6Z" />
        <path fillRule="evenodd" d="M43.6 23V11.4H57l3.4 3.4V23ZM52 13.4v4h6.6V15.6l-2.2-2.2Z" />
        <path d="M10.6 19.6V8h9v11.6Z" />
        <path d="M12.4 7.2V4.6H8.6V.6h12v4h-4v2.6Z" opacity="0.75" />
        <g transform="rotate(-22 18 12)">
          <path fillRule="evenodd" d="M6 6.6h25v3H6ZM6 10.4h25v3H6ZM29 7.4v1.4h1V7.4ZM29 11.2v1.4h1v-1.4Z" />
          <path d="M16 15h19v1.4H16Z" opacity="0.6" />
        </g>
      </>
    ),
  },
};

const iran: NationArms<'guards'> = {
  air_guard: {
    report: { sound: 'weapon_rocket', rate: 1.5, cutS: 0.8, gain: 0.85 },
    shot: { kind: 'missile', size: 0.7 },
    running: voiced(RUNNING.truck, 1.16),
    // A pickup: cab, low bed, four tubes on a post and a camera ball. No radar.
    icon: (
      <>
        <path fillRule="evenodd" d={wheels([15.4, 46.4], 5.6, 2.1)} />
        <path d="M5 17.6h31v4.8H22.6A7.4 7.4 0 0 0 8.2 22.4H5Z" />
        <path fillRule="evenodd" d="M36.8 22.4V8.8h11l4.4 6.2 7 1.6 1.4 1.4v4.4h-7A7.4 7.4 0 0 0 39.2 22.4ZM39.6 10.8v4h9.6l-2.8-4Z" />
        <path d="M18.4 17v-5h3v5ZM27.4 17V9.4h1.6V17ZM26 9.4a2.2 2.2 0 1 1 4.4 0 2.2 2.2 0 1 1-4.4 0Z" opacity="0.75" />
        <g transform="rotate(-26 19 9)">
          <path d="M7 5h22v2.8H7ZM7 9h22v2.8H7Z" />
        </g>
      </>
    ),
  },
};

export const GUARDS = { usa, china, united_kingdom, russia, iran } satisfies ArmsTable<'guards'>;
