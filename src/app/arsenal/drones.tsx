/** The Drone Teams of the nations and what they send (what a row may hold: ./arms.ts). They sound alike: only the drawings differ. */

import type { ReactNode } from 'react';
import { DRONE_CREW } from '@/app/components/icons/units';
import type { ArmsTable, NationArms } from './arms';

/** One nation: its drone, and the same crew for all with that in the air before it, once or more often. */
const drawn = (drone: ReactNode, places: readonly string[] = ['translate(39 -1) scale(0.4)']): NationArms<'drones'> => ({
  fpv_drone: { icon: drone },
  drone_team: {
    icon: (
      <>
        {DRONE_CREW}
        {places.map((at) => (
          <g key={at} transform={at}>
            {drone}
          </g>
        ))}
      </>
    ),
  },
});

const ROTORS = <path d="M4 8.4h18v2H4ZM42 8.4h18v2H42Z" opacity="0.6" />;

// A deep body with two aerials, for the long hold on its signal.
const usa = drawn(
  <>
    {ROTORS}
    <path d="M12 11.4h12v2.4H12ZM40 11.4h12v2.4H40ZM22 10h20v7.6H22Z" />
    <path d="M25 2.4h1.6V10H25ZM31 .4h1.6V10H31Z" />
    <path d="M22 19.4h17l6.6 2.8-6.6 2.8H22Z" />
  </>,
);

// Small, with a short round: three of them.
const china = drawn(
  <>
    <path d="M9 8.4h15v2.2H9ZM40 8.4h15v2.2H40Z" opacity="0.6" />
    <path d="M15 11.6h34v3H15ZM25 9h14v9H25Z" />
    <path d="M26 19.6h9l5 2-5 2h-9Z" />
  </>,
  ['translate(40 -2) scale(0.27)', 'translate(48 4) scale(0.27)', 'translate(40 10) scale(0.27)'],
);

// Swept arms and a long nose.
const united_kingdom = drawn(
  <>
    <path d="M2 6.4h18v2H2ZM40 11.4h18v2H40Z" opacity="0.6" />
    <path d="M10 9l14 3.4h12l13 1.6v2.2H36l-5 2H22L10 11.4Z" />
    <path d="M20 20h22l10 2.2L42 24.4H20Z" />
  </>,
);

// The spool under its tail, and the thread that runs back from it.
const russia = drawn(
  <>
    {ROTORS}
    <path d="M12 11.4h40v2.4H12ZM25 9h15v8.6H25Z" />
    <path d="M31 19.4h12l6 2.6-6 2.6H31Z" />
    <path fillRule="evenodd" d="M14.6 17.4h12.8v10H14.6ZM18 20.4v4h6v-4Z" />
    <path d="M14.6 24 0 29.4v1.4l14.6-5Z" opacity="0.75" />
  </>,
);

// A bare cross of two rods, everything strapped on.
const iran = drawn(
  <>
    {ROTORS}
    <path d="M12 11.2l22 5.2-.6 2L11.6 13ZM52 11.2l-22 5.2.6 2L52.4 13Z" />
    <path d="M28 6.4h8v7.4h-8Z" opacity="0.75" />
    <path d="M24 20.4h12v-1.6l4 1.4 5 2.4-5 2.4-4 1.4v-1.6H24Z" />
  </>,
);

export const DRONES = { usa, china, united_kingdom, russia, iran } satisfies ArmsTable<'drones'>;
