/** Helicopters and jets of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import type { ArmsTable, NationArms } from './arms';
import { wheels } from './draw';

const usa: NationArms<'air'> = {
  attack_helicopter: {
    report: { sound: 'weapon_rocket', rate: 0.92, gain: 1.05 },
    shot: { kind: 'missile', size: 1.05 },
    // The chain gun under its nose.
    at: { none: { like: 'small_arms', report: { sound: 'weapon_tank_cannon', each: true, rate: 1.86, gain: 0.45, cutS: 0.28 }, shot: { ...rounds.MACHINE_GUN, count: 6, gap: 0.096 } } },
    running: voiced(RUNNING.helicopter, 1.05),
    icon: (
      <>
        <path d="M11 4.2h49v1.4H11Z" opacity="0.75" />
        <path d="M31 2.4c0-1.6 2-2.4 4.6-2.4s4.6.8 4.6 2.4-2 1.4-4.6 1.4-4.6.2-4.6-1.4ZM34 5.6h3.2V8H34Z" />
        <path fillRule="evenodd" d="M2.4 5h4l3.4 7.4 14.6-.2 3-4h12.4l3.4 1.6 3 .2 2.2 3 3.6.4 3.8 2.8 3.4 1.2-.6 3-6 .8H31l-7.4-3.6-14.4-1.4-4.4-1ZM41 11.2v2.6h4.4l-1.8-2.4ZM47.4 14.8v2.4h5l-2-2.2Z" />
        <path d="M27 22.2h12.6l2.4 1.2-2.4 1.2H27ZM27 25.4h12.6l2.4 1.2-2.4 1.2H27Z" opacity="0.75" />
        <path d="M49.4 22.2h3v1.2h8.4v1.3h-9.6l-1.8-1Z" />
        <path fillRule="evenodd" d={wheels([45.6, 8.6], 2.2, 0.8)} />
        <path d="M8 16.4h1.4v8H8ZM44.8 22h1.6v3.4h-1.6Z" opacity="0.6" />
      </>
    ),
  },
  talon_vtol: {
    icon: (
      <>
        <path d="M31.4 9.8 29.6 3h7.6l1.6 6.8Z" opacity="0.6" />
        <path fillRule="evenodd" d="M3.4 13.4 6 11.2h30l5.4-2.6h6l5.4 3 9 3.6-8.6 2.8H20l-8.4.8-7.2-2ZM42.4 10.2l-1.6 2h8.6l-2.8-2Z" />
        <path d="M6.2 10.4 2 2.4h6.4l7.8 8Z" />
        <path d="M16.4 14.6h19l-10 3.6H12.8Z" opacity="0.6" />
        <path d="M5.6 18.8h6.6l-.6 6.4H6.8ZM35.6 19h5.4l-.8 5h-3.8Z" />
        <path d="M7.4 26.2h3.6v2.6H7.4ZM37 25h2.6v3.8H37Z" opacity="0.35" />
      </>
    ),
  },
};

const china: NationArms<'air'> = {
  attack_helicopter: {
    report: { sound: 'weapon_rocket', rate: 1.14 },
    shot: { kind: 'missile', size: 0.85 },
    // Five blades and a light body: a quicker, higher beat.
    running: voiced(RUNNING.helicopter, 1.14),
    // As thin as a pencil: two glass steps, a long boom, the gun under the chin.
    icon: (
      <>
        <path d="M13 3h42v1.1H13Z" opacity="0.75" />
        <path d="M32.6 1.8h3v5.6h-3Z" />
        <path fillRule="evenodd" d="M1.6 5.4h3.2l3.6 6.8 18.4.6 3.4-5.4h8l3 2.2h4l3.2 3h3.6l6.6 4.2-.6 1.8-9.4 1.2H33l-7.6-3.2-18-1.6-2.6-1ZM40.6 11l-.4 2h3.6l-1.4-2ZM48.6 14.2v1.6h5L51 14.2Z" />
        <path fillRule="evenodd" d={wheels([4.4], 4.2, 3.3, 14)} opacity="0.75" />
        <path d="M25.6 20.8h13l2 1.2-2 1.2h-13ZM30.6 18.6h2.4v2.4h-2.4Z" opacity="0.75" />
        <path d="M49.4 19.6h2.2v1.4h7v1.1h-8.4Z" />
        <path fillRule="evenodd" d={wheels([44], 2.4, 0.9)} />
        <path fillRule="evenodd" d={wheels([12], 1.6, 0.6, 21)} />
        <path d="M43.4 19.4h1.2v5h-1.2Z" opacity="0.6" />
      </>
    ),
  },
};

const united_kingdom: NationArms<'air'> = {
  attack_helicopter: {
    // Small and many: short hisses.
    report: { sound: 'weapon_rocket', rate: 1.5, gain: 0.7, cutS: 0.45 },
    shot: { kind: 'missile', size: 0.6 },
    running: voiced(RUNNING.helicopter, 1.2),
    icon: (
      <>
        <path d="M17 2.4h43v1.2H17ZM36.4 3.4h3.4v3h-3.4Z" opacity="0.75" />
        <path fillRule="evenodd" d="M3 5.4h3.4l4 6.2 17 .4 3.6-5.4h16.8c5 .8 8 4.4 10.4 9l-.6 4-4 2H32.4l-6-5.6-17-1.6-3.4-.8ZM34.6 9v5h6V9ZM48.8 9v5.4h6.6c-1.6-2.8-3.6-4.8-6.6-5.4Z" />
        <path fillRule="evenodd" d="M5 5.6a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM5 6.6a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z" opacity="0.75" />
        <path d="M30 22.4h11v1.5H30ZM30 24.6h11v1.5H30ZM42 22.8h2v.8h-2ZM42 25h2v.8h-2Z" />
        <path fillRule="evenodd" d={wheels([25.6, 50.6], 2.2, 0.8)} />
        <path d="M27 20.4h1.2l-1.4 5h-1.2ZM50 21h1.2v5H50Z" opacity="0.6" />
      </>
    ),
  },
};

const russia: NationArms<'air'> = {
  attack_helicopter: {
    report: { sound: 'weapon_rocket', rate: 0.74, gain: 1.1 },
    shot: { kind: 'missile', size: 1.2 },
    // Two rotors one above the other: their beats run through each other.
    running: {
      ...RUNNING.helicopter,
      layers: [
        { sound: 'run_rotor', made: 'rotor', level: [0.62, 0.8], pitch: [0.88, 0.98] },
        { sound: null, made: 'rotor', level: [0.3, 0.42], pitch: [1.3, 1.45] },
      ],
    },
    icon: (
      <>
        <path d="M11 .8h43v1.1H11ZM11 5h43v1.1H11Z" opacity="0.75" />
        <path d="M31 .4h3v9h-3Z" />
        <path fillRule="evenodd" d="M2.6 6.4h3.6l2.8 6 15.6.4L29 8.8h13l5.4 2.2 6 3.4 5.4 3.2-.8 2.8-8 1.6H31.4l-8-3-15.6-2-4-1.4ZM42.4 11v3.4h7.4L46 11.8Z" />
        <path d="M22.6 21h16l2.6 1.4-2.6 1.4h-16ZM10 9.6h1.4v9H10Z" opacity="0.75" />
        <path d="M49 21.4h8.6v1.2H49Z" />
        <path fillRule="evenodd" d={wheels([26, 47.4], 2.2, 0.8)} />
      </>
    ),
  },
};

const iran: NationArms<'air'> = {
  attack_helicopter: {
    report: { sound: 'weapon_rocket', rate: 1.02, then: { sound: 'whirr', after: 0.12, gain: 0.7 } },
    shot: { kind: 'missile', size: 0.9 },
    // Two wide blades: a slow slap that is heard long before the machine.
    running: { ...RUNNING.helicopter, layers: [{ sound: null, made: 'slap', level: [0.8, 1], pitch: [0.96, 1.06] }] },
    icon: (
      <>
        <path d="M9 2.4h52v2H9Z" />
        <path d="M34 4.4h2.4v4.4H34Z" opacity="0.75" />
        <path fillRule="evenodd" d="M1.6 5h3.2l4 7.4 18.6.6 3.4-4.2h8.6l3.4 2.4 4.8.4 3.6 2.8 9 2.2 1 1.8-2.6 1.6H31.6l-5-3.6L8.8 15.2 4.6 14ZM40.4 11l-.4 2.4h5l-1.8-2.2ZM47 14v1.6h4.6L49.6 14Z" />
        <path d="M2.6 2.6h1.2v11.6H2.6Z" opacity="0.75" />
        <path d="M30.8 20.8h11l1.8 1.2-1.8 1.2h-11ZM52.6 20.8h7v1.1h-7Z" opacity="0.75" />
        <path d="M31 20.4h1.3l-1 6.4H30ZM45 20.4h1.3l1.4 6.4h-1.3ZM24 26.8h27l2.4-1.8 1 .9-2.8 2.4H24Z" />
      </>
    ),
  },
};

export const AIR: ArmsTable<'air'> = { usa, china, united_kingdom, russia, iran };
