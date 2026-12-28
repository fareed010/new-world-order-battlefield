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

const iran: NationArms<'foot'> = {
  rifleman: {
    // One or two heavy rounds at a time, not a burst.
    shot: { ...rounds.RIFLE, count: 2, gap: 0.13, flash: 0.24, length: 1.3, width: 0.015, hit: 1.4 },
    icon: (
      <>
        <path d="M14.4 11.6h7.2v3.6h-7.2ZM15.6 16h6v4.4h-4.8Z" opacity="0.6" />
        <path d="M25.2 6.8c0-3 2-5 4.8-5s4.8 1.8 5 4.4l1 .5v1.1H25.2Z" />
        <path d="M28 8.6h5.8l-.2 2-1.4 1H28.4Z" opacity="0.75" />
        <path d="M23.6 12.2h5.6l1.4 6.4 4.4-1.4.8 1.8-4.6 1.6h-7Z" />
        <g transform="translate(-1 2.2) rotate(-22 32 15)">
          <path d="M31.4 13.4h4.4v-.6h10.4v.7h14v1.4h-14v1.3h-3.4v4h-3.2v-4h-3.8l-4.4 1.4Z" />
          <path d="M38 10.4h5v1.5h-5ZM56 11.4h1.2v1.4H56Z" opacity="0.75" />
        </g>
        <path d="M29.8 21.4H35l1.6 5.4 3 .7V29h-6.8l-1.4-4.2Z" />
        <path d="M24.2 21.4H29l-1.8 4.2-2.4 2.3V29h-5.8v-1.4l2.8-1.8Z" opacity="0.6" />
      </>
    ),
  },
  rocket_trooper: {
    shot: { kind: 'missile', size: 1.05, count: 1 },
    // Misagh, from the shoulder.
    at: { air: { like: 'ap_rocket', shot: { kind: 'missile', size: 0.7, count: 1 } } },
    icon: (
      <>
        <path d="M13.2 10.8c0-3 1.8-4.8 4.4-4.8s4.2 1.6 4.6 4l.8.5v1.1h-9.8Z" />
        <path d="M15.4 12.4H21l-.2 1.6h-5Z" opacity="0.75" />
        <path d="M10.6 14.8h9l3 1.6 6.4-.4.4 2-7.2 1.4-.6 2.8H11l-1.2-3Z" />
        <path d="M12 23.2h10.4l2.4 1.2v3.4l2.4.3v.9h-6v-2.6l-8.4.4Z" />
        <path d="M7.4 23.2H12l-.8 3.2.4 2.6H1.8l-1-3.2 2-.2 1 1.2 3.4-.5Z" opacity="0.6" />
        <path d="M2.6 5.2 4.8 4l7.4 14.4-2.2 1.2Z" opacity="0.6" />
        <path d="M27.4 9.8h28v5.4h-28ZM56.2 9h2.6v7h-2.6Z" />
        <path d="M33 4.2h9.4v4.8H33Z" opacity="0.75" />
        <path d="M37 16h7v2.6h-7Z" opacity="0.75" />
        <path d="M39.2 19.2h2.8l12.6 8.4V29h-2.4L42 23v6h-2v-6l-9.4 6h-2.4v-1.4Z" />
      </>
    ),
  },
};

export const FOOT: ArmsTable<'foot'> = { usa, china, united_kingdom, russia, iran };
