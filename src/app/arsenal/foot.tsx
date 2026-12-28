/** Soldiers and what they carry of the nations: looks and sounds of their own (what a row may hold: ./arms.ts). Each nation has a block of its own, so that several can be built at once. */

import * as rounds from '@/app/play/[matchId]/game3d/fx/rounds';
import type { ArmsTable, NationArms } from './arms';

const usa: NationArms<'foot'> = {};

const china: NationArms<'foot'> = {};

const united_kingdom: NationArms<'foot'> = {};

const russia: NationArms<'foot'> = {
  rifleman: {
    shot: { ...rounds.RIFLE, count: 4, gap: 0.06 },
    icon: (
      <>
        <path d="M17.6 11h5v9.6h-3.8l-1.2-1.6Z" opacity="0.6" />
        <path d="M25.2 6.8c0-3 2-5 4.8-5s4.8 1.8 5 4.4l1 .5v1.1H25.2Z" />
        <path d="M28 8.6h5.8l-.2 2-1.4 1H28.4Z" opacity="0.75" />
        <path d="M23.6 12.2h8.6l3.4 2H30v4.6h5.4l-.4 1.8H24.2Z" />
        <path d="M31 14.8h7.6v-1.4h7v1.2h5V13h1.2v1.8h6.6v1.1H46.6v.9h-3.2c.2 2 .8 3.6 2.2 5l-2.4 1.4c-1.6-1.8-2.6-3.8-2.8-6.2h-2.6l.8 3h-2.4l-1-3H31Z" />
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    shot: { kind: 'missile', size: 1.25, count: 1 },
    icon: (
      <>
        <path d="M15.2 8.8c0-3 1.8-4.8 4.4-4.8s4.2 1.6 4.6 4l.8.5v1.1h-9.8Z" />
        <path d="M17.4 10.4H23l-.2 1.8h-5Z" opacity="0.75" />
        <path d="M12.2 13h9.4l3 2 6.6-.6.6 2-7.6 1.8-.6 3H12.6l-1.4-3.4Z" />
        <path d="M14 22.4h10.4l2.4 1.4v3.8l2.4.4v1h-6v-3l-8.4.4Z" />
        <path d="M9.4 22.4H14l-.8 3.6.4 3H3.8l-1-3.6 2-.2 1 1.4 3.4-.6Z" opacity="0.6" />
        <path d="M26 7.2h3.4l1.2 1.2h25L57 7h4.6v6H57l-1.4-1.4h-25l-1.2 1.2H26Z" />
        <path d="M34.6 12.4h7.2v3.4h-7.2ZM36 3.6h4.4v4H36Z" opacity="0.75" />
        <path d="M37.2 15.8h2.2l1.2 4.4 8.8 7.6V29h-1.8l-8.4-6.6.4 6.6h-1.8l-.6-6.6-6.4 6.6h-2.2l7.6-8.4Z" />
      </>
    ),
  },
};

const iran: NationArms<'foot'> = {};

export const FOOT: ArmsTable<'foot'> = { usa, china, united_kingdom, russia, iran };
