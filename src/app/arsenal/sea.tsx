/** Boats and ships of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'sea'> = {};

const china: NationArms<'sea'> = {};

const united_kingdom: NationArms<'sea'> = {};

const russia: NationArms<'sea'> = {
  gunboat: {
    shot: { ...rounds.MACHINE_GUN, count: 6, gap: 0.045 },
    running: voiced(RUNNING.boat, 1.2),
    icon: (
      <>
        <path d="M5 19.6h38l17.6-2.4-9 9H7.4Z" />
        <path fillRule="evenodd" d="M13 18.6l2-7.4h17.6l9 7.4ZM19 12.8v2.8h5v-2.8ZM26 12.8v2.8h7.8L31 12.8Z" />
        <path d="M22 10.2V7.6h4.4l.8.8h9.4v1.1h-9.4l-.8.7ZM15.4 3h1v8h-1ZM12.6 4.4h6.6v1.2h-6.6Z" opacity="0.75" />
        <path d="M2 27.4h53v1.6H2Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    at: { air: { like: 'ap_rocket' } },
    icon: (
      <>
        <path d="M1.4 20.6h43l18.4-3.2-6 9.2H3.6Z" />
        <path d="M8 19.6v-4.4h12l1.4-3h6l2 7.4Z" />
        <path fillRule="evenodd" d="M27.6 19.6 31.4 3h4l4.6 9.6 3.4 1.4v5.6ZM33.6 13v1.6h5V13Z" />
        <path d="M32.8 0h1.2v3h-1.2ZM30.6 4.4h6.2v1.2h-6.2Z" opacity="0.75" />
        <path d="M46.4 18.8v-2.4l1.6-1.8h3.2l.6.8h7.6v1.2h-7.6v2Z" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

const iran: NationArms<'sea'> = {};

export const SEA: ArmsTable<'sea'> = { usa, china, united_kingdom, russia, iran };
