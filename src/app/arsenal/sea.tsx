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

const iran: NationArms<'sea'> = {
  gunboat: {
    shot: { kind: 'missile', size: 0.75, count: 1 },
    // Petrol engines at full cry, and nothing round the crew.
    running: { layers: [{ sound: null, made: 'petrol', level: [0.3, 0.85], pitch: [0.8, 1.9] }, RUNNING.boat.layers[1]], reach: 3.4, enclosed: 0.1 },
    icon: (
      <>
        <path d="M8 21.4 39.4 17 62 11.6 45.6 24.2 12 27Z" />
        <path d="M30.4 17.4l3.4-5h1.4l-1 4.6ZM5.4 17.6h4.4l.6 6.6H6.6Z" opacity="0.75" />
        <path d="M25 11.2c0-1.4.9-2.3 2.2-2.3s2.2.9 2.2 2.3-.9 2.2-2.2 2.2-2.2-.8-2.2-2.2ZM24.6 14h5l.8 3.4-6 .9Z" />
        <path d="M11 11.6 21.6 8.4l1.6 5.2-10.6 3.2ZM16 17.4h3v2H16Z" />
        <path d="M0 27.6h8L4.6 25ZM10 28h38v1.2H10Z" opacity="0.35" />
      </>
    ),
  },
  destroyer: {
    // One gun, one shell at a time.
    shot: { kind: 'shell' },
    at: { air: { like: 'ap_rocket' } },
    running: voiced(RUNNING.ship, 1.14),
    icon: (
      <>
        <path d="M1.4 21.8h46l15.4-2.6-5.4 7.6H4Z" />
        <path d="M20 20.8v-5.2h4.4l.8-3.6h4l.6 3.6h2.6l1-4.4h6l3.2 4.4v5.2Z" />
        <path d="M34.6 1h1.1l1.7 9.6h-1.2l-.5-3h-1.1l-.5 3h-1.2ZM32.4 3.4h5.6v1.1h-5.6Z" opacity="0.75" />
        <path d="M46.6 20.4v-2.2l1.2-1.4h2.4l.6.6h6.6v1.1h-6.6v1.9Z" />
        <path d="M3 17.4h10.6v.9H3ZM5.6 19.6c0-1 .8-1.5 2-1.5h2.2l1.2 1.5v1.2H5.6Z" opacity="0.6" />
        <path d="M1.4 27.6h56v1.4h-56Z" opacity="0.35" />
      </>
    ),
  },
};

export const SEA: ArmsTable<'sea'> = { usa, china, united_kingdom, russia, iran };
