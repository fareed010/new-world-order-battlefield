/** Scouts and long-range fire of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import { RUNNING, voiced } from '@/app/audio/running';
import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import { wheels } from './draw';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'wheels'> = {};

const china: NationArms<'wheels'> = {};

const united_kingdom: NationArms<'wheels'> = {};

const russia: NationArms<'wheels'> = {
  recon_buggy: {
    shot: { ...rounds.MACHINE_GUN, count: 4 },
    running: voiced(RUNNING.truck, 1.18),
    icon: (
      <>
        <path fillRule="evenodd" d="M6 22V7.6l1.6-1.8h30.2l4.4 6.4 13.4 1.4 2.6 2.4v6H52.7A6.8 6.8 0 0 0 39.3 22H25.1A6.8 6.8 0 0 0 11.7 22H6ZM33 8v4.4h6.2L36.4 8ZM23 8v3.6h7V8ZM12.6 8v3.6h7V8Z" />
        <path fillRule="evenodd" d={wheels([18.4, 46], 5.8, 2.1)} />
        <path d="M25.8 22.8h12.8l-.8 2.4H26.6Z" opacity="0.6" />
        <path d="M20.6 5V2.2h4.8l.8.8h12v1.1h-12l-.8.9ZM3.6 9.4h1.8v7H3.6Z" />
      </>
    ),
  },
  volna_battery: {
    // A first ripple; as many as it has tubes in round 20 of the plan.
    shot: { kind: 'salvo', count: 6, gap: 0.16 },
    running: voiced(RUNNING.truck, 0.86),
    icon: (
      <>
        <g transform="rotate(-11 22 9)">
          <path d="M3 3.4h37v2.3H3ZM3 6.4h37v2.3H3ZM3 9.4h37v2.3H3ZM3 12.4h37v2.3H3Z" />
          <path d="M8 2.6h1.6v13H8ZM31 2.6h1.6v13H31Z" opacity="0.6" />
        </g>
        <path d="M2 19.4h43v3H2ZM18 15.6h8l3 3.8H15Z" opacity="0.6" />
        <path fillRule="evenodd" d="M46 22.4V10.6h10.4l4.6 5v6.8ZM49 12.6v3.4h9l-2.8-3.4Z" />
        <path fillRule="evenodd" d={wheels([8.4, 18, 40, 51.6], 4, 1.5)} />
      </>
    ),
  },
};

const iran: NationArms<'wheels'> = {};

export const WHEELS: ArmsTable<'wheels'> = { usa, china, united_kingdom, russia, iran };
