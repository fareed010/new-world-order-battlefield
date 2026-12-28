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

const iran: NationArms<'air'> = {
  attack_helicopter: {
    shot: { kind: 'missile', size: 0.9, count: 1 },
    // Two wide blades: a slow slap.
    running: { ...RUNNING.helicopter, layers: [{ sound: 'run_rotor', made: 'rotor', level: [0.8, 1], pitch: [0.66, 0.74] }] },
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
