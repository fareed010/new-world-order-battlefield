/** Helicopters and jets of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING } from '@/app/audio/running';
import type { ArmsTable, NationArms } from './arms';
import { wheels } from './draw';

const usa: NationArms<'air'> = {};

const china: NationArms<'air'> = {};

const united_kingdom: NationArms<'air'> = {};

const russia: NationArms<'air'> = {
  attack_helicopter: {
    shot: { kind: 'missile', size: 1.2, count: 1 },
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

const iran: NationArms<'air'> = {};

export const AIR: ArmsTable<'air'> = { usa, china, united_kingdom, russia, iran };
